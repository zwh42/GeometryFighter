'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { sampleDifficulty } = require('../assets/scripts/progression.ts')
const { GeometryWorld, MAX_LIVE_ENEMIES, SPAWN_MIN_DISTANCE, SUPER_DURATIONS, SUPPORT_CHARGE_REQUIRED, SUPPORT_GAP } = require('../assets/scripts/simulation.ts')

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
  world.reset('survival')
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

test('repeated supply collection leaves normal-weapon gaps over ten minutes', () => {
  const world = quietWorld()
  const activations = []
  for (let frame = 0; frame < 30 * 600; frame += 1) {
    world.update(1 / 30, idle)
    const supply = world.supplies[0]
    if (!supply || supply.spawnTimer > 0) continue
    world.collectSupply(supply)
    activations.push({ at: world.elapsed, duration: world.superTimer })
  }
  assert.ok(activations.length > supers.length)
  assert.ok(activations[0].at >= 30 && activations[0].at < 39)
  for (let index = 1; index < activations.length; index += 1) {
    const previous = activations[index - 1]
    assert.ok(activations[index].at - previous.at >= previous.duration + SUPPORT_GAP)
  }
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
  assert.equal(world.player.alive, false)
})

test('shield expires before an exact-boundary collision', () => {
  const world = quietWorld()
  world.player.invulnerable = 0
  world.activateSuperWeapon('shield')
  world.superTimer = 1 / 60
  const enemy = world.spawnEnemy('grunt', 0, 0)
  enemy.spawnTimer = 0
  world.update(1 / 60, idle)
  assert.equal(world.shieldCharges, 0)
  assert.equal(world.player.alive, false)
})

test('collected geoms fill charge once and bank it until the active super and cooldown end', () => {
  const world = quietWorld()
  world.killEnemy(world.spawnEnemy('grunt', 200, 300))
  assert.equal(world.supportCharge, 0)
  collectGeoms(world, SUPPORT_CHARGE_REQUIRED - 1)
  world.update(0, idle)
  assert.equal(world.activeSuper, null)
  assert.equal(world.supportCharge, SUPPORT_CHARGE_REQUIRED - 1)
  assert.equal(world.multiplier, SUPPORT_CHARGE_REQUIRED)
  assert.equal(world.score, 50)

  world.activateSuperWeapon('shield')
  collectGeoms(world, 10)
  assert.equal(world.supportCharge, SUPPORT_CHARGE_REQUIRED)
  tick(world, SUPER_DURATIONS.shield + SUPPORT_GAP - 0.1)
  assert.equal(world.activeSuper, null)
  assert.equal(world.supportCharge, SUPPORT_CHARGE_REQUIRED)
  tick(world, 0.2)
  assert.ok(world.activeSuper)
  assert.equal(world.supportCharge, 0)
})

test('charge pauses, survives a collision and waits for respawn before activation', () => {
  const world = quietWorld()
  collectGeoms(world, SUPPORT_CHARGE_REQUIRED)
  world.state = 'paused'
  tick(world, 1)
  assert.equal(world.activeSuper, null)
  assert.equal(world.supportCharge, SUPPORT_CHARGE_REQUIRED)
  world.state = 'playing'
  world.player.invulnerable = 0
  const enemy = world.spawnEnemy('grunt', 0, 0)
  enemy.spawnTimer = 0
  world.update(0, idle)
  assert.equal(world.player.alive, false)
  assert.equal(world.activeSuper, null)
  assert.equal(world.supportCharge, SUPPORT_CHARGE_REQUIRED)
  world.enemies.length = 0
  tick(world, 1.2)
  assert.ok(world.activeSuper)
  assert.equal(world.supportCharge, 0)
  collectGeoms(world, 5)
  world.reset()
  assert.equal(world.supportCharge, 0)
})

test('pause freezes support, death cancels deployables and restart clears cooldown', () => {
  for (const effect of supers) {
    const world = quietWorld()
    world.activateSuperWeapon(effect)
    const before = { timer: world.superTimer, cooldown: world.supportCooldown, supply: world.supplyClock }
    world.state = 'paused'
    tick(world, 10)
    assert.deepEqual({ timer: world.superTimer, cooldown: world.supportCooldown, supply: world.supplyClock }, before)
    world.state = 'playing'
    world.player.invulnerable = 0
    world.loseLife()
    assert.equal(world.activeSuper, null)
    assert.equal(world.supportCooldown, before.cooldown)
    assert.equal(world.missileTimer + world.overloadTimer + world.shieldCharges, 0)
    assert.equal(world.allies.length + world.mines.length + world.turrets.length + world.singularities.length, 0)
    world.reset()
    assert.equal(world.supportCooldown, 0)
    assert.ok(world.supplyClock >= 30 && world.supplyClock < 38)
  }
})
