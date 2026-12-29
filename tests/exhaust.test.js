'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { ExhaustEmitter } = require('../assets/scripts/exhaust.ts')

function player() { return { x: 0, y: 0, vx: 300, vy: 0, alive: true } }

test('exhaust stays bounded and reuses its pool through movement and fading', () => {
  const emitter = new ExhaustEmitter()
  const pool = new Set(emitter.sparks)
  const ship = player()
  for (let frame = 0; frame < 1200; frame++) {
    ship.x += ship.vx / 120
    emitter.update(1/120, ship, true, 2, 1)
    assert.ok(emitter.count <= 256)
  }
  assert.ok(emitter.count > 100)
  assert.ok(emitter.sparks.slice(0, emitter.count).every(s => s.x < ship.x && s.vx < 0))
  assert.ok(emitter.sparks.every(s => pool.has(s)))
  const frozen = JSON.stringify(emitter.sparks)
  emitter.update(0, ship, false, 2, 1)
  assert.equal(JSON.stringify(emitter.sparks), frozen)
  ship.vx = 0
  for (let frame = 0; frame < 120; frame++) emitter.update(1/120, ship, true, 2, 1)
  assert.equal(emitter.count, 0)
  assert.equal(emitter.strength, 0)
})

test('teleport and death do not stretch new exhaust across the arena', () => {
  const emitter = new ExhaustEmitter()
  const ship = player()
  emitter.update(1/30, ship, true, 2, 1)
  ship.x = 900
  emitter.update(1/30, ship, true, 2, 1)
  assert.ok(emitter.sparks.slice(0, emitter.count).every(s => s.x < 0 || s.x > 850))
  ship.alive = false
  const count = emitter.count
  emitter.update(1/30, ship, true, 2, 1)
  assert.equal(emitter.strength, 0)
  assert.equal(emitter.count, count)
  emitter.reset()
  assert.equal(emitter.count, 0)
  ship.alive = true
  ship.x = -900
  emitter.update(1/30, ship, true, 2, 1)
  assert.ok(emitter.sparks.slice(0, emitter.count).every(s => s.x < -900))
})

test('emission count follows elapsed time and quality instead of frame rate', () => {
  const counts = []
  for (const hz of [30, 60, 120]) {
    const emitter = new ExhaustEmitter()
    const ship = player()
    for (let frame = 0; frame < hz / 5; frame++) emitter.update(1/hz, ship, true, 2, 1)
    counts.push(emitter.count)
  }
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1)
  const low = new ExhaustEmitter()
  for (let frame = 0; frame < 12; frame++) low.update(1/60, player(), true, 0, 1)
  assert.ok(low.count < counts[1] / 2)
})

test('boost exhaust is wider and travels farther while keeping its fixed pool on every quality tier', () => {
  for (const quality of [0, 1, 2]) {
    const normal = new ExhaustEmitter()
    const boosted = new ExhaustEmitter()
    const pool = new Set(boosted.sparks)
    const ship = player()
    for (let frame = 0; frame < 24; frame++) {
      ship.x += ship.vx / 60
      normal.update(1 / 60, ship, true, quality, 1)
      boosted.update(1 / 60, ship, true, quality, 1, true)
    }
    const average = (emitter, key) => emitter.sparks.slice(0, emitter.count).reduce((sum, spark) => sum + Math.abs(spark[key]), 0) / emitter.count
    assert.ok(boosted.boost > 0.99)
    assert.ok(average(boosted, 'width') > average(normal, 'width') * 1.25)
    assert.ok(average(boosted, 'vx') > average(normal, 'vx') * 1.3)
    const frozen = JSON.stringify(boosted)
    boosted.update(0, ship, true, quality, 1, false)
    assert.equal(JSON.stringify(boosted), frozen)
    for (let frame = 0; frame < 300; frame++) boosted.update(1 / 60, ship, true, quality, 1, true)
    assert.ok(boosted.count <= 256)
    assert.ok(boosted.sparks.every(spark => pool.has(spark)))
    for (let frame = 0; frame < 30; frame++) boosted.update(1 / 60, ship, true, quality, 1, false)
    assert.ok(boosted.boost < 0.001)
    boosted.reset()
    assert.equal(boosted.boost, 0)
  }
})

test('modeled engines follow the tail through a strafe and both nacelles emit without a larger pool', () => {
  const e = new ExhaustEmitter(), p = { ...player(), angle: Math.PI / 2 }
  e.update(1 / 30, p, true, 2, 1, false, 33, 10)
  assert.ok(Math.abs(e.x) < 1e-6)
  assert.equal(e.y, -33)
  const first = e.sparks.slice(0, e.count)
  assert.ok(first.every(s => s.vy < 0 && Math.abs(s.x) >= 7.5))
  assert.ok(first.some(s => s.x < 0) && first.some(s => s.x > 0))
  p.angle = -Math.PI / 2
  e.update(1 / 30, p, true, 2, 1, false, 33, 10)
  assert.ok(e.sparks.slice(first.length, e.count).every(s => s.y === 33 && s.vy > 0))
  assert.equal(e.sparks.length, 256)
})
