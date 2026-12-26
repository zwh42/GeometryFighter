'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, MAX_BULLETS } = require('../assets/scripts/simulation.ts')
const { BOSS_NAMES, BossFight } = require('../assets/scripts/boss-run.ts')
const { CORES, CORE_FROM_BOSS, RECALL_TIME } = require('../assets/scripts/flight-core.ts')
const { ECHO_DELAY } = require('../assets/scripts/airframe.ts')

function ship(frame = 'lance', wing, upgrade) {
  const w = new GeometryWorld()
  w.resize(720, 1400, 1.8)
  w.reset(1, 'expedition', frame !== 'relay')
  const b = w.build
  b.install(b.starters.indexOf(frame))
  if (wing) b.install(b.offeredMod(2) === wing ? 2 : 3)
  if (upgrade) b.install(b.offeredMod(2) === upgrade ? 2 : 3)
  assert.equal(b.frame, frame)
  w.player.x = w.player.y = w.player.angle = 0
  w.enemies.length = 0
  w.aimTarget = { x: 280, y: 0 }
  return w
}

function grunt(w, x, y, health = 10) {
  const e = w.spawnEnemy('grunt', x, y)
  e.spawnTimer = 0
  e.health = health
  return e
}

function impact(w, e, extra = {}) {
  w.bullets.push({ x: e.x, y: e.y, vx: 100, vy: 0, radius: 1, angle: 0, kind: 'bullet', source: 'player', life: 1, ...extra })
  w.resolveCollisions()
}

test('all bosses offer a core, the second exchange is optional, drafts take one reward and a reset clears it', () => {
  assert.deepEqual(Object.keys(CORE_FROM_BOSS).sort(), Object.keys(BOSS_NAMES).sort())
  assert.deepEqual([...new Set(Object.values(CORE_FROM_BOSS))].sort(), Object.keys(CORES).sort())
  const w = ship()
  const run = w.expedition
  for (const kind of ['swarm', 'prism', 'vortex', 'vortex', 'clock']) {
    run.stages[run.cleared].kind = kind
    run.boss = new BossFight(kind, '#ffffff', run.cleared)
    run.boss.health = 0
    w.updateExpedition(run, 1/60)
    w.updateExpedition(run, 3)
    if (run.cleared <= 2) {
      assert.ok(run.drafting && w.chooseUpgrade(0))
      assert.equal(w.build.core, 'hive')
      if (run.cleared === 2) {
        assert.equal(w.flightTarget.core, CORE_FROM_BOSS[kind])
        w.player.x = w.flightTarget.x
        w.player.y = w.flightTarget.y
        for (let frame = 0; frame < 48; frame++) w.updateExpedition(run, 1 / 60)
        assert.equal(w.build.core, 'prism')
        assert.equal(w.flightTarget, null)
      }
      assert.equal(run.choosing, false)
    } else {
      const swap = run.cleared === 3
      const prior = { ...run.upgrades }
      assert.equal(run.drafting, true)
      assert.equal(w.offeredCore, run.cleared === 4 ? null : CORE_FROM_BOSS[kind])
      if (!w.offeredCore) assert.equal(w.chooseUpgrade(2), false)
      assert.ok(w.chooseUpgrade(swap ? 2 : 0))
      assert.equal(w.chooseUpgrade(0), false)
      assert.equal(w.build.core, 'gravity')
      if (swap) assert.deepEqual(run.upgrades, prior)
      else assert.notDeepEqual(run.upgrades, prior)
    }
    assert.equal(w.wave, run.cleared + 1)
    assert.equal(w.build.refits, 1)
  }
  w.reset(4, 'expedition')
  assert.equal(w.build.core, null)
})

test('shear split returns to the original crossing twice and hunter acquires a fresh target', () => {
  for (const mod of ['echo', 'split', 'hunt']) {
    const w = ship('shear', 'echo', mod === 'echo' ? null : mod)
    const b = w.build
    b.counter = true
    w.updateAirframe(0, 0)
    w.player.x = 18
    w.aimTarget = { x: 0, y: -200 }
    w.updateAirframe(ECHO_DELAY, null)
    w.updateAirframe(0.15, null)
    const shots = w.bullets.filter(b => b.kind === 'echo')
    assert.equal(shots.length, mod === 'split' ? 4 : 2)
    for (const shot of shots) {
      const target = mod === 'hunt' ? w.aimTarget : { x: b.crossX, y: b.crossY }
      assert.equal(shot.angle, Math.atan2(target.y - shot.y, target.x - shot.x))
      assert.equal(shot.pierces, mod === 'split')
    }
  }
})

test('a lance fork branches on the first hit only and the main beam continues', () => {
  const w = ship('lance', 'echo', 'split')
  w.build.counter = true
  w.updateAirframe(0, 0)
  w.bullets.length = 0
  w.updateAirframe(ECHO_DELAY, null)
  const beam = w.bullets[0]
  w.bullets.length = 1
  const e = grunt(w, 130, beam.y, 50)
  w.updateBullets(0.14)
  w.resolveCollisions()
  assert.equal(beam.pierced, e)
  assert.equal(beam.fork, false)
  assert.ok(!w.consumeEvents().some(e => e.kind === 'core_trigger'))
  assert.equal(w.bullets.filter(s => s.secondary).length, 2)
})

test('armed dual pods fire from both positions on return and weakly on timeout', () => {
  for (const remote of [true, false]) {
    const w = ship('relay', 'echo', 'split')
    const b = w.build
    b.motionX = 200
    w.updateAirframe(0.01, 0)
    const pods = [b.pod, b.secondPod]
    w.player.x = 160
    w.updateAirframe(0.01, 0)
    assert.ok(b.pod.away)
    if (!remote) { w.player.x = pods[1].x; w.player.y = pods[1].y }
    w.updateAirframe(remote ? RECALL_TIME : 0.01, 0)
    assert.equal(b.pod, null)
    assert.equal(b.secondPod, null)
    assert.equal(b.returns, remote ? 0 : 1)
    w.updateAirframe(ECHO_DELAY, null)
    const echoes = w.bullets.filter(s => s.kind === 'echo')
    assert.deepEqual(echoes.map(s => s.y), pods.map(p => p.y))
    assert.ok(remote ? echoes[0].damage < 2 : echoes[0].damage > 3)
  }
})

test('recovery fins give a heavy lance, radial shear, or a pod slowdown while charged', () => {
  for (const frame of ['lance', 'shear', 'relay']) {
    const w = ship(frame, 'guard')
    if (frame === 'relay') {
      w.build.pod = { x: 210, y: 0, away: true, life: 2 }
      w.expedition.cleared = 1
      const round = { x: 210, y: 0, vx: 100, vy: 0, life: 2, radius: 4 }
      w.swarmShots.push(round)
      w.updateSwarmShots(0.1, w.expedition, 0, 0)
      assert.equal(round.x, 216.5)
    }
    w.player.invulnerable = 0
    w.takePlayerHit()
    assert.equal(w.bullets.length, { lance: 1, shear: 8, relay: 0 }[frame])
    assert.ok(w.bullets.every(s => s.pierces))
    if (frame === 'relay') {
      w.updateSwarmShots(0.1, w.expedition, 0, 0)
      assert.equal(w.swarmShots[0].x, 226.5)
    }
  }
})

test('attack cores honor kill conditions and never recurse through secondary projectiles', () => {
  for (const core of ['prism', 'fission']) {
    const w = ship()
    w.build.core = core
    const e = grunt(w, 140, 0, 2)
    impact(w, e)
    if (core === 'fission') {
      assert.equal(w.bullets.length, 1)
      impact(w, e)
    }
    assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'core_trigger').map(e => e.core), [core])
    const spawned = w.bullets.filter(s => s.secondary)
    assert.equal(spawned.length, core === 'prism' ? 2 : 6)
    assert.ok(spawned.every(s => s.pierced === e))
    w.build.coreCooldown = 0
    w.bullets.length = 0
    impact(w, grunt(w, 200, 0, 1), { secondary: true })
    assert.equal(w.bullets.length, 1)
  }
})

test('gravity focuses on a line for lance, and pulls to the center for other frames', () => {
  for (const frame of ['lance', 'shear']) {
    const w = ship(frame)
    w.build.core = 'gravity'
    const e = grunt(w, 180, 50)
    impact(w, grunt(w, 100, 0))
    w.updateCore(0.1, w.build)
    assert.ok(e.y < 50)
    assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'core_trigger').map(e => e.core), ['gravity'])
    assert.equal(e.x === 180, frame === 'lance')
    w.build.nextSector()
    assert.equal(w.build.well, null)
  }
})

test('web arcs never revisit a target and shear adds a third hop', () => {
  for (const frame of ['lance', 'shear']) {
    const w = ship(frame)
    w.build.core = 'web'
    const row = [80,140,200,260].map(x => grunt(w, x, 0))
    const seed = w.seed
    impact(w, row[0])
    assert.equal(w.seed, seed)
    assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'core_trigger').map(e => e.core), ['web'])
    assert.deepEqual(row.map(e => e.health), [9,8,8,frame === 'shear' ? 8 : 10])
    assert.equal(w.lightningArcs.length, frame === 'shear' ? 3 : 2)
  }
})

test('hive launches from a live pod and mirror syncs every third volley', () => {
  const w = ship('relay')
  w.build.core = 'hive'
  w.build.pod = { x: 80, y: 60, away: true, life: 1 }
  w.updateCore(0.02, w.build)
  w.updateCore(0.02, w.build)
  assert.equal(w.bullets.length, 2)
  assert.ok(w.bullets.every(s => s.drone && s.x === 80 && s.y === 60))
  w.build.nextSector()
  w.build.core = 'mirror'
  w.bullets.length = 0
  w.fire(0)
  w.fire(0)
  assert.ok(w.bullets.every(s => !s.secondary))
  w.fire(0)
  assert.equal(w.bullets.filter(s => s.secondary).length, w.bullets.length / 4)
  assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'core_trigger').map(e => e.core), ['hive', 'mirror'])
})

test('crowded volleys retain base damage and respect the hard cap', () => {
  const w = ship('shear', 'echo', 'split')
  let nominal
  for (const count of [0, 140, 185, MAX_BULLETS - 1, MAX_BULLETS]) {
    w.bullets = Array(count).fill({})
    w.fire(0)
    const added = w.bullets.slice(count)
    const damage = added.reduce((sum, s) => sum + (s.damage ?? 1), 0)
    if (!count) nominal = damage
    assert.equal(damage, count === MAX_BULLETS ? 0 : nominal)
    assert.ok(w.bullets.length <= MAX_BULLETS)
    if (count === 185) assert.equal(added.length, 1)
  }
})

test('a full projectile pool or a web with no second target produces no false core cue', () => {
  const w = ship()
  w.build.core = 'web'
  impact(w, grunt(w, 140, 0))
  w.bullets = Array(MAX_BULLETS).fill({})
  w.coreSpread(w.player, 0, 2, 0.4, 1, 'prism')
  assert.ok(!w.consumeEvents().some(e => e.kind === 'core_trigger'))
})
