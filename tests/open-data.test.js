'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  STANDINGS_IMAGE,
  TARGET_IMAGE,
  cloudScoreValue,
  createOpenDataRuntime,
  formatScore,
  nextTarget,
  parseFriendRows,
  parseRankingMessage
} = require('../assets/scripts/open-data.ts')
const { SocialLink } = require('../assets/scripts/social.ts')

// A 2D context that only records what was drawn, so a test can read a picture
// back as text.
function recordingContext() {
  const calls = []
  const context = {
    fillStyle: '', font: '', textAlign: '', textBaseline: '',
    clearRect: (...args) => calls.push({ op: 'clearRect', args }),
    fillRect: (...args) => calls.push({ op: 'fillRect', args, fillStyle: context.fillStyle }),
    fillText: (text, x, y) => calls.push({ op: 'fillText', text, x, y, fillStyle: context.fillStyle, align: context.textAlign }),
    beginPath: () => calls.push({ op: 'beginPath' }),
    closePath: () => calls.push({ op: 'closePath' }),
    arc: (...args) => calls.push({ op: 'arc', args }),
    fill: () => calls.push({ op: 'fill' }),
    save: () => calls.push({ op: 'save' }),
    restore: () => calls.push({ op: 'restore' }),
    clip: () => calls.push({ op: 'clip' }),
    drawImage: (image, ...args) => calls.push({ op: 'drawImage', image, args })
  }
  return { context, calls }
}

function friend(name, scores, extra = {}) {
  return {
    nickname: name,
    avatarUrl: '',
    KVDataList: Object.entries(scores).map(([key, score]) => ({
      key,
      value: typeof score === 'string' ? score : JSON.stringify({ wxgame: { score, update_time: 1700000000 }, viewer: extra.viewer ?? '' })
    })),
    ...extra
  }
}

function harness(options = {}) {
  const recorded = recordingContext()
  const canvas = { width: 300, height: 150, getContext: () => recorded.context, createImage: undefined }
  const fetches = []
  const pending = []
  let listener = null
  let clock = 1000
  const runtime = createOpenDataRuntime({
    onMessage(handler) { listener = handler },
    getFriendCloudStorage(request) {
      fetches.push(request.keyList)
      if (options.throwOnFetch) throw new Error('boom')
      options.onFetch?.(request)
    },
    getSharedCanvas: () => canvas
  }, { now: () => clock, schedule: (callback) => pending.push(callback) })
  return {
    runtime, canvas, fetches,
    send: (message) => {
      // The main domain sizes the shared canvas before posting a valid message.
      const view = parseRankingMessage(message)
      if (view) {
        canvas.width = view.width
        canvas.height = view.height
      }
      listener(message)
    },
    flushAll: () => { while (pending.length) pending.shift()() },
    advance: (ms) => { clock += ms },
    // Everything drawn since the previous drain, so each assertion reads one
    // picture rather than the whole history. Labels are the texts longer than
    // one character: an avatar's fallback disc draws a single initial.
    drain: () => {
      const calls = recorded.calls.slice()
      recorded.calls.length = 0
      return { calls, labels: calls.filter((call) => call.op === 'fillText' && call.text.length > 1).map((call) => call.text) }
    }
  }
}

const standings = (key = 'survival', extra = {}) => ({ type: 'ranking', key, width: STANDINGS_IMAGE.width, height: STANDINGS_IMAGE.height, viewer: 'me', challenge: 0, ...extra })
const target = (score, key = 'survival') => ({ type: 'target', key, width: TARGET_IMAGE.width, height: TARGET_IMAGE.height, viewer: 'me', score })
const discInitials = (picture) => picture.calls.filter((call) => call.op === 'fillText' && call.text.length === 1).map((call) => call.text)

test('ranking messages are validated before any drawing', () => {
  assert.deepEqual(parseRankingMessage(standings()), standings())
  assert.deepEqual(parseRankingMessage({ ...standings(), challenge: 4500.9 }), { ...standings(), challenge: 4500 })
  assert.equal(parseRankingMessage({ ...standings(), challenge: -5 }).challenge, 0)
  assert.deepEqual(parseRankingMessage(target(120)), target(120))
  for (const invalid of [
    null, 'ranking', {},
    { ...standings(), key: 'tumblr' },
    { ...standings(), width: 0 },
    { ...standings(), height: Number.POSITIVE_INFINITY },
    { ...standings(), viewer: 7 },
    { ...standings(), type: 'poster' },
    { ...target(120), score: -1 },
    { ...target(120), score: '120' }
  ]) assert.equal(parseRankingMessage(invalid), null)
})

test('the stored value carries the centre-readable score and the viewer token', () => {
  const value = JSON.parse(cloudScoreValue(184250.9, 'viewer-1', 1700000000.7))
  assert.deepEqual(value, { wxgame: { score: 184250, update_time: 1700000000 }, viewer: 'viewer-1' })
  assert.equal(JSON.parse(cloudScoreValue(-5, 'v', 1)).wxgame.score, 0)
  assert.equal(JSON.parse(cloudScoreValue(Number.NaN, 'v', 1)).wxgame.score, 0)
  assert.equal(JSON.parse(cloudScoreValue(2e9, 'v', 1)).wxgame.score, 99999999)
  assert.ok(cloudScoreValue(99999999, 'x'.repeat(80), 1700000000).length < 1024)
})

test('friend rows are sorted best first, filtered to readable scores and tagged with the viewer', () => {
  const rows = parseFriendRows([
    friend('小北', { survival: 8400 }),
    friend('老K', { survival: 36000 }, { viewer: 'me' }),
    friend('阿明', { survival: 1250 }),
    { nickName: '橙子', KVDataList: [{ key: 'survival', value: '{"wxgame":{"score":125000,"update_time":1}}' }] },
    { nickname: '别的榜', KVDataList: [{ key: 'deadline', value: '{"wxgame":{"score":5}}' }] },
    { nickname: '坏数据', KVDataList: [{ key: 'survival', value: 'not json' }] },
    { nickname: '负分', KVDataList: [{ key: 'survival', value: '{"wxgame":{"score":-3}}' }] },
    { nickname: '旧格式', KVDataList: [{ key: 'survival', value: '{"score":60000}' }] },
    friend('同分甲', { survival: 1250 }),
    friend('同分乙', { survival: 1250 }),
    null, 'junk'
  ], 'survival', 'me')

  // Best first; equal scores fall back to code-unit name order.
  assert.deepEqual(rows.map((row) => `${row.name}:${row.score}`), ['橙子:125000', '旧格式:60000', '老K:36000', '小北:8400', '同分乙:1250', '同分甲:1250', '阿明:1250'])
  assert.deepEqual(rows.map((row) => row.self), rows.map((row) => row.name === '老K'))
  assert.equal(parseFriendRows(undefined, 'survival', 'me').length, 0)
  assert.equal(parseFriendRows([friend('匿名', { survival: 10 })], 'survival', '').some((row) => row.self), false, 'without a token nobody is the viewer')
})

test('the next target is the closest score strictly above, never the viewer', () => {
  const rows = parseFriendRows([friend('甲', { survival: 100 }), friend('乙', { survival: 250 }, { viewer: 'me' }), friend('丙', { survival: 300 }), friend('丁', { survival: 900 })], 'survival', 'me')
  assert.equal(nextTarget(rows, 0).name, '甲')
  assert.equal(nextTarget(rows, 100).name, '丙', 'a tie is not a target: it has to be passed')
  assert.equal(nextTarget(rows, 250).name, '丙')
  assert.equal(nextTarget(rows, 300).name, '丁')
  assert.equal(nextTarget(rows, 900), null)
  assert.equal(nextTarget([], 0), null)
})

test('scores are grouped for reading', () => {
  assert.equal(formatScore(0), '0')
  assert.equal(formatScore(1250), '1,250')
  assert.equal(formatScore(184250), '184,250')
  assert.equal(formatScore(99999999), '99,999,999')
  assert.equal(formatScore(12.9), '12')
})

test('a standings view fetches once and draws a ranked, highlighted table', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  assert.deepEqual(run.fetches, [['survival']])
  run.flushAll()
  assert.deepEqual(run.drain().labels, ['正在读取好友排行…'], 'a loading caption shows while the request is out')

  reply.success({ data: [friend('老K', { survival: 36000 }, { viewer: 'me' }), friend('阿明', { survival: 1250 }), friend('小北', { survival: 8400 })] })
  run.flushAll()
  const picture = run.drain()
  assert.equal(run.runtime.state, 'ready')
  assert.deepEqual(run.runtime.rows.map((row) => row.name), ['老K', '小北', '阿明'])
  assert.deepEqual(picture.labels, ['01', '老K', '36,000', '02', '小北', '8,400', '03', '阿明', '1,250', '共 3 位上榜 · 绿色是你'])
  const highlight = picture.calls.filter((call) => call.op === 'fillRect' && call.fillStyle === 'rgba(185, 255, 54, 0.16)')
  assert.equal(highlight.length, 1, 'exactly one row is highlighted')
  assert.equal(highlight[0].args[1], 4, 'the viewer is the top row')
  assert.equal(run.canvas.width, STANDINGS_IMAGE.width)
  assert.equal(run.canvas.height, STANDINGS_IMAGE.height)
})

test('a viewer outside the visible rows still appears, as the last row with their true rank', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.flushAll()
  run.drain()
  // Seven friends, best first, and the viewer is the one at the bottom.
  reply.success({ data: [1, 2, 3, 4, 5, 6, 7].map((index) => friend(`友${index}`, { survival: 1000 * (8 - index) }, { viewer: index === 7 ? 'me' : '' })) })
  run.flushAll()
  const labels = run.drain().labels
  assert.deepEqual(labels.slice(0, 3), ['01', '友1', '7,000'])
  assert.deepEqual(labels.slice(-4), ['07', '友7', '1,000', '共 7 位上榜 · 绿色是你'], 'the seventh friend takes the last row with their real rank')
  assert.ok(!labels.includes('05'), 'the row that no longer fits is dropped')
})

test('empty, denied, failed and unavailable lists each get their own caption', () => {
  const cases = [
    { reply: (request) => request.success({ data: [] }), state: 'empty', caption: ['还没有同玩好友上榜', '把游戏分享给好友，一起比分数'] },
    { reply: (request) => request.fail({ errMsg: 'getFriendCloudStorage:fail auth deny' }), state: 'denied', caption: ['尚未授权好友信息', '右上角「…」→ 设置 中开启后可见'] },
    { reply: (request) => request.fail({ errMsg: 'getFriendCloudStorage:fail system error' }), state: 'failed', caption: ['好友排行暂时不可用'] },
    { reply: (request) => request.fail(), state: 'failed', caption: ['好友排行暂时不可用'] }
  ]
  for (const scenario of cases) {
    let request = null
    const run = harness({ onFetch: (current) => { request = current } })
    run.send(standings())
    run.flushAll()
    assert.deepEqual(run.drain().labels, ['正在读取好友排行…'])
    scenario.reply(request)
    run.flushAll()
    assert.deepEqual(run.drain().labels, scenario.caption, scenario.state)
    assert.equal(run.runtime.state, scenario.state)
  }
  // A storage call that throws fails the list, not the game.
  const throwing = harness({ throwOnFetch: true })
  throwing.send(standings())
  throwing.flushAll()
  assert.equal(throwing.runtime.state, 'failed')
  assert.deepEqual(throwing.drain().labels, ['好友排行暂时不可用'])

  // So does a domain that has no friend storage at all.
  const recorded = recordingContext()
  const withoutStorage = createOpenDataRuntime({ onMessage() {}, getSharedCanvas: () => ({ width: 1, height: 1, getContext: () => recorded.context }) }, { schedule() {} })
  withoutStorage.receive(standings())
  assert.equal(withoutStorage.state, 'failed')
})

test('a challenge target replaces the footer line', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings('expedition', { challenge: 12500 }))
  run.flushAll()
  run.drain()
  reply.success({ data: [friend('阿明', { expedition: 300 })] })
  run.flushAll()
  const labels = run.drain().labels
  assert.equal(labels.at(-1), '挑战目标 12,500')
  assert.ok(!labels.some((text) => text.startsWith('共 ')))
})

test('play never fetches: the target strip waits for a standings view to load the board', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(target(500))
  run.flushAll()
  assert.deepEqual(run.fetches, [], 'no request from a play message')
  assert.equal(run.runtime.state, 'idle')
  assert.deepEqual(run.drain().labels, [], 'and nothing is drawn beyond clearing the canvas')

  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('阿明', { survival: 1250 }), friend('老K', { survival: 36000 }, { viewer: 'me' }), friend('小北', { survival: 8400 })] })
  run.flushAll()
  run.drain()
  run.send(target(500))
  run.flushAll()
  const picture = run.drain()
  assert.deepEqual(picture.labels, ['下一目标', '阿明', '1,250'], 'the strip names the closest friend above the live score')
  assert.deepEqual(discInitials(picture), ['阿'], 'with that friend beside it')
  assert.equal(run.canvas.width, TARGET_IMAGE.width)
  assert.equal(run.canvas.height, TARGET_IMAGE.height)
  assert.deepEqual(run.fetches, [['survival']], 'still the one fetch')
})

test('passing a friend flashes a line, then the next target takes over', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('阿明', { survival: 1250 }), friend('小北', { survival: 8400 }), friend('老K', { survival: 36000 }, { viewer: 'me' })] })
  run.flushAll()
  run.drain()

  const strip = (score) => {
    run.send(target(score))
    run.flushAll()
    return run.drain().labels
  }
  assert.deepEqual(strip(1200), ['下一目标', '阿明', '1,250'])
  assert.deepEqual(strip(1250), ['超越 阿明！'], 'a tie counts as passed')
  // The flash holds for a while, even though the next target is already known.
  assert.deepEqual(strip(3000), ['超越 阿明！'])
  run.advance(2700)
  assert.deepEqual(strip(3000), ['下一目标', '小北', '8,400'], 'once it expires the strip moves on')

  // The last friend passed: a flash, then at the top the strip goes quiet.
  assert.deepEqual(strip(8400), ['超越 小北！'])
  run.advance(2700)
  assert.deepEqual(strip(40000), [], 'nobody left to pass')
  assert.deepEqual(strip(41000), [], 'and it stays quiet')
})

test('a standings view refreshes a stale list but keeps a fresh one', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('阿明', { survival: 1250 })] })
  run.flushAll()
  run.drain()
  run.send(standings())
  run.flushAll()
  assert.equal(run.fetches.length, 1, 'a list younger than a minute is reused')
  run.drain()

  run.advance(61000)
  run.send(standings())
  assert.equal(run.fetches.length, 2, 'an older one is fetched again')
  run.flushAll()
  reply.success({ data: [friend('阿明', { survival: 99 })] })
  run.flushAll()
  run.drain()
  assert.equal(run.runtime.rows[0].score, 99)

  // However old it gets, play keeps serving the list it has.
  run.advance(120000)
  run.send(target(10))
  run.flushAll()
  assert.equal(run.fetches.length, 2)
  assert.deepEqual(run.drain().labels, ['下一目标', '阿明', '99'])
})

test('switching boards drops pass history and ignores a reply for the board left behind', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings('survival'))
  run.flushAll()
  const survivalReply = reply
  run.drain()
  run.send(standings('expedition'))
  run.flushAll()
  assert.deepEqual(run.fetches, [['survival'], ['expedition']])
  assert.deepEqual(run.drain().labels, ['正在读取好友排行…'])

  survivalReply.success({ data: [friend('旧板', { survival: 5000 })] })
  run.flushAll()
  assert.equal(run.runtime.state, 'loading', 'the stale reply changes nothing')
  assert.deepEqual(run.drain().labels, [], 'and draws nothing')

  reply.success({ data: [friend('浪人', { expedition: 700 })] })
  run.flushAll()
  assert.deepEqual(run.runtime.rows.map((row) => row.name), ['浪人'])
  run.drain()

  run.send(target(100, 'survival'))
  run.flushAll()
  assert.equal(run.runtime.state, 'idle', 'nothing is cached for a board that was left')
  assert.deepEqual(run.drain().labels, [])
})

test('a picture is drawn at most once per animation frame however many messages arrive', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.send(standings())
  run.send(standings())
  assert.equal(run.runtime.renderCount, 0)
  run.flushAll()
  assert.equal(run.runtime.renderCount, 1)
  assert.equal(run.drain().calls.filter((call) => call.op === 'clearRect').length, 1)
  reply.success({ data: [friend('阿明', { survival: 1 })] })
  run.flushAll()
  assert.equal(run.runtime.renderCount, 2)
  assert.equal(run.drain().calls.filter((call) => call.op === 'clearRect').length, 1, 'every picture starts from a cleared canvas')
})

test('an avatar that loads redraws, and one that does not falls back to an initial', () => {
  const created = []
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.canvas.createImage = () => {
    const image = { src: '', width: 0, height: 0, onload: null, onerror: null }
    created.push(image)
    return image
  }
  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('有头像', { survival: 50 }, { avatarUrl: 'https://example.test/a.png' }), friend('没头像', { survival: 40 })] })
  run.flushAll()
  assert.equal(created.length, 1, 'one image per distinct avatar URL')
  assert.equal(created[0].src, 'https://example.test/a.png')
  const before = run.drain()
  assert.deepEqual(discInitials(before), ['有', '没'], 'an unloaded avatar shows the first character')
  assert.equal(before.calls.filter((call) => call.op === 'drawImage').length, 0)

  created[0].width = 96
  created[0].height = 96
  const renders = run.runtime.renderCount
  created[0].onload()
  assert.equal(run.runtime.renderCount, renders, 'the redraw waits for the frame')
  run.flushAll()
  assert.equal(run.runtime.renderCount, renders + 1, 'the finished image triggers a redraw')
  const after = run.drain()
  const drawn = after.calls.filter((call) => call.op === 'drawImage')
  assert.equal(drawn.length, 1, 'only the loaded avatar is drawn as an image')
  assert.equal(drawn[0].image, created[0])
  assert.deepEqual(drawn[0].args, [70, 9, 44, 44])
  assert.deepEqual(discInitials(after), ['没'])
  assert.equal(after.calls.filter((call) => call.op === 'clip').length, after.calls.filter((call) => call.op === 'restore').length, 'every avatar clip is undone')
})

test('the main domain sizes its shared canvas before posting to the open data runtime', () => {
  const run = harness()
  const social = new SocialLink({
    ranking: { canvas: run.canvas, postMessage: run.runtime.receive },
    storageGet() { throw new Error('storage unavailable') },
    storageSet() { throw new Error('storage unavailable') }
  })
  assert.match(social.viewer, /^[a-f0-9]{52}$/)
  assert.equal(social.showStandings('survival'), true)
  run.flushAll()
  assert.deepEqual([run.canvas.width, run.canvas.height], [STANDINGS_IMAGE.width, STANDINGS_IMAGE.height])
  assert.ok(run.drain().labels.includes('正在读取好友排行…'))
  social.hideStandings()
  social.beginRun('survival')
  social.setPlaying(true)
  social.refreshTarget(0)
  assert.deepEqual([run.canvas.width, run.canvas.height], [TARGET_IMAGE.width, TARGET_IMAGE.height])
})

test('leaving or reopening a board discards its superseded cloud response', () => {
  const requests = []
  const run = harness({ onFetch: request => requests.push(request) })
  run.send(standings())
  run.send(target(0, 'expedition'))
  requests[0].success({ data: [friend('Old', { survival: 50 })] })
  assert.equal(run.runtime.state, 'idle')
  assert.deepEqual(run.runtime.rows, [])

  run.send(standings())
  run.send(standings('expedition'))
  run.send(standings())
  requests[3].success({ data: [friend('Current', { survival: 300 })] })
  requests[1].success({ data: [friend('Stale', { survival: 100 })] })
  assert.deepEqual(run.runtime.rows.map(row => row.name), ['Current'])
})

test('cloud uploads preserve the newest queued score for every board during a mode switch', async () => {
  const writes = []
  const social = new SocialLink({
    saveRankingScore(key, json) {
      return new Promise(resolve => writes.push({ key, score: JSON.parse(json).wxgame.score, resolve }))
    }
  })
  social.publishScore('survival', 50, true)
  social.publishScore('survival', 100, true)
  social.publishScore('expedition', 250, true)
  social.publishScore('survival', 300, true)
  assert.equal(writes.length, 1)
  for (let index = 0; index < 3; index += 1) {
    writes[index].resolve(true)
    await Promise.resolve()
  }
  assert.deepEqual(writes.map(({ key, score }) => [key, score]), [['survival', 50], ['survival', 300], ['expedition', 250]])
})
