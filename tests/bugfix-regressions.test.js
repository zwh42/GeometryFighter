'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const { AircraftLayer, FLEET_STRIDE } = require('../assets/scripts/aircraft.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { SoundClip } = require('../assets/scripts/combat-audio.ts')
const { XhsPlatform } = require('../assets/scripts/xhs-platform.ts')
const { companionFireworkRgb, hexToRgb, packRgb, parseHexRgb, tintOf } = require('../assets/scripts/color.ts')
const { angleDelta, clamp, segmentCircleEntry } = require('../assets/scripts/simulation-math.ts')
const { spawnSupplyBeacon, updateMineUnits, updateSingularityUnits, updateTurretUnits } = require('../assets/scripts/simulation-support.ts')
const { scoreText } = require('../assets/scripts/hud-renderer.ts')

const IDLE = {
  move: { x: 0, y: 0 },
  aim: { x: 0, y: 0 },
  engaged: false,
  start: false,
  pause: false
}

test('cluster bullet does not double-detonate when expiring on the same frame it sweeps an enemy', () => {
  const world = new GeometryWorld()
  world.reset(101)
  world.enemies.length = 0
  world.bullets.length = 0
  world.consumeEvents()

  // Place a grunt right next to the right wall and fire a cluster bullet that crosses it and hits the wall in one step.
  const wallX = world.width * 0.5 - 8
  const enemy = world.spawnEnemy('grunt', wallX - 2, 0, false)
  enemy.spawnTimer = 0
  world.bullets.push({
    x: wallX - 10,
    y: 0,
    vx: 800,
    vy: 0,
    angle: 0,
    life: 0.05,
    radius: 5,
    kind: 'cluster',
    source: 'player',
    target: null
  })

  world.update(1 / 60, IDLE)
  const splits = world.consumeEvents().filter((e) => e.kind === 'split')
  assert.equal(splits.length, 1, 'cluster bullet should detonate at most once per shot')
})

test('super weapon activation and expiry preserve rescued sector-long allies', () => {
  const world = new GeometryWorld()
  world.reset(202)
  world.allies.push({
    role: 'attack',
    x: 0,
    y: 0,
    angle: 0,
    phase: 0,
    life: Number.POSITIVE_INFINITY,
    fireTimer: 0.1,
    target: null
  })

  assert.equal(world.activateSuperWeapon('drone'), true)
  assert.equal(world.allies.filter((a) => !Number.isFinite(a.life)).length, 1, 'rescued ally survives drone activation')
  assert.equal(world.allies.filter((a) => Number.isFinite(a.life)).length, 2, 'temporary drones still spawn')

  // Expire super weapon
  world.superTimer = 0.01
  world.update(0.05, IDLE)
  assert.equal(world.allies.filter((a) => !Number.isFinite(a.life)).length, 1, 'rescued ally survives super weapon expiry')
})

test('lightning temporary weapon can damage and activate supply beacons', () => {
  const world = new GeometryWorld()
  world.reset(303)
  world.enemies.length = 0
  world.supplies.length = 0
  world.player.x = 0
  world.player.y = 0
  world.player.angle = 0
  assert.equal(world.activateWeapon('lightning'), true)

  const supply = world.spawnSupply(120, 0, 'shield')
  supply.spawnTimer = 0
  const initialHealth = supply.health

  world.fire(0)
  assert.ok(supply.health < initialHealth, 'lightning should damage a supply beacon in front of the player')
})

test('collectSupply does not destroy the beacon when super weapon activation is rejected', () => {
  const world = new GeometryWorld()
  world.reset(404)
  world.supportCooldown = 10
  const supply = world.spawnSupply(0, 0, 'turret')
  supply.spawnTimer = 0

  world.collectSupply(supply)
  assert.equal(supply.dead, false, 'supply should remain alive if activation is rejected')
})

test('high fire-rate buffs do not accumulate unbounded negative fireClock debt', () => {
  const world = new GeometryWorld()
  world.reset(505)
  world.overloadTimer = 10
  world.flightReward = 'gates'
  world.rewardTime = 10
  const enemy = world.spawnEnemy('grunt', 0, 120, false)
  enemy.spawnTimer = 0

  for (let i = 0; i < 30; i += 1) {
    world.updatePlayer(0.034, { ...IDLE, engaged: true })
  }
  assert.ok(world.fireClock >= 0, `fireClock should never accumulate negative debt (got ${world.fireClock})`)
})

test('AircraftLayer grows dynamically beyond its initial quad capacity without overflow', () => {
  const layer = new AircraftLayer()
  layer.begin(0, 5, null, false)
  const initialLen = layer.data.length
  const shots = initialLen / FLEET_STRIDE / 6 + 88
  const bullet = { x: 0, y: 0, vx: 0, vy: 600, angle: Math.PI / 2, kind: 'bullet', source: 'player' }
  for (let i = 0; i < shots; i += 1) {
    layer.tracer(bullet, false, false)
  }
  assert.equal(layer.vertices, shots * 6)
  assert.ok(layer.data.length >= layer.vertices * FLEET_STRIDE)
  assert.ok(layer.data.length > initialLen)
})

test('VectorRenderer polygon and polyline ignore trailing odd coordinate without emitting NaN', () => {
  const renderer = new VectorRenderer(64, false)
  renderer.begin()
  renderer.setColor('#ffffff', 255)
  renderer.polygon([0, 0, 10, 0, 5, 10, 999], 0, 0, 1, 0, true, true)
  renderer.polyline([0, 0, 10, 0, 20, 10, 999])
  for (let i = 0; i < renderer.vertexCount * 4; i += 1) {
    assert.ok(Number.isFinite(renderer.data[i]), `vertex float at ${i} should be finite`)
  }
})

test('SoundClip plume(rise=0) and hull(delay=0) produce finite PCM without NaN or OOB reads', () => {
  const clip = new SoundClip(40)
  clip.plume(0, 30, 1200, 300, 0.5, 0)
  clip.hull(0, 0.3)
  const pcm = clip.finish()
  assert.ok(pcm.length > 0)
  for (let i = 0; i < pcm.length; i += 1) {
    assert.ok(Number.isFinite(pcm[i]), `PCM sample ${i} should be finite`)
  }
})

test('XhsPlatform ignores stale out-of-order async getWindowInfo responses on resize', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalGetComputedStyle = globalThis.getComputedStyle
  let resolveFirst
  let resolveSecond
  let call = 0
  const resizeListeners = []
  globalThis.window = {
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 2,
    addEventListener(type, fn) { if (type === 'resize') resizeListeners.push(fn) },
    requestAnimationFrame() {}
  }
  globalThis.document = {
    visibilityState: 'visible',
    getElementById() { return {} },
    addEventListener() {}
  }
  globalThis.getComputedStyle = () => ({ paddingTop: '0', paddingBottom: '0' })

  try {
    const api = {
      getWindowInfo() {
        call += 1
        return new Promise((resolve) => {
          if (call === 1) resolveFirst = resolve
          else resolveSecond = resolve
        })
      }
    }
    const canvas = { width: 390, height: 844, style: {}, addEventListener() {} }
    const platform = new XhsPlatform(canvas, {
      api,
      client: 9500,
      info: { safeArea: { top: 10, bottom: 834, left: 0, right: 390 }, screenHeight: 844 },
      get: () => '',
      set() {}
    })
    platform.onResize(() => {})
    // Fire two rapid resizes
    resizeListeners[0]()
    resizeListeners[0]()
    // Second response arrives first (safeTop = 44), then stale first response arrives (safeTop = 99)
    resolveSecond({ safeArea: { top: 44, bottom: 810, left: 0, right: 390 }, screenHeight: 844 })
    await Promise.resolve()
    await Promise.resolve()
    resolveFirst({ safeArea: { top: 99, bottom: 700, left: 0, right: 390 }, screenHeight: 844 })
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(platform.metrics().safeTop, 44, 'stale resize response must not overwrite newer window info')
  } finally {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.getComputedStyle = originalGetComputedStyle
  }
})

test('color module caches hex parsing, computes tint, and maps companion firework palettes', () => {
  const first = hexToRgb('#43f6ff')
  const second = hexToRgb('#43f6ff')
  assert.strictEqual(first, second, 'hexToRgb should return cached tuple')
  assert.deepEqual(first, { r: 67, g: 246, b: 255 })
  assert.equal(parseHexRgb('#43f6ff'), packRgb(67, 246, 255))
  assert.deepEqual(tintOf('#ff0080'), [1, 0, 128 / 255])
  assert.strictEqual(companionFireworkRgb('#43F6FF'), companionFireworkRgb('#43f6ff'))
  assert.deepEqual(companionFireworkRgb('#123456'), { r: 255, g: 228, b: 120 })
})

test('simulation-math helpers compute segment-circle entry, angleDelta, and clamp accurately', () => {
  assert.equal(clamp(15, 0, 10), 10)
  assert.equal(clamp(-3, 0, 10), 0)
  assert.ok(Math.abs(angleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-6)
  // Segment from (-10, 0) to (10, 0) entering circle at (0, 0) with radius 2 enters at t = 0.4
  assert.ok(Math.abs(segmentCircleEntry(-10, 0, 20, 0, 0, 0, 2) - 0.4) < 1e-6)
  // Segment starting inside circle returns 0; segment moving away returns Infinity
  assert.equal(segmentCircleEntry(0, 0, 10, 0, 0, 0, 2), 0)
  assert.equal(segmentCircleEntry(5, 0, 10, 0, 0, 0, 2), Number.POSITIVE_INFINITY)
})

test('simulation-support helpers manage supply beacons, turrets, mines, and singularities directly', () => {
  const world = new GeometryWorld()
  world.reset(606)
  world.enemies.length = 0

  const beacon = spawnSupplyBeacon(world, 60, 40, 'turret')
  assert.equal(beacon.effect, 'turret')
  assert.equal(world.supplies.length, 1)

  world.turrets.push({ x: 0, y: 0, angle: 0, life: 2, fireTimer: 0 })
  const grunt = world.spawnEnemy('grunt', 100, 0, false)
  grunt.spawnTimer = 0
  updateTurretUnits(world, 0.05)
  assert.ok(world.bullets.length > 0, 'turret should fire at nearby enemy')

  const mine = { x: 100, y: 0, vx: 0, vy: 0, life: 2, armTimer: 0, phase: 0, triggerRadius: 68, blastRadius: 148, chainDelay: 0, dead: false }
  world.mines.push(mine)
  updateMineUnits(world, 0.05)
  assert.equal(mine.dead, true, 'armed mine should detonate on nearby enemy')

  const victim = world.spawnEnemy('grunt', 120, 0, false)
  victim.spawnTimer = 0
  world.singularities.push({ x: 0, y: 0, vx: 0, vy: 0, life: 2, phase: 0, damageTimer: 0, pullRadius: 290, dead: false })
  updateSingularityUnits(world, 0.05)
  assert.ok(victim.vx < 0, 'singularity should pull nearby enemy toward its center')
})

test('hud-renderer scoreText formats scores as 8-digit zero-padded strings', () => {
  assert.equal(scoreText(0), '00000000')
  assert.equal(scoreText(12345.9), '00012345')
  assert.equal(scoreText(99999999), '99999999')
})
