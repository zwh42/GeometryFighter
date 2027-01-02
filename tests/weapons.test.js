'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GameApp } = require('../assets/scripts/game-app.ts')
const {
  CLUSTER_SHARD_COUNT,
  DEFAULT_MODE,
  GAME_MODES,
  GeometryWorld,
  WEAPON_DURATIONS,
  WEAPON_PICKUP_KINDS
} = require('../assets/scripts/simulation.ts')
const { BossFight } = require('../assets/scripts/boss-run.ts')

const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, independentAim: false, start: false, pause: false }

function makeWorld() {
  const world = new GeometryWorld()
  world.resize(720, 1280, 1)
  world.reset(17)
  world.consumeEvents()
  return world
}

test('only boss expedition is available', () => {
  assert.equal(DEFAULT_MODE, 'expedition')
  assert.deepEqual([...GAME_MODES], ['expedition'])
  const world = new GeometryWorld()
  assert.equal(world.mode, 'expedition')
})

test('wingman pickup deploys flanking escort wingmen that fire at enemies and boss targets until expiry', () => {
  const world = makeWorld()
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
  const world = makeWorld()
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
  const world = makeWorld()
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

test('cluster split shot detonates into radial shards at end of range and a fan on impact', () => {
  const world = makeWorld()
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
  const world2 = makeWorld()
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
  const world = makeWorld()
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
  const world = makeWorld()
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

test('a shield pickup blocks two hits alongside a weapon and another pickup restores its two hits', () => {
  const world = makeWorld()
  world.update(0, idle)
  world.enemies.length = world.bullets.length = 0
  world.activateWeapon('wingman')
  world.player.invulnerable = 0
  const pickup = world.spawnWeaponPickup(0, 0, 'shield')
  pickup.spawnTimer = 0
  world.update(0, idle)
  assert.equal(pickup.dead, true)
  assert.equal(world.activeWeapon, 'wingman')
  assert.equal(world.wingmen.length, 2)
  assert.equal(world.pickupShieldHits, 2)

  const enemy = world.spawnEnemy('grunt', 0, 0)
  enemy.spawnTimer = 0
  world.fireClock = 1
  world.update(0, idle)
  assert.equal(world.pickupShieldHits, 1)
  world.update(0, idle)
  assert.equal(world.pickupShieldHits, 1, 'overlapping hits share the impact grace period')
  assert.equal(world.hull, 5)
  enemy.dead = true

  const boss = world.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.phase = 'warning'
  const bullet = { x: 0, y: 0, vx: 0, vy: 0, radius: 8, angle: 0, life: 2, shape: 'orb', color: boss.color, dead: false }
  boss.bullets.push(bullet)
  world.player.invulnerable = 0
  world.update(0, idle)
  assert.equal(bullet.dead, true)
  assert.equal(world.pickupShieldHits, 0)
  assert.equal(world.hull, 5)

  for (let i = 0; i < 2; i += 1) {
    const refill = world.spawnWeaponPickup(0, 0, 'shield')
    refill.spawnTimer = 0
    world.update(0, idle)
  }
  assert.equal(world.pickupShieldHits, 2)
  world.reset(17)
  assert.equal(world.pickupShieldHits, 0)
})

test('boss combat with all temporary weapons stays within minimal draw batches, pooled lightning caps, and mobile vertex budgets', () => {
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
  app.startMode()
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

test('weapon pickups render distinct solid-plate golden crests and boss defeats produce fireworks', () => {
  const platform = {
    kind: 'web',
    glCanvas: { width: 0, height: 0 },
    metrics: () => ({ width: 390, height: 844, safeTop: 47, safeBottom: 34, safeLeft: 0, safeRight: 0, menuBottom: 88 }),
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: (label) => { label.dirty = false },
    storageGet: () => '',
    storageSet() {},
    now: () => 0,
    onKey() {},
    onTouch() {},
    onVisibility() {},
    onResize() {},
    requestFrame() {}
  }
  const app = new GameApp(platform, { drawFrame() {} })
  app.renderer.setInstanced(true)
  app.start()
  app.startMode()

  // Pulse consumes charge. There is no consumable bomb inventory.
  assert.equal(app.labelsByName.has('bomb'), false, 'persistent bomb label removed')
  assert.equal('useBomb' in app.world, false)

  // Weapon pickups emit solid alpha medallion plates + distinct additive golden collectible frames within <= 5 batches.
  app.world.enemies.length = 0
  app.world.expedition.boss = null
  const { ERAS, PAPER } = require('../assets/scripts/visual-era.ts')
  const { WEAPON_PICKUP_STYLE } = require('../assets/scripts/design-tokens.ts')
  const { INSTANCE_WORDS, parseHexRgb } = require('../assets/scripts/renderer.ts')
  const plate = parseHexRgb(WEAPON_PICKUP_STYLE.plateFill)
  for (const era of ERAS) for (const kind of WEAPON_PICKUP_KINDS) {
    app.eras.at = () => era
    app.world.weaponPickups.length = 0
    const p = app.world.spawnWeaponPickup(0, 0, kind)
    p.spawnTimer = 0
    app.render()
    const batches = app.renderer.batches
    assert.ok(batches.length <= 5, `${kind} pickup stays within <= 5 draw batches (got ${batches.length})`)
    // Inspect the eight dark bars behind the brackets. Counting alpha passes
    // can miss an absent plate or miscount the separate ink-proof HUD pass.
    const instances = app.renderer.instances
    const words = new Uint32Array(instances.buffer)
    let bars = 0
    for (const b of batches) {
      if (b.blendMode !== 'alpha') continue
      for (let i = b.first; i < b.first + b.count; i++) {
        const offset = i * INSTANCE_WORDS
        if (words[offset + 8] === plate && instances[offset + 9] > 0.89) bars++
      }
    }
    assert.equal(bars, 8, `${kind} plate in era ${era}`)
    assert.equal(batches.at(-1).blendMode, era === PAPER ? 'overlay' : 'alpha')
  }
  delete app.eras.at

  // Defeating a boss triggers multi-burst screen-wide firework celebration particles in GameApp.
  const run = app.world.expedition
  const boss = run.boss = new BossFight('vortex', '#9d61ff', 0)
  boss.layout(app.world.width, app.world.height, app.unitsPerCssPixel)
  boss.health = 0
  app.effects.clear()
  for (let i = 0; i < 60; i += 1) app.update(1 / 60)
  assert.ok(app.effects.particleCount >= 180, `boss defeat celebration blooms rich screen fireworks (got ${app.effects.particleCount} sparks)`)
})

test('the showcase draws all seven stationary collectibles without raising the combat drop cap', () => {
  const app = new GameApp({
    kind: 'web',
    glCanvas: { width: 0, height: 0 },
    metrics: () => ({ width: 320, height: 568, safeTop: 0, safeBottom: 0, safeLeft: 0, safeRight: 0, menuBottom: 0 }),
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: (label) => { label.dirty = false },
    storageGet: () => '',
    storageSet() {},
    now: () => 0
  }, { drawFrame() {} })
  app.renderer.setInstanced(true)
  app.runHandsFreeDemo('showcase')
  const pickups = app.world.weaponPickups
  const rendered = []
  const drawPickup = app.drawWeaponPickup.bind(app)
  app.drawWeaponPickup = (renderer, pickup) => {
    rendered.push(pickup.kind)
    drawPickup(renderer, pickup)
  }
  app.update(1 / 60)

  assert.deepEqual(pickups.map(pickup => pickup.kind), WEAPON_PICKUP_KINDS)
  assert.deepEqual(rendered, WEAPON_PICKUP_KINDS)
  assert.equal(new Set(pickups.map(({x, y}) => `${x},${y}`)).size, 7)
  assert.ok(pickups.every(pickup => !pickup.dead && pickup.spawnTimer === 0 && pickup.vx === 0 && pickup.vy === 0))

  app.startMode()
  for (const kind of WEAPON_PICKUP_KINDS) app.world.spawnWeaponPickup(0, 0, kind)
  assert.equal(app.world.weaponPickups.length, 2)
})
