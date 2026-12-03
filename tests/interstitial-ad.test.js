'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { WeChatPlatform, WebPlatform } = require('../assets/scripts/platform.ts')

function makePlatform(createInterstitialAd) {
  const previous = globalThis.wx
  try {
    globalThis.wx = { createCanvas: () => ({}), createInterstitialAd }
    return new WeChatPlatform()
  } finally {
    globalThis.wx = previous
  }
}

function makeAd() {
  return {
    shows: 0,
    show() { this.shows += 1; return Promise.resolve() },
    onClose(listener) { this.close = listener },
    onError(listener) { this.error = listener }
  }
}

test('WeChat initializes one interstitial early and waits for close instead of show completion', async () => {
  const ad = makeAd()
  const creations = []
  const platform = makePlatform(function (options) {
    assert.equal(typeof this.createCanvas, 'function')
    creations.push(options)
    return ad
  })
  assert.deepEqual(creations, [{ adUnitId: 'adunit-9e8d80cc06b9d374' }])
  assert.equal(ad.shows, 0)

  let finished = false
  const pending = platform.showInterstitialAd()
  pending.then(() => { finished = true })
  assert.equal(platform.showInterstitialAd(), pending)
  await Promise.resolve()
  assert.equal(ad.shows, 1)
  assert.equal(finished, false)
  ad.close()
  await pending
  assert.equal(finished, true)

  const next = platform.showInterstitialAd()
  assert.equal(ad.shows, 2)
  assert.equal(creations.length, 1)
  ad.close()
  await next
})

test('missing APIs and initialization failures leave the game usable', async t => {
  const errors = t.mock.method(console, 'error', () => {})
  await makePlatform(undefined).showInterstitialAd()
  await makePlatform(() => { throw new Error('unavailable') }).showInterstitialAd()
  assert.equal(errors.mock.callCount(), 1)
  const web = new WebPlatform({}, {}, { style: {} })
  assert.equal(web.showInterstitialAd, undefined)
})

test('show rejection, synchronous failure and SDK errors release callers without retrying', async t => {
  t.mock.method(console, 'error', () => {})
  for (const failure of ['reject', 'throw', 'event']) {
    const ad = makeAd()
    ad.show = () => {
      ad.shows += 1
      if (failure === 'throw') throw new Error('unsupported')
      if (failure === 'reject') return Promise.reject(new Error('no fill or frequency limit'))
      ad.error({ errCode: 1004, errMsg: 'no suitable ad' })
      return Promise.resolve()
    }
    const platform = makePlatform(() => ad)
    await platform.showInterstitialAd()
    assert.equal(ad.shows, 1)

    ad.show = () => { ad.shows += 1; return Promise.resolve() }
    const next = platform.showInterstitialAd()
    assert.equal(ad.shows, 2)
    ad.close()
    await next
  }
})

test('preload errors are handled and a later SDK error releases an outstanding display', async t => {
  t.mock.method(console, 'error', () => {})
  const ad = makeAd()
  const platform = makePlatform(() => ad)
  assert.doesNotThrow(() => ad.error({ errCode: 1004 }))
  const pending = platform.showInterstitialAd()
  await Promise.resolve()
  ad.error({ errCode: 1003 })
  await pending
  assert.equal(ad.shows, 1)
})

test('a late show rejection cannot release the next interstitial', async t => {
  t.mock.method(console, 'error', () => {})
  const ad = makeAd()
  let rejectFirst
  ad.show = () => new Promise((resolve, reject) => { rejectFirst = reject })
  const platform = makePlatform(() => ad)
  const first = platform.showInterstitialAd()
  ad.close()
  await first

  ad.show = () => Promise.resolve()
  let finished = false
  const second = platform.showInterstitialAd()
  second.then(() => { finished = true })
  rejectFirst(new Error('late rejection'))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(finished, false)
  assert.equal(platform.showInterstitialAd(), second)
  ad.close()
  await second
  assert.equal(finished, true)
})
