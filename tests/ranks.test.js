'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { MILITARY_RANKS, RANK_COLLECTION_KEY, RankCollection, drawRankBadge, evaluateRank } = require('../assets/scripts/ranks.ts')
const { LeaderboardPanel } = require('../assets/scripts/leaderboard-panel.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GameApp } = require('../assets/scripts/game-app.ts')

function makeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    storageGet(key) { return store.get(key) ?? '' },
    storageSet(key, value) { store.set(key, value) }
  }
}

function makeSnapshot(score = 180000) {
  const entry = { id: 'run-1', score, rank: 1, current: true, legacy: false }
  return { entries: [entry], current: entry, total: 1, persistence: 'saved' }
}

const PORTRAIT = { height: 720 * 844 / 390, left: 0, right: 0, top: 88, bottom: 63, menu: 136 }
const LANDSCAPE = { height: 360, left: 38, right: 38, top: 0, bottom: 18, menu: 45 }
const CRAMPED = { height: 360, left: 0, right: 0, top: 0, bottom: 63, menu: 88 }
const VIEWPORTS = [PORTRAIT, LANDSCAPE, CRAMPED]

function box(label) {
  return { x: label.x, y: label.y, width: label.config.width, height: label.config.height }
}

function overlaps(a, b) {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2
}

test('evaluateRank maps every score threshold cleanly across all 8 military ranks', () => {
  assert.equal(MILITARY_RANKS.length, 8)
  assert.equal(evaluateRank(-50).id, 'cadet')
  assert.equal(evaluateRank(0).id, 'cadet')
  assert.equal(evaluateRank(7999).id, 'cadet')
  assert.equal(evaluateRank(8000).id, 'corporal')
  assert.equal(evaluateRank(30000).id, 'sergeant')
  assert.equal(evaluateRank(80000).id, 'lieutenant')
  assert.equal(evaluateRank(160000).id, 'captain')
  assert.equal(evaluateRank(320000).id, 'colonel')
  assert.equal(evaluateRank(650000).id, 'general')
  assert.equal(evaluateRank(1200000).id, 'marshal')
  assert.equal(evaluateRank(9999999).id, 'marshal')
})

test('RankCollection persists unlocks, promotions, counts, best scores, and next targets across relaunches', () => {
  const storage = makeStorage()
  const first = new RankCollection(storage)
  assert.equal(first.highestRank, null)
  assert.equal(first.unlockedCount, 0)

  const a1 = first.recordRun(12000, 1000)
  assert.equal(a1.rank.id, 'corporal')
  assert.equal(a1.newlyUnlocked, true)
  assert.equal(a1.promoted, true)
  assert.equal(a1.earnedCount, 1)
  assert.equal(a1.unlockedCount, 1)
  assert.equal(a1.nextRank.id, 'sergeant')
  assert.equal(a1.pointsToNext, 18000)
  assert.equal(a1.persistence, 'saved')

  // Repeat at same tier increments count and updates best score without re-promoting.
  const a2 = first.recordRun(24000, 2000)
  assert.equal(a2.rank.id, 'corporal')
  assert.equal(a2.newlyUnlocked, false)
  assert.equal(a2.promoted, false)
  assert.equal(a2.earnedCount, 2)

  // Higher run unlocks and promotes.
  const a3 = first.recordRun(380000, 3000)
  assert.equal(a3.rank.id, 'colonel')
  assert.equal(a3.newlyUnlocked, true)
  assert.equal(a3.promoted, true)
  assert.equal(a3.highestRank.id, 'colonel')
  assert.equal(a3.nextRank.id, 'general')
  assert.equal(a3.pointsToNext, 270000)

  // Reopen from storage: everything is preserved!
  const reopened = new RankCollection(storage)
  const snap = reopened.snapshot()
  assert.equal(snap.unlockedCount, 2)
  assert.equal(snap.totalRuns, 3)
  assert.equal(snap.highestRank.id, 'colonel')
  assert.equal(snap.nextTarget.id, 'general')
  const corporal = snap.items.find((item) => item.rank.id === 'corporal')
  assert.equal(corporal.unlocked, true)
  assert.equal(corporal.count, 2)
  assert.equal(corporal.bestScore, 24000)
  assert.equal(corporal.firstEarnedAt, 1000)

  // Highest rank has no nextRank / pointsToNext === 0.
  const top = reopened.recordRun(1500000, 4000)
  assert.equal(top.rank.id, 'marshal')
  assert.equal(top.nextRank, null)
  assert.equal(top.pointsToNext, 0)
  assert.equal(reopened.snapshot().nextTarget, null)
})

test('RankCollection recovers gracefully from corrupted or unavailable storage', () => {
  const broken = new RankCollection(makeStorage({ [RANK_COLLECTION_KEY]: '{bad json' }))
  const award = broken.recordRun(35000, 500)
  assert.equal(award.rank.id, 'sergeant')
  assert.equal(award.persistence, 'recovered')

  const failing = new RankCollection({
    storageGet() { throw new Error('blocked') },
    storageSet() { throw new Error('blocked') }
  })
  const fallback = failing.recordRun(90000, 600)
  assert.equal(fallback.rank.id, 'lieutenant')
  assert.equal(fallback.persistence, 'unavailable')
})

test('drawRankBadge emits geometric vector insignia for all 8 ranks in unlocked and locked states without splitting batches', () => {
  const renderer = new VectorRenderer(8192, true)
  renderer.begin()
  renderer.setBlendMode('alpha')
  for (let i = 0; i < MILITARY_RANKS.length; i += 1) {
    drawRankBadge(renderer, MILITARY_RANKS[i].id, -200 + i * 50, 40, 24, true)
    drawRankBadge(renderer, MILITARY_RANKS[i].id, -200 + i * 50, -40, 24, false)
  }
  assert.equal(renderer.batches.length, 1, 'all badges stay inside the single alpha batch')
  assert.ok(renderer.instanceCount > 120)
  assert.ok(renderer.expand() > 0)
})

test('settlement rank card and honor collection view stay inside safe areas with zero overlaps across portrait, landscape, and cramped viewports', () => {
  const collection = new RankCollection(makeStorage())
  collection.recordRun(12000, 100)
  collection.recordRun(95000, 200)
  const award = collection.recordRun(340000, 300)
  const rankSnap = collection.snapshot()

  const variants = [
    ['settlement with rank award', () => {
      const panel = new LeaderboardPanel((w, h) => ({ width: w, height: h }))
      panel.show(makeSnapshot(340000), 'expedition', {
        message: '远征通关\n已击破全部首领',
        rankAward: award,
        rankCollection: rankSnap
      })
      return panel
    }],
    ['honor collection from settlement', () => {
      const panel = new LeaderboardPanel((w, h) => ({ width: w, height: h }))
      panel.show(makeSnapshot(340000), 'expedition', {
        message: '远征通关\n已击破全部首领',
        rankAward: award,
        rankCollection: rankSnap
      })
      panel.setViewingRanks(true)
      return panel
    }],
    ['honor collection from title', () => {
      const panel = new LeaderboardPanel((w, h) => ({ width: w, height: h }))
      panel.browseRanks(rankSnap, makeSnapshot(340000), 'expedition')
      return panel
    }],
    ['standings browser with rank cabinet button', () => {
      const panel = new LeaderboardPanel((w, h) => ({ width: w, height: h }))
      panel.browse(makeSnapshot(340000), 'expedition', rankSnap)
      return panel
    }]
  ]

  for (const viewport of VIEWPORTS) {
    for (const [name, make] of variants) {
      const panel = make()
      panel.layout(720, viewport.height, viewport.left, viewport.right, viewport.top, viewport.bottom, viewport.menu)
      const labels = panel.labels.filter((label) => label.visible)
      assert.ok(labels.length >= 6, `${name} at height ${viewport.height}`)
      for (const label of labels) {
        const where = `${name}, height ${viewport.height}, "${label.string}"`
        assert.ok(label.x - label.config.width / 2 >= -360 + viewport.left, `left edge: ${where}`)
        assert.ok(label.x + label.config.width / 2 <= 360 - viewport.right, `right edge: ${where}`)
        assert.ok(label.y + label.config.height / 2 <= viewport.height / 2 - Math.max(viewport.top, viewport.menu), `top edge: ${where}`)
        assert.ok(label.y - label.config.height / 2 >= -viewport.height / 2 + viewport.bottom, `bottom edge: ${where}`)
      }
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          assert.ok(!overlaps(box(labels[i]), box(labels[j])), `${name}, height ${viewport.height}: "${labels[i].string}" overlaps "${labels[j].string}"`)
        }
      }
      if (panel.showsFriendArea) {
        for (const label of labels) {
          assert.ok(!overlaps(panel.friendArea, box(label)), `${name}: "${label.string}" overlaps friendArea`)
        }
      }
      if (panel.isViewingRanks) {
        assert.equal(panel.showsFriendArea, false, `${name} hides friendArea while viewing medals`)
      }
      const renderer = new VectorRenderer(8192, true)
      renderer.begin()
      renderer.setBlendMode('alpha')
      panel.render(renderer)
      assert.equal(renderer.batches.length, 1, `${name} stays in 1 alpha batch`)
    }
  }
})

test('GameApp awards and persists military ranks at settlement, opens the honor cabinet, and shows highest rank on title screen', () => {
  const storage = new Map()
  let now = 5000
  const platform = {
    kind: 'web',
    glCanvas: { width: 390, height: 844 },
    metrics: () => ({ width: 390, height: 844, dpr: 2, safeLeft: 0, safeRight: 0, safeTop: 44, safeBottom: 34, menuBottom: 68 }),
    createRaster: (w, h) => ({ width: w, height: h }),
    rasterizeLabel(label) { label.dirty = false },
    requestFrame() {},
    now: () => now,
    onResize() {},
    onTouch() {},
    onKey() {},
    onVisibility() {},
    storageGet: (key) => storage.get(key) ?? '',
    storageSet: (key, value) => { storage.set(key, value) },
    audioContext: () => null
  }
  const sink = { available: true, drawFrame() {} }

  const app = new GameApp(platform, sink)
  app.start()
  app.startMode('expedition')
  app.world.score = 185000
  app.world.hull = 0
  app.world.player.alive = false
  app.world.state = 'gameover'
  app.update(1 / 60)

  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.rankCollection.highestRank.id, 'captain')
  assert.equal(app.rankCollection.unlockedCount, 1)
  const settlementTexts = app.leaderboardPanel.labels.filter((l) => l.visible).map((l) => l.string)
  assert.ok(settlementTexts.some((t) => t.includes('A+ · 裂隙上尉') && t.includes('★ 新解锁')), 'settlement shows awarded rank and first-unlock badge')

  // Opening the Honor Cabinet from settlement switches cleanly to the 8-medal view.
  app.leaderboardInputDelay = 0
  app.handleLeaderboardAction('ranks')
  assert.equal(app.leaderboardPanel.isViewingRanks, true)
  const medalTexts = app.leaderboardPanel.labels.filter((l) => l.visible).map((l) => l.string)
  assert.ok(medalTexts.some((t) => t.includes('军衔图鉴')))
  assert.ok(medalTexts.some((t) => t.includes('裂隙上尉') && t.includes('A+ · 获得 ×1')))
  assert.ok(medalTexts.some((t) => t.includes('几何元帅') && t.includes('SSS · 未解锁')))

  // Returning to title shows the player's highest rank and collection counter!
  app.handleLeaderboardAction('standings')
  assert.equal(app.leaderboardPanel.isViewingRanks, false)
  app.handleLeaderboardAction('menu')
  app.update(1 / 60)
  assert.ok(app.labelOf('status').string.includes('A+ · 裂隙上尉'))
  assert.ok(app.labelOf('rankBook').string.includes('1/8'))

  // Relaunching a brand new GameApp instance loads the saved collection!
  now += 10000
  const relaunched = new GameApp(platform, sink)
  relaunched.start()
  assert.equal(relaunched.rankCollection.highestRank.id, 'captain')
  assert.equal(relaunched.rankCollection.unlockedCount, 1)
  relaunched.world.state = 'gameover'
  relaunched.update(0)
  relaunched.update(0.31)
  relaunched.handleLeaderboardAction('menu')
  relaunched.onKeyDown('m')
  assert.equal(relaunched.leaderboardPanel.visible, true)
  assert.equal(relaunched.leaderboardPanel.isViewingRanks, true)
})
