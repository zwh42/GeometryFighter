'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { TouchControls } = require('../assets/scripts/touch-controls.ts')
const { TOUCH } = require('../assets/scripts/design-tokens.ts')

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, received ${actual}`)
}

function assertReleased(controls) {
  assert.equal(controls.left.active, false)
  assert.equal(controls.left.id, -1)
  assert.deepEqual(controls.vectors(), { move: { x: 0, y: 0 }, engaged: false })
}

test('changed viewport size or scale releases the stick, repeated values preserve input', () => {
  const controls = new TouchControls()
  controls.resize(720, 1280)
  for (const [width, height, scale] of [[730, 1280, 1], [730, 1310, 1], [730, 1310, 2]]) {
    controls.start({ id: 1, x: -100, y: -100 })
    controls.move({ id: 1, x: -50, y: -100 })
    controls.resize(width, height, scale)
    assertReleased(controls)
    controls.start({ id: 1, x: -100, y: -100 })
    controls.resize(width, height, scale)
    assert.equal(controls.left.active, true)
    controls.end(1)
  }
})

test('a long drag reverses within one stick travel plus the dead zone at every scale', function () {
  for (const scale of [0.5, 1, 2]) {
    const controls = new TouchControls()
    controls.resize(720, 1280, scale)
    controls.start({ id: 1, x: -100, y: -300 })
    const fingerX = -100 + 1000 * scale
    controls.move({ id: 1, x: fingerX, y: -300 })
    close(controls.left.base.x, fingerX - TOUCH.travel * scale)
    close(controls.left.knob.x, fingerX)
    close(controls.vectors().move.x, 1)

    controls.move({ id: 1, x: fingerX - TOUCH.travel * scale, y: -300 })
    close(controls.vectors().move.x, 0)
    controls.move({ id: 1, x: fingerX - (TOUCH.travel + TOUCH.deadZone) * scale, y: -300 })
    close(controls.vectors().move.x, 0)
    controls.move({ id: 1, x: fingerX - (TOUCH.travel + TOUCH.deadZone + 1) * scale, y: -300 })
    close(controls.vectors().move.x, -1 / TOUCH.responseSpan)
    const reversalDistance = (TOUCH.travel + TOUCH.deadZone + TOUCH.responseSpan / 2) * scale
    controls.move({ id: 1, x: fingerX - reversalDistance, y: -300 })
    close(controls.vectors().move.x, -0.5)
    assert.equal(controls.vectors().move.y, 0)
    assert.equal(controls.vectors().engaged, true)
    controls.move({ id: 1, x: fingerX - (TOUCH.travel + TOUCH.deadZone + TOUCH.responseSpan) * scale, y: -300 })
    close(controls.vectors().move.x, -1)
  }
})

test('diagonal long drags advance the base without changing direction or exceeding travel', function () {
  const controls = new TouchControls()
  controls.resize(720, 1280)
  controls.start({ id: 1, x: 0, y: -300 })
  controls.move({ id: 1, x: 600, y: 500 })
  close(controls.left.base.x, 600 - TOUCH.travel * 0.6)
  close(controls.left.base.y, 500 - TOUCH.travel * 0.8)
  close(Math.hypot(controls.left.knob.x - controls.left.base.x, controls.left.knob.y - controls.left.base.y), TOUCH.travel)
  close(controls.vectors().move.x, 0.6)
  close(controls.vectors().move.y, 0.8)
})

test('dead zone, partial strength, center hold and saturation retain their scaled response', function () {
  for (const scale of [0.5, 1, 2]) {
    const controls = new TouchControls()
    controls.resize(720, 1280, scale)
    controls.start({ id: 1, x: 0, y: -100 })
    controls.move({ id: 1, x: TOUCH.deadZone * scale, y: -100 })
    assert.deepEqual(controls.vectors().move, { x: 0, y: 0 })
    controls.move({ id: 1, x: (TOUCH.deadZone + TOUCH.responseSpan / 2) * scale, y: -100 })
    close(controls.vectors().move.x, 0.5)
    controls.move({ id: 1, x: TOUCH.travel * scale, y: -100 })
    close(controls.vectors().move.x, 1)
    controls.move({ id: 1, x: 0, y: -100 })
    assert.deepEqual(controls.vectors().move, { x: 0, y: 0 })
    assert.equal(controls.vectors().engaged, true)
    controls.end(1)
    assertReleased(controls)
  }
})

test('a duplicate finger start preserves the current drag across screen halves', () => {
  const controls = new TouchControls()
  controls.resize(720, 1280)
  controls.start({ id: 1, x: -100, y: -100 })
  controls.move({ id: 1, x: 100, y: -100 })
  controls.start({ id: 1, x: 100, y: -100 })
  assert.equal(controls.left.id, 1)
  close(controls.vectors().move.x, 1)
})

test('the stick ignores upper-screen starts and never steals an already held second finger', function () {
  const controls = new TouchControls()
  controls.resize(720, 1280)
  controls.start({ id: 1, x: -100, y: 100 })
  controls.move({ id: 1, x: -100, y: -100 })
  assertReleased(controls)

  controls.start({ id: 2, x: 100, y: -100 })
  controls.start({ id: 3, x: -100, y: -100 })
  controls.move({ id: 3, x: -200, y: -100 })
  assert.deepEqual(controls.vectors().move, { x: 0, y: 0 })
  assert.equal(controls.left.id, 2)
  controls.move({ id: 2, x: 100, y: 200 })
  close(controls.vectors().move.y, 1)
  controls.end(2)
  controls.move({ id: 3, x: -300, y: -100 })
  assertReleased(controls)
  controls.start({ id: 3, x: -300, y: -100 })
  assert.equal(controls.left.id, 3)
})

test('stick coordinates and the result vector are reused across movement, release and resize', () => {
  const controls = new TouchControls()
  controls.resize(720, 1280)
  const base = controls.left.base
  const knob = controls.left.knob
  const result = controls.vectors()
  const move = result.move
  assert.notEqual(move, new TouchControls().vectors().move)
  controls.start({ id: 1, x: -100, y: -100 })
  controls.move({ id: 1, x: 100, y: -100 })
  assert.equal(controls.vectors(), result)
  close(move.x, 1)
  close(move.y, 0)

  controls.end(1)
  controls.start({ id: 2, x: 0, y: -200 })
  assert.deepEqual(base, { x: 0, y: -200 })
  controls.resize(720, 1440)
  assertReleased(controls)
  assert.equal(controls.left.base, base)
  assert.equal(controls.left.knob, knob)
  assert.equal(controls.vectors(), result)
  assert.equal(result.move, move)
})
