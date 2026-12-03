'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  CLUSTER_SHARD_COUNT,
  DEFAULT_MODE,
  GAME_MODES,
  GeometryWorld,
  VISIBLE_MODES,
  WEAPON_DURATIONS,
  WEAPON_PICKUP_KINDS
} = require('../assets/scripts/simulation.ts')
const { BossFight } = require('../assets/scripts/boss-run.ts')

const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, independentAim: false, start: false, pause: false }

function makeWorld(mode = DEFAULT_MODE) {
  const world = new GeometryWorld()
  world.resize(720, 1280, 1)
  world.reset(mode, 17)
  world.consumeEvents()
  return world
}

test('boss expedition is the default visible mode while survival remains hidden and pacifism/deadline are removed', () => {
  assert.equal(DEFAULT_MODE, 'expedition')
  assert.deepEqual([...VISIBLE_MODES], ['expedition'])
  assert.deepEqual([...GAME_MODES], ['expedition', 'survival'])
  const world = new GeometryWorld()
  assert.equal(world.mode, 'expedition')
})

test('wingman pickup deploys flanking escort wingmen that fire at enemies and boss targets until expiry', () => {
  const world = makeWorld('expedition')
  const boss = world.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.layout(world.width, world.height, 1)
  boss.phase = 'warning'

  const pickup = world.spawnWeaponPickup(world.player.x + 8, world.player.y, 'wingman')
  pickup.spawnTimer = 0
  world.update(1 / 60, idle)
  assert.equal(world.activeWeapon, 'wingman')
  assert.equal(world.wingmen.length, 2)
  assert.ok(world.events.some((e) => e.kind === 'pickup'))

  // Wingmen fire ally bullets at the boss automatically without manual aim.
  for (let i = 0; i < 20; i += 1) world.update(1 / 60, idle)
  assert.ok(world.bullets.some((b) => b.source === 'ally'), 'wingmen emit escort shots')

  // Expires cleanly when duration elapses.
  world.weaponTimer = 0.01
  world.update(0.02, idle)
  assert.equal(world.activeWeapon, null)
  assert.equal(world.wingmen.length, 0)
})

test('lightning death-ray creates jagged branching arcs and chains across enemies and boss sub-parts', () => {
  const world = makeWorld('expedition')
  const boss = world.expedition.boss = new BossFight('orbit', '#42efff', 0)
  boss.layout(world.width, world.height, 1)
  boss.phase = 'warning'
  world.player.x = 0
  world.player.y = -120

  assert.equal(world.activateWeapon('lightning'), true)
  const beforeCore = boss.health
  const beforePartSum = boss.parts.reduce((sum, p) => sum + p.health, 0)
  world.fire(Math.atan2(boss.y - world.player.y, boss.x - world.player.x))

  assert.ok(world.lightningArcs.length >= 2, 'chains across multiple geometric targets')
  assert.ok(world.lightningArcs[0].points.length >= 6, 'lightning arc is a jagged multi-segment bolt')
  assert.ok(boss.health < beforeCore || boss.parts.reduce((sum, p) => sum + p.health, 0) < beforePartSum)
  assert.ok(world.events.some((e) => e.kind === 'lightning'))

  // Firing into open space still emits a jagged beam without throwing.
  world.expedition.boss = null
  world.lightningArcs.length = 0
  world.fire(0)
  assert.equal(world.lightningArcs.length, 1)
})

test('homing pickup triggers an immediate burst and tracks boss parts and enemies', () => {
  const world = makeWorld('expedition')
  const boss = world.expedition.boss = new BossFight('mine', '#ff9f2f', 0)
  boss.layout(world.width, world.height, 1)
  boss.phase = 'warning'
  world.player.x = 0
  world.player.y = -240

  assert.equal(world.activateWeapon('homing'), true)
  assert.ok(world.bullets.filter((b) => b.kind === 'missile').length >= 10)
  // Step forward and confirm missiles steer upward toward the boss construct.
  const tracked = world.bullets.find((b) => b.kind === 'missile')
  const initialAngle = tracked.angle
  for (let i = 0; i < 8; i += 1) world.update(1 / 60, idle)
  assert.notEqual(tracked.angle, initialAngle)
})

test('cluster split shot detonates into radial geometric shards at end of range and on impact', () => {
  const world = makeWorld('survival')
  assert.equal(world.activateWeapon('split'), true)
  world.fire(Math.PI * 0.5)
  const clusters = world.bullets.filter((b) => b.kind === 'cluster')
  assert.ok(clusters.length >= 2)

  // Advance until the cluster shells reach end-of-flight and burst into radial shards.
  let sawSplit = false
  for (let i = 0; i < 40; i += 1) {
    world.update(1 / 60, idle)
    if (world.bullets.some((b) => b.kind === 'shard')) {
      sawSplit = true
      break
    }
  }
  assert.equal(sawSplit, true, 'cluster shells split into shards at end of flight')
  assert.ok(world.bullets.filter((b) => b.kind === 'shard').length >= CLUSTER_SHARD_COUNT)
  assert.ok(world.events.some((e) => e.kind === 'split'))

  // Impact detonation against an enemy also spawns shards.
  const world2 = makeWorld('survival')
  world2.activateWeapon('split')
  const enemy = world2.spawnEnemy('grunt', 0, 80, false)
  enemy.spawnTimer = 0
  enemy.health = 5
  world2.bullets = [{
    x: 0, y: 78, previousX: 0, previousY: 50, sweepPending: true,
    vx: 0, vy: 600, angle: Math.PI * 0.5, life: 0.4, radius: 5, kind: 'cluster', source: 'player', target: null
  }]
  world2.resolveCollisions()
  assert.equal(world2.bullets.filter((b) => b.kind === 'shard').length, CLUSTER_SHARD_COUNT)
})

test('ricochet weapon bounces off arena walls up to three times before expiring', () => {
  const world = makeWorld('survival')
  assert.equal(world.activateWeapon('ricochet'), true)
  world.player.x = world.width * 0.5 - 30
  world.player.y = 0
  world.fire(0)
  const bolt = world.bullets.find((b) => b.kind === 'ricochet')
  assert.ok(bolt)
  assert.equal(bolt.bounces, 3)
  assert.ok(bolt.vx > 0)
  world.updateBullets(0.03)
  assert.ok(bolt.life > 0, 'ricochet bolt survives first wall contact')
  assert.equal(bolt.bounces, 2)
  assert.ok(bolt.vx < 0, 'horizontal velocity reflects cleanly off right wall')
})

test('picking up the same weapon extends duration and switching weapons replaces cleanly', () => {
  const world = makeWorld('expedition')
  assert.equal(WEAPON_PICKUP_KINDS.length, 6)
  world.activateWeapon('overload')
  world.weaponTimer = 2
  world.activateWeapon('overload')
  assert.ok(world.weaponTimer > 2 && world.weaponTimer <= WEAPON_DURATIONS.overload * 1.5)

  world.activateWeapon('wingman')
  assert.equal(world.activeWeapon, 'wingman')
  assert.equal(world.wingmen.length, 2)
  world.activateWeapon('split')
  assert.equal(world.activeWeapon, 'split')
  assert.equal(world.wingmen.length, 0, 'switching away from wingman cleans up escort wingmen')
})

test('boss combat with all temporary weapons stays within minimal draw batches, pooled lightning caps, and mobile vertex budgets', () => {
  const { GameApp } = require('../assets/scripts/game-app.ts')
  const { MAX_LIGHTNING_ARCS } = require('../assets/scripts/simulation.ts')
  let maxBatches = 0
  let maxInstances = 0
  let maxArcs = 0
  const platform = {
    kind: 'web',
    glCanvas: { width: 0, height: 0 },
    metrics: () => ({ width: 390, height: 844, safeTop: 47, safeBottom: 34, safeLeft: 0, safeRight: 0, menuBottom: 88 }),
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: (label) => { label.dirty = false },
    storageGet: () => '',
    storageSet() {},
    now: () => 0,
    onTouch() {},
    onKey() {},
    onVisibility() {},
    onResize() {},
    requestFrame() {}
  }
  const app = new GameApp(platform, {
    drawFrame(renderer) {
      const batches = renderer.batches.length
      if (batches > maxBatches) maxBatches = batches
      if (renderer.instanceCount > maxInstances) maxInstances = renderer.instanceCount
    }
  })
  app.renderer.setInstanced(true)
  app.startMode('expedition')
  app.world.player.invulnerable = 1e9
  const boss = app.world.expedition.boss = new BossFight('orbit', '#ff48ed', 2)
  boss.layout(app.world.width, app.world.height, app.unitsPerCssPixel)
  boss.phase = 'strike'

  for (let i = 0; i < WEAPON_PICKUP_KINDS.length; i += 1) {
    app.world.activateWeapon(WEAPON_PICKUP_KINDS[i])
    for (let f = 0; f < 45; f += 1) {
      if (boss.health < 40) boss.health = boss.maxHealth
      app.controls.move.x = Math.cos(f * 0.2)
      app.controls.move.y = Math.sin(f * 0.2)
      app.controls.engaged = true
      app.update(1 / 60)
      if (app.world.lightningArcs.length > maxArcs) maxArcs = app.world.lightningArcs.length
    }
  }
  // 1) alpha grid -> 2) additive stars+heated grid -> 3) alpha opaque masks -> 4) additive entities+boss+bullets -> 5) alpha HUD/controls.
  // Eliminating inner boss blend-mode switches guarantees at most 5 draw batches total (was 11!).
  assert.ok(maxBatches <= 5, `expected <= 5 GPU draw batches during multi-part boss combat, got ${maxBatches}`)
  assert.ok(maxArcs <= MAX_LIGHTNING_ARCS, `lightning arcs exceeded pool cap: ${maxArcs}`)
  assert.ok(maxInstances < 5000, `instanced primitive budget exceeded: ${maxInstances}`)
})
