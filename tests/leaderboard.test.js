'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { LocalLeaderboard, LEADERBOARD_KEY } = require('../assets/scripts/leaderboard.ts')

function memoryStorage(initial = '') {
  const values = new Map(initial ? [[LEADERBOARD_KEY, initial]] : [])
  return {
    values,
    storageGet: (key) => values.get(key) || '',
    storageSet: (key, value) => values.set(key, value)
  }
}

function scoreRun(board, mode, score) {
  board.beginRun(mode)
  return board.record(score)
}

test('each death and the final result update one run without adding duplicate ranks', () => {
  const board = new LocalLeaderboard(memoryStorage())
  board.beginRun('survival')
  assert.equal(board.snapshot('survival').total, 0)
  const first = board.record(100)
  assert.equal(first.current.rank, 1)
  assert.equal(first.total, 1)
  const second = board.record(250)
  assert.equal(second.current.id, first.current.id)
  assert.equal(second.current.score, 250)
  assert.equal(board.record(250).total, 1)
  assert.equal(scoreRun(board, 'survival', 200).current.rank, 2)
  assert.equal(board.snapshot('survival').total, 2)
})

test('expedition and survival keep independent history across application relaunches', () => {
  const storage = memoryStorage()
  const first = new LocalLeaderboard(storage)
  scoreRun(first, 'survival', 400)
  scoreRun(first, 'expedition', 800)
  const reopened = new LocalLeaderboard(storage)
  assert.equal(reopened.snapshot('survival').current, null)
  assert.deepEqual(reopened.snapshot('survival').entries.map((entry) => entry.score), [400])
  assert.deepEqual(reopened.snapshot('expedition').entries.map((entry) => entry.score), [800])
  assert.equal(scoreRun(reopened, 'survival', 300).current.rank, 2)
  assert.equal(reopened.snapshot('expedition').total, 1)
  assert.equal(new Set(JSON.parse(storage.storageGet(LEADERBOARD_KEY)).entries.map((entry) => entry.id)).size, 3)
})

test('ties use competition ranking and the current tied score is marked', () => {
  const board = new LocalLeaderboard(memoryStorage())
  scoreRun(board, 'survival', 300)
  scoreRun(board, 'survival', 200)
  scoreRun(board, 'survival', 300)
  assert.deepEqual(board.snapshot('survival').entries.map((entry) => entry.rank), [1, 1, 3])
  assert.equal(board.snapshot('survival').current.rank, 1)
  assert.equal(board.snapshot('survival').entries.filter((entry) => entry.current).length, 1)
})

test('top ten presentation retains all history and reports exact ranks below the visible rows', () => {
  const storage = memoryStorage()
  const board = new LocalLeaderboard(storage)
  for (let score = 200; score >= 20; score -= 10) scoreRun(board, 'survival', score)
  const last = scoreRun(board, 'survival', 0)
  assert.equal(last.entries.length, 10)
  assert.equal(last.total, 20)
  assert.equal(last.current.rank, 20)
  assert.equal(last.entries.some((entry) => entry.current), false)
  const reopened = new LocalLeaderboard(storage)
  assert.equal(scoreRun(reopened, 'survival', 15).current.rank, 20)
  assert.equal(reopened.snapshot('survival').total, 21)
  assert.equal(JSON.parse(storage.storageGet(LEADERBOARD_KEY)).entries.length, 21)
})

test('legacy migration imports one genuine high score per mode and remembers empty migrations', () => {
  const storage = memoryStorage()
  const board = new LocalLeaderboard(storage)
  board.importLegacy('survival', 500)
  board.importLegacy('expedition', 0)
  board.importLegacy('survival', 999)
  assert.equal(board.snapshot('survival').total, 1)
  assert.equal(board.snapshot('survival').entries[0].legacy, true)
  assert.equal(board.snapshot('expedition').total, 0)
  scoreRun(board, 'survival', 1000)
  const reopened = new LocalLeaderboard(storage)
  reopened.importLegacy('survival', 1000)
  reopened.importLegacy('expedition', 2000)
  assert.deepEqual(reopened.snapshot('survival').entries.map((entry) => entry.score), [1000, 500])
  assert.equal(reopened.snapshot('expedition').total, 0)
})

test('invalid persisted entries are isolated without discarding valid history', () => {
  const valid = { id: 'run-1', mode: 'survival', score: 12, legacy: false }
  const storage = memoryStorage(JSON.stringify({ version: 1, legacyImported: ['survival', 'invalid'], entries: [
    valid, { ...valid }, { ...valid, id: 'run-2', score: -1 }, { ...valid, id: 'run-3', score: 1.5 },
    { ...valid, id: 'run-4', score: Number.MAX_SAFE_INTEGER + 1 }, { ...valid, id: 'run-5', score: '30' },
    { ...valid, id: 'run-6', mode: 'invalid' }, { ...valid, id: '' }, { ...valid, id: 'run-7', legacy: 'yes' },
    null, { ...valid, id: 'run-8', score: 24 }
  ] }))
  const board = new LocalLeaderboard(storage)
  assert.deepEqual(board.snapshot('survival').entries.map((entry) => entry.score), [24, 12])
  assert.equal(board.snapshot('survival').persistence, 'recovered')
  assert.equal(scoreRun(board, 'survival', 16).current.rank, 2)
  assert.equal(new LocalLeaderboard(storage).snapshot('survival').total, 3)
})

test('malformed JSON and unknown schema versions do not crash score recording', () => {
  for (const raw of ['{', 'null', '[]', '{"version":2,"entries":[]}', '{"version":1,"entries":{}}']) {
    const board = new LocalLeaderboard(memoryStorage(raw))
    assert.equal(board.snapshot('survival').persistence, 'recovered')
    assert.equal(scoreRun(board, 'survival', 100).current.rank, 1)
  }
})

test('invalid live scores cannot poison ranks or overwrite a valid current result', () => {
  const board = new LocalLeaderboard(memoryStorage())
  board.record(99)
  assert.equal(board.snapshot('survival').total, 0)
  board.beginRun('survival')
  for (const score of [-1, Infinity, NaN, 0.5, '100', Number.MAX_SAFE_INTEGER + 1]) {
    board.record(score)
    board.importLegacy('deadline', score)
    assert.equal(board.snapshot('survival').total, 0)
    assert.equal(board.snapshot('deadline').total, 0)
  }
  board.record(100)
  board.record(NaN)
  assert.equal(board.snapshot('survival').current.score, 100)
})

test('denied writes preserve an in-memory leaderboard and retry on the next result', () => {
  const storage = memoryStorage()
  const save = storage.storageSet
  storage.storageSet = () => { throw new Error('quota exhausted') }
  const board = new LocalLeaderboard(storage)
  assert.equal(scoreRun(board, 'survival', 200).persistence, 'unavailable')
  assert.equal(scoreRun(board, 'survival', 100).current.rank, 2)
  storage.storageSet = save
  assert.equal(board.record(250).persistence, 'saved')
  assert.equal(new LocalLeaderboard(storage).snapshot('survival').total, 2)
})

test('silent storage failures are reported and a failed initial read cannot overwrite unknown history', () => {
  const silent = new LocalLeaderboard({ storageGet: () => '', storageSet: () => {} })
  assert.equal(scoreRun(silent, 'survival', 100).persistence, 'unavailable')
  let writes = 0
  const unreadable = new LocalLeaderboard({
    storageGet: () => { throw new Error('denied') },
    storageSet: () => { writes += 1 }
  })
  assert.equal(scoreRun(unreadable, 'survival', 100).current.rank, 1)
  assert.equal(unreadable.snapshot('survival').persistence, 'unavailable')
  assert.equal(writes, 0)
})

test('discarded runs do not add zero placeholders and snapshot mutation cannot edit history', () => {
  const board = new LocalLeaderboard(memoryStorage())
  board.beginRun('survival')
  board.beginRun('deadline')
  assert.equal(board.snapshot('survival').total, 0)
  const snapshot = board.record(0)
  assert.equal(snapshot.current.score, 0)
  snapshot.entries[0].score = 900
  snapshot.entries.length = 0
  assert.equal(board.snapshot('deadline').entries[0].score, 0)
})
