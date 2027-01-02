'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, MAX_BULLETS, PLAYER_CRUISE_SPEED, START_HULL } = require('../assets/scripts/simulation.ts')
const { BossFight, BOSS_BULLET_HIT_SCALE, MAX_BOSS_BULLETS, crossesHazard } = require('../assets/scripts/boss-run.ts')
const { CombatDrive, crossesCore, polarityColor } = require('../assets/scripts/combat-drive.ts')
const { Gunnery, MAX_TURN, MISSILE_SPEED, steerMissile } = require('../assets/scripts/gunnery.ts')
const { movingCircleEntry } = require('../assets/scripts/simulation-math.ts')
const { HitMarks } = require('../assets/scripts/combat-signals.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')

const neutral = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, pause: false, start: false }
const right = { ...neutral, move: { x: 1, y: 0 }, engaged: true }
const trigger = { ...neutral, bomb: true }
const point = { x: 0, y: 0 }
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) <= eps, a + ' != ' + b)
function arena(scale = 1) {
  const w = new GeometryWorld()
  w.resize(720, 1440, scale)
  w.reset(754, 'expedition', true)
  w.openingTargetPending = false
  w.swarmClock = w.spawnClock = w.fireClock = 99
  w.player.invulnerable = 0
  w.consumeEvents()
  return w
}
function duel(w, kind = 'orbit') {
  const b = w.expedition.boss = new BossFight(kind, '#ffeead', 0)
  b.layout(w.width, w.height, w.unitsPerPixel)
  b.phase = 'open'
  b.timer = b.phaseDuration = 10
  return b
}
const enemyShot = (x, y, vx = 0, vy = 0, polarity) => ({
  x, y, vx, vy, radius: 6, angle: Math.atan2(vy, vx), life: 3, dead: false,
  shape: polarity === 'azure' ? 'orb' : polarity === 'amber' ? 'diamond' : 'dart',
  polarity, color: polarity ? polarityColor(polarity) : '#ff2222'
})
const shot = (x, y, extra = {}) => ({
  x, y, vx: 1000, vy: 0, radius: 3, life: 1, angle: 0, source: 'player', kind: 'bullet', target: null, ...extra
})
function grunt(w, x, y) {
  const e = w.spawnEnemy('grunt', x, y, false)
  e.spawnTimer = e.spawnGrace = e.speed = 0
  e.health = e.maxHealth = 20
  return e
}

test('a phase clear holds, lifts and magnets crystals for points only, once per live round', () => {
  for (const kind of ['gate', 'fission']) {
    const w = arena(), b = duel(w, kind)
    b.bullets.push(enemyShot(45, 110), enemyShot(35, 30), enemyShot(-50, 50), { ...enemyShot(30, 50), dead: true })
    b.damageCore(b.health * 0.51)
    assert.equal(b.bullets.length, 0)
    w.update(0, neutral)
    assert.equal(w.drive.coinCount, 3)
    const gem = w.drive.coins[0]
    const coords = [gem.x, gem.y]
    w.update(0.02, neutral)
    w.update(0.03, neutral)
    assert.deepEqual([gem.x, gem.y], coords)
    for (let i = 0; i < 4; i++) w.update(0.03, neutral)
    assert.ok(gem.y > coords[1])
    assert.equal(w.score, 0)
    for (let i = 0; i < 60; i++) w.update(1 / 60, right)
    assert.equal(w.score, 10 + 11 + 12)
    assert.deepEqual([w.drive.coinCount, w.drive.charge, w.geomTotal, w.build.salvage], [0, 0, 0, 0])
    assert.equal(w.drive.converted, 3)
    assert.ok(w.consumeEvents().some(e => e.kind === 'gem'))
  }
})

test('warning, elite, armor and boss defeat convert live rounds without duplicating the armor reward', () => {
  const w = arena()
  w.expedition.cleared = 1
  w.swarmShots.push(enemyShot(100, 80))
  const carrier = w.spawnEnemy('mutator', 10, 300, false)
  carrier.armored = true
  w.killEnemy(carrier)
  assert.equal(w.drive.converted, 1)
  w.swarmShots.push(enemyShot(-100, 90))
  w.expedition.approach = 3.01
  w.update(0.02, neutral)
  assert.equal(w.drive.converted, 2)
  const b = duel(w)
  for (let i = 0; i < 12; i++) b.bullets.push(enemyShot(30, 120 + i))
  for (const p of b.parts) w.applyBossPartHit(b, p, p.health, p.x, p.y, 0)
  w.update(0, neutral)
  assert.equal(w.drive.converted, 14)
  assert.equal(w.geoms.filter(g => g.noHeal).length, 8)
  b.bullets.push(enemyShot(210, 25))
  b.health = 0
  w.update(0, neutral)
  assert.equal(w.drive.converted, 15)
  assert.equal(w.drive.scale, 0.15)
  assert.equal(w.expedition.boss, null)
})

test('a stock sweeps outward for 350 ms without deleting beams or resetting a boss', () => {
  for (const fps of [30, 60, 120]) {
    const w = arena(), b = duel(w)
    b.phase = 'warning'
    b.hazards.push({ ax: 0, ay: 240, bx: 0, by: -280, radius: 15, shape: 'band' })
    const inner = enemyShot(42, 30), far = enemyShot(-345, 705)
    b.bullets.push(inner, far)
    w.drive.add(100)
    w.update(0, trigger)
    assert.equal(w.player.invulnerable, 1.2)
    assert.equal(w.drive.charge, 0)
    for (let i = 0; i < fps / 10; i++) w.update(1 / fps, trigger)
    assert.equal(inner.dead, true)
    assert.equal(far.dead, false)
    for (let i = 0; i < Math.ceil(fps * 0.25); i++) w.update(1 / fps, trigger)
    assert.equal(far.dead, true)
    assert.equal(w.drive.converted, 2)
    assert.equal(w.drive.pulses, 1)
    assert.equal(b.hazards.length, 1)
    assert.equal(b.health, b.maxHealth)
    for (let i = 0; i < fps; i++) w.update(1 / fps, neutral)
    assert.equal(w.score, 21)
    assert.equal(w.drive.sweeping, false)
    assert.equal(w.player.invulnerable, 0)
  }
})

test('stock from salvage is bounded after launch and a pulse cannot finance its own successor', () => {
  const w = arena()
  w.spawnGeoms(0, 0, 25)
  w.updateGeoms(0)
  assert.equal(w.drive.charge, 100)
  assert.equal(w.consumeEvents().filter(e => e.kind === 'pulse_ready').length, 1)
  w.update(0, trigger)
  w.spawnGeoms(0, 0, 40)
  w.updateGeoms(0)
  assert.equal(w.drive.charge, 0)
  w.drive.tick(0.35, false)
  w.drive.tick(0.02, false)
  w.spawnGeoms(0, 0, 25)
  w.updateGeoms(0)
  assert.equal(w.drive.charge, 1)
  w.reset(20)
  assert.equal(w.drive.pulses + w.drive.charge + w.drive.converted, 0)
})

test('120 ms rescue freezes scores and timers, survives pause, saves once or issues exactly one death', () => {
  for (const save of [true, false]) {
    const w = arena()
    w.hull = 1
    w.drive.add(100)
    w.takePlayerHit(2)
    w.takePlayerHit()
    assert.equal(w.drive.grace, 0.12)
    assert.equal(w.player.alive, true)
    assert.equal(w.hull, 1)
    w.update(0.016, { ...neutral, pause: true })
    w.update(1, neutral)
    assert.equal(w.drive.grace, 0.12)
    w.update(0, { ...neutral, pause: true })
    w.update(0.03, neutral, null, 0.119)
    assert.equal(w.elapsed, 0)
    near(w.drive.grace, 0.001)
    w.update(0, save ? trigger : neutral, null, 0.001)
    assert.equal(w.player.alive, save)
    assert.equal(w.drive.saved, Number(save))
    assert.equal(w.drive.charge, 0)
    assert.equal(w.hull, Number(save))
    assert.equal(w.player.invulnerable, save ? 1.5 : 0)
    const events = w.consumeEvents()
    assert.equal(events.filter(e => e.kind === 'critical').length, 1)
    assert.equal(events.filter(e => e.kind === 'death').length, Number(!save))
    if (!save) {
      w.update(0, trigger, null, 1.15)
      assert.equal(w.state, 'gameover')
      assert.ok(w.revive())
      assert.equal(w.drive.saved + w.drive.pulses + w.drive.grace, 0)
    }
  }
  const w = arena()
  w.hull = 1
  w.drive.add(99)
  w.takePlayerHit()
  assert.ok(w.inDeathPause)
})

test('shields and armor resolve before the last chance, with no cost to a full stock', () => {
  const w = arena()
  w.build.install(1)
  w.hull = 1
  w.drive.add(100)
  w.activateWeapon('shield')
  for (let i = 0; i < 3; i++) {
    w.player.invulnerable = 0
    w.takeProjectileHit(1)
    assert.ok(!w.drive.critical && w.drive.ready && w.player.alive)
  }
  assert.deepEqual([w.pickupShieldHits, w.build.plates], [0, 0])
  w.player.invulnerable = 0
  w.takeProjectileHit(1)
  assert.ok(w.drive.critical)
})

test('650 ms beam track, 150 ms final lock and 60 ms beam growth share the lethal geometry', () => {
  for (const kind of ['twin', 'rail']) {
    const w = arena(), b = duel(w, kind)
    b.timer = 0
    w.update(0, neutral)
    const h = b.hazards[0]
    const first = h.bx
    b.timer = 0.81
    w.player.x = 117
    w.update(0.02, neutral)
    assert.notEqual(h.bx, first)
    for (let i = 0; i < 32; i++) w.update(0.02, right)
    assert.ok(b.latched)
    assert.equal(w.consumeEvents().filter(e => e.kind === 'boss_latch').length, 1)
    const endpoints = [h.ax, h.ay, h.bx, h.by]
    for (let i = 0; i < 7; i++) w.update(0.02, right)
    assert.deepEqual([h.ax, h.ay, h.bx, h.by], endpoints)
    w.update(0.011, right)
    assert.equal(b.phase, 'strike')
    assert.ok(b.beamRadius(h) < 0.1 * h.radius)
    b.hazards = [h]
    b.bullets.length = 0
    const nx = h.ay - h.by, ny = h.bx - h.ax, fraction = h.radius * 0.78 / Math.hypot(nx, ny)
    const edge = { x: (h.ax + h.bx) / 2 + nx * fraction, y: (h.ay + h.by) / 2 + ny * fraction }
    assert.equal(b.hitDamage(edge, 1), 0)
    w.update(0.03, neutral)
    near(b.beamRadius(h), h.radius / 2)
    w.update(0.03, neutral)
    near(b.beamRadius(h), h.radius)
    assert.equal(b.hitDamage(edge, 1), 2)
  }
})

test('a moving ship can cross a thin or turning beam between two safe endpoints, including the last live step', () => {
  const h = { ax: 0, ay: 0, bx: 0, by: 600, radius: 2, shape: 'band' }
  assert.equal(crossesHazard(h, { x: 80, y: 200 }, -80, 200, 6), true)
  assert.equal(crossesHazard(h, { x: 80, y: 590 }, -80, 650, 6), false)
  assert.equal(crossesHazard(h, { x: 80, y: 603 }, -80, 603, 6), true)
  assert.equal(crossesHazard({ ...h, previousBX: -24, previousBY: 599.52 }, { x: -10, y: 510 }, -10, 510, 6), true)
  const w = arena(), b = duel(w, 'gate')
  b.hazards = [h]
  b.phase = 'strike'
  b.timer = 0.01
  b.update(0.03, w.player, w.width, w.height)
  assert.equal(b.phase, 'open')
  assert.equal(b.hitDamage({ x: 70, y: 200 }, 4, -10, 200), 2)
  assert.equal(b.hitDamage({ x: 10, y: 200 }, 4, -70, 200), 0)
  b.update(1 / 60, w.player, w.width, w.height)
  assert.equal(b.hitDamage({ x: 70, y: 200 }, 4, -10, 200), 0)
})

test('vortex emits six evenly spaced arms every 80 ms, then a distinct counter volley within budget', () => {
  const w = arena(2.25), b = duel(w, 'vortex')
  b.phase = 'warning'
  b.timer = 0
  b.turn = 1
  b.update(0, w.player, w.width, w.height)
  assert.equal(b.bullets.length, 6)
  const [first, second] = b.bullets
  near(second.angle - first.angle, Math.PI / 3)
  assert.ok(Math.hypot(second.x - first.x, second.y - first.y) - first.radius * 2 >= w.coreRadius * 5 - 1e-6)
  b.update(0.079, w.player, w.width, w.height)
  assert.equal(b.bullets.length, 6)
  b.update(0.001, w.player, w.width, w.height)
  near(b.bullets[6].angle - first.angle, Math.PI * 14 / 180)
  for (let i = 0; i < 15; i++) b.update(0.016, w.player, w.width, w.height)
  assert.equal(b.bullets.length, 30)
  assert.ok(b.bullets.length <= MAX_BOSS_BULLETS)
  assert.ok(b.bullets.slice(0, 24).every(shot => shot.polarity === 'amber' && shot.shape === 'diamond'))
  assert.ok(b.bullets.slice(-6).every(shot => !shot.polarity && shot.shape === 'dart'))
  b.interrupt()
  b.update(0.5, w.player, w.width, w.height)
  assert.equal(b.bullets.length, 0)
})

test('the 4 CSS-pixel core, one-pass graze, 80 ms cooldown and hit precedence work with or without a boss', () => {
  for (const scale of [1, 720 / 390, 2.25]) for (const boss of [true, false]) {
    const w = arena(scale)
    w.expedition.cleared = 1
    if (boss) duel(w)
    const add = gap => {
      const radius = w.coreRadius + 6 * BOSS_BULLET_HIT_SCALE
      const b = enemyShot(radius + gap * scale, 20, 0, -1800)
      w.incomingShots.push(b)
      return b
    }
    near(w.coreRadius, 4 * scale)
    assert.ok(w.player.radius > w.coreRadius * 2)
    const skim = add(17.9)
    add(3)
    w.update(0.02, neutral)
    assert.equal(w.drive.charge, 4)
    assert.equal(skim.grazed, true)
    add(5)
    w.update(0.02, neutral)
    assert.equal(w.drive.grazes, 1)
    for (let i = 0; i < 2; i++) w.update(0.02, neutral)
    add(18.1)
    skim.y = 20
    w.update(0.02, neutral)
    assert.equal(w.drive.grazes, 1)
    add(0.2)
    w.update(0.02, neutral)
    assert.equal(w.drive.charge, 8)
    for (let i = 0; i < 5; i++) w.update(0.02, neutral)
    add(8)
    add(-0.1)
    w.update(0.02, neutral)
    assert.equal(w.hull, START_HULL - 1)
    assert.equal(w.drive.grazes, 2)
  }
})

test('a last-pixel lateral dodge slows the field for 450 ms and eases out over 150 ms', () => {
  const w = arena(), b = duel(w)
  w.player.vx = PLAYER_CRUISE_SPEED
  b.bullets.push(enemyShot(w.coreRadius + 6 * BOSS_BULLET_HIT_SCALE + 5, 20, 0, -1800))
  w.update(0.02, right)
  assert.equal(w.drive.scale, 0.25)
  const timer = b.timer, px = w.player.x
  w.update(0.02, right)
  near(b.timer, timer - 0.005)
  near(w.player.x, px + PLAYER_CRUISE_SPEED * 0.02)
  w.drive.tick(0.43, false)
  near(w.drive.scale, 0.25)
  assert.equal(w.drive.clutch(false), false)
  w.drive.tick(0.075, false)
  near(w.drive.scale, 0.625)
  w.drive.tick(0.075, false)
  near(w.drive.scale, 1)
  w.drive.clutch(true)
  near(w.drive.scale, 0.15)
})

test('precision steering and a 50 ms stable switch absorb only matching marked rounds for five percent', () => {
  for (const fps of [30, 60, 120]) {
    const w = arena(), b = duel(w)
    w.update(0, neutral)
    const focus = { ...right, focus: true }
    for (let i = 0; i < Math.ceil(0.05 * fps) - 1; i++) w.update(1 / fps, focus)
    assert.equal(w.drive.polarity, 'amber')
    w.update(1 / fps, focus)
    assert.equal(w.drive.polarity, 'azure')
    for (let i = 0; i < fps; i++) w.update(1 / fps, focus)
    near(w.player.vx, PLAYER_CRUISE_SPEED * 0.45, 1e-5)
    b.bullets.push(enemyShot(w.player.x - 28, 0, 3456, 0, 'azure'))
    w.update(0.02, focus)
    assert.deepEqual([w.drive.absorbed, w.drive.charge, w.hull], [1, 5, START_HULL])
    b.bullets.push(enemyShot(w.player.x, 0, 0, 0, 'amber'))
    w.update(0.02, focus)
    assert.equal(w.hull, START_HULL - 1)
    w.player.invulnerable = 0
    b.bullets.push(enemyShot(w.player.x, 0))
    w.update(0.02, focus)
    assert.equal(w.hull, START_HULL - 2)
  }
})

test('direct fire commits at launch, a different blue forecast follows 600 ms later, and silence starts at warning', () => {
  const w = arena()
  w.expedition.cleared = 1
  w.swarmClock = 0
  w.player.vx = 180
  const source = grunt(w, 0, 290)
  w.updateSwarmShots(0, w.expedition, 0, 0)
  const direct = w.swarmShots[0]
  near(direct.vx, 0)
  assert.equal(direct.shape, 'dart')
  assert.equal(direct.polarity, undefined)
  w.player.x = 20
  for (let i = 0; i < 35; i++) w.updateSwarmShots(1 / 60, w.expedition, 20, 0)
  assert.equal(w.swarmShots.length, 1)
  w.updateSwarmShots(1 / 60, w.expedition, 20, 0)
  const lead = w.swarmShots[1]
  assert.equal(lead.shape, 'orb')
  assert.equal(lead.polarity, 'azure')
  near(lead.angle, Math.atan2(-290, 20 + 180 * 0.7 * Math.hypot(290, 20) / 300))
  source.dead = true
  w.player.x = -60
  near(direct.vx, 0)
  w.expedition.approach = 3.01
  w.update(0.02, neutral)
  assert.equal(w.swarmShots.length, 0)
})

test('swept hits use both moving endpoints, stop at expiry and never backdate newborn bullets', () => {
  const p = { x: 50, y: 0 }
  const incoming = { ...enemyShot(0, 0), previousX: 0, previousY: 0 }
  assert.equal(crossesCore(incoming, p, -50, 0, 8), true)
  assert.equal(crossesCore({ ...incoming, until: 0.2 }, p, -50, 0, 8), false)
  assert.equal(crossesCore(enemyShot(0, 0), p, -50, 0, 8), false)
  const target = { x: 0, y: 80, previousX: 0, previousY: -80 }
  near(movingCircleEntry(-50, 0, 100, 0, target, 2, 0, 1), 0.5 - 2 / Math.hypot(100, 160))
  assert.equal(movingCircleEntry(-50, 0, 100, 0, target, 2, 0.7, 1), Infinity)
  const w = arena()
  const e = grunt(w, 0, 180)
  e.previousX = 0
  e.previousY = -180
  w.bullets = [shot(-100, 0, { vx: 6000 })]
  w.updateBullets(1 / 30)
  w.resolveCollisions()
  assert.equal(e.health, 19)
})

test('upgrades deploy two then four following ports with a 90 ms lag and fire at the actual muzzle', () => {
  for (const rate of [30, 60, 120]) {
    const g = new Gunnery()
    for (let i = 0; i <= rate; i++) g.follow(1 / rate, { x: i * 120 / rate, y: 0 }, Math.PI / 2, 4, 1, false, 720, 1440)
    near((g.pods[0].x + g.pods[1].x) / 2, 120 * 0.91)
    near(g.pods[2].x - g.pods[3].x, 70)
    g.follow(0, { x: 120, y: 0 }, Math.PI / 2, 4, 1, true, 720, 1440)
    near(g.pods[2].x - g.pods[3].x, 30)
    g.reset()
    assert.equal(g.podCount, 0)
    assert.ok(g.pods.every(p => !p.flash))
  }
  const w = arena()
  for (let i = 0; i < 4; i++) {
    if (i) w.build.install(0)
    w.bullets.length = 0
    w.updatePlayer(0.01, neutral)
    assert.equal(w.guns.podCount, [0, 2, 2, 4][i])
    w.fire(Math.PI / 2)
    assert.equal(w.bullets.length, i + 2)
    for (const pod of w.guns.pods.slice(0, w.guns.podCount)) {
      assert.ok(pod.flash > 0)
      assert.ok(w.bullets.some(b => b.angle === pod.angle &&
        Math.abs(Math.hypot(b.x - pod.x, b.y - pod.y) - 5) < 1e-6))
    }
  }
})

test('twin shots expand symmetrically, reset on cooling or retargeting, and narrow to a four-degree cone', () => {
  const g = new Gunnery()
  for (let volley = 0; volley <= 10; volley++) {
    g.begin(point)
    near(g.bloom, Math.min(5, 0.2 + 0.8 * volley))
    near(g.offset(0.032, 0.032, false, false), g.bloom * Math.PI / 180)
    near(g.offset(-0.032, 0.032, false, false), -g.bloom * Math.PI / 180)
    near(g.offset(0.032, 0.032, true, false), Math.min(2, g.bloom) * Math.PI / 180)
  }
  g.begin({ x: 50, y: 42 })
  near(g.bloom, 0.2)
  g.begin(point)
  g.begin(point)
  g.follow(0.299, point, 0, 1, 1, false, 720, 1440)
  near(g.bloom, 1)
  g.follow(0.001, point, 0, 1, 1, false, 720, 1440)
  near(g.bloom, 0.2)
  const w = arena()
  w.build.install(0)
  w.drive.focus = true
  w.fire(1)
  near(w.bullets[2].angle - w.bullets[0].angle, Math.PI / 45)
  near(w.bullets[1].angle, 1)
  w.bullets.length = MAX_BULLETS
  w.fire(1)
  assert.equal(w.bullets.length, MAX_BULLETS)
})

test('impact before a terminal wall fans out five single-generation shards, timeout bursts radially', () => {
  const w = arena()
  const e = grunt(w, 330, 0)
  w.bullets = [shot(250, 0, { kind: 'cluster', vx: 4000, damage: 2 })]
  w.updateBullets(1 / 30)
  w.resolveCollisions()
  const shards = w.bullets.filter(b => b.kind === 'shard')
  assert.equal(shards.length, 5)
  near(shards[4].angle - shards[0].angle, 35 * Math.PI / 180)
  assert.ok(shards.every(b => b.damage === 1.2 && b.pierced === e && b.secondary))
  w.updateBullets(0.02)
  w.resolveCollisions()
  assert.equal(e.health, 18)
  assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'split' || e.kind === 'wall').map(e => e.kind), ['split'])
  w.bullets = [shot(-100, 0, { kind: 'cluster', life: 0.005 })]
  w.updateBullets(1 / 30)
  w.resolveCollisions()
  assert.equal(w.bullets.length, 6)
  near(w.bullets[0].x, -95)
  near(w.bullets[2].angle - w.bullets[1].angle, Math.PI * 2 / 5)
})

test('guided rounds clear the rack, steer within 420 degrees per second, accelerate and keep eight smoke samples', () => {
  for (const rate of [30, 60, 120]) {
    const b = shot(0, 0, { kind: 'missile', vx: MISSILE_SPEED })
    const target = { x: 0, y: 3000 }
    for (let i = 0; i < rate; i++) {
      const old = b.angle
      steerMissile(b, target, 1 / rate)
      assert.ok(Math.abs(b.angle - old) <= MAX_TURN / rate + 1e-9)
      if ((i + 1) / rate < 0.12) {
        assert.equal(b.angle, 0)
        near(b.vx, MISSILE_SPEED)
      }
      if (i / rate > 0.12) assert.ok(b.angle > 0)
      b.x += b.vx / rate
      b.y += b.vy / rate
    }
    near(Math.hypot(b.vx, b.vy), MISSILE_SPEED * 1.8)
    assert.equal(b.exhaust.length, 16)
    assert.ok(b.exhaust[1] > b.exhaust[15])
    near(b.exhaust[0], b.x)
    near(b.exhaust[1], b.y)
  }
})

test('shallow banks use the exact remaining flight and cannot strike a third wall or skip a post-bank target', () => {
  const w = arena()
  const bank = shot(350, 0, { vx: 200, vy: 1000 })
  const steep = shot(350, 0, { vx: 1000, vy: 200 })
  const spent = shot(350, 0, { vx: 200, vy: 1000, bounces: 0 })
  w.bullets = [bank, steep, spent]
  w.updateBullets(0.03)
  w.resolveCollisions()
  assert.equal(bank.bounces, 1)
  near(bank.x, 348)
  near(bank.y, 30)
  near(bank.vx, -200)
  assert.equal(steep.life, 0)
  assert.equal(spent.life, 0)
  near(spent.x, 352)
  const target = grunt(w, 308, 130)
  w.bullets = [shot(344, 0, { vx: 2000, vy: 5000 })]
  w.updateBullets(1 / 30)
  w.resolveCollisions()
  assert.equal(target.health, 19)
  assert.equal(w.bullets[0].life, 0)
})

test('piercing hits the next target on this frame for 65 percent without carrying a critical multiplier', () => {
  const w = arena()
  const a = grunt(w, 80, 0), b = grunt(w, 160, 0), c = grunt(w, 230, 0)
  w.bullets = [shot(0, 0, { originX: 0, originY: 0, pierces: true, vx: 8000 })]
  w.player.x = -220
  w.updateBullets(1 / 30)
  w.resolveCollisions()
  near(a.health, 20 - 2.2)
  near(b.health, 20 - 0.65)
  near(c.health, 20)
  const events = w.consumeEvents()
  assert.equal(events.filter(e => e.kind === 'pierce').length, 1)
  assert.deepEqual(events.filter(e => e.kind === 'hit').map(e => e.critical), [true, false])
})

test('opposite fire doubles marked boss hits and uses only the stronger bonus at point blank', () => {
  const w = arena(), b = duel(w, 'prism')
  b.parts.length = 0
  b.phase = 'warning'
  const opposite = b.polarity === 'amber' ? 'azure' : 'amber'
  const hit = (distance, polarity) => {
    const hp = b.health
    w.bullets = [shot(b.x, b.y, { polarity, originX: b.x + distance, originY: b.y })]
    w.resolveCollisions()
    return hp - b.health
  }
  near(hit(97, b.polarity), 0.25)
  near(hit(97, opposite), 0.5)
  near(hit(96, opposite), 0.25 * 2.2)
  b.phase = 'open'
  near(hit(140, opposite), 1)
})

test('impact ticks coalesce pellets, cap at eight marks and disappear at 120 ms in both draw paths', () => {
  for (const instanced of [true, false]) {
    const r = new VectorRenderer(1024, instanced)
    const marks = new HitMarks()
    function draw() {
      r.begin()
      marks.render(r, 2)
      return r.stats.segments
    }
    marks.strike(1, 3, false)
    marks.strike(5, 4, true)
    assert.equal(draw(), 8)
    assert.equal(marks.marks[0].critical, true)
    for (let i = 1; i < 30; i++) marks.strike(i * 30, 0, false)
    assert.equal(draw(), 64)
    marks.tick(0.119)
    assert.equal(draw(), 64)
    marks.tick(0.001)
    assert.equal(draw(), 0)
    marks.strike(1, 2, true)
    marks.clear()
    assert.equal(draw(), 0)
  }
})

test('the moving pulse front catches crossings, excludes faster departures and clips two different lifetimes', () => {
  const drive = new CombatDrive()
  drive.launch(point, 720, 1440)
  drive.tick(1 / 30, false)
  const r = drive.pulseRadius
  assert.equal(drive.sweep({ ...enemyShot(2 * r, 0), previousX: r / 3, previousY: 0 }, point), false)
  assert.equal(drive.sweep({ ...enemyShot(-2 * r, 0), previousX: r / 3, previousY: 0 }, point), true)
  assert.equal(drive.sweep({ ...enemyShot(r * 0.7, 0), previousX: r * 0.7, previousY: 0, until: 0.25 }, point), false)
  drive.tick(0.33, false)
  assert.equal(drive.sweep(enemyShot(30, 30), point), false)
  assert.equal(drive.sweep({ ...enemyShot(30, 30), previousX: 30, previousY: 30 }, point), true)
  assert.equal(drive.converted, 2)
})

test('all enemy atlas plates have bright centers and distinct shapes, friendly shots recede under fire', () => {
  const { AircraftLayer, FLEET_WIDTH, FLEET_STRIDE, fleetPixels } = require('../assets/scripts/aircraft.ts')
  const { SPRITES, RECTS } = require('../assets/scripts/aircraft-data.ts')
  const pixels = fleetPixels()
  const ammo = ['amber', 'azure', 'dart', 'orb', 'diamond', 'hex']
  const silhouettes = new Set()
  for (const name of ammo) {
    const plate = SPRITES[name]
    assert.ok(plate, name)
    const index = plate.id * 4
    const [x, y, width, height] = RECTS.slice(index, index + 4)
    const offset = (i, j) => 4 * ((y + j) * FLEET_WIDTH + x + i)
    const center = offset(...plate.pivot)
    assert.ok(pixels.slice(center, center + 4).every(v => v > 230), name)
    let mask = ''
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) mask += Number(!!pixels[offset(i, j) + 3])
    silhouettes.add(mask)
  }
  assert.equal(silhouettes.size, ammo.length)
  const layer = new AircraftLayer()
  layer.begin(0, 0, null, false)
  layer.tracer(shot(0, 0), false, false)
  layer.tracer(shot(0, 0), true, true)
  near(layer.data[5], 1)
  near(layer.data[6 * FLEET_STRIDE + 5], 0.45)
  const drive = new CombatDrive()
  drive.tick(0.2, false, 32)
  assert.ok(drive.threat > 0.95 && drive.threat <= 1)
  drive.tick(1, false)
  assert.ok(drive.threat < 0.01)
})

test('the crystal popup preserves all points across chime cooldowns and drains on a quiet frame', () => {
  for (const hz of [30, 60, 120]) {
    const w = arena()
    for (let i = 0; i < 32; i++) w.drive.convert(enemyShot(i * 8, 0), w.player, i)
    let total = 0, sounds = 0
    for (let f = 0; f < hz; f++) {
      w.update(1 / hz, neutral)
      for (const e of w.consumeEvents()) if (e.kind === 'gem') {
        total += e.amount
        sounds++
      }
    }
    assert.equal(total, 32 * (10 + 41) / 2)
    assert.equal(w.score, total)
    assert.ok(sounds > 1 && sounds <= 6)
  }
})

test('the last fractional shot can graze, with no reward for motion after expiry', () => {
  for (const boss of [true, false]) {
    const w = arena()
    w.expedition.cleared = 1
    if (boss) duel(w)
    w.incomingShots.push({ ...enemyShot(12, 6, 0, -1200), life: 0.01 })
    w.update(0.03, neutral)
    assert.equal(w.drive.grazes, 1)
    for (let i = 0; i < 5; i++) w.update(0.03, neutral)
    assert.equal(w.incomingShots.length, 0)
    w.player.vx = PLAYER_CRUISE_SPEED
    w.incomingShots.push({ ...enemyShot(7, 14), life: 0.001 })
    w.update(0.03, right)
    assert.equal(w.drive.grazes, 1)
  }
})

test('guided pickup and following salvos honor the visible lock until its destruction, then reacquire', () => {
  const w = arena()
  const nearThreat = grunt(w, -165, 120)
  const selected = grunt(w, 175, 156)
  w.aimTarget = selected
  w.activateWeapon('homing')
  w.fire(0.5)
  assert.equal(w.bullets.length, 12)
  assert.ok(w.bullets.every(b => b.target === selected))
  selected.dead = true
  w.updateBullets(0.02)
  assert.ok(w.bullets.every(b => b.target === nearThreat))
})
