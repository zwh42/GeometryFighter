'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { WeChatPlatform, WebPlatform } = require('../assets/scripts/platform.ts')

function wechatPlatform(vibrateShort) {
  const previous = globalThis.wx
  try {
    globalThis.wx = { createCanvas: () => ({}), vibrateShort }
    return new WeChatPlatform()
  } finally {
    globalThis.wx = previous
  }
}

function webPlatform(navigator) {
  return new WebPlatform({ navigator }, {}, { style: {} })
}

test('super weapons and ship destruction each request one strong short WeChat vibration', () => {
  const calls = []
  const platform = wechatPlatform(function (options) {
    assert.equal(typeof this.createCanvas, 'function')
    calls.push(options)
  })

  platform.vibrateSuperWeapon()

  assert.equal(calls.length, 1)
  assert.equal(calls[0].type, 'heavy')
  assert.doesNotThrow(() => calls[0].fail({ errMsg: 'vibration unavailable' }))
  platform.vibrateShipDestroyed()
  assert.deepEqual(calls.map(call => call.type), ['heavy', 'heavy'])
})

test('WeChat haptics cannot interrupt combat when unavailable or rejected', () => {
  for (const vibrateShort of [undefined, () => { throw new Error('unsupported') }, ({ fail }) => fail()]) {
    const platform = wechatPlatform(vibrateShort)
    assert.doesNotThrow(() => platform.vibrateSuperWeapon())
    assert.doesNotThrow(() => platform.vibrateShipDestroyed())
  }
})

test('browser haptics request 35 ms for supers and 90 ms for ship destruction', () => {
  const calls = []
  const navigator = {
    userActivation: { hasBeenActive: false },
    vibrate(duration) {
      assert.equal(this, navigator)
      calls.push(duration)
      return true
    }
  }

  const platform = webPlatform(navigator)
  platform.vibrateShipDestroyed()
  assert.deepEqual(calls, [])
  navigator.userActivation.hasBeenActive = true
  platform.vibrateSuperWeapon()
  platform.vibrateShipDestroyed()

  assert.deepEqual(calls, [35, 90])
})

test('browser haptics cannot interrupt combat when missing, denied or throwing', () => {
  for (const navigator of [undefined, {}, { vibrate: () => false }, { vibrate: () => { throw new Error('denied') } }]) {
    const platform = webPlatform(navigator)
    assert.doesNotThrow(() => platform.vibrateSuperWeapon())
    assert.doesNotThrow(() => platform.vibrateShipDestroyed())
  }
})
