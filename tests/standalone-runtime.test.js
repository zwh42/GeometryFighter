'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { drawAlly, drawLightningArcs, drawSupport } = require('../assets/scripts/combat-renderer.ts')
const { HULL_REPAIR_COST, MAX_BULLETS, MAX_LIVE_ENEMIES, SUPER_DURATIONS } = require('../assets/scripts/simulation.ts')
const { GRID_SPACING, gridPointIndex, hudLayout } = require('../assets/scripts/presentation.ts')
const { LIGHTNING_ART, MISSILE_ART } = require('../assets/scripts/design-tokens.ts')

class MockPlatform {
  constructor(metrics = {}) {
    this.kind = 'web'
    this.glCanvas = { width: 0, height: 0 }
    this.metricsValue = { width: 390, height: 844, safeLeft: 0, safeRight: 0, safeTop: 47, safeBottom: 34, menuBottom: 88, ...metrics }
    this.storage = new Map()
    this.gets = 0
    this.sets = []
    this.touchHandlers = null
    this.keyHandlers = null
    this.visibilityListener = null
    this.resizeListeners = []
    this.scheduledFrames = []
    this.clock = 0
  }

  createRaster(width, height) {
    return { width, height }
  }

  rasterizeLabel(label) {
    label.dirty = false
  }

  metrics() {
    return this.metricsValue
  }

  onResize(listener) {
    this.resizeListeners.push(listener)
  }

  onTouch(handlers) {
    this.touchHandlers = handlers
  }

  onKey(handlers) {
    this.keyHandlers = handlers
  }

  onVisibility(listener) {
    this.visibilityListener = listener
  }

  storageGet(key) {
    this.gets += 1
    return this.storage.get(key) || ''
  }

  storageSet(key, value) {
    this.sets.push({ key, value })
    this.storage.set(key, value)
  }

  requestFrame(callback) {
    this.scheduledFrames.push(callback)
  }

  now() {
    return this.clock
  }
}

class RecordingSink {
  constructor() {
    this.frames = []
    this.maxVertices = 0
  }

  drawFrame(renderer, labels, options) {
    this.frames.push(renderer.vertexCount)
    this.maxVertices = Math.max(this.maxVertices, renderer.vertexCount)
    this.labels = labels
    this.camera = options.camera
  }
}

function makeApp(metrics) {
  const platform = new MockPlatform(metrics)
  const sink = new RecordingSink()
  const app = new GameApp(platform, sink)
  return { platform, sink, app }
}

function dropSalvageAtShip(world, amount = world.build.refitCost) {
  world.spawnGeoms(world.player.x, world.player.y, amount)
}

test('the touch opening, first refit and score challenge default to Simplified Chinese on WeChat', () => {
  const platform = new MockPlatform()
  platform.kind = 'wechat'
  platform.touchFirst = true
  let share
  platform.setDefaultShare = platform.share = payload => { share = payload }
  const app = new GameApp(platform, new RecordingSink())
  assert.equal(share.title, '新星裂隙')
  app.start()
  app.update(1 / 60)
  assert.equal(app.world.mode, 'expedition')
  assert.match(app.labelOf('message').string, /拖动下半屏移动/)
  assert.equal(app.labelOf('salvage').string, '改装碎片 0/8')
  assert.equal(app.labelOf('hull').string, '血量 5/5')
  dropSalvageAtShip(app.world)
  app.update(1 / 60)
  assert.equal(app.world.expedition.choosing, true)
  assert.equal(app.labelOf('refitTitle').string, '首次改装')
  assert.match(app.labelOf('refitHint').string, /^8 枚碎片/)
  assert.match(app.labelOf('gunTitle').string, /齐射伤害 \+25%/)
  assert.match(app.labelOf('armorTitle').string, /抵挡 1 次伤害/)
  app.startMode('expedition')
  app.world.score = 2750
  app.shareChallenge()
  assert.match(share.title, /^新星裂隙.*首领远征.*2750 分，来挑战我！$/)
  assert.equal(share.query, 'challenge=expedition&score=2750')
  app.showRanking('expedition')
  assert.equal(app.leaderboardPanel.showsFriendArea, true)
  app.leaderboardPanel.hide()
  app.world.state = 'title'
  app.update(0.12)
  assert.equal(app.labelOf('title').string, '新星裂隙')
  assert.equal(app.labelOf('title').config.wordmark, true)
  const local = new GameApp(platform, new RecordingSink(), { localScoresOnly: true })
  local.showRanking('expedition')
  assert.equal(local.leaderboardPanel.showsFriendArea, false)
})

test('vector renderer tessellates primitives into one preallocated buffer', function () {
  // Given: a fresh renderer.
  const renderer = new VectorRenderer(1024)

  // When: one segment and one ten-slice disc are drawn.
  renderer.begin()
  renderer.setColor('#ff0000')
  renderer.setWidth(2)
  renderer.segment(0, 0, 10, 0)
  renderer.disc(5, 5, 3, 10)
  const afterPrimitives = renderer.vertexCount

  // Then: each primitive lands as exact triangle vertices in a single buffer.
  assert.equal(afterPrimitives, 6 + 30)
  assert.equal(renderer.stats.triangles, 12)

  // And: a new frame resets the cursor without reallocating.
  renderer.begin()
  assert.equal(renderer.vertexCount, 0)
  renderer.segment(0, 0, 1, 1)
  assert.equal(renderer.capacity, 1024)
  assert.equal(renderer.stats.grows, 0)
})

test('vector renderer grows its buffer only when a frame exceeds capacity', function () {
  // Given: a renderer with a tiny initial capacity.
  const renderer = new VectorRenderer(16)

  // When: a heavy frame grows the buffer in one step, then repeats in budget.
  renderer.begin()
  for (let index = 0; index < 24; index += 1) renderer.segment(index, 0, index + 1, 1)
  const capacityAfterGrowth = renderer.capacity
  const growsAfterGrowth = renderer.stats.grows
  renderer.begin()
  for (let index = 0; index < 24; index += 1) renderer.segment(index, 0, index + 1, 1)

  // Then: capacity doubles past the need and later identical frames allocate nothing.
  assert.ok(capacityAfterGrowth >= 144)
  assert.equal(renderer.capacity, capacityAfterGrowth)
  assert.equal(renderer.stats.grows, growsAfterGrowth)
})

test('homing missile tokens describe a finned missile, not an arrow orb', function () {
  // Given: the reviewed missile silhouette constants.
  // Then: the nose leads, fins sweep wider than the hull, and the exhaust trails.
  assert.ok(MISSILE_ART.noseForward > MISSILE_ART.bodyForward)
  assert.ok(MISSILE_ART.finTipSide > MISSILE_ART.bodySide)
  assert.ok(MISSILE_ART.finTipForward < MISSILE_ART.finRootForward)
  assert.ok(MISSILE_ART.flameBaseForward < MISSILE_ART.capForward)
  assert.ok(MISSILE_ART.flameLength > MISSILE_ART.flameCoreLength)
  assert.equal(MISSILE_ART.contrailSegments, 4)
})

test('a vector fallback volley keeps its finned missile, flame and contrail when no texture can be allocated', function () {
  // Given: a game firing one volley under missile lock versus a plain volley.
  const missileRun = makeApp()
  missileRun.sink.prepareAircraft = () => false
  missileRun.app.world.reset()
  missileRun.app.world.missileTimer = 5
  missileRun.app.world.update(0.016, { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, start: false, pause: false })
  assert.ok(missileRun.app.world.bullets.length > 0)
  assert.ok(missileRun.app.world.bullets.every((bullet) => bullet.kind === 'missile'))
  missileRun.app.update(0.016)
  const missileSegments = missileRun.app.renderer.stats.segments
  const missileFills = missileRun.app.renderer.stats.fills

  const plainRun = makeApp()
  plainRun.sink.prepareAircraft = () => false
  plainRun.app.world.reset()
  plainRun.app.world.update(0.016, { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, start: false, pause: false })
  assert.ok(plainRun.app.world.bullets.every((bullet) => bullet.kind === 'bullet'))
  plainRun.app.update(0.016)
  const plainSegments = plainRun.app.renderer.stats.segments

  // Then: the missile silhouette draws many more stroke segments and filled
  // shapes than a plain tracer — fins, flame polygons, hull, and contrail.
  assert.ok(missileSegments >= plainSegments + 18, `expected missile strokes, got ${missileSegments} vs ${plainSegments}`)
  assert.ok(missileFills >= 6, `expected flame and hull fills, got ${missileFills}`)
  assert.equal(missileRun.sink.frames.length, 1)
})

test('HUD anchors clear the notch and menu capsule on a converted safe area', function () {
  // Given: a 390x844 device with a 47-unit notch, 34-unit home inset, and a
  // capsule ending 88 logical pixels from the top.
  const { app, sink } = makeApp()
  app.world.reset()
  app.update(0.016)

  // When: the HUD row is positioned after one frame.
  const unitsPerCssPixel = 720 / 390
  const worldHeight = 720 * 844 / 390
  const expected = hudLayout({
    viewport: { width: 720, height: worldHeight },
    safeArea: { x: 0, y: worldHeight - 34 * unitsPerCssPixel, width: 720, height: (844 - 47 - 34) * unitsPerCssPixel },
    labelHeight: 80,
    obstructionTop: 88 * unitsPerCssPixel
  })
  const score = app.labels[0]

  // Then: the score surface sits exactly on the reviewed anchors.
  assert.ok(Math.abs(score.x - (expected.leftX + score.config.width * 0.5)) < 1e-6)
  assert.ok(Math.abs(score.y - expected.y) < 1e-6)
  assert.match(score.string, /^得分  00000000/)
})

test('high-score storage is read once and written through at most every two seconds', function () {
  // Given: a scoring run on a device with synchronous storage.
  const { platform, app } = makeApp()
  app.world.reset()
  const getsAfterBoot = platform.gets

  // When: ten seconds of play accumulate a new record.
  for (let frame = 0; frame < 600; frame += 1) {
    app.world.score = 1000 + frame
    app.world.highScore = app.world.score
    app.update(1 / 60)
  }

  // Then: storage is never read per frame and writes stay throttled.
  assert.equal(platform.gets, getsAfterBoot)
  const highScoreWrites = platform.sets.filter(write => write.key === 'geometry-fighter-expedition-high-score')
  assert.ok(highScoreWrites.length >= 1 && highScoreWrites.length <= 6, `expected throttled writes, got ${highScoreWrites.length}`)
  assert.ok(Number(highScoreWrites[highScoreWrites.length - 1].value) > 0)
})

test('a one-minute maximum-load soak renders every frame inside fixed budgets', function () {
  // Given: a game pushed to its entity ceilings for one simulated minute.
  const { app, sink } = makeApp()
  app.world.reset()
  app.world.player.invulnerable = 100000
  const kinds = ['wanderer', 'grunt', 'weaver', 'spinner', 'snake', 'repulsar', 'blackhole', 'rocket', 'mutator', 'proton']
  const reseed = () => {
    app.world.elapsed = 600
    while (app.world.enemies.length < MAX_LIVE_ENEMIES) {
      const enemy = app.world.spawnEnemy(kinds[app.world.enemies.length % kinds.length], (app.world.random() - 0.5) * 600, (app.world.random() - 0.5) * 1200)
      enemy.spawnTimer = 0
    }
    // Model the projectile ceiling: replace stale seeded rounds with a
    // fresh mixed volley instead of accumulating beyond the gameplay budget.
    app.world.bullets.length = 0
    for (let index = 0; index < MAX_BULLETS; index += 1) {
      app.world.bullets.push({
        x: (app.world.random() - 0.5) * 600,
        y: (app.world.random() - 0.5) * 1200,
        vx: 0,
        vy: 0,
        angle: app.world.random() * Math.PI * 2,
        life: 5,
        radius: 4,
        kind: index % 3 === 0 ? 'missile' : index % 3 === 1 ? 'bullet' : 'overload',
        source: 'player',
        target: null
      })
    }
  }
  reseed()
  const frames = 60 * 60
  let capacityAfterWarmup = 0
  let growsAtWarmup = 0
  for (let frame = 0; frame < frames; frame += 1) {
    if (app.world.expedition.choosing) assert.ok(app.world.chooseUpgrade(0))
    app.world.awaitingPilot = false
    if (frame % 120 === 0) reseed()
    app.update(1 / 60)
    if (frame === 120) {
      capacityAfterWarmup = app.renderer.capacity
      growsAtWarmup = app.renderer.stats.grows
    }
  }

  // Then: every frame drew, the vertex buffer stabilized, and per-frame
  // geometry stays bounded — no slow drift that would stutter long sessions.
  assert.equal(sink.frames.length, frames)
  assert.ok(app.world.elapsed > 601, 'simulation should keep running through the final interval')
  assert.equal(app.renderer.capacity, capacityAfterWarmup)
  assert.equal(app.renderer.stats.grows, growsAtWarmup)
  assert.ok(sink.maxVertices < 131072, `vertex budget exceeded: ${sink.maxVertices}`)
  assert.ok(sink.maxVertices > 1000, `expected heavy combat frames, got ${sink.maxVertices}`)
})

test('heavier enemies deepen the grid depression and the lattice relaxes after they leave', function () {
  function warpFrom(kind) {
    const {app} = makeApp()
    app.world.reset()
    app.world.player.alive = false
    const enemy = app.world.spawnEnemy(kind, 240, 0)
    enemy.awake = true
    enemy.spawnTimer = 0
    app.frameDt = 1 / 60
    for (let frame = 0; frame < 180; frame++) app.prepareWarpedGrid(GRID_SPACING)
    const probe = app.gridLattice.points[gridPointIndex(app.gridLayout, 4, 0)]
    return {app, enemy, probe, depth: -probe.y}
  }
  const grunt = warpFrom('grunt')
  const blackhole = warpFrom('blackhole')
  assert.ok(grunt.depth > 0)
  assert.ok(blackhole.depth > grunt.depth)
  assert.ok(grunt.probe.x < 4 * GRID_SPACING && blackhole.probe.x < 4 * GRID_SPACING)
  grunt.enemy.dead = true
  for (let frame = 0; frame < 180; frame++) grunt.app.prepareWarpedGrid(GRID_SPACING)
  assert.ok(Math.abs(grunt.probe.y) < 0.1)
  assert.ok(Math.abs(grunt.probe.x - 4 * GRID_SPACING) < 0.1)
})

test('backgrounding pauses the run, clears input, flushes the record and stops scheduling', () => {
  const {app, platform, sink} = makeApp()
  app.start()
  app.world.reset()
  platform.keyHandlers.down({key:'w'})
  app.world.highScore=110
  app.update(1/60)
  app.world.highScore=200
  platform.visibilityListener(false)
  assert.equal(app.world.state,'paused')
  assert.equal(app.keys.size,0)
  assert.equal(platform.storage.get('geometry-fighter-expedition-high-score'),'200')
  const frames = sink.frames.length
  platform.scheduledFrames.shift()()
  assert.equal(sink.frames.length,frames)
  assert.equal(platform.scheduledFrames.length,0)
  platform.clock=60000
  platform.visibilityListener(true)
  platform.visibilityListener(true)
  assert.equal(platform.scheduledFrames.length,1)
  platform.scheduledFrames.shift()()
  assert.equal(app.world.elapsed,1/60)
  platform.touchHandlers.start({id:8,x:200,y:700})
  platform.clock+=16
  platform.scheduledFrames.shift()()
  assert.equal(app.world.state,'playing')
  assert.ok(app.world.elapsed<0.05)
})

test('a final score earned inside the write throttle is persisted even without another kill', () => {
  const {app,platform} = makeApp()
  app.world.reset()
  app.world.highScore=100
  app.update(1/60)
  app.world.highScore=200
  app.update(1/60)
  for(let i=0;i<125;i++) app.update(1/60)
  assert.equal(platform.storage.get('geometry-fighter-expedition-high-score'),'200')
  assert.equal(platform.sets.filter(write => write.key === 'geometry-fighter-expedition-high-score').length,2)
})

test('fireworks reuse their storage through expiry and enforce adaptive quality budgets', () => {
  const { app } = makeApp()
  app.startMode()
  app.updateVisualState(0)
  app.effects.clear()
  const { effects } = app
  const storage = effects.px
  const burst = { x: 0, y: 0, color: '#ffffff', count: effects.particleBudget, minSpeed: 90, maxSpeed: 235, duration: 0.4 }
  for (let cycle = 0; cycle < 12; cycle += 1) {
    effects.spawnFirework(burst)
    assert.equal(effects.particleCount, burst.count)
    assert.strictEqual(effects.px, storage)
    app.updateVisualState(2)
    assert.equal(effects.particleCount, 0)
  }
  effects.spawnFirework(burst)
  app.frameCost = 30
  app.evaluateQuality(1)
  assert.ok(effects.particleBudget < burst.count)
  assert.ok(effects.particleCount <= effects.particleBudget)
  assert.strictEqual(effects.px, storage)
})

test('dense kill feedback stays inside camera and particle budgets without slowing movement', () => {
  const {app} = makeApp()
  app.startMode()
  app.updateVisualState(0)
  app.updateVisualState(2)
  const playerBefore = {...app.world.player}
  for (let count = 0; count < 150; count += 1) {
    app.processWorldEvents([{kind:'kill', x:0, y:0, color:'#ff4488', amount:100, text:'', weight:84, angle:0}])
  }
  assert.ok(app.shakeIntensity <= 34)
  assert.equal(app.world.inDeathPause, false)
  assert.deepEqual(app.world.player, playerBefore)
  assert.ok(app.effects.particleCount <= app.effects.particleBudget)
  app.updateFeedback(0.5)
  assert.ok(app.shakeIntensity < 0.3)
  app.updateVisualState(2)
  assert.equal(app.effects.particleCount, 0)
  app.startMode()
  assert.equal(app.shakeIntensity, 0)
  assert.equal(app.effects.shockwaves.length, 0)
})

test('low-quality lightning preserves the wide primary beam and rings only the first hit', () => {
  const { app } = makeApp()
  app.startMode()
  app.qualityTier = 0
  const world = app.world
  world.activateWeapon('lightning')
  world.consumeEvents()
  world.fire(0)
  app.processWorldEvents(world.consumeEvents())
  assert.equal(app.effects.shockwaves.length, 0, 'a miss has no impact ring')
  world.updateLightningArcs(1)

  const first = world.spawnEnemy('grunt', 160, 0)
  const second = world.spawnEnemy('grunt', 260, 120)
  for (const enemy of [first, second]) {
    enemy.spawnTimer = 0
    enemy.health = 10
  }
  world.fire(0)
  app.processWorldEvents(world.consumeEvents())
  assert.deepEqual(world.lightningArcs.map(arc => arc.primary), [true, false])
  assert.equal(app.effects.shockwaves.length, 1)
  assert.deepEqual([app.effects.shockwaves[0].x, app.effects.shockwaves[0].y], [first.x, first.y])

  const strokes = []
  let color, width
  drawLightningArcs(app, {
    setColor(value) { color = value },
    setWidth(value) { width = value },
    glowOrb() {},
    neonPolyline(points) { strokes.push({ points, color, width }) }
  })
  const main = strokes.filter(stroke => stroke.points === world.lightningArcs[0].points)
  const chain = strokes.filter(stroke => stroke.points === world.lightningArcs[1].points)
  assert.deepEqual(main.map(stroke => stroke.color), [LIGHTNING_ART.primary.color, LIGHTNING_ART.primary.core])
  assert.deepEqual(chain.map(stroke => stroke.color), [LIGHTNING_ART.chain.color, LIGHTNING_ART.chain.core])
  assert.ok(main[0].width > chain[0].width && main[0].width > main[1].width)
})

test('muzzle and impact bursts stay local and damage feedback does not shake the camera', () => {
  const {app} = makeApp()
  app.startMode()
  const sounds = []
  app.synth.shoot = power => sounds.push(['shoot', power])
  app.synth.cue = name => sounds.push([name])
  app.processWorldEvents([{kind:'shoot', x:40, y:50, color:'#ffff00', amount:1, text:'', weight:0, angle:Math.PI / 2}])
  assert.equal(app.effects.particleCount, 4)
  for (let i = 0; i < 4; i += 1) {
    assert.ok(Math.abs(app.effects.px[i] - 40) <= 2)
    assert.ok(app.effects.py[i] > 50 && app.effects.pmaxLife[i] < 0.11)
  }
  assert.equal(app.effects.shockwaves.length, 0)
  app.processWorldEvents([{kind:'hit', x:80, y:90, color:'#ff4488', amount:1, text:'', weight:0, angle:0}])
  assert.equal(app.effects.particleCount, 14)
  for (let i = 4; i < 14; i += 1) {
    assert.ok(Math.abs(app.effects.px[i] - 80) <= 2)
    assert.ok(Math.abs(app.effects.py[i] - 90) <= 2)
    assert.ok(app.effects.pmaxLife[i] < 0.27)
  }
  assert.equal(app.shakeIntensity, 0)
  assert.deepEqual(sounds[0], ['shoot', 1])
  assert.deepEqual(sounds[1], ['hit'])
})

test('resizing a deformed lattice rebuilds node coordinates without stretching old rows', () => {
  const {ReactiveGridLattice,gridBounds,gridPointIndex}=require('../assets/scripts/presentation.ts')
  const lattice=new ReactiveGridLattice(90,7.5)
  const landscape=gridBounds(720,405,76)
  lattice.advance(landscape,76,1/60,(x,y,out)=>{out.x=50;out.y=10})
  const portrait=gridBounds(720,1560,76)
  lattice.advance(portrait,76,0,(x,y,out)=>{out.x=0;out.y=0})
  for(let c=portrait.minimumColumn;c<=portrait.maximumColumn;c++) {
    for(let r=portrait.minimumRow;r<=portrait.maximumRow;r++) {
      const p=lattice.points[gridPointIndex(portrait,c,r)]
      assert.equal(p.x,c*76)
      assert.equal(p.y,r*76)
    }
  }
})

test('lowest quality retains arena spawn warnings', () => {
  const {app}=makeApp()
  app.world.reset()
  app.qualityTier=0
  const enemy=app.world.spawnEnemy('grunt',200,300)
  enemy.spawnGrace=enemy.spawnTimer=1
  let warnings=0
  const draw=app.drawSpawnTelegraph.bind(app)
  app.drawSpawnTelegraph=(renderer,e)=>{warnings++;draw(renderer,e)}
  app.update(1/60)
  assert.equal(warnings,1)
})

test('rocket trajectories remain visible during the lowest quality spawn telegraph', () => {
  const { app } = makeApp()
  app.world.reset()
  app.world.player.alive = false
  app.qualityTier = 0
  const rocket = app.world.spawnEnemy('rocket', -100, 200, false)
  rocket.angle = 0
  rocket.spawnTimer = rocket.spawnGrace
  const paths = []
  const original = app.renderer.neonSegment.bind(app.renderer)
  app.renderer.neonSegment = (...args) => {
    paths.push(args)
    original(...args)
  }
  const hasWarning = () => paths.some(([x, y, endX, endY]) => x === rocket.x && y === rocket.y && endX - x > app.world.width / 2 && endY === y)
  app.renderer.begin()
  app.renderEntities(app.renderer)
  assert.equal(hasWarning(), true)
  paths.length = 0
  rocket.spawnTimer = 0
  app.renderer.begin()
  app.renderEntities(app.renderer)
  assert.equal(hasWarning(), false)
})

test('adaptive quality recovers on a healthy 60 Hz display and ignores brief spikes', () => {
  const {app}=makeApp()
  app.world.reset()
  app.frameCost=30
  app.evaluateQuality(0.2)
  assert.equal(app.qualityTier,2)
  app.frameCost=16.7
  app.evaluateQuality(2)
  assert.equal(app.qualityTier,2)
  app.frameCost=30
  app.evaluateQuality(0.8)
  assert.equal(app.qualityTier,1)
  app.frameCost=16.7
  app.frameWork=4
  app.evaluateQuality(2)
  assert.equal(app.qualityTier,1)
  app.evaluateQuality(2)
  assert.equal(app.qualityTier,2)
})

test('context loss pauses simulation until restore and an intentional resume', () => {
  const {app,platform,sink}=makeApp()
  const listeners=new Map()
  platform.glCanvas.addEventListener=(type,handler)=>listeners.set(type,handler)
  app.start()
  app.world.reset()
  listeners.get('webglcontextlost')()
  assert.equal(app.world.state,'paused')
  const elapsed=app.world.elapsed
  platform.scheduledFrames.shift()()
  assert.equal(platform.scheduledFrames.length,0)
  assert.equal(sink.frames.length,0)
  platform.touchHandlers.start({id:1,x:100,y:700})
  assert.equal(app.world.state,'paused')
  platform.clock=5000
  listeners.get('webglcontextrestored')()
  platform.scheduledFrames.shift()()
  assert.equal(app.world.elapsed,elapsed)
  assert.equal(sink.frames.length,1)
  platform.touchHandlers.start({id:2,x:100,y:700})
  assert.equal(app.world.state,'playing')
})

test('resume replaces a lost frame callback and ignores one delivered late', () => {
  const {app,platform,sink}=makeApp()
  app.start()
  app.world.reset()
  const stale=platform.scheduledFrames.shift()
  platform.visibilityListener(false)
  platform.visibilityListener(true)
  assert.equal(platform.scheduledFrames.length,1)
  stale()
  assert.equal(sink.frames.length,0)
  assert.equal(app.framePending,true)
  platform.scheduledFrames.shift()()
  assert.equal(sink.frames.length,1)
  assert.equal(platform.scheduledFrames.length,1)
})

test('a context loss without canvas events pauses gameplay and requires deliberate resume', () => {
  const {app,sink}=makeApp()
  app.world.reset()
  sink.available=false
  app.update(1/60)
  assert.equal(app.world.state,'paused')
  assert.equal(app.world.elapsed,0)
  app.onTouchStart({id:1,x:100,y:700})
  assert.equal(app.world.state,'paused')
  sink.available=true
  app.update(1/60)
  assert.equal(app.world.state,'paused')
  assert.equal(app.world.elapsed,0)
  app.onTouchStart({id:2,x:100,y:700})
  app.update(1/60)
  assert.equal(app.world.state,'playing')
  assert.ok(app.world.elapsed>0)
})

test('cold launch, home, and retry all lead to the same expedition', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-high-score', '1200')
  platform.storage.set('geometry-fighter-expedition-high-score', '800')
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.update(1 / 60)
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.labelOf('title').visible, false)
  assert.equal(app.world.build.frame, null)
  assert.equal(app.world.expedition.choosing, false)
  assert.ok(app.world.elapsed > 0 && app.world.bullets.length > 0)
  app.world.state = 'gameover'
  app.update(0)
  app.update(0.31)
  platform.keyHandlers.down({key: 'escape'})
  platform.keyHandlers.up({key: 'escape'})
  app.update(0)
  const card = app.labelOf('expedition')
  assert.equal(card.visible, true)
  assert.deepEqual(app.modeCardRects().map(({ mode }) => mode), ['expedition'])
  for (const key of ['3', '4']) platform.keyHandlers.down({key})
  assert.equal(app.world.state, 'title')
  platform.touchHandlers.start({id: 9, x: 195 + card.x / app.unitsPerCssPixel, y: 422 - card.y / app.unitsPerCssPixel})
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.world.highScore, 800)
  assert.equal(app.controls.engaged, false)
  app.world.highScore = 1800
  app.world.state = 'gameover'
  platform.keyHandlers.down({key: '2'})
  assert.equal(platform.storage.get('geometry-fighter-expedition-high-score'), '1800')
  assert.equal(platform.storage.get('geometry-fighter-high-score'), '1200')
  assert.equal(app.world.highScore, 1800)
  assert.equal(app.world.score, 0)
  assert.equal(app.world.mode, 'expedition')
})

test('temporary weapon pickup updates HUD badge and countdown in boss expedition mode', () => {
  const {app, platform} = makeApp()
  app.start()
  platform.keyHandlers.down({key: '2'})
  app.update(0.016)
  assert.equal(app.labelsByName.get('weapon').visible, false)
  app.world.activateWeapon('lightning')
  app.update(0.2)
  assert.equal(app.labelsByName.get('weapon').visible, true)
  assert.match(app.labelsByName.get('weapon').string, /电弧死光/)
})

test('portrait ignores a saved dual preference and keeps movement-led shooting', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-control-scheme', 'dual')
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  platform.keyHandlers.down({key:'t'})
  app.update(0)
  assert.equal(app.world.state,'playing')
  assert.equal(app.controls.independentAim,false)
  assert.equal(app.labelsByName.has('scheme'),false)
  app.world.enemies.length = 0 // isolate movement-directed fire without a nearby target
  app.world.bullets.length = 0
  platform.keyHandlers.down({key:'d'})
  platform.keyHandlers.down({key:'i'})
  for(let i=0;i<20;i++) app.update(1/60)
  assert.ok(app.world.player.x>25)
  assert.ok(Math.abs(app.world.player.y)<0.01)
  assert.ok(app.world.bullets.length>0)
  assert.ok(app.world.bullets.every(b=>b.vx>700 && Math.abs(b.vy)<35))
  const restored=new GameApp(platform,new RecordingSink())
  assert.equal(restored.controls.independentAim,false)
})

test('a second portrait finger cannot steal movement or enable independent aim', () => {
  const {app,platform}=makeApp()
  app.start()
  platform.keyHandlers.down({key:'1'})
  platform.touchHandlers.start({id:21,x:100,y:600})
  platform.touchHandlers.move({id:21,x:140,y:600})
  platform.touchHandlers.start({id:22,x:300,y:600})
  platform.touchHandlers.move({id:22,x:300,y:500})
  app.update(1/60)
  assert.ok(app.controls.move.x>0)
  assert.equal(app.controls.move.y,0)
  assert.equal(app.controls.independentAim,false)
  assert.equal(app.touchControls.left.id,21)
})

test('the former bomb inputs leave the active movement, enemies and boss attack intact', () => {
  const { app, platform } = makeApp()
  const { BossFight } = require('../assets/scripts/boss-run.ts')
  app.start()
  app.startMode()
  const movement = { id: 1, x: 100, y: 600 }
  platform.touchHandlers.start(movement)
  platform.touchHandlers.move({ ...movement, x: 140 })
  const enemy = app.world.spawnEnemy('grunt', 240, 150)
  const boss = app.world.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.phase = 'strike'
  app.world.player.invulnerable = 0
  platform.touchHandlers.start(movement)
  platform.touchHandlers.start({id: 2, x: 150, y: 600})
  for (const key of [' ', 'b', 'shift']) platform.keyHandlers.down({key})
  app.updateInterface(1)
  assert.equal(app.leftStick.id, movement.id)
  assert.ok(app.controls.move.x > 0)
  assert.equal(enemy.dead, false)
  assert.equal(boss.phase, 'strike')
  assert.equal(app.world.player.invulnerable, 0)
  assert.equal('bombs' in app.world, false)
  assert.ok(!app.labelOf('status').string.includes('●'))
})

test('quality reacts to sustained 50fps and does not carry recovery time into overload', () => {
  const {app}=makeApp()
  app.world.reset()
  app.frameCost=20
  app.evaluateQuality(0.8)
  assert.equal(app.qualityTier,1)
  app.frameCost=16.7
  app.frameWork=4
  app.evaluateQuality(3.9)
  assert.equal(app.qualityTier,1)
  app.frameCost=20
  app.evaluateQuality(0.05)
  assert.equal(app.qualityTier,1)
  app.evaluateQuality(0.71)
  assert.equal(app.qualityTier,0)
  app.frameCost=19
  app.evaluateQuality(10)
  assert.equal(app.qualityTier,0)
})

test('menu cadence does not degrade combat quality and stable 18ms cadence can recover', () => {
  const {app}=makeApp()
  app.frameCost=30
  app.evaluateQuality(10)
  assert.equal(app.qualityTier,2)
  app.world.reset()
  app.evaluateQuality(0.8)
  assert.equal(app.qualityTier,1)
  app.frameCost=18.2
  app.frameWork=1
  app.evaluateQuality(4)
  assert.equal(app.qualityTier,2)
  app.evaluateQuality(10)
  assert.equal(app.qualityTier,2)
  app.world.state='paused'
  app.frameCost=30
  app.evaluateQuality(10)
  assert.equal(app.qualityTier,2)
})

test('a wide viewport shows only the portrait notice and rejects start input', () => {
  const {app, platform, sink} = makeApp({width:844, height:390})
  app.start()
  platform.keyHandlers.down({key:'1'})
  platform.touchHandlers.start({id:1, x:422, y:275})
  app.update(0.016)
  assert.equal(app.world.state, 'title')
  assert.equal(app.world.elapsed, 0)
  assert.deepEqual(sink.labels.map(label => label.string), ['请将设备转回竖屏继续'])
  assert.equal(sink.frames.at(-1), 0)
  platform.metricsValue = { ...platform.metricsValue, width: 390, height: 844 }
  platform.resizeListeners[0]()
  app.update(1 / 60)
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.state, 'playing')
  assert.ok(app.world.elapsed > 0)
})

test('rotating during a run preserves its arena and boss phase until the player resumes in portrait', () => {
  const {app, platform, sink} = makeApp()
  const { BossFight } = require('../assets/scripts/boss-run.ts')
  app.start()
  platform.keyHandlers.down({key:'1'})
  platform.touchHandlers.start({id:7, x:120, y:650})
  platform.touchHandlers.move({id:7, x:160, y:650})
  app.update(0.016)
  const boss = app.world.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.phase = 'warning'
  const portrait = platform.metricsValue
  const before = [app.world.width, app.world.height, app.world.elapsed]
  platform.metricsValue = { ...portrait, width:844, height:390 }
  platform.resizeListeners[0]()
  platform.keyHandlers.down({key:'p'})
  platform.touchHandlers.start({id:8, x:240, y:340})
  app.update(0.05)
  assert.equal(app.synth.paused, true)
  assert.equal(app.world.state, 'paused')
  assert.equal(app.leftStick.active, false)
  assert.deepEqual([app.world.width, app.world.height, app.world.elapsed], before)
  assert.deepEqual(sink.labels.map(label => label.string), ['请将设备转回竖屏继续'])

  platform.metricsValue = portrait
  platform.resizeListeners[0]()
  app.update(0.016)
  assert.equal(app.world.state, 'paused')
  assert.equal(boss.phase, 'warning')
  assert.equal(app.world.elapsed, before[2])
  platform.touchHandlers.start({id:9, x:194, y:650})
  app.update(0.016)
  assert.equal(app.world.state, 'playing')
  assert.ok(app.world.elapsed > before[2])
})

test('standings reappear with their original friend overlay after returning to portrait', () => {
  const platform = new MockPlatform()
  const sink = new RecordingSink()
  const requests = []
  platform.ranking = {
    canvas: { width: 0, height: 0 },
    postMessage: message => requests.push(message)
  }
  const app = new GameApp(platform, sink)
  app.start()
  app.showRanking('expedition')
  const image = app.social.standings
  const rect = () => ({ x: image.x, y: image.y, width: image.width, height: image.height })
  assert.deepEqual(rect(), app.leaderboardPanel.friendArea)
  assert.equal(requests.at(-1).key, 'expedition')
  app.update(0.016)
  assert.equal(app.labelOf('title').glow, 0)

  const portrait = platform.metricsValue
  platform.metricsValue = { ...portrait, width: 844, height: 390 }
  platform.resizeListeners[0]()
  app.update(0)
  assert.equal(app.social.standingsShown, false)
  assert.deepEqual(sink.labels.map(label => label.string), ['请将设备转回竖屏继续'])
  platform.metricsValue = portrait
  platform.resizeListeners[0]()
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.social.standingsShown, true)
  assert.equal(requests.at(-1).key, 'expedition')
  assert.deepEqual(rect(), app.leaderboardPanel.friendArea)
})

test('the score panel lights up once on a strict new record and resets for the next run', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-expedition-high-score', '100')
  const app = new GameApp(platform, new RecordingSink())
  const scoreKill = () => app.world.killEnemy(app.world.spawnEnemy('grunt', 250, 400))
  app.startMode()
  scoreKill()
  scoreKill()
  app.update(0)
  assert.equal(app.world.score, 100)
  assert.equal(app.highScoreFlash, 0)

  scoreKill()
  app.update(0)
  assert.ok(app.highScoreFlash > 0)
  assert.match(app.labelOf('score').string, /最高\s+00000150/)
  const calls = []
  app.renderHighScoreFlash({
    setColor: (...args) => calls.push(args),
    rectFill: (...args) => calls.push(args),
    setWidth() {},
    rectStroke() {}
  })
  assert.deepEqual(calls[0], ['#ffd34e', 124])
  assert.ok(calls[1][0] < 0 && calls[1][1] > 0, 'the flash is behind the upper-left score')

  const firstFlash = app.highScoreFlash
  scoreKill()
  app.update(0.1)
  assert.ok(app.highScoreFlash < firstFlash)
  app.update(0.6)
  assert.equal(app.highScoreFlash, 0)
  scoreKill()
  app.update(0)
  assert.equal(app.highScoreFlash, 0)

  app.startMode()
  assert.equal(app.scoreToBeat, 250)
  assert.equal(app.highScoreFlash, 0)
  for (let index = 0; index < 6; index++) scoreKill()
  app.update(0)
  assert.ok(app.highScoreFlash > 0)
})

test('ally wings emit mirrored connections at every heading', () => {
  const {app} = makeApp()
  for (const angle of [0,Math.PI / 2,0.72,-2.3]) {
    const lines = []
    const renderer = {setWidth(){},setColor(){},shockRing(){},neonSegment(...line){lines.push(line)}}
    drawAlly(app, renderer,{x:31,y:-42,angle,role:'attack'})
    const local = lines.map(line => [0,2].map(i => {
      const x = line[i] - 31, y = line[i+1] + 42
      return [Math.round((x*Math.cos(angle)+y*Math.sin(angle))*1e6)/1e6,Math.round((-x*Math.sin(angle)+y*Math.cos(angle))*1e6)/1e6]
    }))
    for (const segment of local) assert.ok(local.some(other => segment.every((p,i) => p[0] === other[i][0] && Math.abs(p[1]+other[i][1]) < 1e-6)))
    assert.equal(lines.length,4)
  }
})

test('support shield electric arcs follow the player', () => {
  const {app} = makeApp()
  app.world.reset(7)
  app.world.activateSuperWeapon('shield')
  app.world.player.x=50
  app.world.player.y=-80
  const paths=[]
  const renderer={setWidth(){},setColor(){},shockRing(){},neonPolyline(points){paths.push(points.slice())}}
  drawSupport(app, renderer)
  assert.equal(paths.length,3)
  for (const path of paths) for (let i=0;i<path.length;i+=2) {
    const radius=Math.hypot(path[i]-50,path[i+1]+80)/app.unitsPerCssPixel
    assert.ok(radius>26 && radius<30)
  }
})

test('terminal ship destruction dims the full arena, vibrates once and settles the run', () => {
  const { app, platform, sink } = makeApp()
  let pulses = 0
  platform.vibrateShipDestroyed = () => { pulses += 1 }
  app.startMode()
  app.update(0)
  assert.equal(app.labelsByName.has('charge'), false)

  const fills = []
  const rectFill = app.renderer.rectFill.bind(app.renderer)
  app.renderer.rectFill = (...args) => {
    fills.push(args)
    rectFill(...args)
  }

  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0)
  const { width, height } = app.world
  assert.ok(fills.some(([x, y, w, h]) => x === -width / 2 && y === -height / 2 && w === width && h === height))
  assert.equal(sink.camera.halfWidth, width / 2)
  assert.equal(sink.camera.halfHeight, height / 2)
  assert.equal(app.labelOf('message').visible, true)
  assert.equal(app.labelOf('message').y, 0)
  assert.equal(pulses, 1)

  app.update(0.03, 1.14)
  assert.equal(app.world.inDeathPause, true)
  assert.equal(app.labelOf('message').visible, true)
  assert.equal(pulses, 1)

  app.update(0.01)
  assert.equal(app.world.inDeathPause, false)
  assert.equal(app.labelOf('message').visible, false)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.world.player.alive, false)
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(pulses, 1)
})

test('each successful super weapon activation produces exactly one haptic pulse', () => {
  for (const effect of Object.keys(SUPER_DURATIONS)) {
    const {app, platform} = makeApp()
    let pulses = 0
    platform.vibrateSuperWeapon = () => { pulses += 1 }
    app.startMode()
    assert.equal(app.world.activateSuperWeapon(effect), true)
    app.processWorldEvents(app.world.consumeEvents())
    assert.equal(pulses, 1, effect)
    assert.equal(app.world.activateSuperWeapon(effect), false)
    app.processWorldEvents(app.world.consumeEvents())
    assert.equal(pulses, 1, effect)
    app.processWorldEvents([{kind:'shoot', x:0, y:0, color:'#fff', amount:1, text:'', weight:0}])
    assert.equal(pulses, 1, effect)
  }
})

test('black hole eruption retains its visual burst without a super weapon haptic', () => {
  const {app, platform} = makeApp()
  let pulses = 0
  platform.vibrateSuperWeapon = () => { pulses += 1 }
  app.startMode()
  const blackhole = app.world.spawnEnemy('blackhole', 120, 200)
  app.world.eruptBlackhole(blackhole)
  app.processWorldEvents(app.world.consumeEvents())
  assert.equal(pulses, 0)
  assert.equal(app.labelOf('message').string, '引力爆发！')
  assert.ok(app.flashIntensity >= 0.65)
  assert.ok(app.effects.particleCount > 0)
})

test('hull HUD shows repairs separately from banked refit fragments and the hull gauge fills as fragments arrive', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const w = app.world
  dropSalvageAtShip(w, 3)
  app.update(1 / 60)
  assert.equal(app.labelOf('salvage').string, '改装碎片 3/8')
  w.player.invulnerable = 0
  w.takePlayerHit()
  const seed = w.seed
  app.processWorldEvents(w.consumeEvents())
  assert.equal(w.seed, seed)
  dropSalvageAtShip(w, 2)
  app.update(0.12)
  assert.equal(app.labelOf('hull').string, `血量 4/5 · 修复 2/${HULL_REPAIR_COST}`)
  assert.equal(app.labelOf('salvage').string, '改装碎片 3/8 · 待满血')

  const fills = []
  app.renderHullGauge({ setColor() {}, rectFill(...args) { fills.push(args) } })
  const segments = fills.filter(([, , , height]) => height === 8)
  assert.equal(segments.length, 6, 'five hull segments and one partial repair fill')
  assert.equal(segments.at(-1)[2], segments[0][2] * 2 / HULL_REPAIR_COST)
  if (!app.frameOptions.ink) assert.equal(fills.filter(([, , , height]) => height === 3).length, w.hull)

  dropSalvageAtShip(w, HULL_REPAIR_COST - 2)
  app.update(1 / 60)
  assert.equal(app.labelOf('hull').string, '血量 5/5')
  assert.equal(app.labelOf('salvage').string, '改装碎片 3/8')
})

test('final defeat copy persists in the result title even after the third boss', () => {
  const {DEATH_COPY} = require('../assets/scripts/design-tokens.ts')
  const {app} = makeApp()
  app.startMode()
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.processWorldEvents(app.world.consumeEvents())
  const message = app.labelOf('message').string
  assert.equal(message, DEATH_COPY.final.join('\n'))
  app.update(0, 1.15)
  assert.equal(app.world.state, 'gameover')
  const defeat = '远征结束'
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === defeat))
  app.update(1)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === defeat))
  app.startMode()
  app.world.expedition.cleared = 3
  app.world.state = 'gameover'
  app.update(0)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === '首领击破 3'))
})

test('nonfatal hits keep the expedition in combat and only zero hull records a result', () => {
  const { app, platform } = makeApp()
  app.startMode()
  const hit = score => {
    app.world.score = app.world.highScore = score
    app.world.player.invulnerable = 0
    app.world.takePlayerHit()
    app.update(0)
    assert.equal(app.leaderboardPanel.visible, false, 'the death animation plays before settlement')
  }
  for (const score of [120, 350]) {
    hit(score)
    assert.equal(app.leaderboardPanel.visible, false)
    assert.equal(app.world.player.alive, true)
    assert.equal(app.world.state, 'playing')
    assert.equal(app.leaderboard.snapshot('expedition').total, 0)
  }
  app.world.hull = 1
  hit(600)
  app.update(0, 1.15)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.synth.paused, true)
  assert.equal(app.leaderboard.snapshot('expedition').current.score, 600)
  assert.equal(app.leaderboard.snapshot('expedition').total, 1)
  for (let frame = 0; frame < 30; frame += 1) app.update(1 / 60)
  assert.equal(app.leaderboard.snapshot('expedition').total, 1)
  app.handleLeaderboardAction('retry')
  assert.equal(app.world.score, 0)
  assert.equal(app.world.hull, 5)
  app.world.hull = 1
  hit(300)
  app.update(0, 1.15)
  assert.equal(app.leaderboard.snapshot('expedition').current.rank, 2)
  const reopened = new GameApp(platform, new RecordingSink())
  assert.deepEqual(reopened.leaderboard.snapshot('expedition').entries.map(entry => entry.score), [600, 300])
})

test('interstitials only show at final settlement and keep input and audio paused until close', async () => {
  const platform = new MockPlatform()
  let closeAd
  let displays = 0
  platform.showInterstitialAd = () => {
    displays += 1
    return new Promise(resolve => { closeAd = resolve })
  }
  platform.launchOptions = () => ({ query: { challenge: 'expedition', score: '1000' } })
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.update(0)
  assert.equal(displays, 0)
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.labelOf('challenge').visible, true)
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0)
  assert.equal(displays, 0)
  app.update(1 / 60)
  assert.equal(app.world.player.alive, true)
  app.world.score = app.world.highScore = 123
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0, 1.15)
  assert.equal(displays, 1)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.leaderboard.snapshot('expedition').current.score, 123)
  assert.equal(app.synth.paused, true)

  for (let i = 0; i < 60; i++) app.update(1 / 60)
  const elapsed = app.world.elapsed
  const button = app.leaderboardPanel.labels.find(label => label.visible && label.string.includes('再战'))
  assert.ok(button)
  platform.touchHandlers.start({id: 99, x: 195 + button.x / app.unitsPerCssPixel, y: 422 - button.y / app.unitsPerCssPixel})
  platform.keyHandlers.down({key: 'enter'})
  platform.visibilityListener(false)
  platform.clock = 60000
  platform.visibilityListener(true)
  for (const frame of platform.scheduledFrames.splice(0)) frame()
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.world.elapsed, elapsed)
  assert.equal(app.synth.paused, true)
  assert.equal(displays, 1)

  closeAd()
  await Promise.resolve()
  assert.equal(app.interstitialPending, false)
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.world.score, 123)
  platform.keyHandlers.down({key: 'enter'})
  assert.equal(app.world.state, 'gameover', 'closing touch/key cannot immediately restart the run')
  platform.keyHandlers.up({key: 'enter'})
  app.update(0.4)
  platform.keyHandlers.down({key: 'enter'})
  assert.equal(app.world.state, 'playing')
  assert.equal(app.synth.paused, false)

  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0, 1.15)
  assert.equal(displays, 2)
  closeAd()
  await Promise.resolve()
})

test('expedition settlement attempts one ad and a failure leaves settlement and restart available', async t => {
  t.mock.method(console, 'error', () => {})
  for (const failure of ['reject', 'throw']) {
    const {app, platform} = makeApp()
    let displays = 0
    platform.showInterstitialAd = () => {
      displays += 1
      if (failure === 'throw') throw new Error('SDK unavailable')
      return Promise.reject(new Error('no fill'))
    }
    app.startMode()
    app.world.hull = 1
    app.world.player.invulnerable = 0
    app.world.takePlayerHit()
    app.update(0)
    assert.equal(displays, 0)
    assert.equal(app.leaderboardPanel.visible, false)
    app.update(0, 1.15)
    await Promise.resolve()
    assert.equal(displays, 1)
    assert.equal(app.interstitialPending, false)
    assert.equal(app.world.state, 'gameover')
    assert.equal(app.leaderboardPanel.visible, true)
    for (let i = 0; i < 60; i++) app.update(1 / 60)
    assert.equal(displays, 1)
    app.handleLeaderboardAction('retry')
    assert.equal(app.world.state, 'playing')
  }
})

test('storage failures keep the real run playable and disclose unsaved rankings', () => {
  const platform = new MockPlatform()
  platform.storageGet = () => { throw new Error('storage unavailable') }
  let writeAttempts = 0
  platform.storageSet = () => { writeAttempts += 1; throw new Error('quota exceeded') }
  const app = new GameApp(platform, new RecordingSink())
  app.startMode()
  app.world.score = app.world.highScore = 40
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  assert.doesNotThrow(() => app.update(0, 1.15))
  assert.equal(app.leaderboard.snapshot('expedition').current.score, 40)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && /成绩保存失败/.test(label.string)))
  for (let i = 0; i < 60; i++) app.update(1 / 60)
  assert.equal(writeAttempts, 1)
  for (let i = 0; i < 70; i++) app.update(1 / 60)
  assert.equal(writeAttempts, 2)
})

test('hands-free preview deaths do not create local history or pause the demo', () => {
  const platform = new MockPlatform()
  const rankingMessages = []
  platform.ranking = { canvas: { width: 0, height: 0 }, postMessage: message => rankingMessages.push(message) }
  const app = new GameApp(platform, new RecordingSink())
  const writes = platform.sets.length
  app.start()
  app.runHandsFreeDemo(false)
  app.world.score = app.world.highScore = 100000
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0, 1.15)
  assert.equal(app.leaderboardPanel.visible, false)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.leaderboard.snapshot('expedition').total, 0)
  platform.visibilityListener(false)
  assert.equal(platform.sets.length, writes)
  assert.equal(rankingMessages.some(message => message.type === 'publish'), false)
})

test('only a completed expedition advances the cloud score', () => {
  const platform = new MockPlatform()
  const scores = []
  platform.ranking = {
    canvas: { width: 0, height: 0 },
    postMessage(message) { if (message.type === 'publish') scores.push(message.score) }
  }
  const app = new GameApp(platform, new RecordingSink())
  app.startMode()
  app.world.score = app.world.highScore = 200
  app.update(0)
  app.suspendRun()
  assert.deepEqual(scores, [])
  app.world.state = 'playing'
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0, 1.15)
  assert.deepEqual(scores, [200])
})

test('frame work overlaps the next timer-backed RAF delay without duplicate requests', () => {
  const { app, platform } = makeApp()
  const due = []
  platform.requestFrame = callback => due.push({ at: platform.clock + 17, callback })
  app.update = () => { platform.clock += 5 }
  app.start()
  for (let i = 1; i <= 10; i++) {
    assert.equal(due.length, 1)
    const next = due.shift()
    assert.equal(next.at, i * 17, '5 ms work must not extend every 17 ms timer interval to 22 ms')
    platform.clock = next.at
    next.callback()
  }
  assert.equal(due.length, 1)
})

test('an early queued frame is inert after visibility loss or a thrown update', () => {
  for (const failure of ['hidden', 'exception']) {
    const { app, platform } = makeApp()
    let updates = 0
    app.update = () => {
      updates++
      if (failure === 'hidden') platform.visibilityListener(false)
      else throw new Error('frame failed')
    }
    app.start()
    const first = platform.scheduledFrames.shift()
    if (failure === 'exception') assert.throws(first, /frame failed/)
    else first()
    const queued = platform.scheduledFrames.splice(0)
    assert.equal(queued.length, 1)
    queued[0]()
    assert.equal(updates, 1)
    assert.equal(platform.scheduledFrames.length, 0)
    assert.equal(app.framePending, false)
    app.update = () => { updates++ }
    platform.visibilityListener(true)
    platform.scheduledFrames.shift()()
    assert.equal(updates, 2)
    assert.equal(platform.scheduledFrames.length, 1)
  }
})

test('an in-frame missed context-loss transition replaces the invalidated early request', () => {
  const { app, platform, sink } = makeApp()
  app.world.reset()
  app.start()
  sink.available = false
  platform.scheduledFrames.shift()()
  assert.equal(app.world.state, 'paused')
  assert.equal(platform.scheduledFrames.length, 2, 'one stale request and one live recovery request')
  const draws = sink.frames.length
  platform.scheduledFrames.shift()()
  assert.equal(sink.frames.length, draws)
  sink.available = true
  platform.scheduledFrames.shift()()
  assert.equal(sink.frames.length, draws + 1)
  assert.equal(platform.scheduledFrames.length, 1)
})

test('expedition refits require a fresh touch and records survive restart', () => {
  const { app, platform } = makeApp()
  platform.storage.set('geometry-fighter-expedition-high-score', '900')
  app.start()
  app.update(1 / 60)
  const touch = platform.touchHandlers
  const world = app.world
  const xy = (id, x, y) => ({ id, x: 195 + x / app.unitsPerCssPixel, y: 422 - y / app.unitsPerCssPixel })
  assert.equal(world.mode, 'expedition')
  touch.start(xy(2, -80, -400))
  touch.move(xy(2, 40, -400))
  dropSalvageAtShip(world)
  app.update(1 / 60)
  assert.ok(world.expedition.choosing)
  touch.move(xy(2, 0, 62))
  touch.start(xy(3, 0, 62))
  assert.equal(world.build.frame, null)
  touch.end(3)
  touch.end(2)
  touch.start(xy(4, 0, 62))
  assert.equal(world.build.frame, 'lance')
  assert.equal(world.build.fire, 1)
  const chosenAt = world.elapsed
  app.effects.clear()
  touch.move(xy(4, 120, -300))
  app.update(1 / 60)
  assert.equal(world.elapsed, chosenAt)
  assert.equal(app.labelOf('salvage').string, '改装碎片 0/32')
  assert.equal(app.effects.shockwaves.length, 2)
  touch.end(4)
  touch.start(xy(5, -80, -400))
  touch.move(xy(5, 50, -400))
  app.update(1 / 60)
  assert.ok(world.elapsed > chosenAt)
  touch.end(5)
  let ads = 0
  platform.showInterstitialAd = () => { ads++ }
  world.highScore = world.score = 25000
  world.state = 'gameover'
  app.update(0.01)
  app.update(0.01)
  assert.equal(ads, 1)
  assert.equal(app.rankCollection.snapshot().unlockedCount, 1)
  assert.equal(app.leaderboard.snapshot('expedition').total, 1)
  assert.equal(platform.storage.get('geometry-fighter-expedition-high-score'), '25000')
  const restarted = new GameApp(platform, new RecordingSink())
  restarted.startMode('expedition')
  assert.equal(restarted.world.highScore, 25000)
  assert.equal(restarted.leaderboard.snapshot('expedition').entries[0].score, 25000)
  restarted.startMode('expedition')
  assert.equal(restarted.world.highScore, 25000)
})

test('salvage module cards preview their evolution and accept touch and keyboard selections', () => {
  const { app, platform } = makeApp({ width: 360, height: 640 })
  const key = value => {
    platform.keyHandlers.down({ key: value })
    platform.keyHandlers.up({ key: value })
  }
  app.start()
  const w = app.world
  w.reset(1, 'expedition', true)
  dropSalvageAtShip(w)
  app.update(1 / 60)
  key('3')
  assert.equal(w.build.frame, null)
  assert.equal(app.labelOf('modTitle').visible, false)
  key('1')
  const untilRefit = () => {
    const run = w.expedition
    run.cleared++
    run.celebrationTimer = 1 / 60
    dropSalvageAtShip(w)
    w.update(1 / 60, { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true })
    assert.ok(run.drafting && w.chooseUpgrade(0))
    run.refitDelay = 0
    app.update(1 / 60)
    assert.ok(w.expedition.choosing)
  }
  untilRefit()
  assert.match(app.labelOf('modTitle').string, /回声翼$/)
  assert.match(app.labelOf('altModTitle').string, /护盾翼$/)
  assert.match(app.labelOf('modNote').string, /进阶可选分裂或追猎/)
  const cardY = app.labelOf('modDetail').y
  platform.touchHandlers.start({ id: 7, x: 180, y: 320 - cardY / app.unitsPerCssPixel })
  platform.touchHandlers.end(7)
  assert.ok(w.awaitingPilot)
  assert.equal(w.build.mod, 'echo')
  untilRefit()
  assert.match(app.labelOf('modTitle').string, /分裂回声$/)
  assert.match(app.labelOf('altModTitle').string, /追猎回声$/)
  assert.doesNotMatch(app.labelOf('modNote').string, /进阶可选/)
  key('3')
  assert.equal(w.build.mod, 'split')
  assert.equal(w.build.refits, 3)
})

test('the first boss warning teaches the skim and a successful counter uses the systems HUD', () => {
  const { app } = makeApp()
  app.start()
  const w = app.world
  dropSalvageAtShip(w)
  app.update(1 / 60)
  app.pickRefit(0)
  w.expedition.approach = 2
  w.awaitingPilot = false
  app.update(1 / 60)
  assert.match(app.labelOf('message').string, /擦过首领弹可触发反击/)
  w.build.slipCooldown = 3
  app.update(0.12)
  assert.match(app.labelOf('buildStatus').string, /擦弹反击/)
  assert.doesNotMatch(app.labelOf('message').string, /擦弹反击/)
  w.build.slipCooldown = 2
  app.update(0.12)
  assert.doesNotMatch(app.labelOf('buildStatus').string, /擦弹反击/)
})

test('an expedition finish publishes only its completed score and refreshes its own friend board', () => {
  const platform = new MockPlatform()
  const messages = []
  platform.ranking = { canvas: { width: 1, height: 1 }, postMessage: message => messages.push(message) }
  let shared
  platform.share = payload => { shared = payload }
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.update(0.1)
  assert.deepEqual(messages.map(m => [m.type, m.key]), [['target', 'expedition']], 'the opening fight only sends live target updates, never publish or ranking')
  app.world.score = 2700
  app.world.state = 'gameover'
  app.update(0.1)
  const settled = messages.filter(m => m.type !== 'target')
  assert.deepEqual(settled.map(m => [m.type, m.key]), [['publish', 'expedition'], ['ranking', 'expedition']])
  assert.equal(settled[0].score, 2700)
  app.update(0.4)
  const well = app.leaderboardPanel.friendArea
  const refresh = app.leaderboardPanel.actionAt(well.x, well.y)
  assert.equal(refresh, 'refresh')
  app.handleLeaderboardAction(refresh)
  assert.equal(messages.at(-1).refresh, true)
  app.handleLeaderboardAction('share')
  assert.equal(shared.query, 'challenge=expedition&score=2700')
  const challenger = new MockPlatform()
  challenger.launchOptions = () => ({ query: Object.fromEntries(new URLSearchParams(shared.query)) })
  const other = new GameApp(challenger, new RecordingSink())
  other.start()
  assert.equal(other.world.mode, 'expedition')
  assert.equal(other.challenge.score, 2700)
  app.showRanking('expedition')
  assert.equal(messages.at(-1).key, 'expedition')
  assert.ok(messages.filter(m => m.type === 'publish').every(m => m.key === 'expedition' && m.score === 2700))
})

test('instanced emitStandardBullets survives buffer growth and growInstancesTo preserves shockRing bits', () => {
  const { VectorRenderer, INSTANCE_WORDS, INSTANCE_RING_MODE, parseHexRgb } = require('../assets/scripts/renderer.ts')
  const r = new VectorRenderer(6 * 256, true)
  const expectedWord = (parseHexRgb('#42efff') | INSTANCE_RING_MODE) >>> 0
  r.begin()
  r.setColor('#42efff', 240)
  r.shockRing(10, 20, 50, 8, 0.8)
  const bullets = Array.from({ length: 300 }, (_, i) => ({
    kind: i === 250 ? 'aux' : 'bullet',
    source: 'player',
    x: i * 2,
    y: i,
    vx: 100,
    vy: 0,
    angle: 0
  }))
  r.emitStandardBullets(bullets, 16, 4, parseHexRgb('#ffe45c'), parseHexRgb('#42efff'), 250, 0.88, (b) => {
    for (let k = 0; k < 20; k += 1) r.spark(b.x, b.y, b.x - 10, b.y, 4, 0.8)
  })
  const words = new Uint32Array(r.instances.buffer)
  assert.equal(words[8], expectedWord, 'shockRing mode and RGB bits survive instance buffer growth intact')
  const lastBase = (r.instanceCount - 1) * INSTANCE_WORDS
  assert.equal(r.instances[lastBase], 299 * 2 + 3, 'standard bullets after buffer growth write into the grown buffer')
  assert.equal(r.instances[lastBase + 1], 299)
})

test('compact leaderboard labels are registered with GameApp and refit transitions update labels immediately', () => {
  const { app, sink } = makeApp({ width: 390, height: 500 })
  app.start()
  app.update(0.016)
  // Trigger first refit while HUD throttle clock is still > 0.
  dropSalvageAtShip(app.world)
  app.update(0.016)
  assert.equal(app.world.expedition.choosing, true)
  assert.equal(app.labelOf('refitTitle').visible, true, 'refit title renders on the very first hangar frame')
  assert.equal(app.labelOf('gunTitle').visible, true, 'refit card text renders without waiting for HUD throttle')

  // Trigger game over on a short portrait viewport where LeaderboardPanel switches to compact labels.
  app.world.expedition.choosing = false
  app.world.score = 1234
  app.world.state = 'gameover'
  app.update(0.016)
  const drawn = sink.labels
  const visiblePanelLabels = app.leaderboardPanel.labels.filter(label => label.visible)
  assert.ok(visiblePanelLabels.length > 0)
  for (const label of visiblePanelLabels) {
    assert.ok(drawn.includes(label), `compact label "${label.string}" must be registered in GameApp.labels`)
  }
})

test('WebPlatform suspends on window blur and resumes on focus without duplicating visibilitychange', () => {
  const { WebPlatform } = require('../assets/scripts/platform.ts')
  const winListeners = new Map()
  const docListeners = new Map()
  const doc = {
    visibilityState: 'visible',
    createElement: () => ({ width: 0, height: 0, style: {} }),
    getElementById: () => null,
    addEventListener(type, fn) { docListeners.set(type, fn) }
  }
  const win = {
    innerWidth: 390,
    innerHeight: 844,
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener(type, fn) { winListeners.set(type, fn) }
  }
  const canvas = { width: 390, height: 844, style: {}, addEventListener() {}, getContext() { return null } }
  const platform = new WebPlatform(win, doc, canvas)
  const states = []
  platform.onVisibility(visible => states.push(visible))

  winListeners.get('blur')()
  doc.visibilityState = 'hidden'
  docListeners.get('visibilitychange')()
  assert.deepEqual(states, [false], 'blur followed by hidden visibilitychange emits suspend once')

  winListeners.get('focus')()
  assert.deepEqual(states, [false], 'focus while document is still hidden does not resume')

  doc.visibilityState = 'visible'
  docListeners.get('visibilitychange')()
  winListeners.get('focus')()
  assert.deepEqual(states, [false, true], 'returning to visible and focused emits resume once')

  winListeners.get('blur')()
  winListeners.get('focus')()
  assert.deepEqual(states, [false, true, false, true], 'blur and focus while visible toggle cleanly')
})

test('the privacy prompt exposes once per WeChat request and only resolves an explicit completed tap', () => {
  const platform = new MockPlatform()
  let request
  let policyViews = 0
  platform.onNeedPrivacyAuthorization = listener => { request = listener }
  platform.openPrivacyContract = () => { policyViews++ }
  const sink = new RecordingSink()
  const app = new GameApp(platform, sink)
  app.start()
  const first = [], second = []
  request(result => first.push(result.event))
  request(result => second.push(result.event))

  const touch = platform.touchHandlers
  function point(x, y) {
    return { id: 1, x: 195 + x / app.unitsPerCssPixel, y: 422 - y / app.unitsPerCssPixel }
  }
  function tap(p) { touch.start(p); touch.end(p.id, p) }
  const agree = point(142, -158), decline = point(-142, -158), policy = point(0, -48)
  tap(agree)
  assert.deepEqual(first, [])
  app.update(1 / 60)
  app.update(1 / 60)
  assert.ok(sink.labels.some(label => label.string.includes('查看《用户隐私保护指引》')))
  tap(policy)
  assert.equal(policyViews, 1)
  touch.start(agree)
  touch.end(agree.id)
  touch.start(agree)
  touch.end(agree.id, decline)
  assert.deepEqual(first, ['exposureAuthorization'])
  assert.deepEqual(second, first)
  tap(decline)
  assert.deepEqual(first, ['exposureAuthorization', 'disagree'])
  assert.deepEqual(second, first)
  assert.equal(app.privacyPrompt.visible, false)

  const retry = []
  request(result => retry.push(result.event))
  app.update(1 / 60)
  tap(agree)
  assert.deepEqual(retry, ['exposureAuthorization', 'agree'])
  assert.equal(app.privacyPrompt.visible, false)
})

test('critical hull pulses locally at both danger levels, without raster churn, and resets after repairs', () => {
  for (const mode of ['expedition']) {
    const { app } = makeApp()
    app.startMode(mode)
    const w = app.world
    const label = app.labelOf('hull')
    w.enemies.length = 0
    w.player.invulnerable = 0
    w.takePlayerHit(3)
    app.update(0)
    assert.equal(app.hullPulse, 1)
    assert.match(label.string, /低血量 2\/5/)
    const revision = label.rasterRevision
    w.elapsed = 0.5
    app.render()
    assert.ok(app.hullPulse < 0.001)
    assert.equal(label.rasterRevision, revision)
    w.player.invulnerable = 0
    w.takePlayerHit()
    app.update(0)
    assert.match(label.string, /危急 1\/5/)
    w.elapsed = 0.625
    app.render()
    assert.equal(app.hullPulse, 1)
    w.state = 'paused'
    app.update(0)
    assert.equal(app.hullPulse, 0)
    w.state = 'playing'
    w.spawnGeoms(0, 0, HULL_REPAIR_COST * 2)
    app.update(0)
    assert.equal(w.hull, 3)
    assert.equal(app.hullPulse, 0)
    assert.match(label.string, /^血量 3\/5/)
    w.player.invulnerable = 0
    w.takePlayerHit(3)
    app.update(0)
    assert.equal(app.hullPulse, 0)
  }
})

test('the browser preview triggers both hull warnings and keeps the text clear of the pilot', () => {
  const { app } = makeApp({ width: 375, height: 667 })
  app.runHandsFreeDemo('warning')
  app.start()
  const title = app.labelOf('hullWarning')
  const seen = new Set()
  for (let frame = 0; frame < 360; frame++) {
    app.update(1 / 60)
    if (!title.visible) continue
    seen.add(app.world.hull)
    assert.ok(Math.abs(title.y - 17 - app.world.player.y) >= 100)
    assert.ok(title.y + 21 < app.labelOf('hull').y)
  }
  assert.deepEqual([...seen], [2, 1])
})

test('low hull flashes once per hit, preserves combat messages and fades without new rasters', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const w = app.world
  const title = app.labelOf('hullWarning')
  const hint = app.labelOf('repairHint')
  const { parseHexRgb } = require('../assets/scripts/color.ts')
  let flashes = 0
  const rect = app.renderer.rectFill.bind(app.renderer)
  app.renderer.rectFill = (x, y, width, height) => {
    // The pause veil also covers the playfield. Only count the hit flash.
    if (width === w.width && height === w.height && app.renderer.color === parseHexRgb('#ff223d')) flashes++
    rect(x, y, width, height)
  }
  const hit = damage => {
    w.player.invulnerable = 0
    w.takePlayerHit(damage)
    app.update(0)
  }
  hit(2)
  assert.equal(title.visible, false)
  assert.equal(flashes, 0)
  app.showMessage('首领接近', '#ffffff', 3)
  hit(1)
  assert.equal(flashes, 1)
  assert.match(title.string, /血量过低.*2 点/)
  assert.match(hint.string, /绿色碎片回血/)
  assert.equal(app.labelOf('message').string, '首领接近')
  assert.equal(w.state, 'playing')
  const revision = title.rasterRevision
  w.elapsed += 1.8
  app.render()
  assert.ok(title.visible && title.opacity > 0 && title.opacity < 1)
  assert.equal(title.rasterRevision, revision)
  assert.equal(flashes, 1)
  w.elapsed += 0.3
  app.render()
  assert.equal(title.visible || hint.visible, false)
  hit(1)
  assert.match(title.string, /仅剩 1 点/)
  assert.equal(title.opacity, 1)
  assert.equal(flashes, 2)
  w.state = 'paused'
  app.render()
  assert.equal(title.visible || hint.visible, false)
  w.state = 'playing'
  w.spawnGeoms(w.player.x, w.player.y, HULL_REPAIR_COST)
  app.update(0)
  assert.equal(w.hull, 2)
  assert.equal(title.visible || hint.visible, false)
  assert.equal(flashes, 2)
  hit(1)
  assert.equal(title.visible, true)
  hit(1)
  assert.equal(title.visible || hint.visible, false)
  app.startMode('expedition')
  app.update(0)
  assert.equal(title.visible || hint.visible, false)
})

test('deferred salvage explains the wait, and fourth cards are selectable on short and narrow screens', () => {
  for (const metrics of [{ width: 390, height: 500 }, { width: 320, height: 568 }]) {
    const { app, platform } = makeApp(metrics)
    app.start()
    const w = app.world
    w.reset(1, 'expedition', true)
    dropSalvageAtShip(w, 40)
    app.update(1 / 60)
    app.pickRefit(0)
    w.awaitingPilot = false
    app.update(1 / 60)
    assert.equal(w.expedition.choosing, false)
    assert.match(app.labelOf('salvage').string, /32\/32 · 战后改装/)
    const run = w.expedition
    for (let stage = 1; stage <= 2; stage++) {
      run.cleared = stage
      run.celebrationTimer = 1 / 60
      w.awaitingPilot = false
      if (stage === 2) dropSalvageAtShip(w)
      app.update(1 / 60)
      assert.ok(run.drafting && w.chooseUpgrade(0))
      run.refitDelay = 0
      app.update(1 / 60)
      assert.ok(run.choosing)
      const heading = app.labelOf('refitTitle')
      const prompt = app.labelOf('prompt')
      const subY = prompt.y + (prompt.config.height - prompt.config.lineHeight) / 2
      assert.ok(heading.y - subY >= 36)
      const alt = app.labelOf('altModTitle')
      assert.ok(alt.visible)
      const y = metrics.height / 2 - alt.y / app.unitsPerCssPixel
      assert.ok(y < metrics.height - 34)
      if (stage === 1) {
        platform.touchHandlers.start({ id: 8, x: metrics.width / 2, y })
        platform.touchHandlers.end(8)
        assert.equal(w.build.mod, 'guard')
      } else {
        platform.keyHandlers.down({ key: '4' })
        platform.keyHandlers.up({ key: '4' })
        assert.equal(w.build.mod, 'phase')
      }
      assert.ok(w.awaitingPilot)
      assert.equal(w.build.salvage, 0)
    }
  }
})

test('shot audio follows the volley even when the weapon changes before events are consumed', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const world = app.world
  const shots = []
  app.synth.shoot = (tier, kind) => shots.push(kind)
  for (const weapon of [null, 'homing', 'overload', 'split', 'ricochet']) {
    world.activeWeapon = weapon
    world.fire(0)
  }
  world.activeWeapon = null
  app.processWorldEvents(world.consumeEvents())
  assert.deepEqual(shots, ['bullet', 'missile', 'overload', 'cluster', 'ricochet'])
})

test('launch, incoming fire and slip pass follow the real event and direction', () => {
  const { app } = makeApp()
  const w = app.world
  const cues = []
  app.synth.cue = (name, step, pan) => cues.push([name, pan])
  app.startMode('expedition')
  app.processWorldEvents(w.consumeEvents())
  assert.deepEqual(cues.splice(0), [['launch', undefined]])
  const volley = { kind: 'enemy_volley', x: -w.width / 4, y: 130, amount: 5 }
  app.processWorldEvents([volley])
  assert.deepEqual(cues, [], 'the fan was cleared before presentation')
  w.swarmShots.push({ x: volley.x, y: volley.y })
  app.processWorldEvents([volley])
  assert.deepEqual(cues.splice(0), [['enemyVolley', -0.32]])
  for (const angle of [0, Math.PI, Math.PI / 2]) {
    app.processWorldEvents([{ kind: 'slip_counter', x: 0, y: 0, amount: 1, angle }])
  }
  assert.deepEqual(cues.map(([name, pan]) => [name, Math.round(pan * 100) || 0]),
    [['counter', -62], ['counter', 62], ['counter', 0]])
})

test('a frame plays its biggest blast, highest pickup and most consequential boss transition once', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const heard = []
  app.synth.cue = name => heard.push(name)
  app.synth.explosion = count => heard.push('blast ' + count)
  app.synth.geomPickup = streak => heard.push('geom ' + streak)
  const event = (kind, amount = 1, weight = 0) => ({kind, amount, weight, x:0, y:0, color:'#ffffff', text:''})
  app.processWorldEvents([event('geom', 3), event('kill', 100, 76), event('geom', 4), event('kill', 100, 28)])
  assert.deepEqual(heard.sort(), ['blast 95', 'geom 4'])
  heard.length = 0
  app.processWorldEvents([event('kill', 500, 135), event('supernova')])
  app.processWorldEvents([event('boss_part'), event('boss_phase', 1)])
  app.processWorldEvents([event('boss_phase', 2), event('boss_defeat')])
  assert.deepEqual(heard, ['supernova', 'exposed', 'victory'])
})

test('guard depletion, armor contact and hull damage have separate cues', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const { world } = app
  world.consumeEvents()
  world.build.mod = 'guard'
  world.build.guardCharge = world.build.guardCapacity
  world.build.plates = 1
  for (let i = 0; i < 3; i++) {
    world.player.invulnerable = 0
    world.takePlayerHit()
  }
  const heard = []
  app.synth.cue = name => heard.push(name)
  app.processWorldEvents(world.consumeEvents())
  assert.deepEqual(heard, ['shieldBreak', 'shield', 'damage'])
})

test('every boss renders warning, strike and enraged projectiles in browser preview', () => {
  const { BOSS_NAMES } = require('../assets/scripts/boss-run.ts')
  const { app } = makeApp()
  for (const kind of Object.keys(BOSS_NAMES)) {
    app.runHandsFreeDemo('boss', kind)
    const w = app.world
    const boss = w.expedition.boss
    boss.health = boss.maxHealth * 0.4
    for (const dt of [1.21, 1.17, 0.08]) {
      boss.update(dt, w.player, w.width, w.height)
      app.render()
    }
    assert.equal(boss.phase, 'strike', kind)
  }
})

test('field repairs show the faulty part, live fragment count and time to detachment', () => {
  const { app } = makeApp()
  const w = app.world
  w.reset(1, 'expedition', true)
  w.build.install(0)
  w.expedition.cleared = 1
  w.expedition.rush = true
  w.expedition.approach = 8.01
  app.update(0.02)
  const status = app.labelOf('buildStatus')
  assert.ok(status.visible)
  assert.match(status.string, /副炮抢修.*0\/12.*5 秒后脱落/)
  w.spawnGeoms(0, 0, 5)
  for (let i = 0; i < 70; i++) app.update(1 / 60)
  assert.match(status.string, /5\/12.*4 秒后脱落/)
  w.spawnGeoms(0, 0, 7)
  for (let i = 0; i < 12; i++) app.update(1 / 60)
  assert.match(status.string, /火控 1/)
})

test('core draft freezes combat, previews the exchange and accepts either touch or key 3', () => {
  for (const touch of [true, false]) {
    const { platform, app } = makeApp()
    app.start()
    const w = app.world
    w.reset(1, 'expedition', true)
    w.build.install(0)
    w.build.core = 'gravity'
    const run = w.expedition
    run.cleared = 3
    run.extend()
    run.stages[2].kind = 'web'
    run.choosing = run.drafting = true
    const seed = w.seed
    for (let i = 0; i < 5; i++) app.update(1 / 60)
    assert.equal(w.elapsed, 0)
    assert.equal(w.seed, seed)
    assert.equal(app.labelOf('coreName').visible, true)
    assert.match(app.labelOf('coreName').string, /雷网核心.*替换引力核心/)
    assert.match(app.labelOf('coreDetail').string, /剪翼/)
    if (touch) {
      platform.touchHandlers.start({ id: 4, x: 195, y: 422 - app.labelOf('coreName').y / app.unitsPerCssPixel })
      platform.touchHandlers.end(4)
    } else {
      platform.keyHandlers.down({ key: '3' })
      platform.keyHandlers.up({ key: '3' })
    }
    app.update(1/60)
    assert.equal(run.choosing, false)
    assert.equal(w.wave, 4)
    assert.equal(w.build.core, 'web')
    assert.equal(app.labelOf('coreName').visible, false)
    assert.equal(app.labelOf('coreStatus').string, '雷网核心')
  }
})

test('battle audio tracks the biggest explosion, the triggering core and low hull status', () => {
  const { app } = makeApp()
  app.startMode('expedition')
  const cues = []
  app.synth.cue = (name, step, pan) => cues.push({ name, step, pan })
  const w = app.world
  w.consumeEvents()
  w.hull = 2
  w.pushEvent('kill', w.width / 2, 0, '#ffffff', 100, '', 76)
  w.pushEvent('kill', -w.width / 2, 0, '#ffffff', 25, '', 18)
  w.pushEvent('hull_hit', 0, 0, '#ffffff', 1, '')
  w.coreTriggered('web', { x: -w.width / 2, y: 0 })
  app.processWorldEvents(w.consumeEvents())
  assert.equal(cues.find(c => c.name === 'damage').step, 1)
  assert.equal(cues.find(c => c.name === 'web').pan, -0.64)
  assert.equal(cues.find(c => c.name === 'largeBlast').pan, 0.64)
})

test('optional flight demos show their targets, finish through steering and keep the HUD out of menus', () => {
  for (const mode of ['charge', 'chase', 'gates', 'swap']) {
    const { app } = makeApp({ width: 320, height: 568 })
    app.runHandsFreeDemo(mode)
    const w = app.world
    const kind = w.flightTarget.kind
    app.update(1 / 60)
    app.render()
    const label = app.labelOf('objective')
    assert.equal(label.visible, true, mode)
    if (mode === 'swap') assert.match(label.string, /雷网核心.*绕过保留/)
    for (let i = 0; i < 8 * 60 && w.flightTarget; i++) app.update(1 / 60)
    assert.equal(w.flightTarget, null, mode)
    if (mode === 'swap') assert.equal(w.build.core, 'web')
    else assert.equal(w.flightReward, kind)
    app.render()
    w.state = 'paused'
    app.update(1 / 60)
    assert.equal(label.visible, false)
  }
})

test('a short portrait draft supports touch and keyboard rerolls without picking another route', () => {
  for (const touch of [true,false]) {
    const { app, platform } = makeApp({width:390, height:500})
    app.start()
    app.runHandsFreeDemo('cores')
    app.update(1/60)
    const w = app.world, r = w.expedition
    const tap = label => {
      const {x,y} = app.labelOf(label)
      platform.touchHandlers.start({id:31,x:195+x/app.unitsPerCssPixel,y:250-y/app.unitsPerCssPixel})
      platform.touchHandlers.end(31)
    }
    const key = key => { platform.keyHandlers.down({key}); platform.keyHandlers.up({key}) }
    const choices = r.stages[2].choices
    assert.ok(app.labelOf('reroll').visible)
    assert.match(app.labelOf('leftRoute').string, /巡航/)
    assert.match(app.labelOf('rightRoute').string, /强袭/)
    if (touch) tap('reroll')
    else key('r')
    app.update(1/60)
    assert.ok(r.choosing)
    assert.equal(app.labelOf('reroll').visible,false)
    assert.equal(new Set([...choices, ...r.stages[2].choices]).size,4)
    const next = r.routeBoss(true)
    if (touch) tap('rightRoute')
    else key('2')
    assert.ok(r.rush && !r.choosing)
    assert.equal(r.stages[3].kind,next)
  }
})

function destroyShip(app) {
  app.world.hull = 1
  app.world.player.invulnerable = 0
  app.world.takePlayerHit()
  app.update(0, 1.15)
  app.update(0.32)
}

function rewardedRun(show) {
  const platform = new MockPlatform()
  platform.showRewardedAd = show
  platform.storage.set('nova-rift-revive-intro-v1', '1')
  const app = new GameApp(platform, new RecordingSink(), { localScoresOnly: true })
  app.start()
  app.update(1 / 60)
  app.world.score = 4321
  return { platform, app }
}

test('expedition offers a single optional revive before recording the final score and rank', async t => {
  let close
  const show = t.mock.fn(() => new Promise(resolve => { close = resolve }))
  const { platform, app } = rewardedRun(show)
  const awards = t.mock.method(app.rankCollection, 'recordRun')
  const run = app.world.expedition
  const build = app.world.build
  build.install(0)
  const elapsed = app.world.elapsed
  destroyShip(app)
  assert.equal(app.reviveState, 'offered')
  assert.equal(app.leaderboard.snapshot('expedition').total, 0)
  assert.equal(awards.mock.callCount(), 0)
  assert.equal(app.synth.paused, true)
  const button = { id: 32, x: 195, y: 457 }
  platform.touchHandlers.start(button)
  platform.touchHandlers.end(32)
  platform.touchHandlers.start(button)
  platform.touchHandlers.end(32, { ...button, y: 520 })
  assert.equal(show.mock.callCount(), 0, 'cancel or drag away must not start an ad')
  platform.touchHandlers.start(button)
  platform.touchHandlers.end(32, button)
  platform.keyHandlers.down({ key: 'v' })
  platform.keyHandlers.down({ key: 'Enter' })
  platform.visibilityListener(false)
  assert.equal(show.mock.callCount(), 1)
  close({ ended: true })
  await Promise.resolve()
  platform.visibilityListener(true)
  app.update(1 / 60)
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.world.expedition, run)
  assert.equal(app.world.build, build)
  assert.equal(app.world.score, 4321)
  assert.equal(app.world.hull, app.world.maxHull)
  assert.equal(app.world.elapsed, elapsed)
  assert.equal(app.world.player.invulnerable, 3)
  assert.equal(app.world.awaitingPilot, true)
  assert.equal(app.synth.paused, true)
  platform.touchHandlers.start({ id: 44, x: 195, y: 633 })
  app.update(1 / 60)
  assert.equal(app.world.awaitingPilot, false)
  assert.equal(app.synth.paused, false)
  assert.ok(app.world.elapsed > elapsed)
  app.world.score = 6543
  destroyShip(app)
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.leaderboard.snapshot('expedition').current.score, 6543)
  assert.equal(app.leaderboard.snapshot('expedition').total, 1)
  assert.equal(awards.mock.callCount(), 1)
  assert.equal(show.mock.callCount(), 1)
  app.handleLeaderboardAction('retry')
  assert.equal(app.world.hasRevived, false)
  destroyShip(app)
  assert.equal(app.reviveState, 'offered')
})

test('skipping, closing early or losing the ad each settle the same run once without an interstitial', async t => {
  for (const outcome of ['skip', 'incomplete', 'error', 'no-fill']) {
    const show = t.mock.fn(async () => {
      if (outcome === 'error') throw Error('SDK unavailable')
      return { ended: false }
    })
    const { app, platform } = rewardedRun(show)
    platform.showInterstitialAd = t.mock.fn()
    if (outcome === 'no-fill') platform.rewardedAdReady = () => false
    destroyShip(app)
    if (outcome !== 'no-fill') platform.keyHandlers.down({key: outcome === 'skip' ? 'Escape' : 'v'})
    await Promise.resolve()
    app.update(0.5)
    assert.equal(show.mock.callCount(), ['skip', 'no-fill'].includes(outcome) ? 0 : 1)
    assert.equal(platform.showInterstitialAd.mock.callCount(), 0)
    assert.equal(app.leaderboardPanel.visible, true)
    assert.equal(app.leaderboard.snapshot('expedition').total, 1)
    assert.equal(app.world.player.alive, false)
  }
})

test('an old video callback cannot revive a demo or write it into expedition history', async t => {
  let close
  const { app, platform } = rewardedRun(() => new Promise(resolve => { close = resolve }))
  destroyShip(app)
  platform.keyHandlers.down({key:'v'})
  app.runHandsFreeDemo('play')
  close({ended:true})
  await Promise.resolve()
  destroyShip(app)
  assert.equal(app.world.hasRevived, false)
  assert.equal(app.reviveState, 'inactive')
  assert.equal(app.leaderboard.snapshot('expedition').total, 0)
})

test('author tipping only follows a deliberate results tap and never changes score or retry', () => {
  const platform = new MockPlatform()
  let opened = 0
  platform.rewardAuthor = () => { opened++ }
  const app = new GameApp(platform, new RecordingSink(), { localScoresOnly: true })
  app.start()
  app.startMode('expedition')
  app.world.score = 1425
  app.showResults()
  const panel = app.leaderboardPanel
  const label = panel.labels.find(item => item.visible && item.string === '赞赏作者')
  assert.ok(label)
  assert.equal(panel.keyAction('s'), null)
  assert.equal(panel.actionAt(label.x, label.y), 'rewardAuthor')
  const tap = { id: 77, x: 195 + label.x * 390 / 720, y: 422 - label.y * 390 / 720 }
  const { start, end } = platform.touchHandlers
  start(tap)
  end(tap.id, tap)
  app.leaderboardInputDelay = 0
  start(tap)
  end(tap.id)
  start(tap)
  end(tap.id, { ...tap, y: 0 })
  start(tap)
  assert.equal(opened, 0)
  end(tap.id, tap)
  assert.equal(opened, 1)
  assert.equal(app.world.score, 1425)
  assert.equal(app.world.state, 'gameover')
  app.handleLeaderboardAction('retry')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.world.mode, 'expedition')
})

test('boss sounds follow the selected route, live phase timing and defeated ship after the world clears it', () => {
  const { BOSS_NAMES } = require('../assets/scripts/boss-run.ts')
  const idle = { start: false, pause: false, engaged: true, aim: { x: 0, y: 1 }, move: { x: 0, y: 0 } }
  for (const kind of Object.keys(BOSS_NAMES)) {
    const { app } = makeApp()
    app.startMode('expedition')
    const w = app.world, run = w.expedition
    w.consumeEvents()
    w.player.invulnerable = 30
    const heard = []
    app.synth.boss = (id, cue, seconds, enraged) => {
      assert.equal(id, kind)
      heard.push(cue)
      if (cue === 'lockOn' || cue === 'strike') {
        assert.equal(seconds, run.boss.phaseDuration)
        assert.equal(enraged, run.boss.enraged)
      }
    }
    const tick = () => {
      w.update(1 / 60, idle)
      app.processWorldEvents(w.consumeEvents())
    }
    run.stages[0].kind = kind
    run.approach = 2
    tick()
    run.approach = 0
    tick()
    run.boss.timer = 0.001
    tick()
    run.boss.timer = 0.001
    tick()
    run.boss.damageCore(run.boss.maxHealth * 0.6)
    tick()
    run.boss.health = 0
    tick()
    assert.equal(run.boss, null)
    assert.deepEqual(heard, ['warning', 'arrival', 'lockOn', 'strike', 'phase', 'victory'], kind)
  }
})

test('piercing a lethal target keeps one entry crack and its direction across the rest of a volley', () => {
  const { IMPACT } = require('../assets/scripts/sound-bank.ts')
  const { app } = makeApp()
  app.startMode('expedition')
  const w = app.world
  w.consumeEvents()
  const heard = []
  app.synth.cue = (key, step, pan) => { if (key === 'hit') heard.push({ step, pan }) }
  const first = w.spawnEnemy('grunt', -120, 150, false)
  const second = w.spawnEnemy('grunt', 120, 150, false)
  first.spawnTimer = second.spawnTimer = 0
  w.bullets = [{ previousX: -240, previousY: 150, x: 240, y: 150, vx: 850, vy: 0,
    sweepPending: true, life: 1, radius: 3, angle: 0, kind: 'bullet', source: 'player', pierces: true }]
  w.resolveCollisions()
  const events = w.consumeEvents()
  assert.equal(first.dead, true)
  assert.ok(second.health > 0 && second.health < second.maxHealth)
  assert.equal(events.find(e => e.kind === 'kill').surface, 'hull')
  assert.equal(events.filter(e => e.kind === 'pierce').length, 1)
  app.processWorldEvents(events)
  assert.equal(heard.length, 1)
  assert.equal(heard[0].step, IMPACT.pierce)
  assert.ok(heard[0].pan < 0)
})

test('armor and exposed cores sound different, while repulsar deflections never count as penetration', () => {
  const { BossFight } = require('../assets/scripts/boss-run.ts')
  const { IMPACT } = require('../assets/scripts/sound-bank.ts')
  const { app } = makeApp()
  app.startMode('expedition')
  const w = app.world
  w.consumeEvents()
  const heard = []
  app.synth.cue = (key, step) => heard.push(key === 'hit' ? step : key)
  const shoot = (target, pierces = false) => {
    w.bullets = [{ x: target.x, y: target.y, previousX: target.x + 48, previousY: target.y, vx: -800, vy: 0,
      sweepPending: true, life: 1, radius: 3, angle: Math.PI, kind: 'bullet', source: 'player', pierces }]
    w.resolveCollisions()
    app.processWorldEvents(w.consumeEvents())
  }
  const repulsar = w.spawnEnemy('repulsar', 190, 135)
  repulsar.angle = repulsar.spawnTimer = 0
  shoot(repulsar, true)
  assert.deepEqual(heard, ['deflect'])
  const armor = w.spawnEnemy('grunt', -190, 135, false)
  armor.spawnTimer = 0
  armor.armored = true
  armor.health = 6
  shoot(armor)
  const boss = w.expedition.boss = new BossFight('rift', '#ff48ed', 1)
  boss.phase = 'warning'
  // Approach from the right through the pylon, then isolate the core.
  shoot(boss.parts[0])
  for (const part of boss.parts) part.dead = true
  shoot(boss)
  boss.phase = 'open'
  shoot(boss)
  assert.deepEqual(heard, ['deflect', IMPACT.armor, IMPACT.armor, IMPACT.armor, IMPACT.core])
})

test('boss phase notices stay below the last visible HUD row with weapon and challenge text', () => {
  const { BossFight } = require('../assets/scripts/boss-run.ts')
  for (const height of [568, 844]) {
    const { app } = makeApp({ width: height === 568 ? 320 : 390, height })
    app.start()
    const w = app.world
    w.build.install(0)
    w.build.core = 'clock'
    const boss = w.expedition.boss = new BossFight('twin', '#ff48ed', 0)
    boss.layout(w.width, w.height, app.unitsPerCssPixel)
    w.activeWeapon = 'split'
    w.weaponTimer = w.weaponMaxTimer = 3
    app.updateInterface(1)
    const notice = app.labelOf('message')
    app.showMessage('核心超载 · 第二阶段', '#ff2233', 1)
    for (const key of ['weapon', 'coreStatus', 'buildStatus']) assert.ok(app.labelOf(key).visible, key)
    for (const extra of [false, true]) {
      const challenge = app.labelOf('challenge')
      challenge.visible = extra
      challenge.y = app.labelOf('coreStatus').y - 48
      app.render()
      const top = notice.y + notice.config.height / 2
      const last = extra ? challenge : app.labelOf('buildStatus')
      assert.ok(top < last.y - last.config.height / 2)
      w.player.x = 0
      w.player.y = top - notice.config.lineHeight / 2
      app.render()
      assert.ok(notice.opacity < 0.2)
      w.player.y = -200
      app.render()
      assert.equal(notice.opacity, 1)
    }
  }
})

test('the cockpit clears the flight path, clips floating points and restores labels after a save', () => {
  const { app, platform } = makeApp()
  app.start()
  app.update(1 / 60)
  const w = app.world, score = app.labelOf('score'), hull = app.labelOf('hull')
  assert.equal(score.visible, true)
  assert.equal(hull.visible, true)
  w.player.x = score.x
  w.player.y = score.y
  const floating = []
  app.effects.drawPixelText = (renderer, x, y, text) => floating.push(text)
  app.effects.spawnPopup(0, hull.y, '500', '#ffffff')
  app.effects.spawnPopup(0, 0, '600', '#ffffff')
  app.render()
  assert.deepEqual(floating, ['600'])
  assert.ok(score.opacity < 0.25)
  assert.equal(app.labelOf('status').opacity, 1)
  w.player.x = hull.x
  w.player.y = hull.y
  app.render()
  assert.equal(hull.opacity, 0.55)
  w.player.x = w.player.y = 0
  app.render()
  assert.equal(score.opacity, 1)
  assert.equal(hull.opacity, 1)
  w.player.invulnerable = 0
  w.hull = 1
  w.drive.add(100)
  w.takePlayerHit(1)
  app.shakeIntensity = 20
  floating.length = 0
  app.update(1 / 60)
  assert.deepEqual(floating, [])
  assert.equal(app.labelOf('message').opacity, 0)
  assert.match(hull.string, /空格脱险/)
  assert.equal(score.opacity, 0.33)
  assert.equal(Math.hypot(app.frameOptions.camera.offsetX, app.frameOptions.camera.offsetY), 0)
  platform.keyHandlers.down({ key: ' ' })
  app.update(1 / 60)
  assert.equal(w.drive.saved, 1)
  assert.equal(score.opacity, 1)
  assert.equal(app.labelOf('message').opacity, 1)
})

test('one thumb steers through the focus boundary and can launch at the painted safe-area button', () => {
  const { TOUCH } = require('../assets/scripts/design-tokens.ts')
  for (const metrics of [
    { width: 320, height: 568, safeTop: 20, safeBottom: 0, menuBottom: 38 },
    { width: 390, height: 844, safeRight: 12, safeBottom: 34 },
    { width: 430, height: 932, safeBottom: 41 }
  ]) {
    const { app, platform } = makeApp(metrics)
    platform.touchFirst = true
    app.start()
    const w = app.world, t = platform.touchHandlers
    const touch = { id: 9, x: 110, y: metrics.height * 0.72 }
    t.start(touch)
    for (const strength of [0.16, 0.44, 0.46, 1, 0.15]) {
      t.move({ ...touch, x: touch.x + TOUCH.deadZone + strength * TOUCH.responseSpan })
      for (let i = 0; i < 3; i++) app.update(1 / 60)
      const focus = strength < 0.45
      assert.equal(w.drive.focus, focus)
      assert.equal(w.drive.polarity, focus ? 'azure' : 'amber')
      assert.ok(Math.abs(app.controls.move.x * (focus ? 0.45 : 1) - strength) < 1e-5)
    }
    t.end(touch.id, touch)
    w.drive.add(100)
    app.updateInterface(1)
    const label = app.labelOf('pulse')
    assert.ok(label.visible)
    assert.equal(label.string, '清弹')
    const key = {
      id: 10, x: metrics.width / 2 + label.x / app.unitsPerCssPixel,
      y: metrics.height / 2 - label.y / app.unitsPerCssPixel
    }
    assert.ok(key.y + 54 / app.unitsPerCssPixel <= metrics.height - metrics.safeBottom)
    assert.ok(key.x + 68 / app.unitsPerCssPixel <= metrics.width - (metrics.safeRight ?? 0))
    t.start(key)
    t.move({ ...key, x: key.x - 35 })
    app.update(1 / 60)
    assert.equal(w.drive.pulses, 1)
    assert.equal(w.drive.charge, 0)
    assert.ok(app.controls.move.x < 0)
    assert.ok(w.player.invulnerable > 1)
    t.end(key.id, key)
    app.update(1 / 60)
    assert.equal(w.drive.pulses, 1)
    assert.equal(w.mode, 'expedition')
  }
})

test('paper flight text follows the sector, including a pulse key hidden by refit and restored later', () => {
  const { NEON, PAPER } = require('../assets/scripts/visual-era.ts')
  const { app } = makeApp()
  app.start()
  app.eras.at = () => PAPER
  app.update(1 / 60)
  const key = app.labelOf('pulse'), tip = app.labelOf('drillHint')
  assert.ok(key.visible && tip.visible && key.paper && tip.paper)
  const revision = key.rasterRevision
  app.render()
  assert.equal(key.rasterRevision, revision)
  app.world.expedition.choosing = true
  app.updateInterface(1)
  app.render()
  assert.ok(!key.visible && !app.labelOf('refitTitle').paper)
  assert.equal(key.rasterRevision, revision)
  app.world.expedition.choosing = false
  app.eras.at = () => NEON
  app.updateInterface(1)
  app.render()
  assert.ok(key.visible && !key.paper && !tip.paper)
  assert.equal(key.rasterRevision, revision + 1)
})

test('the first predictive volley teaches absorption on both routes without obscuring a rescue tip', () => {
  const { BOSS_WAVE_INTERVAL, RUSH_SECONDS } = require('../assets/scripts/boss-run.ts')
  for (const touch of [true, false]) for (const rush of [true, false]) {
    const { app, platform } = makeApp()
    platform.touchFirst = touch
    app.start()
    app.update(1 / 60)
    const w = app.world, run = w.expedition, hint = app.labelOf('drillHint')
    run.cleared = 1
    run.rush = rush
    run.approach = (rush ? RUSH_SECONDS : BOSS_WAVE_INTERVAL) - 2
    app.updateInterface(1)
    assert.ok(hint.visible)
    assert.match(hint.string, touch ? /躲开红弹.*轻推吸收蓝弹/ : /躲开红弹.*Shift 吸收蓝弹/)
    w.hull = 2
    w.drive.add(100)
    app.updateInterface(1)
    assert.match(hint.string, /致命一击.*脱险/)
    w.hull = w.maxHull
    run.approach -= 3
    app.updateInterface(1)
    assert.equal(hint.visible, false)
    run.cleared++
    run.approach += 3
    app.updateInterface(1)
    assert.equal(hint.visible, false)
  }
})

test('rescue accepts a release or tap but touch cancellation and backgrounding spend nothing', () => {
  for (const action of ['release', 'tap', 'cancel', 'hide']) {
    const { app, platform } = makeApp()
    platform.touchFirst = true
    app.start()
    const w = app.world, t = platform.touchHandlers
    const point = { id: 1, x: 128, y: 650 }
    if (action !== 'tap') t.start(point)
    app.update(1 / 60)
    w.player.invulnerable = 0
    w.hull = 1
    w.drive.add(100)
    w.takePlayerHit(2)
    assert.equal(w.drive.critical, true)
    app.updateInterface(1)
    assert.equal(app.labelOf('pulse').string, action === 'tap' ? '轻点' : '松手')
    assert.match(app.labelOf('hull').string, action === 'tap' ? /轻点脱险/ : /松手脱险/)
    if (action === 'tap') t.start({ ...point, y: 220 })
    else if (action === 'hide') {
      platform.visibilityListener(false)
      t.end(1, point)
      platform.visibilityListener(true)
    } else t.end(1, action === 'cancel' ? undefined : point)
    app.update(1 / 60)
    const saved = action === 'release' || action === 'tap'
    assert.equal(w.drive.saved, Number(saved), action)
    assert.equal(w.drive.critical, !saved, action)
    assert.equal(w.drive.charge, saved ? 0 : 100)
    assert.equal(w.player.alive, true)
    if (action === 'cancel') {
      assert.equal(app.labelOf('pulse').string, '轻点')
      assert.match(app.labelOf('hull').string, /轻点脱险/)
      assert.equal(app.labelOf('drillHint').string, '轻点脱险')
      t.start({ ...point, id: 2 })
      app.update(1 / 60)
      assert.equal(w.drive.saved, 1)
      assert.equal(w.drive.pulses, 1)
    }
    if (action === 'hide') {
      assert.equal(w.state, 'paused')
      assert.equal(w.drive.grace, 0.12)
      app.updateInterface(1)
      assert.match(app.labelOf('prompt').string, /轻点继续并清弹/)
      t.start({ ...point, id: 2 })
      app.update(1 / 60)
      assert.equal(w.state, 'playing')
      assert.equal(w.drive.saved, 1)
      assert.equal(w.drive.pulses, 1)
    }
  }
})

test('keyboard focus, X, space, key repeat and retry never leave a latched pulse', () => {
  for (const key of ['x', ' ']) {
    const { app, platform } = makeApp()
    app.start()
    const w = app.world, keys = platform.keyHandlers
    keys.down({ key: 'Shift' })
    keys.down({ key: 'D' })
    for (let i = 0; i < 4; i++) app.update(1 / 60)
    assert.equal(w.drive.polarity, 'azure')
    w.drive.add(100)
    keys.down({ key })
    app.update(1 / 60)
    assert.equal(w.drive.pulses, 1)
    for (let i = 0; i < 30; i++) app.update(1 / 60)
    w.drive.add(100)
    keys.down({ key })
    app.update(1 / 60)
    assert.equal(w.drive.charge, 100)
    keys.up({ key })
    keys.up({ key: 'D' })
    keys.up({ key: 'Shift' })
    for (let i = 0; i < 4; i++) app.update(1 / 60)
    assert.equal(w.drive.polarity, 'amber')
    w.hull = 1
    w.player.invulnerable = 0
    w.takePlayerHit()
    if (key === ' ') {
      platform.visibilityListener(false)
      platform.visibilityListener(true)
      assert.equal(w.state, 'paused')
    }
    keys.down({ key })
    app.update(1 / 60)
    assert.equal(w.drive.saved, 1)
    assert.ok(w.player.invulnerable > 1.4)
    app.startMode()
    app.update(1 / 60)
    assert.equal(w.drive.pulses, 0)
    assert.equal(w.drive.saved, 0)
    assert.equal(w.drive.focus, false)
  }
})
