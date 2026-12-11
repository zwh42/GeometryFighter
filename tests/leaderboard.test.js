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
  board.beginRun('expedition')
  assert.equal(board.snapshot('expedition').total, 0)
  const first = board.record(100)
  assert.equal(first.current.rank, 1)
  assert.equal(first.total, 1)
  const second = board.record(250)
  assert.equal(second.current.id, first.current.id)
  assert.equal(second.current.score, 250)
  assert.equal(board.record(250).total, 1)
  assert.equal(scoreRun(board, 'expedition', 200).current.rank, 2)
  assert.equal(board.snapshot('expedition').total, 2)
})

test('loading previous scores keeps expedition history and removes retired modes when saving', () => {
  const storage = memoryStorage(JSON.stringify({
    version: 1,
    legacyImported: ['expedition', 'survival', 'deadline', 'pacifism'],
    entries: [
      { id: 'expedition-run', mode: 'expedition', score: 800, legacy: false },
      ...['survival', 'deadline', 'pacifism'].map(mode => ({ id: mode + '-run', mode, score: 400, legacy: false }))
    ]
  }))
  const reopened = new LocalLeaderboard(storage)
  assert.equal(reopened.snapshot('expedition').current, null)
  assert.deepEqual(reopened.snapshot('expedition').entries.map(entry => entry.score), [800])
  assert.equal(scoreRun(reopened, 'expedition', 300).current.rank, 2)
  const saved = JSON.parse(storage.storageGet(LEADERBOARD_KEY))
  assert.deepEqual(saved.entries.map(entry => entry.mode), ['expedition', 'expedition'])
  assert.deepEqual(saved.legacyImported, ['expedition'])
})

test('ties use competition ranking and the current tied score is marked', () => {
  const board = new LocalLeaderboard(memoryStorage())
  scoreRun(board, 'expedition', 300)
  scoreRun(board, 'expedition', 200)
  scoreRun(board, 'expedition', 300)
  assert.deepEqual(board.snapshot('expedition').entries.map((entry) => entry.rank), [1, 1, 3])
  assert.equal(board.snapshot('expedition').current.rank, 1)
  assert.equal(board.snapshot('expedition').entries.filter((entry) => entry.current).length, 1)
})

test('top ten presentation retains all history and reports exact ranks below the visible rows', () => {
  const storage = memoryStorage()
  const board = new LocalLeaderboard(storage)
  for (let score = 200; score >= 20; score -= 10) scoreRun(board, 'expedition', score)
  const last = scoreRun(board, 'expedition', 0)
  assert.equal(last.entries.length, 10)
  assert.equal(last.total, 20)
  assert.equal(last.current.rank, 20)
  assert.equal(last.entries.some((entry) => entry.current), false)
  const reopened = new LocalLeaderboard(storage)
  assert.equal(scoreRun(reopened, 'expedition', 15).current.rank, 20)
  assert.equal(reopened.snapshot('expedition').total, 21)
  assert.equal(JSON.parse(storage.storageGet(LEADERBOARD_KEY)).entries.length, 21)
})

test('legacy migration imports the expedition best only once', () => {
  const storage = memoryStorage()
  const board = new LocalLeaderboard(storage)
  board.importLegacy('expedition', 500)
  board.importLegacy('expedition', 999)
  assert.equal(board.snapshot('expedition').total, 1)
  assert.equal(board.snapshot('expedition').entries[0].legacy, true)
  scoreRun(board, 'expedition', 1000)
  const reopened = new LocalLeaderboard(storage)
  reopened.importLegacy('expedition', 1000)
  assert.deepEqual(reopened.snapshot('expedition').entries.map(entry => entry.score), [1000, 500])
})

test('invalid persisted entries are isolated without discarding valid history', () => {
  const valid = { id: 'run-1', mode: 'expedition', score: 12, legacy: false }
  const storage = memoryStorage(JSON.stringify({ version: 1, legacyImported: ['expedition', 'invalid'], entries: [
    valid, { ...valid }, { ...valid, id: 'run-2', score: -1 }, { ...valid, id: 'run-3', score: 1.5 },
    { ...valid, id: 'run-4', score: Number.MAX_SAFE_INTEGER + 1 }, { ...valid, id: 'run-5', score: '30' },
    { ...valid, id: 'run-6', mode: 'invalid' }, { ...valid, id: '' }, { ...valid, id: 'run-7', legacy: 'yes' },
    null, { ...valid, id: 'run-8', score: 24 }
  ] }))
  const board = new LocalLeaderboard(storage)
  assert.deepEqual(board.snapshot('expedition').entries.map((entry) => entry.score), [24, 12])
  assert.equal(board.snapshot('expedition').persistence, 'recovered')
  assert.equal(scoreRun(board, 'expedition', 16).current.rank, 2)
  assert.equal(new LocalLeaderboard(storage).snapshot('expedition').total, 3)
})

test('malformed JSON and unknown schema versions do not crash score recording', () => {
  for (const raw of ['{', 'null', '[]', '{"version":2,"entries":[]}', '{"version":1,"entries":{}}']) {
    const board = new LocalLeaderboard(memoryStorage(raw))
    assert.equal(board.snapshot('expedition').persistence, 'recovered')
    assert.equal(scoreRun(board, 'expedition', 100).current.rank, 1)
  }
})

test('invalid live scores cannot poison ranks or overwrite a valid current result', () => {
  const board = new LocalLeaderboard(memoryStorage())
  board.record(99)
  assert.equal(board.snapshot('expedition').total, 0)
  board.beginRun('expedition')
  for (const score of [-1, Infinity, NaN, 0.5, '100', Number.MAX_SAFE_INTEGER + 1]) {
    board.record(score)
    board.importLegacy('expedition', score)
    assert.equal(board.snapshot('expedition').total, 0)
  }
  board.record(100)
  board.record(NaN)
  assert.equal(board.snapshot('expedition').current.score, 100)
})

test('denied writes preserve an in-memory leaderboard and retry on the next result', () => {
  const storage = memoryStorage()
  const save = storage.storageSet
  storage.storageSet = () => { throw new Error('quota exhausted') }
  const board = new LocalLeaderboard(storage)
  assert.equal(scoreRun(board, 'expedition', 200).persistence, 'unavailable')
  assert.equal(scoreRun(board, 'expedition', 100).current.rank, 2)
  storage.storageSet = save
  assert.equal(board.record(250).persistence, 'saved')
  assert.equal(new LocalLeaderboard(storage).snapshot('expedition').total, 2)
})

test('silent storage failures are reported and a failed initial read cannot overwrite unknown history', () => {
  const silent = new LocalLeaderboard({ storageGet: () => '', storageSet: () => {} })
  assert.equal(scoreRun(silent, 'expedition', 100).persistence, 'unavailable')
  let writes = 0
  const unreadable = new LocalLeaderboard({
    storageGet: () => { throw new Error('denied') },
    storageSet: () => { writes += 1 }
  })
  assert.equal(scoreRun(unreadable, 'expedition', 100).current.rank, 1)
  assert.equal(unreadable.snapshot('expedition').persistence, 'unavailable')
  assert.equal(writes, 0)
})

test('discarded runs do not add zero placeholders and snapshot mutation cannot edit history', () => {
  const board = new LocalLeaderboard(memoryStorage())
  board.beginRun('expedition')
  board.beginRun('expedition')
  assert.equal(board.snapshot('expedition').total, 0)
  const snapshot = board.record(0)
  assert.equal(snapshot.current.score, 0)
  snapshot.entries[0].score = 900
  snapshot.entries.length = 0
  assert.equal(board.snapshot('expedition').entries[0].score, 0)
})
