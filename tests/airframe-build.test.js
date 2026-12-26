'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { AirframeBuild, ECHO_PORT, ECHO_DELAY, GUN_SIDE, GUARD_COOLDOWN, gunForward } = require('../assets/scripts/airframe.ts')
const { GeometryWorld, HULL_REPAIR_COST, PLAYER_CRUISE_SPEED, START_HULL, MAX_BULLETS } = require('../assets/scripts/simulation.ts')
const { BossFight, BOSS_BULLET_HIT_SCALE } = require('../assets/scripts/boss-run.ts')
const { COMBAT_ART_SCALE } = require('../assets/scripts/design-tokens.ts')
const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false }

function start() {
  const w = new GeometryWorld()
  w.resize(720, 720 * 844 / 390, 720 / 390)
  w.reset(1, 'expedition', true)
  return w
}

test('the tutorial is fixed and later seeded draws can pair every frame with either system', () => {
  const pairs = new Set()
  for (let seed = 1; seed <= 512; seed++) {
    const draw = new AirframeBuild(seed, false).starters
    assert.notEqual(draw[0], draw[1])
    assert.deepEqual(new AirframeBuild(seed, false).starters, draw)
    pairs.add(draw.join('/'))
  }
  assert.equal(pairs.size, 6)
  for (let route = 0; route < 8; route++) {
    const build = new AirframeBuild(23, true)
    for (let i = 0; i < 3; i++) assert.ok(build.install((route >> i) & 1))
    assert.equal(build.frame, route & 1 ? 'shear' : 'lance')
    assert.equal(build.fire + build.armor, 3)
    assert.equal(build.plates, build.armor)
    assert.equal(build.install(1), false)
  }
})

test('kills, score and elapsed time cannot buy a refit until their salvage is collected', () => {
  const w = start()
  w.score = 9999999
  // Keep the opening drop beyond magnet range regardless of the shuffled route.
  w.update(0, idle)
  w.enemies[0].y = 310 * w.unitsPerPixel
  for (let frame = 0; frame < 780; frame++) w.update(1 / 60, idle)
  assert.deepEqual([w.player.x, w.player.y], [0, 0])
  assert.ok(w.kills > 0)
  assert.ok(w.geoms.length > 0)
  assert.equal(w.hull, START_HULL)
  assert.equal(w.build.frame, null)
  assert.equal(w.build.salvage, 0)
  assert.equal(w.expedition.choosing, false)
  assert.equal(w.chooseUpgrade(0), false)

  for (let i = 0; i < 17; i++) {
    const enemy = w.spawnEnemy('grunt', w.player.x, w.player.y)
    w.killEnemy(enemy)
  }
  assert.equal(w.build.salvage, 0)
  assert.equal(w.weaponPickups.length, 0)
  assert.equal(w.supplies.length, 0)
  w.update(1 / 60, idle)
  assert.equal(w.build.salvage, 17)
  assert.ok(w.expedition.choosing)
  assert.equal(w.chooseUpgrade(2), false)
  assert.equal(w.build.salvage, 17)
  assert.ok(w.chooseUpgrade(0))
  assert.equal(w.build.salvage, 9)
  assert.equal(w.build.refitCost, 32)
  assert.equal(w.consumeEvents().filter(event => event.kind === 'build_refit').length, 1)
})

test('playing a full expedition run freezes each of its three refits and waits for fresh piloting', () => {
  for (const fps of [30, 60, 120]) {
    const w = start()
    w.update(1 / fps, idle)
    assert.ok(w.elapsed > 0)
    assert.ok(w.bullets.some(b => b.source === 'player'))
    const stops = []
    for (let i = 0; i < fps * 240 && w.state === 'playing'; i++) {
      if (w.expedition.choosing) {
        const elapsed = w.elapsed
        const remaining = w.expedition.approach
        w.update(1, idle)
        assert.equal(w.elapsed, elapsed)
        assert.equal(w.chooseUpgrade(9), false)
        if (w.expedition.drafting) {
          assert.ok(w.chooseUpgrade(0))
          assert.equal(w.wave, w.expedition.cleared + 1)
          if (w.wave === 4) break
          continue
        }
        const salvage = w.build.salvage
        const cost = w.build.refitCost
        const boss = w.expedition.boss
        const bossTimer = boss?.timer
        assert.ok(salvage >= cost)
        assert.equal(boss, null)
        assert.equal(w.expedition.warningTriggered, false)
        assert.equal(w.expedition.celebrationTimer, 0)
        assert.equal(w.expedition.cleared, stops.length)
        stops.push(cost)
        assert.ok(w.chooseUpgrade(stops.length === 2 ? 1 : 0))
        assert.equal(w.chooseUpgrade(0), false)
        w.update(1, idle)
        assert.equal(w.elapsed, elapsed)
        assert.equal(w.expedition.approach, remaining)
        assert.equal(w.expedition.boss, boss)
        assert.equal(boss?.timer, bossTimer)
        if (stops.length < 3) assert.equal(w.build.salvage, salvage - cost)
      }
      // Wider turns also collect enough fragments for field repairs.
      const t = w.elapsed * 1.25
      w.update(1 / fps, { ...idle, engaged: true, move: { x: Math.cos(t), y: Math.sin(t) } })
      w.consumeEvents()
    }
    assert.deepEqual(stops, [8, 32, 64])
    assert.equal(w.expedition.cleared, 3)
    assert.equal(w.state, 'playing')
    assert.deepEqual([w.build.frame, w.build.fire, w.build.armor], ['lance', 2, 1])
    w.reset(1)
    assert.equal(w.build.frame, null)
    assert.equal(w.awaitingPilot, false)
  }
})

test('a boss clear advances the sector and preserves carried salvage when it cannot fund a refit', () => {
  const w = start()
  const run = w.expedition
  w.enemies.length = 0
  w.spawnGeoms(0, 0, 3)
  w.update(1 / 60, idle)
  assert.equal(w.build.salvage, 3)

  run.approach = 0
  run.boss = new BossFight('rift', '#fff', 0)
  run.boss.layout(w.width, w.height, w.unitsPerPixel)
  run.boss.x = 300
  run.boss.y = 600
  run.boss.phase = 'warning'
  run.boss.timer = 60
  run.boss.phaseTwoJustTriggered = true
  for (let i = 0; i < 12 * 60; i++) w.update(1 / 60, idle)
  assert.equal(w.weaponPickups.length, 0)

  run.boss.health = 0
  w.update(1 / 60, idle)
  assert.ok(run.celebrationTimer > 0)
  assert.equal(w.geoms.length, 24)
  for (let i = 0; i < 180 && run.celebrationTimer > 0; i++) w.update(1 / 60, idle)
  assert.equal(run.celebrationTimer, 0)
  assert.ok(run.drafting && w.chooseUpgrade(0))
  assert.equal(run.choosing, false)
  assert.equal(w.wave, 2)
  assert.equal(w.build.salvage, 3)
})

test('repair fragments fill the hull before new salvage can finish a refit', () => {
  const w = start()
  w.enemies.length = 0
  const collect = count => {
    w.spawnGeoms(w.player.x, w.player.y, count)
    w.update(1 / 60, idle)
  }

  const cost = w.build.refitCost
  collect(cost - 1)
  w.player.invulnerable = 0
  w.takePlayerHit(2)
  assert.equal(w.hull, START_HULL - 2)
  collect(HULL_REPAIR_COST - 1)
  assert.equal(w.repairFragments, HULL_REPAIR_COST - 1)
  assert.equal(w.build.salvage, cost - 1)
  assert.equal(w.expedition.choosing, false)

  collect(1 + HULL_REPAIR_COST)
  assert.equal(w.hull, START_HULL)
  assert.equal(w.repairFragments, 0)
  assert.equal(w.build.salvage, cost - 1, 'the fragment that finishes healing is spent on repair')
  assert.equal(w.expedition.choosing, false)
  assert.equal(w.multiplier, cost + HULL_REPAIR_COST * 2)

  collect(1)
  assert.equal(w.expedition.choosing, true)
  assert.equal(w.chooseUpgrade(0), true)
  assert.equal(w.build.salvage, 0)
})

test('a collision and a pickup burst on the same frame repair hull before counting toward the refit', () => {
  const w = start()
  w.player.invulnerable = 0
  const enemy = w.spawnEnemy('grunt', w.player.x, w.player.y)
  enemy.spawnTimer = 0
  enemy.health = 20
  const cost = w.build.refitCost
  w.spawnGeoms(w.player.x, w.player.y, cost)

  w.update(0, idle)

  assert.equal(w.hull, START_HULL)
  assert.equal(w.build.salvage, cost - HULL_REPAIR_COST)
  assert.equal(w.expedition.choosing, false)
})

test('boss wrecks scatter 24, 36 and 48 fragments that fund refits only on collection', () => {
  for (const [stage, fragments] of [24, 36, 48].entries()) {
    const w = start()
    const run = w.expedition
    w.enemies.length = 0
    w.build.install(0)
    run.cleared = stage
    run.approach = 0
    const boss = run.boss = new BossFight('rift', '#fff', stage)
    boss.layout(w.width, w.height, w.unitsPerPixel)
    boss.x = w.player.x + 300
    boss.y = w.player.y
    boss.health = 0
    const repair = stage === 1 ? 2 : 0
    w.hull -= repair
    const bank = 8
    for (let i = 0; i < bank; i++) w.build.collectSalvage()

    w.update(1 / 60, idle)
    assert.equal(w.geoms.length, fragments)
    assert.ok(w.geoms.every(geom => Math.hypot(geom.x - boss.x, geom.y - boss.y) <= 4))
    assert.equal(w.build.salvage, bank)

    w.player.x = boss.x
    w.update(1 / 60, idle)
    assert.equal(w.hull, START_HULL)
    const salvage = bank + fragments - repair * HULL_REPAIR_COST
    assert.equal(w.build.salvage, salvage)
    assert.equal(w.multiplier, 1 + fragments)
    assert.equal(run.choosing, false, 'the celebration finishes before opening a refit')
    for (let i = 0; i < 180 && run.celebrationTimer > 0; i++) w.update(1 / 60, idle)
    assert.equal(run.choosing, true)
    if (stage < 2) {
      assert.ok(run.drafting && w.chooseUpgrade(0))
      assert.equal(run.refitDelay, 5)
      run.refitDelay = 0
      w.update(0, idle)
      assert.ok(w.chooseUpgrade(1))
      assert.equal(w.build.salvage, salvage - 32)
    } else {
      assert.ok(run.drafting)
      assert.ok(w.chooseUpgrade(0))
      assert.equal(w.state, 'playing')
      assert.equal(w.wave, 4)
    }
  }
})

test('primary volleys and the auxiliary damage contribution scale with installed refits even at a high score', () => {
  const rounds = []
  for (let level = 0; level <= 3; level++) {
    const w = start()
    for (let i = 0; i < level; i++) w.build.install(0)
    const boss = w.expedition.boss = new BossFight('rift', '#fff', 1)
    boss.layout(720, 1558, w.unitsPerPixel)
    boss.phase = 'warning'
    boss.x = 300
    boss.y = 300
    const [part, ...spares] = boss.parts
    for (const other of spares) other.dead = true
    part.x = 110
    part.y = 0
    assert.equal(part.health, 54)
    w.score = 9999999
    w.player.x = w.player.y = w.player.angle = 0
    let count = 0
    const primaryCount = 2 + level
    while (!part.dead && count < 30) {
      w.fire(0)
      w.aimTarget = part
      w.build.auxClock = 0
      w.updateAirframe(0, 0)
      assert.equal(w.bullets.filter(b => b.kind === 'bullet').length, primaryCount)
      const guns = w.bullets.filter(b => b.kind === 'aux')
      assert.equal(guns.length, Math.min(level, 2))
      assert.equal(guns.reduce((n, b) => n + b.damage, 0), level * primaryCount * 0.25)
      for (const b of guns) {
        assert.equal(b.x, gunForward(level) * COMBAT_ART_SCALE)
        assert.equal(Math.abs(b.y), GUN_SIDE * COMBAT_ART_SCALE)
      }
      for (let step = 0; step < 12; step++) {
        w.updateBullets(1 / 60)
        w.resolveCollisions()
      }
      w.bullets.length = 0
      count++
    }
    rounds.push(count)
  }
  assert.deepEqual(rounds, [27, 15, 9, 7])
})

test('pickup shield, structural armor and hull resolve in order and only a real plate break charges a counter', () => {
  const w = start()
  w.build.install(0)
  w.build.install(1)
  w.pickupShieldHits = 1
  const enemy = w.spawnEnemy('grunt', w.player.x, w.player.y)
  enemy.spawnTimer = 0
  enemy.health = 30
  w.player.invulnerable = 0
  w.resolveCollisions()
  assert.deepEqual([w.pickupShieldHits, w.build.plates, w.build.counter], [0, 1, false])
  w.player.invulnerable = 0
  w.resolveCollisions()
  w.resolveCollisions()
  assert.deepEqual([w.hull, w.build.plates, w.build.blocks, w.build.counter], [START_HULL, 0, 1, true])
  w.updateAirframe(1 / 60, 0)
  assert.ok(w.build.counter, 'a missing lock preserves the charge')
  w.aimTarget = enemy
  w.updateAirframe(1 / 60, 0)
  assert.equal(w.build.counter, false)
  assert.equal(w.bullets.filter(b => b.kind === 'pulse').length, 1)
  w.player.invulnerable = 0
  w.resolveCollisions()
  assert.equal(w.hull, START_HULL - 1)
  assert.equal(w.build.armor, 1)
  assert.equal(w.build.plates, 0)
})

test('crystals and distinct primary volleys share one repair per sector without banking at full armor', () => {
  const b = new AirframeBuild(1, true)
  b.install(1)
  for (let i = 0; i < 6; i++) assert.equal(b.collectCrystal(), false)
  b.block()
  for (let i = 0; i < 5; i++) assert.equal(b.collectCrystal(), false)
  assert.ok(b.collectCrystal())
  b.block()
  for (let i = 0; i < 4; i++) assert.equal(b.hitOpenCore(7, i), false)
  b.nextSector()
  assert.equal(b.plates, 0)
  for (const v of [1, 2, 1, 2]) assert.equal(b.hitOpenCore(8, v), false)
  for (const v of [3, 4, 3]) assert.equal(b.hitOpenCore(9, v), false)
  assert.ok(b.hitOpenCore(9, 5))
  assert.equal(b.plates, 1)
})

test('third armor diverts at most three bullets in front of actual movement once per sector', () => {
  const w = start()
  for (let i = 0; i < 3; i++) w.build.install(1)
  const boss = w.expedition.boss = new BossFight('rift', '#fff', 0)
  w.player.x = w.player.y = w.player.vy = 0
  w.player.angle = Math.PI
  w.player.vx = 100
  for (const [x, y] of [[20, 0], [25, 1], [30, -1], [32, 2], [-22, 0], [30, 80], [255, 0]]) boss.bullets.push({ x, y, dead: false })
  w.player.invulnerable = 0
  w.takePlayerHit()
  assert.deepEqual(boss.bullets.map(b => b.dead), [true, true, true, false, false, false, false])
  w.player.invulnerable = 0
  w.takePlayerHit()
  assert.equal(w.build.plates, 1)
  assert.equal(boss.bullets.filter(b => b.dead).length, 3)
})

test('all three signature attacks depend on the pilot maneuver and the lance can pierce two enemies in a single sweep', () => {
  const w = start()
  w.build.install(0)
  w.aimTarget = { x: 200, y: 0 }
  w.player.x = w.player.y = w.player.angle = 0
  for (let i = 0; i < 32; i++) w.updateAirframe(1 / 60, 0)
  assert.equal(w.bullets.filter(b => b.kind === 'pulse').length, 0)
  for (let i = 0; i < 2; i++) w.updateAirframe(1 / 60, 0)
  const pulse = w.bullets.find(b => b.kind === 'pulse')
  assert.ok(pulse?.pierces)
  w.bullets = [pulse]
  const enemies = [100, 150, 220].map(x => w.spawnEnemy('grunt', x, 0))
  for (const e of enemies) { e.spawnTimer = 0; e.health = 20 }
  w.updateBullets(0.22)
  w.resolveCollisions()
  assert.deepEqual(enemies.map(e => Math.round(e.health * 100)), [1300, 1545, 2000])

  const shear = start()
  shear.build.install(1)
  shear.aimTarget = { x: 200, y: 0 }
  shear.build.motionY = 170
  for (let i = 0; i < 22; i++) shear.updateAirframe(1 / 60, 0)
  assert.equal(shear.bullets.filter(b => b.kind === 'pulse').length, 2)

  const relay = start()
  const relaySeed = Array.from({ length: 128 }, (_, i) => i).find(i => new AirframeBuild(i, false).starters[0] === 'relay')
  relay.build = new AirframeBuild(relaySeed, false)
  relay.build.install(0)
  relay.aimTarget = { x: 250, y: 0 }
  relay.build.motionX = 150
  relay.updateAirframe(0.01, 0)
  assert.ok(relay.build.pod)
  relay.player.x += 70 * relay.unitsPerPixel
  relay.updateAirframe(0.01, 0)
  assert.ok(relay.build.pod.away)
  relay.player.x = relay.build.pod.x
  relay.updateAirframe(0.01, 0)
  assert.equal(relay.build.pod, null)
  assert.equal(relay.bullets.filter(b => b.kind === 'pulse').length, 1)
})

test('module offers are seeded, available on every frame, and evolve only after their prerequisite', () => {
  const pairs = new Set()
  for (let seed = 1; seed <= 128; seed++) {
    for (const first of [0, 1]) {
      const make = () => new AirframeBuild(seed, false)
      const build = make()
      assert.equal(build.install(2), false)
      assert.equal(build.offeredMod(), null)
      build.install(first)
      const base = build.offeredMod()
      pairs.add(build.frame + '/' + base)
      const otherRun = make()
      otherRun.install(first)
      assert.equal(otherRun.offeredMod(), base)
      assert.deepEqual(otherRun.card(2), build.card(2))
      otherRun.install(0)
      assert.equal(otherRun.offeredMod(), base === 'echo' ? 'guard' : 'echo')
      build.install(2)
      assert.equal(build.mod, base)
      assert.equal(build.offeredMod(), base === 'echo' ? 'split' : 'recoil')
      assert.ok(build.install(2))
      assert.equal(build.refits, 3)
      assert.equal(build.offeredMod(), null)
      for (const choice of [0, 1, 2]) assert.equal(build.install(choice), false)
    }
  }
  assert.equal(pairs.size, 6)
})

test('maneuver shots leave a delayed echo on the original heading, with a second piercing lane after evolution', () => {
  for (const split of [false, true]) {
    const w = start()
    const b = w.build
    b.install(0)
    b.install(2)
    if (split) b.install(2)
    w.aimTarget = { x: 260, y: 0 }
    for (let i = 0; i < 35; i++) w.updateAirframe(1 / 60, 0)
    assert.equal(b.echoes.length, 1)
    w.bullets = []
    w.player.x = 20
    w.player.y = 15
    w.player.angle = Math.PI / 2
    w.updateAirframe(ECHO_DELAY - 0.05, null)
    assert.equal(w.bullets.length, 0)
    w.updateAirframe(0.05, null)
    assert.equal(w.bullets.length, split ? 2 : 1)
    assert.equal(b.echoVolleys, 1)
    for (const shot of w.bullets) {
      assert.equal(shot.kind, 'echo')
      assert.equal(shot.angle, 0)
      assert.equal(shot.pierces, true, 'the baseline lance echo now pierces too')
      assert.ok(Math.abs(Math.abs(shot.x - 20) - ECHO_PORT.side * COMBAT_ART_SCALE) < 1e-6)
      assert.ok(Math.abs(shot.y - 15 - ECHO_PORT.forward * COMBAT_ART_SCALE) < 1e-6)
    }
    w.updateAirframe(1, null)
    assert.equal(b.echoVolleys, 1)
    b.counter = true
    w.updateAirframe(0, 0)
    assert.equal(b.echoes.length, 1)
    b.nextSector()
    assert.equal(b.echoes.length, 0)
  }
})

test('pickup shields, the crystal guard and structural plates absorb separate hits; only spent guards recharge', () => {
  const w = start()
  const b = w.build
  b.install(1)
  b.install(2)
  const enemy = w.spawnEnemy('grunt', w.player.x, w.player.y)
  enemy.spawnTimer = 0
  const collide = () => { w.player.invulnerable = 0; w.resolveCollisions() }
  const collect = () => {
    const crystal = { x: 0, y: 0, dead: false }
    w.collectGeom(crystal, 0, 0)
    w.collectGeom(crystal, 0, 0)
  }
  w.pickupShieldHits = 1
  collide()
  assert.deepEqual([w.pickupShieldHits, b.guardCharge, b.plates], [0, 6, 1])
  collide()
  assert.deepEqual([b.guardCharge, b.plates, b.blocks, w.hull], [0, 1, 1, START_HULL])
  assert.equal(b.counter, false)
  assert.equal(b.guardCooldown, GUARD_COOLDOWN)
  assert.equal(w.bullets.filter(shot => shot.kind === 'pulse').length, 8)
  // Keep the contact fixture alive so the next layer can be exercised.
  w.bullets.length = 0
  for (let i = 0; i < 6; i++) collect()
  assert.equal(b.guardCharge, 0)
  w.resolveCollisions()
  assert.equal(b.plates, 1, 'contacts during invulnerability do not spend a second layer')
  collide()
  assert.equal(b.plates, 0)
  w.updateAirframe(GUARD_COOLDOWN, null)
  for (let i = 0; i < 5; i++) collect()
  assert.equal(b.guardCharge, 5)
  assert.equal(b.plates, 0)
  collect()
  collect()
  assert.deepEqual([b.guardCharge, b.plates], [6, 1])
  assert.equal(w.consumeEvents().filter(e => e.text === '护盾就绪').length, 1)
  assert.ok(b.install(2))
  b.nextSector()
  assert.equal(b.guardCharge, 3)
  collide()
  assert.ok(b.counter)
  assert.equal(b.counterUsed, false)
  assert.equal(w.bullets.length, 8)
  w.bullets.length = 0
  w.aimTarget = enemy
  w.updateAirframe(0, 0)
  assert.equal(w.bullets.filter(shot => shot.kind === 'pulse').length, 2)
  assert.equal(b.counter, false)
  w.updateAirframe(GUARD_COOLDOWN, null)
  collect()
  collect()
  assert.equal(b.guardCharge, 2)
  collect()
  assert.equal(b.modStatus(), '护盾就绪')
})

test('the final echo upgrade actually hits two targets in each of two aligned lanes', () => {
  const w = start()
  const b = w.build
  for (const pick of [0, 2, 2]) b.install(pick)
  w.expedition.cleared = 2
  w.player.x = w.player.y = w.player.angle = 0
  w.aimTarget = { x: 240, y: 0 }
  for (let i = 0; i < 34; i++) w.updateAirframe(1 / 60, 0)
  w.bullets = []
  w.updateAirframe(ECHO_DELAY, null)
  const lanes = [-1, 1].map(side => [100, 175, 235].map(x => {
    const enemy = w.spawnEnemy('grunt', x, side * ECHO_PORT.side * COMBAT_ART_SCALE)
    enemy.spawnTimer = 0
    enemy.health = 30
    return enemy
  }))
  w.updateBullets(0.3)
  w.resolveCollisions()
  for (const row of lanes) {
    assert.deepEqual(row.map(enemy => Math.round((30 - enemy.health) * 100)), [825, 536, 0])
  }
})

test('an armor counter has its own echo when another maneuver echo is already in flight', () => {
  const w = start()
  const b = w.build
  for (const pick of [0, 2, 1]) b.install(pick)
  w.aimTarget = { x: 240, y: 0 }
  for (let i = 0; i < 34; i++) w.updateAirframe(1 / 60, 0)
  w.player.invulnerable = 0
  w.takePlayerHit()
  w.updateAirframe(0.1, Math.PI / 2)
  assert.equal(b.echoes.length, 2)
  w.updateAirframe(0.23, null)
  assert.deepEqual(w.bullets.filter(shot => shot.kind === 'echo').map(shot => shot.angle), [0])
  w.updateAirframe(0.1, null)
  assert.deepEqual(w.bullets.filter(shot => shot.kind === 'echo').map(shot => shot.angle), [0, Math.PI / 2])
})

test('charged fins can pull a crystal across the normal pickup gap until the guard breaks', () => {
  const pull = state => {
    const w = start()
    w.build.install(1)
    if (state !== 'none') w.build.install(2)
    if (state === 'spent') w.build.spendGuard()
    const crystal = { x: w.player.x + 150 * w.unitsPerPixel, y: w.player.y, vx: 0, vy: 0, life: 8, phase: 0, dead: false }
    w.geoms.push(crystal)
    for (let i = 0; i < 120; i++) w.updateGeoms(1 / 60)
    return w.geomTotal
  }
  assert.equal(pull('none'), 0)
  assert.equal(pull('ready'), 1)
  assert.equal(pull('spent'), 0)
})

function setUpBossPass({ mode = 'expedition', picks = [0, 2], move = { x: 0, y: 1 }, protection = 0 } = {}) {
  const w = start()
  w.reset(1, mode, true)
  if (w.build) {
    for (const pick of picks) w.build.install(pick)
    w.build.cooldown = 20
  }
  const p = w.player
  p.invulnerable = protection
  p.vx = move.x * PLAYER_CRUISE_SPEED
  p.vy = move.y * PLAYER_CRUISE_SPEED
  const boss = w.expedition.boss = new BossFight('rift', '#fff', 0)
  boss.layout(w.width, w.height, w.unitsPerPixel)
  boss.phase = 'warning'
  boss.timer = 20
  boss.x = 260
  boss.y = 320
  function addRound(clearance, passTime = 0.09) {
    const radius = 5.8 * w.unitsPerPixel
    const gap = p.radius + radius * BOSS_BULLET_HIT_SCALE + clearance * w.unitsPerPixel
    const vx = 240, vy = 0
    const dx = vx - p.vx, dy = vy - p.vy
    const speed = Math.hypot(dx, dy)
    const shot = { x: p.x - dy / speed * gap - dx * passTime, y: p.y + dx / speed * gap - dy * passTime,
      vx, vy, radius, angle: 0, life: 5, shape: 'orb', color: '#fff', dead: false }
    boss.bullets.push(shot)
    return shot
  }
  const controls = { ...idle, move, engaged: Boolean(move.x || move.y) }
  return { w, boss, controls, addRound }
}

test('a clean lateral boss skim triggers the equipped frame and its echo at 30, 60 and 120 Hz', () => {
  for (const fps of [30, 60, 120]) {
    const { w, controls, addRound } = setUpBossPass()
    const round = addRound(7)
    const second = addRound(9, 0.24)
    const events = []
    let fired = false
    for (let i = 0; i < fps / 2; i++) {
      w.update(1 / fps, controls)
      events.push(...w.consumeEvents())
      fired ||= w.bullets.some(b => b.kind === 'pulse')
    }
    assert.equal(events.filter(e => e.kind === 'slip_counter').length, 1)
    assert.equal(round.skimmed, true)
    assert.equal(round.dead, false)
    assert.equal(second.skimmed, undefined, 'the cooldown spaces out dense volleys')
    assert.ok(fired)
    assert.equal(w.build.echoVolleys, 1)
    assert.equal(w.build.counterUsed, false)
    assert.equal(w.player.invulnerable, 0)
    assert.equal(w.hull, START_HULL)
    w.build.nextSector()
    assert.equal(w.build.slipBankTime, 0)
    assert.equal(w.build.slipCooldown, 0)
  }
})

test('hits, invulnerability, wide or parallel passes, idle ships and frameless ships cannot earn a slip counter', () => {
  for (const [setup, gap] of [
    [{}, -6], [{}, 16], [{ protection: 1 }, 7], [{ move: { x: 0, y: 0 } }, 7],
    [{ move: { x: 1, y: 0 } }, 7], [{ picks: [] }, 7]
  ]) {
    const { w, controls, addRound } = setUpBossPass(setup)
    const round = addRound(gap)
    const events = []
    for (let i = 0; i < 25; i++) {
      w.update(1 / 60, controls)
      events.push(...w.consumeEvents())
    }
    assert.ok(!round.skimmed)
    assert.ok(!events.some(e => e.kind === 'slip_counter'))
    if (gap < 0) assert.equal(w.hull, START_HULL - 1)
  }
})

test('a direct hit takes priority over a same-step skim and a full bullet pool preserves a queued counter', () => {
  const { w, controls, addRound } = setUpBossPass({ picks: [1] })
  const miss = addRound(7, 0.008)
  addRound(-9, 0.008)
  w.update(1 / 60, controls)
  assert.equal(w.build.plates, 0)
  assert.equal(w.hull, START_HULL)
  assert.ok(!miss.skimmed)
  assert.ok(!w.consumeEvents().some(e => e.kind === 'slip_counter'))
  w.build.counter = true
  w.aimTarget = { x: 200, y: 0 }
  w.bullets = Array(MAX_BULLETS).fill({})
  w.updateAirframe(1 / 60, 0)
  assert.ok(w.build.counter)
  w.bullets = []
  w.updateAirframe(1 / 60, 0)
  assert.equal(w.build.counter, false)
  assert.equal(w.bullets.filter(b => b.kind === 'pulse').length, 2)
})

test('wayfarer keeps its pod when a queued counter hits a full bullet pool and boss defeat clears flight ephemera', () => {
  const relaySeed = Array.from({ length: 128 }, (_, i) => i).find(i => new AirframeBuild(i, false).starters[0] === 'relay')
  const w = start()
  w.build = new AirframeBuild(relaySeed, false)
  w.build.install(0)
  w.aimTarget = { x: 240, y: 0 }
  w.build.pod = { x: 80, y: 0, away: true, life: 3 }
  w.build.counter = true
  w.bullets = Array(MAX_BULLETS).fill({})
  w.updateAirframe(1 / 60, 0)
  assert.ok(w.build.counter)
  assert.ok(w.build.pod, 'a blocked counter must not destroy the active pod')

  w.bullets = []
  w.build.slipBankTime = 0.3
  w.build.muzzleFlash = 0.02
  const boss = w.expedition.boss = new BossFight('rift', '#fff', 0)
  boss.layout(w.width, w.height, w.unitsPerPixel)
  boss.health = 0
  w.updateExpedition(w.expedition, 1 / 60)
  assert.equal(w.build.pod, null)
  assert.equal(w.build.slipBankTime, 0)
  assert.equal(w.build.muzzleFlash, 0)
})

test('a funded refit waits through warning, boss phases and fireworks, then spends only one sector slot', () => {
  const w = start()
  const run = w.expedition
  w.enemies.length = 0
  run.approach = 3
  w.spawnGeoms(0, 0, 16)
  w.update(1 / 60, idle)
  assert.ok(run.warningTriggered)
  assert.equal(w.build.salvage, 16)
  assert.equal(run.choosing, false)
  run.approach = 0
  w.update(1 / 60, idle)
  const boss = run.boss
  for (const phase of ['arrival', 'warning', 'strike', 'open']) {
    boss.phase = phase
    boss.timer = 1
    w.spawnGeoms(0, 0, 8)
    w.update(1 / 60, idle)
    assert.equal(run.choosing, false)
    assert.equal(w.chooseUpgrade(0), false)
  }
  boss.health = 0
  w.update(1 / 60, idle)
  assert.ok(run.celebrationTimer > 0)
  assert.equal(w.build.salvage, 48)
  while (run.celebrationTimer > 0) {
    assert.equal(run.choosing, false)
    w.update(1 / 60, idle)
  }
  assert.ok(run.choosing)
  assert.ok(run.drafting && w.chooseUpgrade(0))
  assert.equal(run.refitDelay, 5)
  run.refitDelay = 0
  w.update(0, idle)
  const carried = w.build.salvage - 8
  assert.ok(carried >= 32)
  assert.ok(w.chooseUpgrade(0))
  assert.equal(w.build.salvage, carried)
  w.update(1 / 60, { ...idle, engaged: true })
  assert.equal(run.choosing, false)
  assert.equal(w.build.refit(1), false)
  assert.equal(w.build.salvage, carried)
})

test('a damaged pilot with enough salvage must finish repairs before the next wave can offer a refit', () => {
  const w = start()
  const run = w.expedition
  w.enemies.length = 0
  w.spawnGeoms(0, 0, 8)
  w.update(1 / 60, idle)
  assert.ok(w.chooseUpgrade(0))
  w.awaitingPilot = false
  w.spawnGeoms(0, 0, 32)
  w.update(1 / 60, idle)
  assert.equal(run.choosing, false)
  run.cleared = 1
  run.celebrationTimer = 1 / 60
  w.hull -= 2
  w.spawnGeoms(0, 0, HULL_REPAIR_COST - 1)
  w.update(1 / 60, idle)
  assert.ok(run.drafting && w.chooseUpgrade(0))
  run.refitDelay = 0
  assert.equal(w.wave, 2)
  assert.equal(run.choosing, false)
  assert.equal(w.build.salvage, 32)
  w.spawnGeoms(0, 0, 1)
  w.update(1 / 60, idle)
  assert.equal(w.hull, START_HULL)
  assert.ok(run.choosing)
  assert.ok(w.chooseUpgrade(3))
  assert.equal(w.build.mod, 'guard')
  assert.equal(w.build.salvage, 0)
})

test('every frame can choose either wing and either compatible evolution within three refits', () => {
  const frames = new Set()
  for (let seed = 1; seed <= 128; seed++) {
    for (const base of [2, 3]) {
      const b = new AirframeBuild(seed, false)
      assert.equal(b.install(3), false)
      assert.ok(b.install(seed % 2))
      frames.add(b.frame)
      assert.deepEqual([b.offeredMod(2), b.offeredMod(3)].sort(), ['echo', 'guard'])
      const name = b.card(base)[0]
      assert.ok(b.install(base))
      const echo = name === '回声翼'
      assert.equal(b.mod, echo ? 'echo' : 'guard')
      assert.deepEqual([b.offeredMod(2), b.offeredMod(3)], echo ? ['split', 'hunt'] : ['recoil', 'phase'])
      assert.ok(b.install(3))
      assert.equal(b.refits, 3)
      assert.equal(b.offeredMod(3), null)
      assert.equal(b.install(3), false)
    }
  }
  assert.equal(frames.size, 3)
})

test('hunt re-aims a single double-strength echo from its wing and halves the skim interval', () => {
  const w = start()
  const b = w.build
  for (const pick of [0, 2, 3]) assert.ok(b.install(pick))
  w.aimTarget = { x: 220, y: 0 }
  b.counter = true
  w.updateAirframe(0, 0)
  const damage = b.echoes[0].damage
  w.bullets.length = 0
  w.aimTarget = { x: 0, y: 240 }
  w.updateAirframe(ECHO_DELAY, Math.PI / 2)
  const shots = w.bullets.filter(shot => shot.kind === 'echo')
  assert.equal(shots.length, 1)
  assert.equal(shots[0].damage, 2 * damage)
  assert.equal(shots[0].pierces, false)
  assert.equal(shots[0].angle, Math.atan2(240 - shots[0].y, -shots[0].x))

  const pass = setUpBossPass({ picks: [0, 2, 3] })
  pass.addRound(6, 0.008)
  pass.w.update(1 / 60, pass.controls)
  assert.equal(pass.w.build.slipCooldown, 1.5)
})

test('phase guard recharges on a clean slip even during cooldown, but never from a hit', () => {
  const { w, addRound, controls } = setUpBossPass({ picks: [0, 3, 3] })
  const b = w.build
  assert.equal(b.mod, 'phase')
  assert.ok(b.guardReady)
  addRound(-8, 0.008)
  w.update(1 / 60, controls)
  assert.equal(b.guardReady, false)
  assert.equal(b.guardCooldown, GUARD_COOLDOWN)
  assert.equal(b.counter, false)
  w.player.invulnerable = 0
  addRound(6, 0.008)
  w.update(1 / 60, controls)
  assert.ok(b.guardReady)
  assert.equal(b.guardCooldown, 0)
  assert.ok(b.counter)
  assert.equal(w.consumeEvents().filter(e => e.text === '擦弹复盾').length, 1)
  w.takePlayerHit()
  assert.equal(w.hull, START_HULL)
  assert.equal(b.guardReady, false)
})

test('a field repair disables the faulty gun, pauses with play and shares new pickups with hull repairs', () => {
  const w = start()
  const b = w.build
  b.install(0)
  w.enemies.length = 0
  w.expedition.cleared = 1
  w.expedition.rush = true
  w.expedition.approach = 8.01
  w.hull--
  w.update(0.02, idle)
  assert.equal(b.fault.kind, 'fire')
  assert.equal(b.fault.remaining, 5)
  assert.equal(b.activeFire, 0)
  assert.equal(b.fire, 1)
  w.state = 'paused'
  w.update(1, idle)
  assert.equal(b.fault.remaining, 5)
  w.state = 'playing'
  w.spawnGeoms(0, 0, 11)
  w.update(0.02, idle)
  assert.equal(b.fault.collected, 11)
  assert.equal(w.hull, START_HULL)
  assert.equal(b.salvage, 0)
  w.spawnGeoms(0, 0, 2)
  w.update(0.02, idle)
  assert.equal(b.fault, null)
  assert.equal(b.activeFire, 1)
  assert.equal(b.salvage, 1)
  assert.equal(w.events.filter(e => e.text === '副炮已修复').length, 1)
})

test('expired gun and armor faults remove one level without refunding refits or losing the frame', () => {
  for (const index of [0, 1]) {
    const w = start()
    const b = w.build
    b.install(index)
    w.expedition.cleared = 1
    w.expedition.rush = true
    w.expedition.approach = 8.01
    w.update(0.02, idle)
    assert.equal(b.block(), false)
    w.spawnGeoms(0, 0, 11)
    w.updateGeoms(0)
    for (let i = 0; i < 300; i++) {
      w.spawnClock = 10
      w.update(1 / 60, idle)
    }
    assert.equal(w.events.filter(e => e.kind === 'build_lost').length, 1)
    assert.equal(b.fault, null)
    assert.equal(b.installedLevels, 0)
    assert.equal(b.plates, 0)
    assert.equal(b.refitCost, 32)
    assert.equal(b.frame, b.starters[index])
    assert.equal(w.primaryWeaponTier(), 1)
    assert.equal(b.install(0), true)
    assert.equal(b.refitCost, 64)
  }
})

test('broken wings lose their abilities until repaired, expired evolutions detach with their wing', () => {
  for (const mod of ['guard', 'echo']) {
    const b = new AirframeBuild(1, true)
    b.install(0)
    b.install(b.offeredMod(2) === mod ? 2 : 3)
    b.install(3)
    const wing = b.mod
    b.echoes.push({ delay: 0.1, heading: 0, damage: 1 })
    b.startFault()
    assert.equal(b.fault.kind, 'mod')
    assert.equal(b.activeMod, null)
    assert.equal(b.echoes.length, 0)
    assert.equal(b.spendGuard(), false)
    assert.equal(b.rechargeOnSlip(), false)
    assert.equal(b.slipInterval, 3)
    for (let i = 0; i < 12; i++) b.collectRepairFragment()
    assert.equal(b.activeMod, wing)
    assert.equal(b.guardReady, mod === 'guard')
    b.startFault()
    assert.equal(b.fault.kind, 'fire')
    for (let i = 0; i < 12; i++) b.collectRepairFragment()
    b.startFault()
    assert.ok(b.tickFault(5))
    assert.equal(b.mod, null)
    assert.equal(b.guardCharge, 0)
    assert.equal(b.installedLevels, 1)
    assert.equal(b.refits, 3)
    assert.equal(b.refitCost, 0)
    assert.equal(b.install(1), false)
  }
})

test('a faulty outer plate cannot block or regenerate while the inner one still works', () => {
  const b = new AirframeBuild(17, false)
  b.install(1)
  b.install(1)
  b.startFault()
  assert.equal(b.plates, 1)
  assert.equal(b.block(), true)
  assert.equal(b.block(), false)
  for (let i = 0; i < 12; i++) {
    assert.equal(b.collectCrystal(), false)
    b.collectRepairFragment()
  }
  assert.equal(b.plates, 1)
  assert.equal(b.armor, 2)
})

test('clock core activates only on a clean counter and slows motion without extending boss telegraphs', () => {
  const { w, boss, addRound, controls } = setUpBossPass()
  w.build.core = 'clock'
  addRound(6, 0.008)
  w.update(1/60, controls)
  assert.equal(w.build.dilation, 2)
  assert.deepEqual(w.consumeEvents().filter(e => e.kind === 'core_trigger').map(e => e.core), ['clock'])
  const shot = addRound(60, 0)
  const x = shot.x, timer = boss.timer
  w.update(1/60, controls)
  assert.ok(Math.abs(shot.x - x - 2) < 1e-6)
  assert.ok(Math.abs(boss.timer - timer + 1/60) < 1e-6)
  w.state = 'paused'
  const left = w.build.dilation
  w.update(1, controls)
  assert.equal(w.build.dilation, left)
  w.build.clearFlight()
  assert.equal(w.build.dilation, 0)
})
