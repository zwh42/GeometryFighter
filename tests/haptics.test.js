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

test('super weapon requests one strong short WeChat vibration', () => {
  const calls = []
  const platform = wechatPlatform(function (options) {
    assert.equal(typeof this.createCanvas, 'function')
    calls.push(options)
  })

  platform.vibrateSuperWeapon()

  assert.equal(calls.length, 1)
  assert.equal(calls[0].type, 'heavy')
  assert.doesNotThrow(() => calls[0].fail({ errMsg: 'vibration unavailable' }))
})

test('WeChat haptics cannot interrupt combat when unavailable or rejected', () => {
  for (const vibrateShort of [undefined, () => { throw new Error('unsupported') }, ({ fail }) => fail()]) {
    const platform = wechatPlatform(vibrateShort)
    assert.doesNotThrow(() => platform.vibrateSuperWeapon())
  }
})

test('super weapon requests one 35 ms browser vibration with the navigator receiver', () => {
  const calls = []
  const navigator = {
    vibrate(duration) {
      assert.equal(this, navigator)
      calls.push(duration)
      return true
    }
  }

  webPlatform(navigator).vibrateSuperWeapon()

  assert.deepEqual(calls, [35])
})

test('browser haptics cannot interrupt combat when missing, denied or throwing', () => {
  for (const navigator of [undefined, {}, { vibrate: () => false }, { vibrate: () => { throw new Error('denied') } }]) {
    assert.doesNotThrow(() => webPlatform(navigator).vibrateSuperWeapon())
  }
})
