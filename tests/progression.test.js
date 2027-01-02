'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { sampleDifficulty } = require('../assets/scripts/progression.ts')
const { GeometryWorld, HULL_REPAIR_COST, START_HULL, MAX_LIVE_ENEMIES, SPAWN_MIN_DISTANCE, SUPER_DURATIONS, SUPPORT_GAP } = require('../assets/scripts/simulation.ts')

test('difficulty increases capacity and speed over ten minutes within fixed budgets', () => {
  const out = {}
  let lastCap = 0
  let lastSpeed = 0
  for (let second = 0; second <= 600; second += 1) {
    sampleDifficulty(second, out)
    assert.ok(out.cap >= lastCap && out.cap <= MAX_LIVE_ENEMIES)
    assert.ok(out.speed >= lastSpeed && out.speed <= 2.05)
    assert.ok(out.batch >= 1 && out.batch <= 10)
    assert.ok(out.interval >= 0.22 * 0.72)
    lastCap = out.cap
    lastSpeed = out.speed
  }
  sampleDifficulty(0, out)
  assert.equal(out.cap, 22)
  assert.equal(out.batch, 2)
  sampleDifficulty(180, out)
  assert.equal(out.cap, 79)
  assert.ok(out.batch >= 6)
  assert.ok(out.speed > 1.68)
})

test('pressure cycles give short surges and breathers without oscillating enemy speed', () => {
  const out = {}
  for (const [time, phase] of [[35, 'steady'], [36, 'surge'], [43, 'steady'], [64, 'breather'], [70, 'surge']]) {
    sampleDifficulty(time, out)
    assert.equal(out.phase, phase)
    assert.ok(Math.abs(out.speed - (1 + time * 0.0042)) < 1e-10)
  }
})

test('enemies already in flight gain the same time-based speed as new enemies', () => {
  const world = new GeometryWorld()
  world.reset()
  const old = world.spawnEnemy('grunt', 300, 400)
  const initial = old.speed
  world.elapsed = 180
  world.updateEnemies(0)
  const fresh = world.spawnEnemy('grunt', -300, 400, false)
  assert.equal(old.speed, fresh.speed)
  assert.ok(old.speed > initial * 1.68)
  world.updateEnemies(0)
  assert.equal(old.speed, fresh.speed)
  world.reset()
  assert.equal(world.difficulty.speed, 1)
})

test('late formations enter opposite edges with a telegraph and safe clearance', () => {
  const world = new GeometryWorld()
  world.resize(720,1280)
  world.reset()
  world.elapsed = 120
  world.spawnSequence = 3
  world.spawnWave()
  assert.ok(world.enemies.length >= 4)
  const first = world.enemies[0]
  const hasOpposite = world.enemies.some(e => Math.abs(first.x) > 360 ? first.x * e.x < 0 : first.y * e.y < 0)
  assert.equal(hasOpposite, true)
  for (const enemy of world.enemies) {
    assert.equal(enemy.spawnTimer, 0.7)
    assert.ok(Math.hypot(enemy.x,enemy.y) >= SPAWN_MIN_DISTANCE)
  }
})

const idle = {move:{x:0,y:0},aim:{x:0,y:0},engaged:false,start:false,pause:false}
function quietWorld() {
  const world = new GeometryWorld()
  world.reset(7)
  world.expedition.approach = Infinity
  world.spawnClock = 100000
  world.player.invulnerable = 100000
  return world
}
function tick(world, seconds) {
  const frames = Math.ceil(seconds * 30)
  for (let i = 0; i < frames; i += 1) world.update(seconds / frames,idle)
}

const supers = Object.keys(SUPER_DURATIONS)

function collectGeoms(world, count) {
  world.spawnGeoms(world.player.x, world.player.y, count)
  world.updateGeoms(0)
  world.cleanup()
}

test('each shuffled bag offers every super once and avoids adjacent repeats', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const world = quietWorld()
    world.seed = seed
    let previous = null
    for (let round = 0; round < 20; round += 1) {
      const effects = []
      for (let pick = 0; pick < supers.length; pick += 1) {
        const supply = world.spawnSupply()
        assert.notEqual(supply.effect, previous)
        previous = supply.effect
        effects.push(supply.effect)
        supply.dead = true
      }
      assert.deepEqual(effects.sort(), [...supers].sort())
    }
  }
})

test('supers reserve a shared cooldown after their active duration', () => {
  for (const effect of supers) {
    const world = quietWorld()
    const duration = SUPER_DURATIONS[effect]
    assert.equal(world.activateSuperWeapon(effect), true)
    assert.equal(world.activateSuperWeapon('shield'), false)
    assert.equal(world.superTimer, duration)
    tick(world, duration + 0.05)
    assert.equal(world.activeSuper, null)
    assert.ok(world.supportCooldown > SUPPORT_GAP - 0.1)
    tick(world, SUPPORT_GAP)
    assert.equal(world.activateSuperWeapon('shield'), true)
  }
})

test('collected geoms keep raising the multiplier without triggering supers', () => {
  const world = quietWorld()
  collectGeoms(world, 160)
  tick(world, SUPPORT_GAP + 10)
  assert.equal(world.multiplier, 59)
  assert.equal(world.activeSuper, null)
  assert.equal(world.supplies.length, 0)
  assert.equal(world.consumeEvents().some(event => event.kind === 'super'), false)
})

test('shield breaks on contact, clears nearby threats and grants brief immunity', () => {
  const world = quietWorld()
  world.player.invulnerable = 0
  const contact = world.spawnEnemy('grunt', 0, 0)
  const nearby = world.spawnEnemy('spinner', 120, 0)
  const distant = world.spawnEnemy('grunt', 200, 0)
  contact.spawnTimer = nearby.spawnTimer = distant.spawnTimer = 0
  assert.equal(world.activateSuperWeapon('shield'), true)
  world.resolveCollisions()
  assert.equal(world.shieldCharges, 0)
  assert.equal(world.player.invulnerable, 1.2)
  assert.equal(world.player.alive, true)
  assert.equal(contact.dead, true)
  assert.equal(nearby.dead, true)
  assert.equal(distant.dead, false)
  assert.equal(world.enemies.length, 3, 'the shield pulse does not split spinners')
  assert.ok(world.score > 0)
  world.player.invulnerable = 0
  const second = world.spawnEnemy('grunt', 0, 0)
  second.spawnTimer = 0
  world.resolveCollisions()
  assert.equal(world.hull, START_HULL - 1)
})

test('shield expires before an exact-boundary collision', () => {
  const world = quietWorld()
  world.player.invulnerable = 0
  world.activateSuperWeapon('shield')
  world.superTimer = 1 / 60
  const enemy = world.spawnEnemy('grunt', 0, 0)
  enemy.spawnTimer = 0
  world.fireClock = 1
  world.update(1 / 60, idle)
  assert.equal(world.shieldCharges, 0)
  assert.equal(world.hull, START_HULL - 1)
})

test('hull damage gives time to move and terminal destruction freezes combat until settlement', () => {
  const world = quietWorld()
  world.expedition.approach = 20
  const pickup = world.spawnWeaponPickup(180, 160, 'split')
  world.player.invulnerable = 0
  const enemy = world.spawnEnemy('grunt', 0, 0)
  enemy.spawnTimer = 0
  world.fireClock = 1
  world.update(0, idle)
  assert.equal(world.hull, START_HULL - 1)
  assert.equal(world.player.invulnerable, 1.25)
  world.resolveCollisions()
  assert.equal(world.hull, START_HULL - 1)
  assert.equal(world.inDeathPause, false)
  world.update(1 / 60, { ...idle, engaged: true, move: { x: 1, y: 0 } })
  assert.ok(world.elapsed > 0 && world.player.x > 0)

  world.hull = 1
  world.player.invulnerable = 0
  world.takePlayerHit()
  assert.equal(world.inDeathPause, true)
  assert.equal(world.hull, 0)
  const snapshot = () => [world.elapsed, world.expedition.approach, world.spawnClock, enemy.x, enemy.y, pickup.life, pickup.x]
  const frozen = snapshot()
  world.update(0.02, { ...idle, pause: true }, null, 1.14)
  assert.equal(world.player.alive, false)
  assert.deepEqual(snapshot(), frozen)
  world.update(0.01, idle)
  assert.deepEqual(snapshot(), frozen)
  assert.equal(world.player.alive, false)
  assert.equal(world.state, 'gameover')
})

test('classic ships convert each six fragments to one hull point without banking excess repairs', () => {
  const world = quietWorld()
  world.player.invulnerable = 0
  world.takePlayerHit(2)
  world.spawnGeoms(0, 0, HULL_REPAIR_COST + 2)
  world.update(1 / 60, idle)
  assert.equal(world.hull, START_HULL - 1)
  assert.equal(world.repairFragments, 2)
  world.spawnGeoms(0, 0, HULL_REPAIR_COST * 2)
  world.update(1 / 60, idle)
  assert.equal(world.hull, START_HULL)
  assert.equal(world.repairFragments, 0)
  assert.equal(world.multiplier, 1 + HULL_REPAIR_COST * 3 + 2)
})

test('pause freezes support, death cancels deployables and restart clears cooldown', () => {
  for (const effect of supers) {
    const world = quietWorld()
    world.activateSuperWeapon(effect)
    const before = { timer: world.superTimer, cooldown: world.supportCooldown }
    world.state = 'paused'
    tick(world, 10)
    assert.deepEqual({ timer: world.superTimer, cooldown: world.supportCooldown }, before)
    world.state = 'playing'
    world.hull = 1
    world.player.invulnerable = 0
    world.takePlayerHit()
    assert.equal(world.activeSuper, null)
    assert.equal(world.supportCooldown, before.cooldown)
    assert.equal(world.missileTimer + world.overloadTimer + world.shieldCharges, 0)
    assert.equal(world.allies.length + world.mines.length + world.turrets.length + world.singularities.length, 0)
    world.reset()
    assert.equal(world.supportCooldown, 0)
  }
})

test('swarm fans scale with combat time, respect distance and stop at the warning', () => {
  const w = new GeometryWorld()
  w.reset(81)
  const run = w.expedition
  run.extend()
  w.spawnClock = 8
  const source = w.spawnEnemy('grunt', 0, 390, false)
  source.spawnTimer = 0
  for (const [cleared, seconds, count] of [[0, 20, 0], [1, 40, 1], [2, 68, 3], [3, 100, 5], [3, 105, 0]]) {
    w.swarmClock = 0
    w.swarmShots.length = 0
    run.waveElapsed = w.elapsed = seconds
    run.cleared = cleared
    w.update(0, idle)
    assert.equal(w.swarmShots.length, count, String(seconds))
    const salvos = w.consumeEvents().filter(e => e.kind === 'enemy_volley')
    assert.deepEqual(salvos.map(s => [s.x, s.y, s.amount]), count ? [[source.x, source.y, count]] : [])
  }
  w.swarmClock = 0
  run.waveElapsed = w.elapsed = 100
  source.y = 160
  w.update(0, idle)
  assert.equal(w.swarmShots.length, 0)
  source.y = 390
  w.update(0, idle)
  const center = w.swarmShots[2]
  assert.ok(Math.abs(center.vx) < 1e-6)
  w.player.x = 100
  w.update(0.01, idle)
  assert.ok(Math.abs(center.vx) < 1e-6, 'shots do not home')
  run.approach = 3.01
  w.update(0.02, idle)
  assert.equal(w.swarmShots.length, 0)
})

test('a sector-four repair waits for a clean escape and retains only one pending point', () => {
  const w = new GeometryWorld()
  w.reset(2)
  w.expedition.extend()
  w.expedition.cleared = 3
  w.player.invulnerable = 0
  w.takePlayerHit(2)
  collectGeoms(w, 24)
  assert.equal(w.repairFragments, 6)
  assert.equal(w.hull, START_HULL - 2)
  w.state = 'paused'
  tick(w, 2)
  assert.equal(w.repairDelay, 4.5)
  w.state = 'playing'
  tick(w, 1.5)
  w.takePlayerHit()
  assert.equal(w.repairDelay, 4.5)
  w.expedition.approach = 0.01
  w.update(0.02, idle)
  assert.ok(w.expedition.boss)
  assert.equal(w.repairDelay, 0)
  assert.equal(w.repairFragments, 0)
  assert.equal(w.hull, START_HULL - 2)
})

test('an upgraded stationary ship can be defeated by sector four without a boss in expedition', () => {
  for (const mode of ['expedition']) {
    const w = new GeometryWorld()
    w.resize(720, 844 * 720 / 390, 720 / 390)
    w.reset(1, mode)
    w.wave = 4
    w.elapsed = 120
    w.score = 2000000
    w.expedition.extend()
    Object.assign(w.expedition, { cleared: 3, waveElapsed: 90, bossElapsed: 23.4 })
    if (w.build) for (const choice of [0, 1, 0]) w.build.install(choice)
    const held = { ...idle, engaged: true }
    for (let frame = 0; frame < 27 * 60 && w.player.alive; frame++) {
      w.update(1 / 60, held)
      assert.ok(w.swarmShots.length <= 15)
      w.consumeEvents()
    }
    assert.equal(w.expedition.boss, null)
    assert.ok(w.kills > 0)
    assert.equal(w.hull, 0)
    w.reset()
    assert.equal(w.swarmShots.length, 0)
    assert.equal(w.repairDelay, 0)
  }
})
