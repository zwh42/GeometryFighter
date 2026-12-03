'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { MAX_BULLETS, MAX_LIVE_ENEMIES, START_BOMBS, SUPER_DURATIONS, SUPPORT_CHARGE_REQUIRED } = require('../assets/scripts/simulation.ts')
const { GRID_SPACING, gridPointIndex, hudLayout } = require('../assets/scripts/presentation.ts')
const { MISSILE_ART } = require('../assets/scripts/design-tokens.ts')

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

test('a missile volley renders fuselage, fins, flame, and contrail primitives', function () {
  // Given: a game firing one volley under missile lock versus a plain volley.
  const missileRun = makeApp()
  missileRun.app.world.reset()
  missileRun.app.world.missileTimer = 5
  missileRun.app.world.update(0.016, { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, start: false, pause: false })
  assert.ok(missileRun.app.world.bullets.length > 0)
  assert.ok(missileRun.app.world.bullets.every((bullet) => bullet.kind === 'missile'))
  missileRun.app.update(0.016)
  const missileSegments = missileRun.app.renderer.stats.segments
  const missileFills = missileRun.app.renderer.stats.fills

  const plainRun = makeApp()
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
  assert.match(score.string, /^SCORE  00000000/)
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
  app.startMode('survival')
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
  app.startMode('survival')
  app.updateVisualState(0)
  app.updateVisualState(2)
  const playerBefore = {...app.world.player}
  for (let count = 0; count < 150; count += 1) {
    app.processWorldEvents([{kind:'kill', x:0, y:0, color:'#ff4488', amount:100, text:'', weight:84, angle:0}])
  }
  assert.ok(app.shakeIntensity <= 34)
  assert.equal(app.slowMotion, 0)
  assert.deepEqual(app.world.player, playerBefore)
  assert.ok(app.effects.particleCount <= app.effects.particleBudget)
  app.updateFeedback(0.5)
  assert.ok(app.shakeIntensity < 0.3)
  app.updateVisualState(2)
  assert.equal(app.effects.particleCount, 0)
  app.startMode('survival')
  assert.equal(app.shakeIntensity, 0)
  assert.equal(app.effects.shockwaves.length, 0)
})

test('muzzle and impact bursts stay local and damage feedback does not shake the camera', () => {
  const {app} = makeApp()
  app.startMode('survival')
  const sounds = []
  app.synth.shoot = power => sounds.push(['shoot', power])
  app.synth.tone = (...args) => sounds.push(args)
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
  assert.equal(sounds[1][3], 'triangle')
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

test('title screen shows only the default boss expedition mode while hiding other modes and preserving record namespaces', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-high-score', '1200')
  platform.storage.set('geometry-fighter-expedition-high-score', '800')
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.update(0)
  const card = app.labelsByName.get('expedition')
  assert.equal(card.visible, true)
  assert.equal(app.labelsByName.get('survival').visible, false, 'survival mode stays hidden on the title screen')
  platform.touchHandlers.start({id: 9, x: 195 + card.x / app.unitsPerCssPixel, y: 422 - card.y / app.unitsPerCssPixel})
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.world.highScore, 800)
  assert.equal(app.controls.engaged, false)
  app.world.highScore = 1800
  app.world.state = 'gameover'
  app.startMode('survival')
  assert.equal(platform.storage.get('geometry-fighter-expedition-high-score'), '1800')
  assert.equal(platform.storage.get('geometry-fighter-high-score'), '1200')
  assert.equal(app.world.mode, 'survival')
  assert.equal(app.world.highScore, 1200)
  app.world.highScore = 1400
  app.world.state = 'gameover'
  platform.keyHandlers.down({key: '1'})
  assert.equal(platform.storage.get('geometry-fighter-high-score'), '1400')
  assert.equal(app.world.mode, 'expedition')
  assert.equal(app.world.highScore, 1800)
  assert.equal(app.world.score, 0)
})

test('temporary weapon pickup updates HUD badge and countdown in boss expedition mode', () => {
  const {app, platform} = makeApp()
  app.start()
  platform.keyHandlers.down({key: '1'})
  app.update(0.016)
  assert.equal(app.labelsByName.get('weapon').visible, false)
  app.world.activateWeapon('lightning')
  app.update(0.2)
  assert.equal(app.labelsByName.get('weapon').visible, true)
  assert.match(app.labelsByName.get('weapon').string, /闪电死光/)
})

test('portrait ignores a saved dual preference and keeps movement-led shooting', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-control-scheme', 'dual')
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  platform.keyHandlers.down({key:'t'})
  app.update(0)
  assert.equal(app.world.state,'title')
  assert.equal(app.touchControls.singleHanded,true)
  assert.equal(app.controls.independentAim,false)
  assert.equal(app.labelsByName.has('scheme'),false)
  platform.keyHandlers.down({key:'1'})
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
  assert.equal(app.touchControls.right.active,false)
  assert.equal(app.touchControls.left.id,21)
})

test('a duplicate movement touch cannot spend a bomb, while a distinct second finger can', () => {
  const { app, platform } = makeApp()
  app.start()
  app.startMode('survival')
  const movement = { id: 1, x: 100, y: 600 }
  platform.touchHandlers.start(movement)
  platform.touchHandlers.start(movement)
  assert.equal(app.world.bombs, START_BOMBS)
  assert.equal(app.leftStick.id, movement.id)
  platform.touchHandlers.start({ id: 2, x: 150, y: 600 })
  assert.equal(app.world.bombs, START_BOMBS - 1)
  assert.equal(app.leftStick.id, movement.id)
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

test('landscape mode cards clear the home indicator', () => {
  const {app}=makeApp({width:844,height:390,safeTop:0,safeBottom:34,menuBottom:0})
  app.update(0)
  const mode=app.labelOf('survival')
  const safeBottom=-app.world.height/2+34*app.unitsPerCssPixel
  assert.ok(mode.y-mode.config.height/2>=safeBottom)
  assert.equal(app.labelOf('score').visible,false)
})

test('the friend image follows the standings panel through rotation', () => {
  const platform = new MockPlatform()
  const requests = []
  platform.ranking = {
    canvas: { width: 0, height: 0 },
    postMessage: message => requests.push(message)
  }
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.showRanking('expedition')
  const image = app.social.standings
  const rect = () => ({ x: image.x, y: image.y, width: image.width, height: image.height })
  assert.deepEqual(rect(), app.leaderboardPanel.friendArea)
  assert.equal(requests.at(-1).key, 'expedition')
  app.update(0.016)
  assert.equal(app.labelOf('title').glow, 0)

  const portrait = platform.metricsValue
  platform.metricsValue = { ...portrait, width: 844, height: 390, safeTop: 0, menuBottom: 0 }
  platform.resizeListeners[0]()
  assert.equal(app.social.standingsShown, false)
  assert.equal(image.width, 0)
  platform.metricsValue = portrait
  platform.resizeListeners[0]()
  assert.equal(app.social.standingsShown, true)
  assert.equal(requests.at(-1).key, 'expedition')
  assert.deepEqual(rect(), app.leaderboardPanel.friendArea)
})


test('ally wings emit mirrored connections at every heading', () => {
  const {app} = makeApp()
  for (const angle of [0,Math.PI / 2,0.72,-2.3]) {
    const lines = []
    const renderer = {setWidth(){},setColor(){},shockRing(){},neonSegment(...line){lines.push(line)}}
    app.drawAlly(renderer,{x:31,y:-42,angle,role:'attack'})
    const local = lines.map(line => [0,2].map(i => {
      const x = line[i] - 31, y = line[i+1] + 42
      return [Math.round((x*Math.cos(angle)+y*Math.sin(angle))*1e6)/1e6,Math.round((-x*Math.sin(angle)+y*Math.cos(angle))*1e6)/1e6]
    }))
    for (const segment of local) assert.ok(local.some(other => segment.every((p,i) => p[0] === other[i][0] && Math.abs(p[1]+other[i][1]) < 1e-6)))
    assert.equal(lines.length,4)
  }
})

test('shield electric arcs follow the player and charge HUD uses text-only states', () => {
  const {app} = makeApp()
  app.world.reset('survival')
  app.world.activateSuperWeapon('shield')
  app.world.player.x=50
  app.world.player.y=-80
  const paths=[]
  const renderer={setWidth(){},setColor(){},shockRing(){},neonPolyline(points){paths.push(points.slice())}}
  app.drawSupport(renderer,false)
  assert.equal(paths.length,3)
  for (const path of paths) for (let i=0;i<path.length;i+=2) {
    const radius=Math.hypot(path[i]-50,path[i+1]+80)/app.unitsPerCssPixel
    assert.ok(radius>26 && radius<30)
  }
  app.world.supportCharge=24
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').string,'充能')
  assert.equal(app.labelOf('charge').visible,true)
  app.world.supportCharge=SUPPORT_CHARGE_REQUIRED
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').string,'待命')
  app.world.state='title'
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').visible,false)
})

test('charge fill advances continuously between collections, freezes on pause, and clears when spent', () => {
  const {app} = makeApp()
  app.startMode('survival')
  app.world.supportCharge = SUPPORT_CHARGE_REQUIRED / 4
  app.updateVisualState(1 / 60)
  const first = app.chargeDisplay
  assert.ok(first > 0 && first < 0.25)
  app.updateVisualState(1 / 60)
  assert.ok(app.chargeDisplay > first && app.chargeDisplay < 0.25)
  app.world.state = 'paused'
  const frozen = app.chargeDisplay
  app.updateVisualState(1)
  assert.equal(app.chargeDisplay, frozen)
  app.world.state = 'playing'
  app.updateVisualState(1)
  assert.ok(Math.abs(app.chargeDisplay - 0.25) < 1e-6)
  const fills = []
  app.renderCharge({setBlendMode(){},setColor(){},setWidth(){},rectStroke(){},rectFill(...args){fills.push(args)}})
  assert.equal(fills.length, 4)
  assert.ok(Math.abs(fills[2][3] / fills[1][3] - 0.25) < 1e-6)
  app.world.supportCharge = 0
  app.updateVisualState(1 / 60)
  assert.equal(app.chargeDisplay, 0)
  app.world.supportCharge = 24
  app.updateVisualState(0.1)
  app.startMode('deadline')
  assert.equal(app.chargeDisplay, 0)
})

test('each successful super weapon activation produces exactly one haptic pulse', () => {
  for (const effect of Object.keys(SUPER_DURATIONS)) {
    const {app, platform} = makeApp()
    let pulses = 0
    platform.vibrateSuperWeapon = () => { pulses += 1 }
    app.startMode('survival')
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
  app.startMode('survival')
  const blackhole = app.world.spawnEnemy('blackhole', 120, 200)
  app.world.eruptBlackhole(blackhole)
  app.processWorldEvents(app.world.consumeEvents())
  assert.equal(pulses, 0)
  assert.equal(app.labelOf('message').string, 'GRAVITY ERUPTION!')
  assert.ok(app.flashIntensity >= 0.65)
  assert.ok(app.effects.particleCount > 0)
})

test('repeated respawns show the short status message and leave gameplay randomness unchanged', () => {
  const {DEATH_COPY} = require('../assets/scripts/design-tokens.ts')
  const {app} = makeApp()
  app.startMode('survival')
  for (let index = 0; index < 16; index += 1) {
    app.world.player.alive = true
    app.world.player.invulnerable = 0
    app.world.lives = 3
    app.world.loseLife()
    const seed = app.world.seed
    app.processWorldEvents(app.world.consumeEvents())
    const message = app.labelOf('message').string
    assert.equal(message, DEATH_COPY.respawn.join('\n'))
    assert.equal(app.world.seed, seed)
    assert.equal(app.messageTimer, 1.2)
  }
})

test('final defeat copy persists in the result title and expedition victory shows triumph copy', () => {
  const {DEATH_COPY} = require('../assets/scripts/design-tokens.ts')
  const {app} = makeApp()
  app.startMode('survival')
  app.world.lives = 1
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.processWorldEvents(app.world.consumeEvents())
  const message = app.labelOf('message').string
  assert.equal(message, DEATH_COPY.final.join('\n'))
  app.world.updatePlayer(2, app.controls)
  app.update(0)
  assert.equal(app.world.state, 'gameover')
  const defeat = message.split('\n')[0]
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === defeat))
  app.update(1)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === defeat))
  app.startMode('expedition')
  app.world.expedition.cleared = 3
  app.world.state = 'gameover'
  app.update(0)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && label.string === '远征凯旋'))
})

test('survival respawns in place of intermediate panels and records one score per finished run', () => {
  const { app, platform } = makeApp()
  app.startMode('survival')
  const settle = score => {
    app.world.score = app.world.highScore = score
    app.world.player.invulnerable = 0
    app.world.loseLife()
    app.update(0)
    assert.equal(app.leaderboardPanel.visible, false, 'the death animation plays before settlement')
    app.world.player.respawnTimer = 0
    app.update(1 / 60)
  }
  for (const score of [120, 350]) {
    settle(score)
    assert.equal(app.leaderboardPanel.visible, false)
    assert.equal(app.world.player.alive, true)
    assert.equal(app.world.state, 'playing')
    assert.equal(app.leaderboard.snapshot('survival').total, 0)
  }
  settle(600)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.leaderboardPanel.visible, true)
  assert.equal(app.synth.paused, true)
  assert.equal(app.leaderboard.snapshot('survival').current.score, 600)
  assert.equal(app.leaderboard.snapshot('survival').total, 1)
  for (let frame = 0; frame < 30; frame += 1) app.update(1 / 60)
  assert.equal(app.leaderboard.snapshot('survival').total, 1)
  app.handleLeaderboardAction('retry')
  assert.equal(app.world.score, 0)
  app.world.lives = 1
  settle(300)
  assert.equal(app.leaderboard.snapshot('survival').current.rank, 2)
  const reopened = new GameApp(platform, new RecordingSink())
  assert.deepEqual(reopened.leaderboard.snapshot('survival').entries.map(entry => entry.score), [600, 300])
})

test('interstitials only show at final settlement and keep input and audio paused until close', async () => {
  const {app, platform} = makeApp()
  let closeAd
  let displays = 0
  platform.showInterstitialAd = () => {
    displays += 1
    return new Promise(resolve => { closeAd = resolve })
  }
  app.start()
  app.update(0)
  assert.equal(displays, 0)
  platform.keyHandlers.down({key: 'enter'})
  platform.keyHandlers.up({key: 'enter'})
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.update(0)
  assert.equal(displays, 0)
  app.world.player.respawnTimer = 0
  app.update(1 / 60)
  assert.equal(app.world.player.alive, true)
  app.world.score = app.world.highScore = 123
  app.world.lives = 1
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.world.player.respawnTimer = 0
  app.update(1 / 60)
  assert.equal(displays, 1)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.leaderboard.snapshot('expedition').current.score, 123)
  assert.equal(app.synth.paused, true)

  for (let i = 0; i < 60; i++) app.update(1 / 60)
  const elapsed = app.world.elapsed
  const button = app.leaderboardPanel.labels.find(label => label.visible && label.string.includes('再来'))
  assert.ok(button)
  platform.touchHandlers.start({id: 99, x: 195 + button.x / app.unitsPerCssPixel, y: 422 - button.y / app.unitsPerCssPixel})
  platform.keyHandlers.down({key: 'enter'})
  app.handleLeaderboardAction('expedition')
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

  app.world.lives = 1
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.world.player.respawnTimer = 0
  app.update(1 / 60)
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
    app.startMode('expedition')
    app.world.lives = 1
    app.world.player.invulnerable = 0
    app.world.loseLife()
    app.update(0)
    assert.equal(displays, 0)
    assert.equal(app.leaderboardPanel.visible, false)
    app.world.player.respawnTimer = 0
    app.update(1 / 60)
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
  app.startMode('survival')
  app.world.score = app.world.highScore = 40
  app.world.lives = 1
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.world.player.respawnTimer = 0
  assert.doesNotThrow(() => app.update(0))
  assert.equal(app.leaderboard.snapshot('survival').current.score, 40)
  assert.ok(app.leaderboardPanel.labels.some(label => label.visible && /暂未保存/.test(label.string)))
  for (let i = 0; i < 60; i++) app.update(1 / 60)
  assert.equal(writeAttempts, 1)
  for (let i = 0; i < 70; i++) app.update(1 / 60)
  assert.equal(writeAttempts, 2)
})

test('hands-free preview deaths do not create local history or pause the demo', () => {
  const {app, platform} = makeApp()
  const writes = platform.sets.length
  const cloudWrites = []
  platform.saveRankingScore = (...args) => { cloudWrites.push(args); return Promise.resolve(true) }
  app.start()
  app.runHandsFreeDemo(false)
  app.world.score = app.world.highScore = 100000
  app.world.player.invulnerable = 0
  app.world.loseLife()
  app.update(0)
  assert.equal(app.leaderboardPanel.visible, false)
  assert.equal(app.world.state, 'playing')
  assert.equal(app.leaderboard.snapshot('survival').total, 0)
  platform.visibilityListener(false)
  assert.equal(platform.sets.length, writes)
  assert.deepEqual(cloudWrites, [])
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
