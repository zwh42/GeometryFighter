'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { BossFight, hazardTouches } = require('../assets/scripts/boss-run.ts')
const { drawBoss, drawBossBullets, drawBossOpaqueMasks } = require('../assets/scripts/boss-art.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')

const player = { x: 0, y: -300, vx: 0, vy: 0 }
const next = (boss, target = player) => boss.update(boss.timer, target, 720, 1558)

function firstWarning(kind) {
  const boss = new BossFight(kind, '#ff48ed', 1)
  boss.layout(720, 1558, 720 / 390)
  next(boss)
  assert.equal(boss.phase, 'warning')
  return boss
}

test('fission splits once at half health, preserves broken shells and gives each daughter a cancellable mark', () => {
  const boss = firstWarning('fission')
  assert.equal(boss.hazards.length, 1)
  for (const shell of boss.parts) boss.damagePart(shell, shell.health)
  assert.equal(boss.armorBroken, true)
  boss.damageCore(boss.health - boss.maxHealth / 2)
  assert.equal(boss.phase, 'arrival')
  assert.equal(boss.livingParts, 2)
  assert.equal(boss.armorBroken, false)
  assert.equal(boss.damageCore(8), 0)
  const [left, right] = boss.parts.slice(2)
  assert.equal(left.x, boss.x)
  next(boss)
  assert.ok(left.x < boss.x - boss.radius && right.x > boss.x + boss.radius)
  assert.deepEqual(boss.hazards.map(h => h.source), [undefined, left, right])
  const mark = boss.hazards[1]
  boss.damagePart(left, left.health)
  assert.equal(boss.hazards.includes(mark), false)
  next(boss)
  assert.equal(boss.bullets.length, 4, 'mother and remaining daughter each fire one pair')
  assert.equal(boss.hitDamage({ x: mark.ax, y: mark.ay }, 10), 0)
  assert.equal(boss.hitDamage(player, 10), 2)
  assert.equal(boss.damagePart(right, right.health).armorBreak, true)
  assert.equal(boss.phase, 'open')
  assert.equal(boss.bullets.length, 0)
  boss.damageCore(1)
  boss.layout(720, 360, 1)
  assert.equal(boss.parts.length, 4)
  assert.equal(boss.livingParts, 0)
})

test('a shell hit crossing the split threshold cannot resurrect an old part or immediately stagger the new ones', () => {
  const boss = firstWarning('fission')
  const [a, b] = boss.parts
  boss.damagePart(a, a.health)
  boss.damageCore(boss.health - boss.maxHealth / 2 - 1)
  assert.deepEqual(boss.damagePart(b, b.health), { destroyed: true, armorBreak: false })
  assert.equal(boss.livingParts, 2)
  assert.equal(boss.phase, 'arrival')
  assert.equal(boss.hazards.length, 0)
  next(boss, { ...player, x: 336 })
  assert.equal(new Set(boss.hazards.map(h => h.ax + '/' + h.ay)).size, 3)
  assert.ok(boss.hazards.every(h => Math.abs(h.ax) < 360 && Math.abs(h.ay) < 779))
})

test('swarm alternates pairs, locks lanes before striking and retires only the destroyed drone’s lane', () => {
  const boss = firstWarning('swarm')
  assert.deepEqual(boss.hazards.map(h => h.source.id), [0, 1])
  assert.equal(boss.hitDamage(player, 10), 0)
  const [lead, flank] = boss.hazards
  boss.damagePart(flank.source, flank.source.health)
  assert.deepEqual(boss.hazards, [lead])
  next(boss, { ...player, x: 300 })
  assert.equal(boss.phase, 'strike')
  assert.equal(boss.hitDamage(player, 10), 2)
  assert.equal(boss.hitDamage({ x: flank.bx, y: flank.by }, 10), 0)
  boss.update(boss.timer / 2, player, 720, 1558)
  assert.ok(Math.hypot(lead.source.x - lead.bx, lead.source.y - lead.by) < 1e-6)
  next(boss)
  assert.equal(boss.phase, 'open')
  assert.ok(Math.abs(lead.source.x - lead.ax) < 1e-6)
  boss.damageCore(boss.health - boss.maxHealth / 2)
  next(boss)
  assert.deepEqual(boss.hazards.map(h => h.source.id), [2, 3, 0])
  next(boss)
  for (const drone of boss.parts) if (!drone.dead) boss.damagePart(drone, drone.health)
  assert.equal(boss.phase, 'open')
  next(boss)
  assert.deepEqual(boss.hazards.map(h => h.shape), ['hex'], 'the isolated queen only marks one point')
  next(boss)
  assert.equal(boss.bullets.length, 3, 'isolated queen fires a single three-dart fan')
})

test('resize during a dive clears all old lanes and returns the swarm to on-screen formation', () => {
  const boss = firstWarning('swarm')
  next(boss)
  boss.update(boss.timer / 2, player, 720, 1558)
  assert.ok(boss.parts[0].y < -180)
  boss.layout(720, 360, 1)
  assert.equal(boss.hazards.length, 0)
  assert.equal(boss.bullets.length, 0)
  for (const part of boss.parts) assert.ok(Math.abs(part.y) + part.radius < 180)
})

test('new formations keep dodge space and stay within existing direct and instanced rendering budgets', () => {
  const direct = new VectorRenderer(8192)
  const instanced = new VectorRenderer(8192, true)
  for (const kind of ['swarm', 'fission']) {
    const boss = firstWarning(kind)
    boss.damageCore(boss.maxHealth / 2)
    if (boss.phase === 'arrival') next(boss)
    for (let frame = 0; frame < 360; frame++) {
      boss.update(1 / 60, player, 720, 1558)
      assert.ok(boss.parts.length <= 4 && boss.hazards.length <= 3 && boss.bullets.length <= 6)
      if (boss.phase === 'strike') {
        assert.ok(boss.hazards.every(h => !hazardTouches(h, { x: 0, y: -420 }, 18)))
      }
      for (const r of [direct, instanced]) {
        r.begin()
        r.setBlendMode('alpha')
        drawBossOpaqueMasks(r, boss)
        r.setBlendMode('additive')
        drawBoss(r, boss, boss.age, 2)
        const body = r.vertexCount
        drawBossBullets(r, boss.bullets, boss.age)
        if (boss.bullets.length) assert.ok(r.vertexCount > body)
        assert.equal(r.batches.length, 2)
      }
      // The original spiral with all four petals in phase two peaks at 325 instances / 3468 direct vertices.
      assert.ok(instanced.instanceCount <= 325 && direct.vertexCount <= 3468)
    }
  }
})
