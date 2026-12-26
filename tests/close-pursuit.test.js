'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, MAX_BULLETS } = require('../assets/scripts/simulation.ts')

function controls(angle = 0) {
  return { move: { x: Math.cos(angle), y: Math.sin(angle) }, aim: { x: 0, y: 0 }, independentAim: false, engaged: true, start: false, pause: false }
}

function arena(scale = 1) {
  const world = new GeometryWorld()
  world.resize(10000, 720, scale)
  world.reset()
  world.spawnClock = 1000
  world.player.invulnerable = 0
  return world
}

function pursuer(world, x = -100, y = 0) {
  const enemy = world.spawnEnemy('grunt', x, y, false)
  enemy.spawnTimer = 0
  enemy.vx = enemy.speed
  return enemy
}

function heldPursuit(world, enemy, dt) {
  enemy.x = world.player.x - 100
  enemy.y = world.player.y
  enemy.vx = 100
  world.updatePlayer(dt, { ...controls(), independentAim: true })
}

test('a reversal hits a close pursuer with the next available volley at each frame rate', () => {
  for (const hz of [30, 60, 120]) {
    const world = arena()
    world.player.vx = 187
    world.update(1 / hz, controls())
    const enemy = pursuer(world, world.player.x - 74)
    for (let frame = 0; frame < hz * 0.2 && !enemy.dead; frame++) world.update(1 / hz, controls(Math.PI))
    assert.equal(enemy.dead, true, `${hz} Hz: the reverse shot must reach the pursuer`)
    assert.equal(world.player.alive, true)
  }
})

test('close threats take priority over aligned distant enemies and supplies on both display scales', () => {
  for (const scale of [1, 720 / 390]) {
    const world = arena(scale)
    pursuer(world, 400 * scale, 0)
    world.spawnSupply(200 * scale, 0, 'shield').spawnTimer = 0
    const nearest = pursuer(world, -70 * scale, 20 * scale)
    pursuer(world, 100 * scale, 0)
    world.updatePlayer(0, controls())
    assert.strictEqual(world.aimTarget, nearest)
    assert.equal(world.bullets.length, 2)
    const heading = (world.bullets[0].angle + world.bullets[1].angle) / 2
    assert.ok(Math.abs(heading - Math.atan2(nearest.y, nearest.x)) < 1e-9)
  }
})

test('aim lock excludes dead, distant and materializing targets', () => {
  const world = arena()
  pursuer(world, 600, 0)
  pursuer(world, 40, 10).spawnTimer = 1
  pursuer(world, 40, 0).dead = true
  world.updatePlayer(0, controls(Math.PI / 2))
  assert.equal(world.aimTarget, null)
  assert.equal((world.bullets[0].angle + world.bullets[1].angle) / 2, Math.PI / 2)
})

test('release keeps automatic lock while independent aim takes control', () => {
  for (const reset of ['release', 'independent']) {
    const world = arena()
    const enemy = pursuer(world)
    world.updatePlayer(1 / 60, controls())
    assert.strictEqual(world.aimTarget, enemy)
    world.fireClock = 0
    world.bullets.length = 0
    world.updatePlayer(1 / 60, reset === 'release'
      ? { ...controls(), move: { x: 0, y: 0 }, engaged: false }
      : { ...controls(), independentAim: true, aim: { x: 0, y: 1 } })
    assert.equal(world.aimTarget, reset === 'release' ? enemy : null)
    assert.equal(world.hasFireHeading, false)
    assert.equal(world.bullets.length, 2)
  }
})

test('sustained pursuit triggers a brief boost and opens a gap at 30, 60 and 120 Hz', () => {
  for (const hz of [30, 60, 120]) {
    const world = arena()
    world.player.vx = 187
    const enemy = pursuer(world)
    for (let frame = 0; frame < hz * 1.6 - 1; frame++) {
      heldPursuit(world, enemy, 1 / hz)
      assert.equal(world.escapeBoostTimer, 0, 'brief tail passes must not trigger boost')
    }
    const cruise = world.player.vx
    heldPursuit(world, enemy, 1 / hz)
    assert.equal(world.escapeBoostTimer, 1.25)
    const startX = world.player.x
    for (let frame = 0; frame < hz; frame++) world.updatePlayer(1 / hz, { ...controls(), independentAim: true })
    assert.ok(world.player.x - startX > cruise + 45)
    assert.ok(world.player.vx > cruise * 1.3 && world.player.vx < cruise * 1.34)
    for (let frame = 0; frame < hz; frame++) world.updatePlayer(1 / hz, { ...controls(), independentAim: true })
    assert.equal(world.escapeBoostTimer, 0)
    assert.ok(Math.abs(world.player.vx - cruise) < 1)
    assert.equal(world.consumeEvents().filter(e => e.kind === 'boost').length, 1)
  }
})

test('front, side, distant, departing, spawning and dead enemies cannot charge the escape boost', () => {
  for (const situation of ['front', 'side', 'far', 'departing', 'spawning', 'dead', 'blackhole', 'idle', 'interrupted']) {
    const world = arena()
    world.player.vx = 187
    const enemy = pursuer(world)
    for (let frame = 0; frame < 180; frame++) {
      enemy.x = world.player.x + (situation === 'front' ? 100 : situation === 'side' ? 0 : situation === 'far' ? -400 : -100)
      enemy.y = world.player.y + (situation === 'side' ? 100 : 0)
      enemy.dead = situation === 'dead'
      enemy.spawnTimer = situation === 'spawning' ? 10 : 0
      enemy.kind = situation === 'blackhole' ? 'blackhole' : 'grunt'
      enemy.vx = situation === 'departing' ? -100 : 100
      if (situation === 'interrupted' && frame === 90) enemy.x = world.player.x - 400
      world.updatePlayer(1 / 60, situation === 'idle' ? { ...controls(), move: { x: 0, y: 0 } } : controls())
      assert.equal(world.escapeBoostTimer, 0, situation)
    }
  }
})

test('boost cooldown prevents repeated triggering even while another enemy stays on the tail', () => {
  const world = arena()
  world.player.vx = 187
  const enemy = pursuer(world)
  for (let frame = 0; frame < 96; frame++) heldPursuit(world, enemy, 1 / 60)
  assert.ok(world.escapeBoostTimer > 0)
  let triggers = 1
  let wasBoosting = true
  for (let frame = 0; frame < 300; frame++) {
    heldPursuit(world, enemy, 1 / 60)
    const boosting = world.escapeBoostTimer > 0
    if (boosting && !wasBoosting) triggers++
    wasBoosting = boosting
  }
  assert.equal(triggers, 1)
  for (let frame = 0; frame < 120; frame++) heldPursuit(world, enemy, 1 / 60)
  assert.ok(world.escapeBoostTimer > 0, 'a fresh sustained pursuit can trigger after the cooldown')
  assert.ok(world.bullets.length <= MAX_BULLETS)
})

test('pause freezes boost and release, death and restart clear the appropriate state', () => {
  for (const action of ['release', 'death', 'reset']) {
    const world = arena()
    world.player.vx = 187
    const enemy = pursuer(world)
    for (let frame = 0; frame < 96; frame++) heldPursuit(world, enemy, 1 / 60)
    world.state = 'paused'
    const before = [world.escapeBoostTimer, world.escapeBoostCooldown, world.player.x]
    for (let frame = 0; frame < 120; frame++) world.update(1 / 60, controls())
    assert.deepEqual([world.escapeBoostTimer, world.escapeBoostCooldown, world.player.x], before)
    world.state = 'playing'
    if (action === 'release') world.update(1 / 60, { ...controls(), move: { x: 0, y: 0 }, engaged: false })
    if (action === 'death') {
      world.hull = 1
      world.player.invulnerable = 0
      world.takePlayerHit()
    }
    if (action === 'reset') world.reset()
    assert.equal(world.escapeBoostTimer, 0)
    if (action === 'release') assert.ok(world.escapeBoostCooldown > 0)
    else assert.equal(world.escapeBoostCooldown, 0)
  }
})
