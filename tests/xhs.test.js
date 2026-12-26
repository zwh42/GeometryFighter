'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { openSession, containerMetrics, XHS_TRACKS } = require('../assets/scripts/xhs-platform.ts')
const { MUSIC_TRACKS } = require('../assets/scripts/synth.ts')
const { LocalLeaderboard } = require('../assets/scripts/leaderboard.ts')
const { setImmediate: drain } = require('node:timers/promises')

const options = buildVersion => ({ miniToolEnv: { buildVersion } })

test('XHS bridge restores scores before play and serializes saves in order', async () => {
  let data = ''
  const writes = []
  const host = { miniTool: {
    async getLaunchOptions() { return options('9553100') },
    async getStorage() { return { data } },
    async setStorage(item) {
      await drain()
      data = item.data
      writes.push(data)
    }
  } }
  const session = await openSession(host, assert.fail)
  assert.equal(session.client, 9553)
  const board = new LocalLeaderboard({ storageGet: session.get, storageSet: session.set })
  board.beginRun('expedition')
  board.record(725)
  await drain()
  session.set('tutorial', '1')
  await drain()
  await drain()
  assert.ok(writes.length >= 2)
  const next = await openSession(host, assert.fail)
  const restored = new LocalLeaderboard({ storageGet: next.get, storageSet: next.set })
  assert.equal(restored.snapshot('expedition').entries[0].score, 725)
  assert.equal(next.get('tutorial'), '1')
})

test('XHS never overwrites unreadable or unsupported saves', async () => {
  for (const [version, data] of [[9459999, ''], [undefined, ''], [9500000, '{'], [9500000, '[]'], [9500000, null]]) {
    let warned = 0, writes = 0
    const session = await openSession({ launchOptions: options(version), miniTool: {
      async getStorage() { if (data === null) throw Error('unavailable'); return { data } },
      async setStorage() { writes++ }
    } }, () => { warned++ })
    session.set('score', '123')
    await drain()
    assert.equal(session.get('score'), '123')
    assert.equal(warned, 1)
    assert.equal(writes, 0)
  }
})

test('XHS uses native safe areas and caps drawing resolution', () => {
  const metrics = containerMetrics({ width: 390, height: 844, safeTop: 12, safeBottom: 0, pixelRatio: 3 }, {
    windowHeight: 844, safeArea: { top: 47, bottom: 810 },
    menuButtons: { capsule: { width: 86, height: 32, bottom: 88 }, share: null }
  })
  assert.equal(metrics.safeTop, 47)
  assert.equal(metrics.menuBottom, 88)
  assert.equal(metrics.safeBottom, 34)
  assert.equal(metrics.pixelRatio, 1.5)
  assert.ok(XHS_TRACKS.length >= 3 && XHS_TRACKS.every(track => MUSIC_TRACKS.includes(track)))
})

test('XHS tipping requires a supported client, enabled release and API, with no double calls', async () => {
  const { authorReward } = require('../assets/scripts/xhs-platform.ts')
  let calls = 0, warnings = 0
  const api = { async rewardAuthor() { calls++; await drain(); if (calls === 1) throw Error('offline') } }
  assert.equal(authorReward({ client: 9532, api }, true, assert.fail), undefined)
  assert.equal(authorReward({ client: 9533, api }, false, assert.fail), undefined)
  assert.equal(authorReward({ client: 9533, api: {} }, true, assert.fail), undefined)
  const tip = authorReward({ client: 9533, api }, true, () => { warnings++ })
  assert.equal(calls, 0)
  await Promise.all([tip(), tip()])
  assert.equal(calls, 1)
  assert.equal(warnings, 1)
  await tip()
  assert.equal(calls, 2)
})
