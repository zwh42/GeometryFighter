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
    fillText: (text, x, y) => calls.push({ op: 'fillText', text, x, y, fillStyle: context.fillStyle, align: context.textAlign, font: context.font }),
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
    getUserInfo: options.getUserInfo,
    getUserCloudStorage: options.getUserCloudStorage,
    setUserCloudStorage: options.setUserCloudStorage,
    getSharedCanvas: () => canvas
  }, { now: () => clock, schedule: (callback) => pending.push(callback) })
  return {
    runtime, canvas, fetches,
    send: (message) => {
      // The main domain sizes the shared canvas before posting a valid message.
      const view = parseRankingMessage(message)
      if (view && view.type !== 'publish') {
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

const standings = (key = 'expedition', extra = {}) => ({ type: 'ranking', key, width: STANDINGS_IMAGE.width, height: STANDINGS_IMAGE.height, viewer: 'me', challenge: 0, ...extra })
const target = (score, key = 'expedition') => ({ type: 'target', key, width: TARGET_IMAGE.width, height: TARGET_IMAGE.height, viewer: 'me', score })
const discInitials = (picture) => picture.calls.filter((call) => call.op === 'fillText' && call.text.length === 1).map((call) => call.text)

test('changing ranking fonts redraws mixed-script names and aligned scores without another cloud read', () => {
  const name = '像素Arcade Pilot 🚀'
  const board = harness({ onFetch: request => request.success({ data: [
    { nickname: name, KVDataList: [{ key: 'forge', value: cloudScoreValue(98765432, '', 1) }] }
  ] }) })
  board.send(standings('forge'))
  board.flushAll()
  board.drain()
  board.send({ type: 'ranking-fonts', body: 'Pixelify Sans SemiBold', mono: 'VT323', chinese: 'Noto Sans SC Game' })
  board.flushAll()
  const { calls } = board.drain()
  assert.match(calls.find(call => call.text === name).font, /"Noto Sans SC Game".*PingFang SC/)
  assert.match(calls.find(call => call.text === '98,765,432').font, /"VT323"/)
  assert.deepEqual(board.fetches, [['forge']])
})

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
    friend('小北', { expedition: 8400 }),
    friend('老K', { expedition: 36000 }, { viewer: 'me' }),
    friend('阿明', { expedition: 1250 }),
    { nickName: '橙子', KVDataList: [{ key: 'expedition', value: '{"wxgame":{"score":125000,"update_time":1}}' }] },
    { nickname: '别的榜', KVDataList: [{ key: 'deadline', value: '{"wxgame":{"score":5}}' }] },
    { nickname: '坏数据', KVDataList: [{ key: 'expedition', value: 'not json' }] },
    { nickname: '负分', KVDataList: [{ key: 'expedition', value: '{"wxgame":{"score":-3}}' }] },
    { nickname: '旧格式', KVDataList: [{ key: 'expedition', value: '{"score":60000}' }] },
    friend('同分甲', { expedition: 1250 }),
    friend('同分乙', { expedition: 1250 }),
    null, 'junk'
  ], 'expedition', 'me')

  // Best first; equal scores fall back to code-unit name order.
  assert.deepEqual(rows.map((row) => `${row.name}:${row.score}`), ['橙子:125000', '旧格式:60000', '老K:36000', '小北:8400', '同分乙:1250', '同分甲:1250', '阿明:1250'])
  assert.deepEqual(rows.map((row) => row.self), rows.map((row) => row.name === '老K'))
  assert.equal(parseFriendRows(undefined, 'expedition', 'me').length, 0)
  assert.equal(parseFriendRows([friend('匿名', { expedition: 10 })], 'expedition', '').some((row) => row.self), false, 'without a token nobody is the viewer')
})

test('the next target is the closest score still to beat, never the viewer', () => {
  const rows = parseFriendRows([friend('甲', { expedition: 100 }), friend('乙', { expedition: 250 }, { viewer: 'me' }), friend('丙', { expedition: 300 }), friend('丁', { expedition: 900 })], 'expedition', 'me')
  assert.equal(nextTarget(rows, 0).name, '甲')
  assert.equal(nextTarget(rows, 100).name, '甲', 'a tied opponent still needs to be passed')
  assert.equal(nextTarget(rows, 250).name, '丙')
  assert.equal(nextTarget(rows, 300).name, '丙')
  assert.equal(nextTarget(rows, 901), null)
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
  assert.deepEqual(run.fetches, [['expedition']])
  run.flushAll()
  assert.deepEqual(run.drain().labels, ['正在加载好友成绩…'], 'a loading caption shows while the request is out')

  reply.success({ data: [friend('老K', { expedition: 36000 }, { viewer: 'me' }), friend('阿明', { expedition: 1250 }), friend('小北', { expedition: 8400 })] })
  run.flushAll()
  const picture = run.drain()
  assert.equal(run.runtime.state, 'ready')
  assert.deepEqual(run.runtime.rows.map((row) => row.name), ['老K', '小北', '阿明'])
  assert.deepEqual(picture.labels, ['01', '老K', '36,000', '02', '小北', '8,400', '03', '阿明', '1,250', '共 3 位玩家 · 绿色为你的成绩'])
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
  reply.success({ data: [1, 2, 3, 4, 5, 6, 7].map((index) => friend(`友${index}`, { expedition: 1000 * (8 - index) }, { viewer: index === 7 ? 'me' : '' })) })
  run.flushAll()
  const labels = run.drain().labels
  assert.deepEqual(labels.slice(0, 3), ['01', '友1', '7,000'])
  assert.deepEqual(labels.slice(-4), ['07', '友7', '1,000', '共 7 位玩家 · 绿色为你的成绩'], 'the seventh friend takes the last row with their real rank')
  assert.ok(!labels.includes('05'), 'the row that no longer fits is dropped')
})

test('empty, denied, failed and unavailable lists each get their own caption', () => {
  const cases = [
    { reply: (request) => request.success({ data: [] }), state: 'empty', caption: ['暂无好友成绩。', '分享游戏，邀请好友比拼。'] },
    { reply: (request) => request.fail({ errMsg: 'getFriendCloudStorage:fail auth deny' }), state: 'denied', caption: ['尚未允许访问好友关系。', '请打开右上角「…」→「设置」授权。'] },
    { reply: (request) => request.fail({ errMsg: 'getFriendCloudStorage:fail system error' }), state: 'failed', caption: ['暂时无法读取好友成绩。'] },
    { reply: (request) => request.fail(), state: 'failed', caption: ['暂时无法读取好友成绩。'] }
  ]
  for (const scenario of cases) {
    let request = null
    const run = harness({ onFetch: (current) => { request = current } })
    run.send(standings())
    run.flushAll()
    assert.deepEqual(run.drain().labels, ['正在加载好友成绩…'])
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
  assert.deepEqual(throwing.drain().labels, ['暂时无法读取好友成绩。'])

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
  assert.equal(labels.at(-1), '挑战目标 12,500 分')
  assert.ok(!labels.some((text) => text.includes('位玩家')))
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
  reply.success({ data: [friend('阿明', { expedition: 1250 }), friend('老K', { expedition: 36000 }, { viewer: 'me' }), friend('小北', { expedition: 8400 })] })
  run.flushAll()
  run.drain()
  run.send(target(500))
  run.flushAll()
  const picture = run.drain()
  assert.deepEqual(picture.labels, ['追赶', '阿明', '1,250'], 'the strip names the closest friend above the live score')
  assert.deepEqual(discInitials(picture), ['阿'], 'with that friend beside it')
  assert.equal(run.canvas.width, TARGET_IMAGE.width)
  assert.equal(run.canvas.height, TARGET_IMAGE.height)
  assert.deepEqual(run.fetches, [['expedition']], 'still the one fetch')
})

test('passing a friend flashes a line, then the next target takes over', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('阿明', { expedition: 1250 }), friend('小北', { expedition: 8400 }), friend('老K', { expedition: 36000 }, { viewer: 'me' })] })
  run.flushAll()
  run.drain()

  const strip = (score) => {
    run.send(target(score))
    run.flushAll()
    return run.drain().labels
  }
  assert.deepEqual(strip(1200), ['追赶', '阿明', '1,250'])
  assert.deepEqual(strip(1250), ['并列', '阿明', '1,250'], 'a tie shares the rank')
  // The flash holds for a while, even though the next target is already known.
  assert.deepEqual(strip(3000), ['已超越 阿明！'])
  run.advance(2700)
  assert.deepEqual(strip(3000), ['追赶', '小北', '8,400'], 'once it expires the strip moves on')

  // The last friend passed: a flash, then at the top the strip goes quiet.
  assert.deepEqual(strip(8401), ['已超越 小北！'])
  run.advance(2700)
  assert.deepEqual(strip(40000), [], 'nobody left to pass')
  assert.deepEqual(strip(41000), [], 'and it stays quiet')
})

test('a standings view refreshes a stale list but keeps a fresh one', () => {
  let reply = null
  const run = harness({ onFetch: (request) => { reply = request } })
  run.send(standings())
  run.flushAll()
  reply.success({ data: [friend('阿明', { expedition: 1250 })] })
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
  reply.success({ data: [friend('阿明', { expedition: 99 })] })
  run.flushAll()
  run.drain()
  assert.equal(run.runtime.rows[0].score, 99)

  // However old it gets, play keeps serving the list it has.
  run.advance(120000)
  run.send(target(10))
  run.flushAll()
  assert.equal(run.fetches.length, 2)
  assert.deepEqual(run.drain().labels, ['追赶', '阿明', '99'])
})

test('retired modes cannot request cloud standings or targets', () => {
  const run = harness()
  for (const key of ['survival', 'deadline', 'pacifism']) {
    run.send(standings(key))
    run.send(target(100, key))
  }
  run.flushAll()
  assert.deepEqual(run.fetches, [])
  assert.equal(run.runtime.state, 'idle')

  run.send(standings())
  run.flushAll()
  assert.deepEqual(run.fetches, [['expedition']])
  assert.deepEqual(run.drain().labels, ['正在加载好友成绩…'])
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
  reply.success({ data: [friend('阿明', { expedition: 1 })] })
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
  reply.success({ data: [friend('有头像', { expedition: 50 }, { avatarUrl: 'https://example.test/a.png' }), friend('没头像', { expedition: 40 })] })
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
  assert.equal(social.showStandings('expedition'), true)
  run.flushAll()
  assert.deepEqual([run.canvas.width, run.canvas.height], [STANDINGS_IMAGE.width, STANDINGS_IMAGE.height])
  assert.ok(run.drain().labels.includes('正在加载好友成绩…'))
  social.hideStandings()
  social.beginRun('expedition')
  social.setPlaying(true)
  social.refreshTarget(0)
  assert.deepEqual([run.canvas.width, run.canvas.height], [TARGET_IMAGE.width, TARGET_IMAGE.height])
})

test('an expedition board retry ignores a superseded cloud response', () => {
  const requests = []
  const run = harness({ onFetch: request => requests.push(request) })
  run.send(standings())
  requests[0].fail({ errMsg: 'unavailable' })
  run.send(standings())
  requests[1].success({ data: [friend('Current', { expedition: 300 })] })
  requests[0].success({ data: [friend('Stale', { expedition: 100 })] })
  assert.deepEqual(run.runtime.rows.map(row => row.name), ['Current'])
})

test('cloud uploads compare against WeChat before writing, preserve the highest queued score, and refresh the board', async () => {
  const reads = []
  const writes = []
  const requests = []
  const run = harness({
    getUserCloudStorage: (request) => reads.push(request),
    setUserCloudStorage: (request) => writes.push(request),
    onFetch: (request) => requests.push(request)
  })
  const social = new SocialLink({
    ranking: { canvas: run.canvas, postMessage: run.runtime.receive },
    storageGet: () => '', storageSet() {}
  })
  social.showStandings('expedition')
  requests[0].success({ data: [] })
  social.publishScore('expedition', 50)
  social.publishScore('survival', 1250)
  social.publishScore('deadline', 2000)
  social.publishScore('expedition', 300)
  social.publishScore('expedition', 100)
  assert.deepEqual(reads.map(read => read.keyList), [['expedition']])
  assert.equal(run.canvas.height, STANDINGS_IMAGE.height)
  const existing = friend('原纪录', { expedition: 250 }, { viewer: 'other-install' })
  reads[0].success(existing)
  await Promise.resolve()
  assert.equal(writes.length, 0, 'a new install cannot replace a higher score')
  assert.equal(reads.length, 2)
  reads[1].success(existing)
  await Promise.resolve()
  assert.equal(writes.length, 1)
  assert.equal(JSON.parse(writes[0].KVDataList[0].value).wxgame.score, 300)
  assert.equal(requests.length, 1, 'identifying the old token reuses the authorized list')
  writes[0].success()
  await Promise.resolve()
  assert.equal(requests.length, 2, 'the confirmed write refreshes the board')
  requests[1].success({ data: [friend('新纪录', { expedition: 300 }, { viewer: social.viewer })] })
  requests[0].success({ data: [] })
  assert.deepEqual(run.runtime.rows.map(({ score, self }) => [score, self]), [[300, true]])
})

test('opening standings can refresh an empty cache and retry a failed sync', async () => {
  const reads = []
  const writes = []
  const run = harness({
    getUserCloudStorage: (request) => reads.push(request),
    setUserCloudStorage: (request) => writes.push(request),
    onFetch: (request) => request.success({ data: [] })
  })
  const candidate = { type: 'publish', key: 'expedition', viewer: 'me', score: 90 }
  run.send(standings())
  run.send(candidate)
  reads[0].fail()
  await Promise.resolve()
  assert.equal(writes.length, 0)
  run.send({ ...candidate, score: 70 })
  run.send(standings('expedition', { refresh: true }))
  assert.equal(run.fetches.length, 2)
  reads[1].success({ KVDataList: [] })
  await Promise.resolve()
  assert.equal(JSON.parse(writes[0].KVDataList[0].value).wxgame.score, 90)
  writes[0].fail()
  await Promise.resolve()
  run.send(candidate)
  assert.equal(reads.length, 3)
})

test('two simulated WeChat friends see each other on separate boards, including after an install change', async () => {
  const storage = new Map()
  const afterCallbacks = () => new Promise(resolve => setImmediate(resolve))
  const client = (id, token) => {
    const other = id === 'A' ? 'B' : 'A'
    const keyFor = (account, key) => account + '/' + key
    const run = harness({
      getUserInfo: ({ openIdList, success }) => {
        assert.deepEqual(openIdList, ['selfOpenId'])
        success({ data: [{ openId: id, nickName: 'Pilot ' + id }] })
      },
      getUserCloudStorage: ({ keyList: [key], success }) => {
        const value = storage.get(keyFor(id, key))
        success({ KVDataList: value === undefined ? [] : [{ key, value }] })
      },
      setUserCloudStorage: ({ KVDataList: [entry], success }) => {
        storage.set(keyFor(id, entry.key), entry.value)
        success()
      },
      onFetch: ({ keyList: [key], success }) => {
        const value = storage.get(keyFor(other, key))
        success({ data: value === undefined ? [] : [friend('Pilot ' + other, { [key]: value }, { openid: other })] })
      }
    })
    return {
      publish: (key, score) => run.send({ type: 'publish', key, score, viewer: token }),
      async board(key) {
        run.send(standings(key, { viewer: token, refresh: true }))
        await afterCallbacks()
        return run.runtime.rows.map(row => [row.name, row.score, row.self])
      }
    }
  }
  const a = client('A', 'first-device')
  const b = client('B', 'second-player')
  assert.deepEqual(await a.board('forge'), [])
  assert.equal(storage.size, 0, 'browsing alone never creates a record')
  a.publish('forge', 1250)
  a.publish('expedition', 75)
  b.publish('forge', 1700)
  b.publish('expedition', 0)
  await afterCallbacks()
  assert.deepEqual(await a.board('forge'), [['Pilot B', 1700, false], ['Pilot A', 1250, true]])
  assert.deepEqual(await b.board('forge'), [['Pilot B', 1700, true], ['Pilot A', 1250, false]])
  assert.deepEqual(await a.board('expedition'), [['Pilot A', 75, true], ['Pilot B', 0, false]])
  const reinstalled = client('A', 'new-device')
  reinstalled.publish('forge', 90)
  assert.deepEqual(await reinstalled.board('forge'), [['Pilot B', 1700, false], ['Pilot A', 1250, true]])
  reinstalled.publish('forge', 2200)
  await afterCallbacks()
  assert.deepEqual(await b.board('forge'), [['Pilot A', 2200, false], ['Pilot B', 1700, true]])
  assert.deepEqual(await a.board('forge'), [['Pilot A', 2200, true], ['Pilot B', 1700, false]])
})

test('ties share a place, and a stable account ID collapses duplicate self rows even with no install token', () => {
  const run = harness({
    getUserInfo: ({ success }) => success({ data: [{ openId: 'self', nickName: 'Self' }] }),
    onFetch: ({ success }) => success({ data: [
      friend('Twin', { forge: 80 }, { openid: 'friend' }),
      friend('Twin', { forge: 80 }, { openId: 'self' }),
      friend('Old', { forge: 50 }, { openid: 'self' }),
      friend('Later', { forge: 40 }, { openid: 'last' })
    ] })
  })
  run.send(standings('forge'))
  run.flushAll()
  assert.deepEqual(run.runtime.rows.map(r => [r.score, r.self]), [[80, false], [80, true], [40, false]])
  const ranks = run.drain().calls.filter(call => call.op === 'fillText' && call.align === 'center' && /^\d{2}$/.test(call.text))
  assert.deepEqual(ranks.map(call => call.text), ['01', '01', '03'])
})

test('switching boards isolates late callbacks, and a stalled friend read can be retried in place', () => {
  const requests = []
  const run = harness({ onFetch: req => requests.push(req) })
  run.send(standings('expedition'))
  run.send(standings('forge'))
  run.send(standings('forge', { refresh: true }))
  assert.equal(requests.length, 2)
  run.advance(10001)
  run.send(standings('forge', { refresh: true }))
  requests[2].success({ data: [friend('New', { forge: 440 })] })
  requests[1].fail({ errMsg: 'auth deny' })
  requests[0].success({ data: [friend('Old', { expedition: 900 })] })
  assert.deepEqual(run.runtime.rows.map(r => r.score), [440])
  run.send(target(0, 'expedition'))
  assert.deepEqual(run.runtime.rows, [])
  assert.equal(requests.length, 3, 'flying never requests friend access')
})

test('WeChat privacy declaration errors recover through a fresh read and never appear as an empty list', () => {
  const requests = []
  const run = harness({ onFetch: req => requests.push(req) })
  run.send(standings('forge'))
  requests[0].fail({ errno: 1026, errMsg: 'getFriendCloudStorage:fail please go to mp to announce your privacy usage' })
  run.flushAll()
  assert.equal(run.runtime.state, 'unconfigured')
  assert.ok(run.drain().labels.includes('本游戏尚未开通好友榜。'))
  run.send(standings('forge', { refresh: true }))
  requests[1].fail({ errno: 104, errMsg: 'privacy permission is not authorized' })
  assert.equal(run.runtime.state, 'consent')
  run.send(standings('forge', { refresh: true }))
  requests[2].success({})
  assert.equal(run.runtime.state, 'failed')
  run.send(standings('forge', { refresh: true }))
  requests[3].success({ data: [] })
  assert.equal(run.runtime.state, 'empty')
})

test('an offline write stays pending and retries without another game, while a lower candidate cannot replace it', async () => {
  let online = false
  const writes = []
  const run = harness({
    getUserCloudStorage: ({ success }) => success({ KVDataList: [] }),
    setUserCloudStorage: ({ KVDataList, success, fail }) => {
      if (!online) return fail()
      writes.push(JSON.parse(KVDataList[0].value).wxgame.score)
      success()
    },
    onFetch: ({ success }) => success({ data: [] })
  })
  run.send({ type: 'publish', key: 'forge', viewer: 'me', score: 90 })
  run.send(standings('forge'))
  await new Promise(resolve => setImmediate(resolve))
  run.flushAll()
  assert.ok(run.drain().labels.includes('成绩尚未同步。'))
  online = true
  run.send({ type: 'publish', key: 'forge', viewer: 'me', score: 70 })
  run.send(standings('forge', { refresh: true }))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(writes, [90])
})

test('refresh reconciles a confirmed local best after an overlapping device write lowers the cloud value', async () => {
  let cloud = 100
  const writes = []
  const run = harness({
    getUserCloudStorage: ({ success }) => success(friend('Self', { forge: cloud })),
    setUserCloudStorage: ({ KVDataList, success }) => {
      cloud = JSON.parse(KVDataList[0].value).wxgame.score
      writes.push(cloud)
      success()
    },
    onFetch: ({ success }) => success({ data: [] })
  })
  run.send({ type: 'publish', key: 'forge', viewer: 'me', score: 300 })
  await new Promise(resolve => setImmediate(resolve))
  cloud = 200
  run.send(standings('forge', { refresh: true }))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(cloud, 300)
  assert.deepEqual(writes, [300, 300])
})
