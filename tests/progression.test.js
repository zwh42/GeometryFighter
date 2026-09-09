'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { sampleDifficulty } = require('../assets/scripts/progression.ts')
const { GeometryWorld, SPAWN_MIN_DISTANCE } = require('../assets/scripts/simulation.ts')

test('difficulty increases capacity and speed over ten minutes within fixed budgets', () => {
  const out = {}
  let lastCap = 0
  let lastSpeed = 0
  for (let second = 0; second <= 600; second += 1) {
    sampleDifficulty(second, out)
    assert.ok(out.cap >= lastCap && out.cap <= 100)
    assert.ok(out.speed >= lastSpeed && out.speed <= 1.95)
    assert.ok(out.batch >= 1 && out.batch <= 8)
    assert.ok(out.interval >= 0.24 * 0.72)
    lastCap = out.cap
    lastSpeed = out.speed
  }
  sampleDifficulty(0, out)
  assert.equal(out.cap, 18)
  assert.equal(out.batch, 1)
  sampleDifficulty(180, out)
  assert.equal(out.cap, 61)
  assert.ok(out.batch >= 6)
  assert.ok(out.speed > 1.68)
})

test('pressure cycles give short surges and breathers without oscillating enemy speed', () => {
  const out = {}
  for (const [time, phase] of [[44,'steady'],[45,'surge'],[51,'steady'],[75,'breather'],[81,'surge']]) {
    sampleDifficulty(time, out)
    assert.equal(out.phase, phase)
    assert.ok(Math.abs(out.speed - (1 + time * 0.0038)) < 1e-10)
  }
})

test('enemies already in flight gain the same time-based speed as new enemies', () => {
  const world = new GeometryWorld()
  world.reset()
  const old = world.spawnEnemy('grunt', 300, 400)
  const initial = old.speed
  world.elapsed = 180
  world.updateEnemies(0)
  const fresh = world.spawnEnemy('grunt', -300, 400)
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
  world.reset()
  world.spawnClock = 100000
  world.player.invulnerable = 100000
  return world
}
function tick(world, seconds) {
  const frames = Math.ceil(seconds * 30)
  for (let i = 0; i < frames; i += 1) world.update(seconds / frames,idle)
}

test('each eight-offer bag contains one missile and never repeats adjacent effects across bags', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const world = quietWorld()
    world.seed = seed
    let last = null
    for (let round = 0; round < 20; round += 1) {
      const counts = {}
      for (let pick = 0; pick < 8; pick += 1) {
        const supply = world.spawnSupply()
        assert.notEqual(supply.effect,last,`seed ${seed}, round ${round}, pick ${pick}`)
        counts[supply.effect] = (counts[supply.effect] || 0) + 1
        last = supply.effect
        supply.dead = true
        world.cleanup()
      }
      assert.deepEqual(counts,{...counts,shield:2,overload:2,allies:1,detonation:1,mothership:1,missiles:1})
    }
  }
})

test('all six supers enforce their duration and at least 24 seconds of normal fire afterwards', () => {
  const {SUPER_DURATIONS,SUPPORT_GAP} = require('../assets/scripts/simulation.ts')
  for (const [effect,duration] of Object.entries(SUPER_DURATIONS)) {
    const world = quietWorld()
    assert.equal(world.activateSuperWeapon(effect),true)
    world.supplyClock = 0
    tick(world,duration + 0.04)
    assert.equal(world.activeSuper,null)
    assert.equal(world.missileTimer,0)
    assert.equal(world.overloadTimer,0)
    assert.equal(world.allies.length,0)
    assert.equal(world.mothership,null)
    assert.equal(world.shieldCharges,0)
    assert.ok(world.supportCooldown > SUPPORT_GAP - 0.1)
    assert.equal(world.activateSuperWeapon('missiles'),false)
    tick(world,23)
    assert.equal(world.supplies.length,0)
    assert.equal(world.activateSuperWeapon('missiles'),false)
    tick(world,1.1)
    assert.equal(world.supplies.length,1)
    assert.equal(world.supplies[0].health,8)
  }
})

test('ten minutes of immediate supply collection still contain long normal-weapon gaps', () => {
  const world = quietWorld()
  const activations = []
  let lastEnded = null
  let previousActive = null
  for (let frame = 0; frame < 600 * 30; frame += 1) {
    world.update(1/30,idle)
    if (previousActive && !world.activeSuper) lastEnded = world.elapsed
    const supply = world.supplies.find(s => !s.dead && s.spawnTimer <= 0)
    if (supply) {
      if (lastEnded !== null) assert.ok(world.elapsed - lastEnded >= 24)
      world.collectSupply(supply)
      activations.push({at:world.elapsed,effect:world.activeSuper})
    }
    assert.ok(world.supplies.filter(s => !s.dead).length <= 1)
    previousActive = world.activeSuper
  }
  assert.ok(activations[0].at >= 36 && activations[0].at < 45)
  assert.ok(activations.length >= 10 && activations.length <= 17)
  assert.ok(activations.filter(a => a.effect === 'missiles').length <= 3)
})

test('shield blocks one head or tail collision, preserves score, then leaves the player vulnerable', () => {
  for (const body of [false,true]) {
    const world = quietWorld()
    world.player.invulnerable = 0
    world.activateSuperWeapon('shield')
    const enemy = world.spawnEnemy(body ? 'snake' : 'grunt',body ? 240 : 0,0)
    enemy.spawnTimer = 0
    if (body) enemy.segments = [{x:0,y:0,angle:0}]
    const lives = world.lives
    world.resolveCollisions()
    assert.equal(world.lives,lives)
    assert.equal(world.player.alive,true)
    assert.equal(world.shieldCharges,0)
    assert.equal(world.activeSuper,null)
    assert.equal(world.player.invulnerable,1)
    assert.equal(world.score,0)
    assert.equal(world.events.filter(e => e.kind === 'shield').length,1)
    world.resolveCollisions()
    assert.equal(world.lives,lives)
    world.player.invulnerable = 0
    world.resolveCollisions()
    assert.equal(world.lives,lives-1)
  }
})

test('shield expires before a collision at its boundary and never extends respawn immunity', () => {
  const world = quietWorld()
  world.activateSuperWeapon('shield')
  world.superTimer = 0.02
  world.player.invulnerable = 0
  const enemy = world.spawnEnemy('grunt',0,0)
  enemy.spawnTimer = 0
  world.update(0.03,idle)
  assert.equal(world.player.alive,false)
  assert.equal(world.lives,2)
  assert.equal(world.events.some(e => e.kind === 'shield'),false)
})

test('mothership clears a full mixed arena and late telegraphs within three seconds without recycling charge', () => {
  const {MAX_CARRIER_BEAMS, MAX_BULLETS} = require('../assets/scripts/simulation.ts')
  const world = quietWorld()
  world.player.y = -500
  const kinds = ['grunt','spinner','snake','blackhole']
  for (let i = 0; i < 100; i++) {
    const enemy = world.spawnEnemy(kinds[i % 4],(i % 10 - 4.5) * 60,150 + Math.floor(i / 10) * 25)
    enemy.spawnTimer = enemy.spawnGrace = 3.5
  }
  const initialValue = world.enemies.reduce((sum,e) => sum + e.value,0)
  world.activateSuperWeapon('mothership')
  const beams = world.mothership.beams
  tick(world,2.9)
  assert.equal(world.enemies.length,0)
  assert.equal(world.score,initialValue)
  assert.equal(world.geoms.length,0)
  assert.equal(world.supportCharge,0)
  assert.equal(beams.length,MAX_CARRIER_BEAMS)
  assert.equal(world.mothership.beams,beams)
  const late = world.spawnEnemy('blackhole',0,500)
  late.spawnTimer = 0.7
  world.superTimer = 0.02
  world.spawnClock = 0
  world.update(0.03,idle)
  assert.equal(late.dead,true)
  assert.equal(world.enemies.length,0)
  assert.equal(world.mothership,null)
  assert.ok(world.bullets.length <= MAX_BULLETS)
  assert.ok(world.spawnClock > 0)
  assert.equal(world.score,initialValue + late.value)
})

test('mothership remains centered and covers roughly half the viewport after resize', () => {
  const world = quietWorld()
  world.activateSuperWeapon('mothership')
  for (const [width,height] of [[720,1558],[720,1280],[1200,640]]) {
    world.resize(width,height)
    world.updateMothership(0)
    const ship = world.mothership
    assert.equal(ship.x,0)
    assert.equal(ship.width,width * 0.9)
    assert.equal(ship.height,height * 0.48)
    assert.ok(ship.y + 34 / 63 * ship.height < height / 2)
    assert.ok(ship.y - 29 / 63 * ship.height > -height / 2)
  }
})

function collectGeoms(world, count) {
  world.spawnGeoms(world.player.x,world.player.y,count)
  world.updateGeoms(0)
  world.cleanup()
}

test('only collected geoms charge a random support, retaining the existing score multiplier reward', () => {
  const {SUPPORT_CHARGE_REQUIRED} = require('../assets/scripts/simulation.ts')
  const world = quietWorld()
  const enemy = world.spawnEnemy('grunt',200,300)
  world.killEnemy(enemy)
  assert.equal(world.supportCharge,0)
  world.geoms.length = 0
  collectGeoms(world,SUPPORT_CHARGE_REQUIRED - 1)
  world.update(0,idle)
  assert.equal(world.activeSuper,null)
  assert.equal(world.supportCharge,SUPPORT_CHARGE_REQUIRED - 1)
  collectGeoms(world,1)
  world.update(0,idle)
  assert.ok(world.activeSuper)
  assert.equal(world.supportCharge,0)
  assert.equal(world.multiplier,9)
  assert.equal(world.score,100)
})

test('a full meter banks only one reward and waits for the shared support gap', () => {
  const {SUPPORT_CHARGE_REQUIRED} = require('../assets/scripts/simulation.ts')
  const world = quietWorld()
  world.activateSuperWeapon('shield')
  collectGeoms(world,90)
  assert.equal(world.supportCharge,SUPPORT_CHARGE_REQUIRED)
  tick(world,31.9)
  assert.equal(world.activeSuper,null)
  assert.equal(world.supportCharge,SUPPORT_CHARGE_REQUIRED)
  tick(world,0.2)
  assert.ok(world.activeSuper)
  assert.equal(world.supportCharge,0)
  assert.ok(world.supportCooldown >= 26)
})

test('charge pauses, survives a lost life, resets on restart, and cannot activate on a fatal collision', () => {
  const world = quietWorld()
  collectGeoms(world,48)
  world.state = 'paused'
  tick(world,1)
  assert.equal(world.activeSuper,null)
  assert.equal(world.supportCharge,48)
  world.state = 'playing'
  world.player.invulnerable = 0
  const enemy = world.spawnEnemy('grunt',0,0)
  enemy.spawnTimer = 0
  world.update(0,idle)
  assert.equal(world.player.alive,false)
  assert.equal(world.activeSuper,null)
  assert.equal(world.supportCharge,48)
  world.enemies.length = 0
  tick(world,1.2)
  assert.ok(world.activeSuper)
  assert.equal(world.supportCharge,0)
  collectGeoms(world,5)
  world.reset()
  assert.equal(world.supportCharge,0)
})

test('collection rewards use the weighted bag, keeping missiles rare and supers mutually exclusive', () => {
  const world = quietWorld()
  const counts = {}
  let previous = null
  for (let i = 0; i < 24; i++) {
    collectGeoms(world,48)
    world.update(0,idle)
    const effect = world.activeSuper
    assert.ok(effect)
    assert.notEqual(effect,previous)
    counts[effect] = (counts[effect] || 0) + 1
    previous = effect
    tick(world,33)
  }
  assert.deepEqual(counts,{...counts,shield:6,overload:6,allies:3,detonation:3,mothership:3,missiles:3})
})

test('pause freezes support, death cancels support without clearing its cooldown, restart clears it', () => {
  for (const effect of ['missiles','overload','allies','mothership','shield','detonation']) {
    const world = quietWorld()
    world.activateSuperWeapon(effect)
    const before = {timer:world.superTimer,cooldown:world.supportCooldown,supply:world.supplyClock}
    world.state = 'paused'
    tick(world,10)
    assert.deepEqual({timer:world.superTimer,cooldown:world.supportCooldown,supply:world.supplyClock},before)
    world.state = 'playing'
    world.player.invulnerable = 0
    world.loseLife()
    assert.equal(world.activeSuper,null)
    assert.equal(world.supportCooldown,before.cooldown)
    assert.equal(world.missileTimer + world.overloadTimer + world.shieldCharges,0)
    assert.equal(world.mothership,null)
    assert.equal(world.allies.length,0)
    world.reset()
    assert.equal(world.supportCooldown,0)
    assert.ok(world.supplyClock >= 36 && world.supplyClock <= 44)
  }
})
