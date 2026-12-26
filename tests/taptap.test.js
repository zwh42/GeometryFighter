'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { TapRewardedVideo } = require('../assets/scripts/taptap-ad.ts')
const { ReviveEligibility } = require('../assets/scripts/revive.ts')
const { GeometryWorld, GAME_MODES } = require('../assets/scripts/simulation.ts')
const { BossFight } = require('../assets/scripts/boss-run.ts')

function videoFixture() {
  const ad = {
    onError(fn) { this.error = fn },
    onClose(fn) { this.close = fn },
    onLoad(fn) { this.loaded = fn },
    async show() { this.shows++ },
    async load() { this.loaded() },
    shows: 0
  }
  const video = new TapRewardedVideo(() => ad)
  video.prepare()
  return { ad, video }
}

test('TapTap uses one video and only grants on an explicit completed close', async () => {
  const { ad, video } = videoFixture()
  assert.equal(video.ready, false)
  for (const isEnded of [undefined, 'true', false, true]) {
    ad.loaded()
    assert.equal(video.ready, true)
    const result = video.show()
    assert.deepEqual(await video.show(), {ended:false})
    ad.close(isEnded === undefined ? undefined : { isEnded })
    ad.close({ isEnded: true })
    assert.deepEqual(await result, {ended:isEnded === true})
    assert.equal(video.ready, false)
  }
  assert.equal(ad.shows, 4)
})

test('TapTap recovers on the next run after no fill or a failed show', async () => {
  const { ad, video } = videoFixture()
  ad.error()
  assert.equal(video.ready, false)
  video.prepare()
  assert.equal(video.ready, true)
  for (const failure of ['throw', 'reject', 'event']) {
    ad.show = () => {
      if (failure === 'throw') throw Error('unavailable')
      if (failure === 'reject') return Promise.reject(Error('no fill'))
      ad.error()
      return Promise.resolve()
    }
    assert.deepEqual(await video.show(), {ended:false})
    video.prepare()
    assert.equal(video.ready, true)
  }
})

test('missing close times out without a reward and quarantines late callbacks', async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const { ad, video } = videoFixture()
  ad.loaded()
  const pending = video.show()
  t.mock.timers.tick(180000)
  assert.deepEqual(await pending, {ended:false})
  ad.close({isEnded:true})
  ad.loaded()
  video.prepare()
  assert.equal(video.ready, false)
})

test('first launch protects 60 combat seconds and the whole first sector, surviving retries', () => {
  let prepared = 0
  const storage = new Map()
  const platform = { showRewardedAd: async () => ({ended:true}), prepareRewardedAd: () => prepared++,
    storageGet: key => storage.get(key), storageSet: (key, value) => storage.set(key, value) }
  const eligibility = new ReviveEligibility(platform)
  eligibility.advance(43,1)
  eligibility.beginRun()
  eligibility.advance(16,0)
  assert.equal(prepared, 0)
  eligibility.advance(1.01,0)
  eligibility.advance(10,1)
  assert.equal(prepared, 1)
  new ReviveEligibility(platform).advance(0,0)
  assert.equal(prepared, 2)
  storage.clear()
  new ReviveEligibility(platform).advance(90,0)
  assert.equal(prepared, 2)
})

test('revival preserves the boss and route, waits for steering and cannot be repeated at 30/60/120 Hz', () => {
  assert.deepEqual(GAME_MODES, ['expedition'])
  for (const hz of [30,60,120]) {
    const w = new GeometryWorld()
    w.reset(17)
    const run = w.expedition
    const boss = run.boss = new BossFight('gate','#ff48ed',1)
    boss.layout(w.width,w.height,1)
    boss.health -= 10
    const hp = boss.health
    w.player.invulnerable = 0
    w.takePlayerHit(w.maxHull)
    const controls = {move:{x:0,y:0},aim:{x:0,y:0},engaged:false}
    assert.equal(w.revive(), false)
    for (let i=0;i<Math.ceil(1.15*hz);i++) w.update(1/hz,controls)
    assert.equal(w.revive(), true)
    for (let i=0;i<hz;i++) w.update(1/hz,controls)
    assert.equal(w.player.invulnerable, 3)
    assert.equal(w.expedition.boss, boss)
    assert.equal(boss.health, hp)
    // Isolate the grace timer from a fresh hit on the exact frame it expires.
    boss.hitDamage = () => 0
    controls.engaged = true
    for (let i=0;i<hz*3;i++) w.update(1/hz,controls)
    assert.equal(w.player.invulnerable, 0)
    w.takePlayerHit(w.maxHull)
    w.update(0,controls,null,1.15)
    assert.equal(w.state, 'gameover')
    assert.equal(w.revive(), false)
  }
})
