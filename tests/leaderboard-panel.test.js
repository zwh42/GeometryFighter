'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { LeaderboardPanel } = require('../assets/scripts/leaderboard-panel.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')

const MESSAGE = 'SHIP LOST\nSPARKS REMAIN'

function snapshot(currentRank = null) {
  const entries = Array.from({ length: 5 }, (_, index) => ({ id: `run-${index}`, score: 5000 - index * 1000, rank: index + 1, current: index + 1 === currentRank, legacy: false }))
  const current = entries.find((entry) => entry.current) || (currentRank === null ? null : { id: 'current', score: 50, rank: currentRank, current: true, legacy: false })
  return { entries, current, total: Math.max(5, currentRank ?? 5), persistence: 'saved' }
}

function result(currentRank, offers = {}) {
  const panel = new LeaderboardPanel((width, height) => ({ width, height }))
  panel.show(snapshot(currentRank), 'expedition', { message: MESSAGE, share: offers.share ?? false })
  return panel
}

function browser() {
  const panel = new LeaderboardPanel((width, height) => ({ width, height }))
  panel.browse(snapshot(), 'expedition')
  return panel
}

// A phone in portrait, the same phone turned sideways, and a sideways phone
// with a capsule button and a home indicator eating into both edges.
const PORTRAIT = { height: 720 * 844 / 390, left: 0, right: 0, top: 88, bottom: 63, menu: 136 }
const LANDSCAPE = { height: 360, left: 38, right: 38, top: 0, bottom: 18, menu: 45 }
const CRAMPED = { height: 360, left: 0, right: 0, top: 0, bottom: 63, menu: 88 }
const VIEWPORTS = [PORTRAIT, LANDSCAPE, CRAMPED]

function layout(panel, viewport) {
  panel.layout(720, viewport.height, viewport.left, viewport.right, viewport.top, viewport.bottom, viewport.menu)
}

const shown = (panel) => panel.labels.filter((label) => label.visible)
const strings = (panel) => shown(panel).map((label) => label.string)

function box(label) {
  return { x: label.x, y: label.y, width: label.config.width, height: label.config.height }
}

function overlaps(a, b) {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2
}

function labelFor(panel, part) {
  const label = shown(panel).find((candidate) => candidate.string.includes(part))
  assert.ok(label, `no visible label contains "${part}"; visible: ${JSON.stringify(strings(panel))}`)
  return label
}

const EVERY_PANEL = [
  ['a result', () => result(3)],
  ['a result offering a share', () => result(3, { share: true })],
  ['a first-place result', () => result(1)],
  ['a ranking browser', browser]
]

test('every panel keeps its text inside the safe area and off the other lines', () => {
  for (const viewport of VIEWPORTS) {
    for (const [name, make] of EVERY_PANEL) {
      const panel = make()
      layout(panel, viewport)
      const labels = shown(panel)
      assert.ok(labels.length >= 8, `${name} at height ${viewport.height}`)
      for (const label of labels) {
        const where = `${name}, height ${viewport.height}, "${label.string}"`
        assert.ok(label.x - label.config.width / 2 >= -360 + viewport.left, `left edge: ${where}`)
        assert.ok(label.x + label.config.width / 2 <= 360 - viewport.right, `right edge: ${where}`)
        assert.ok(label.y + label.config.height / 2 <= viewport.height / 2 - Math.max(viewport.top, viewport.menu), `top edge: ${where}`)
        assert.ok(label.y - label.config.height / 2 >= -viewport.height / 2 + viewport.bottom, `bottom edge: ${where}`)
      }
      for (let first = 0; first < labels.length; first += 1) {
        for (let second = first + 1; second < labels.length; second += 1) {
          assert.ok(!overlaps(box(labels[first]), box(labels[second])), `${name}, height ${viewport.height}: "${labels[first].string}" overlaps "${labels[second].string}"`)
        }
      }
    }
  }
})

test('only the portrait panel has room for the friend picture, and nothing is printed over it', () => {
  for (const [name, make] of EVERY_PANEL) {
    const panel = make()
    layout(panel, PORTRAIT)
    assert.equal(panel.showsFriendArea, true, name)
    const area = panel.friendArea
    assert.ok(area.width > 0 && area.height > 0)
    // Inside the panel, clear of every visible line.
    const panelTop = PORTRAIT.height / 2 - Math.max(PORTRAIT.top, PORTRAIT.menu)
    const panelBottom = -PORTRAIT.height / 2 + PORTRAIT.bottom
    assert.ok(area.y + area.height / 2 <= panelTop && area.y - area.height / 2 >= panelBottom)
    assert.ok(Math.abs(area.x) + area.width / 2 <= 310)
    for (const label of shown(panel)) assert.ok(!overlaps(area, box(label)), `${name}: "${label.string}" sits on the friend picture`)

    layout(panel, LANDSCAPE)
    assert.equal(panel.showsFriendArea, false, `${name} in landscape`)
    assert.ok(!strings(panel).some((text) => text.includes('FRIENDS')), 'and its heading goes with it')
  }
})

test('the friend heading says when the platform has no friend rankings', () => {
  const panel = result(3)
  layout(panel, PORTRAIT)
  assert.ok(strings(panel).some((text) => text.includes('微信好友榜 · 点击刷新')))
  panel.setFriendsAvailable(false)
  assert.ok(strings(panel).some((text) => text.includes('请在微信中查看')))
  assert.ok(!strings(panel).some((text) => text.includes('微信好友榜 · 点击刷新')))
})

test('a result shows the defeat title, the exact historical rank and the score', () => {
  const portrait = result(87)
  layout(portrait, PORTRAIT)
  const wide = strings(portrait)
  assert.ok(wide.includes('SHIP LOST'))
  assert.ok(wide.includes('SPARKS REMAIN'))
  assert.ok(wide.includes('本机第 87 名'))
  assert.ok(wide.includes('本局 00000050'))
  assert.ok(wide.some((text) => text.includes('本机前五')))

  const sideways = result(87)
  layout(sideways, LANDSCAPE)
  const narrow = strings(sideways)
  assert.ok(narrow.includes('第 87 名'), 'the narrow column keeps the rank number')
  assert.ok(narrow.some((text) => text.includes('本机第 87 名')), 'and moves its context onto its own line')
  assert.ok(narrow.includes('本局 00000050'))
  assert.deepEqual(narrow.filter(text => text.endsWith('第 87 名')), ['第 87 名', '本机第 87 名'])
})

test('results show the expedition name with the local rank', () => {
  const panel = result(2)
  layout(panel, PORTRAIT)
  assert.ok(strings(panel).some(text => text.includes('首领远征')))
  assert.ok(strings(panel).includes('本机第 2 名'))
})

test('large valid scores stay exact while empty rows stay visibly empty', () => {
  const panel = result(1)
  const entry = { id: 'current', score: Number.MAX_SAFE_INTEGER, rank: 1, current: true, legacy: false }
  panel.show({ entries: [entry], current: entry, total: 1, persistence: 'saved' }, 'expedition', { message: '远征结束\n任务结束' })
  layout(panel, PORTRAIT)
  const texts = strings(panel)
  assert.equal(texts.filter((text) => text.includes(String(Number.MAX_SAFE_INTEGER))).length, 2)
  assert.equal(texts.filter((text) => text.includes('--------')).length, 4)
  assert.ok(texts.some((text) => text.includes('首领远征')))
  assert.ok(texts.includes('共 1 位玩家 · 绿色为你的成绩') === false, 'the friend picture owns its own footer')
})

test('only the buttons a result offers respond, at their own hit areas', () => {
  const plain = result(3)
  layout(plain, PORTRAIT)
  assert.equal(plain.actionAt(labelFor(plain, '再战').x, labelFor(plain, '再战').y), 'retry')
  assert.equal(plain.actionAt(labelFor(plain, '回主页').x, labelFor(plain, '回主页').y), 'menu')
  assert.ok(!strings(plain).some((text) => text.includes('WATCH AD')))
  assert.ok(!strings(plain).some((text) => text.includes('邀请挑战')))
  // The table itself also accepts the advertised refresh gesture.
  assert.equal(plain.actionAt(0, PORTRAIT.height / 2 - PORTRAIT.menu - 884), null)
  assert.equal(plain.actionAt(plain.friendArea.x, plain.friendArea.y), 'refresh')
  assert.equal(plain.actionAt(0, -700), null)

  const offered = result(3, { share: true })
  layout(offered, PORTRAIT)
  assert.equal(offered.actionAt(labelFor(offered, '邀请挑战').x, labelFor(offered, '邀请挑战').y), 'share')
  assert.equal(offered.actionAt(labelFor(offered, '再战').x, labelFor(offered, '再战').y), 'retry')
  assert.equal(offered.actionAt(labelFor(offered, '回主页').x, labelFor(offered, '回主页').y), 'menu')
  // The three lower buttons sit side by side without sharing space.
  const lower = ['再战', '邀请挑战', '回主页'].map((part) => box(labelFor(offered, part)))
  assert.ok(lower[0].x + lower[0].width / 2 < lower[1].x - lower[1].width / 2)
  assert.ok(lower[1].x + lower[1].width / 2 < lower[2].x - lower[2].width / 2)

  // A short panel puts retry and menu on one row.
  const sideways = result(3, { share: true })
  layout(sideways, LANDSCAPE)
  assert.equal(sideways.actionAt(labelFor(sideways, '再战').x, labelFor(sideways, '再战').y), 'retry')
  assert.equal(sideways.actionAt(labelFor(sideways, '回主页').x, labelFor(sideways, '回主页').y), 'menu')
  assert.ok(!strings(sideways).some((text) => text.includes('邀请挑战')), 'sharing needs a layout with room for its button')
})

test('the ranking browser shows expedition standings cleanly and never offers a run action', () => {
  const panel = browser()
  layout(panel, PORTRAIT)
  assert.equal(panel.isBrowsing, true)
  assert.ok(strings(panel).includes('排行榜'))
  assert.ok(strings(panel).includes('首领远征'))
  assert.equal(panel.actionAt(labelFor(panel, '返回').x, labelFor(panel, '返回').y), 'close')
  assert.ok(strings(panel).includes('最高 00005000'))
  assert.ok(strings(panel).includes('已出击 5 局'))
  for (const part of ['再战', '回主页', 'WATCH AD', '本局 ']) assert.ok(!strings(panel).some((text) => text.includes(part)), part)

})

test('keys map to what the panel offers: retry, back, and share', () => {
  const plain = result(3)
  assert.equal(plain.keyAction('enter'), 'retry')
  assert.equal(plain.keyAction('escape'), 'menu')
  assert.equal(plain.keyAction('1'), null)
  assert.equal(plain.keyAction('2'), null)
  assert.equal(plain.keyAction('3'), null)
  assert.equal(plain.keyAction('v'), null, 'no revive is offered')
  assert.equal(plain.keyAction('s'), null, 'no share is offered')
  assert.equal(plain.keyAction('q'), null)

  const offered = result(3, { share: true })
  assert.equal(offered.keyAction('s'), 'share')

  const browsing = browser()
  assert.equal(browsing.keyAction('enter'), 'close')
  assert.equal(browsing.keyAction('escape'), 'close')
  assert.equal(browsing.keyAction('1'), null)
  assert.equal(browsing.keyAction('v'), null)
  assert.equal(browsing.keyAction('s'), null)
})

test('a hidden panel shows nothing and responds to nothing', () => {
  const panel = result(3)
  layout(panel, PORTRAIT)
  const button = labelFor(panel, '再战')
  panel.hide()
  assert.equal(panel.visible, false)
  assert.equal(panel.actionAt(button.x, button.y), null)
  assert.equal(panel.keyAction('enter'), null)
  assert.ok(panel.labels.every((label) => !label.visible))
})

test('a panel that is squeezed gives up rows and lines instead of overlapping them', () => {
  const roomy = result(3)
  layout(roomy, LANDSCAPE)
  assert.equal(strings(roomy).filter((text) => /^[> ]\s\d\d\s+\d{8}/.test(text)).length, 5, 'five rows when they fit')
  assert.ok(strings(roomy).includes('本局 00003000'), 'the score line fits too')
  assert.ok(strings(roomy).some((text) => text.includes('本机第 3 名')))

  const squeezed = result(3)
  layout(squeezed, CRAMPED)
  const rows = strings(squeezed).filter((text) => /^[> ]\s\d\d\s+\d{8}/.test(text))
  assert.ok(rows.length >= 1 && rows.length < 5, `${rows.length} rows when the panel is short`)
  assert.ok(strings(squeezed).includes('SHIP LOST'), 'the defeat title is the last thing to go')
  assert.ok(!strings(squeezed).includes('本局 00003000'), 'the score line yields to the buttons')
  for (let first = 0; first < shown(squeezed).length; first += 1) {
    for (let second = first + 1; second < shown(squeezed).length; second += 1) {
      assert.ok(!overlaps(box(shown(squeezed)[first]), box(shown(squeezed)[second])), `${shown(squeezed)[first].string} / ${shown(squeezed)[second].string}`)
    }
  }
})

test('panel rendering stays small and a hidden panel adds no geometry', () => {
  const panel = result(3, { share: true })
  layout(panel, PORTRAIT)
  const renderer = new VectorRenderer()
  panel.render(renderer)
  assert.ok(renderer.vertexCount > 0 && renderer.vertexCount < 400, String(renderer.vertexCount))
  panel.hide()
  renderer.begin()
  panel.render(renderer)
  assert.equal(renderer.vertexCount, 0)
})

test('the compact labels are built only when a short viewport first appears', () => {
  const made = []
  const panel = new LeaderboardPanel((width, height) => { made.push([width, height]); return { width, height } })
  const portraitCount = made.length
  layout(panel, PORTRAIT)
  layout(panel, PORTRAIT)
  assert.equal(made.length, portraitCount, 'portrait never builds the compact set')
  layout(panel, LANDSCAPE)
  const compactCount = made.length
  assert.ok(compactCount > portraitCount)
  layout(panel, LANDSCAPE)
  assert.equal(made.length, compactCount, 'and the compact set is built once')
})

test('expedition airframe silhouette hides when switching a result screen to the pilot ranks view', () => {
  const { RankCollection } = require('../assets/scripts/ranks.ts')
  const storage = new Map()
  const rankCollection = new RankCollection({ storageGet: k => storage.get(k) || '', storageSet: (k, v) => storage.set(k, v) }).snapshot()
  const panel = new LeaderboardPanel((width, height) => ({ width, height }))
  panel.show(snapshot(2), 'expedition', {
    message: MESSAGE,
    airframe: { frame: 'lance', fire: 2, armor: 1, plates: 1, mod: null },
    rankCollection
  })
  layout(panel, PORTRAIT)
  const standingsRenderer = new VectorRenderer()
  panel.render(standingsRenderer)

  const panelWithoutFrame = new LeaderboardPanel((width, height) => ({ width, height }))
  panelWithoutFrame.show(snapshot(2), 'expedition', { message: MESSAGE, rankCollection })
  layout(panelWithoutFrame, PORTRAIT)
  const plainRenderer = new VectorRenderer()
  panelWithoutFrame.render(plainRenderer)
  assert.ok(standingsRenderer.vertexCount > plainRenderer.vertexCount, 'standings renders the airframe silhouette')

  panel.setViewingRanks(true)
  panelWithoutFrame.setViewingRanks(true)
  const ranksWithFrame = new VectorRenderer()
  const ranksPlain = new VectorRenderer()
  panel.render(ranksWithFrame)
  panelWithoutFrame.render(ranksPlain)
  assert.equal(ranksWithFrame.vertexCount, ranksPlain.vertexCount, 'ranks view hides the expedition airframe silhouette')
})
