'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { GRID_SPACING, gridPointIndex } = require('../assets/scripts/presentation.ts')
const { BLACKHOLE_ERUPT_MASS } = require('../assets/scripts/simulation.ts')
const { sampleDifficulty } = require('../assets/scripts/progression.ts')

function makeApp() {
  const app = new GameApp({
    glCanvas: { width: 0, height: 0 },
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: label => { label.dirty = false },
    storageGet: () => '',
    metrics: () => ({ width: 390, height: 844, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0, menuBottom: 0 })
  }, { drawFrame() {} })
  app.world.reset()
  app.world.player.alive = false
  app.world.enemies.length = 0
  app.world.bullets.length = 0
  app.world.events.length = 0
  return app
}

function addEnemy(app, x, y, kind = 'grunt') {
  const enemy = app.world.spawnEnemy(kind, x, y)
  enemy.spawnTimer = 0
  return enemy
}

function advanceGrid(app, frames = 1, fps = 60) {
  app.frameDt = 1 / fps
  for (let frame = 0; frame < frames; frame++) app.prepareWarpedGrid(GRID_SPACING)
}

function targetAt(app, x = 0, y = 0) {
  advanceGrid(app)
  const target = { x: 0, y: 0 }
  app.warpTarget(x, y, target)
  return target
}

function pointAt(app, column = 0, row = 0) {
  return app.gridLattice.points[gridPointIndex(app.gridLayout, column, row)]
}

function minimumTriangleArea(app, context) {
  const layout = app.gridLayout
  let minimum = Infinity
  for (let column = layout.minimumColumn; column < layout.maximumColumn; column++) {
    for (let row = layout.minimumRow; row < layout.maximumRow; row++) {
      const a = pointAt(app, column, row)
      const b = pointAt(app, column + 1, row)
      const c = pointAt(app, column + 1, row + 1)
      const d = pointAt(app, column, row + 1)
      for (const [first, second, third] of [[a, b, c], [a, c, d]]) {
        const twiceArea = (second.x - first.x) * (third.y - first.y) - (second.y - first.y) * (third.x - first.x)
        assert.ok(Number.isFinite(twiceArea) && twiceArea > 0,
          `${context}: cell (${column}, ${row}) has twice-area ${twiceArea}; points ${JSON.stringify([first, second, third])}`)
        minimum = Math.min(minimum, twiceArea * 0.5)
      }
    }
  }
  return minimum
}

test('overlapping ships deepen the gravity well monotonically without an unbounded displacement', () => {
  const app = makeApp()
  let previousDepth = 0
  for (const count of [1, 2, 8, 32, 100]) {
    while (app.world.enemies.length < count) addEnemy(app, 0, 0)
    const target = targetAt(app)
    assert.ok(-target.y >= previousDepth, `${count} ships failed to hold or deepen the central well`)
    assert.ok(-target.y < GRID_SPACING * 0.6, `${count} ships displaced the grid excessively`)
    assert.equal(target.x, 0)
    previousDepth = -target.y
    advanceGrid(app, 120)
    minimumTriangleArea(app, `${count} overlapping ships at rest`)
  }
})

test('symmetric ships retain a central depression even when their horizontal pulls cancel', () => {
  const app = makeApp()
  addEnemy(app, -90, 0)
  const single = targetAt(app)
  addEnemy(app, 90, 0)
  const pair = targetAt(app)
  assert.equal(pair.x, 0)
  assert.ok(pair.y < single.y, `symmetric pair lost depth: ${pair.y} versus ${single.y}`)
  advanceGrid(app, 120)
  assert.ok(pointAt(app).y < -10, 'the actual spring lattice did not retain the central well')
})

test('equal ship counts bend a concentrated region more deeply than a dispersed formation', () => {
  const app = makeApp()
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4
    addEnemy(app, Math.cos(angle) * 45, Math.sin(angle) * 45)
  }
  const concentrated = targetAt(app)
  for (const enemy of app.world.enemies) {
    enemy.x *= 5
    enemy.y *= 5
  }
  const dispersed = targetAt(app)
  assert.ok(concentrated.y < dispersed.y - 10,
    `local density had little effect: concentrated ${concentrated.y}, dispersed ${dispersed.y}`)
})

test('the player well follows the fighter and the old region relaxes after movement and defeat', () => {
  const app = makeApp()
  Object.assign(app.world.player, { alive: true, x: 0, y: 0 })
  advanceGrid(app, 120)
  assert.ok(pointAt(app).y < -8, 'the live player did not form a well')

  app.world.player.x = GRID_SPACING * 4
  advanceGrid(app, 180)
  assert.ok(Math.abs(pointAt(app).y) < 0.25, 'the abandoned region did not relax')
  assert.ok(pointAt(app, 4).y < -8, 'the well did not follow the player')

  app.world.player.alive = false
  advanceGrid(app, 180)
  for (let column = app.gridLayout.minimumColumn; column <= app.gridLayout.maximumColumn; column++) {
    for (let row = app.gridLayout.minimumRow; row <= app.gridLayout.maximumRow; row++) {
      const point = pointAt(app, column, row)
      assert.ok(Math.hypot(point.x - column * GRID_SPACING, point.y - row * GRID_SPACING) < 0.25,
        `cell (${column}, ${row}) did not return to rest after defeat`)
    }
  }
})

test('pausing freezes the deformed lattice and bullet impulses until play resumes', () => {
  const app = makeApp()
  addEnemy(app, 0, 0)
  app.world.bullets.push({ x: 12, y: 19, vx: 0, vy: 720, life: 1 })
  advanceGrid(app, 12)
  const before = app.gridLattice.points.map(point => ({ ...point }))
  const velocityBefore = [app.gridLattice.velocityX.slice(), app.gridLattice.velocityY.slice()]
  app.world.state = 'paused'
  advanceGrid(app, 120)
  assert.deepEqual(app.gridLattice.points, before)
  assert.deepEqual([app.gridLattice.velocityX, app.gridLattice.velocityY], velocityBefore)
  app.world.state = 'playing'
  advanceGrid(app)
  assert.notDeepEqual(app.gridLattice.points, before)
})

for (const fps of [30, 60]) {
  for (const explosions of [false, true]) {
    test(`maximum-density moving gravity wells preserve triangle orientation at ${fps} FPS${explosions ? ' with stacked explosions' : ''}`, t => {
      const app = makeApp()
      const difficulty = {}
      sampleDifficulty(10000, difficulty)
      for (let index = 0; index < difficulty.cap; index++) {
        const enemy = addEnemy(app, 0, 0, index < 3 ? 'blackhole' : 'grunt')
        if (enemy.kind === 'blackhole') enemy.mass = BLACKHOLE_ERUPT_MASS - 0.001
      }
      let minimumArea = Infinity
      for (let frame = 0; frame < fps * 5; frame++) {
        const time = frame / fps
        const centerX = Math.sin(time * 1.4) * 170
        const centerY = Math.cos(time * 1.1) * 210
        for (let index = 0; index < app.world.enemies.length; index++) {
          const enemy = app.world.enemies[index]
          const angle = index * 2.399963229728653
          const radius = Math.sqrt(index / difficulty.cap) * 60
          enemy.x = centerX + Math.cos(angle) * radius
          enemy.y = centerY + Math.sin(angle) * radius
          enemy.spawnTimer = Math.max(0, enemy.spawnGrace - time)
          enemy.dead = time >= 3
        }
        if (explosions && frame === Math.round(fps * 1.5)) {
          for (let index = 0; index < 6; index++) {
            app.processWorldEvents([{ kind: 'kill', x: centerX + index * 6, y: centerY,
              color: '#ffffff', amount: 1, weight: 26, text: '' }])
          }
        }
        app.updateVisualState(1 / fps)
        advanceGrid(app, 1, fps)
        minimumArea = Math.min(minimumArea,
          minimumTriangleArea(app, `${fps} FPS, explosions=${explosions}, frame=${frame}, time=${time.toFixed(3)}`))
      }
      t.diagnostic(`minimum triangle area ${minimumArea.toFixed(3)} square world units`)
    })
  }
}
