'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { hudLayout } = require('../assets/scripts/presentation.ts')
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
  assert.ok(platform.sets.length >= 1 && platform.sets.length <= 6, `expected throttled writes, got ${platform.sets.length}`)
  assert.ok(Number(platform.sets[platform.sets.length - 1].value) > 0)
})

test('a one-minute maximum-load soak renders every frame inside fixed budgets', function () {
  // Given: a game pushed to its entity ceilings for one simulated minute.
  const { app, sink } = makeApp()
  app.world.reset()
  const kinds = ['wanderer', 'grunt', 'weaver', 'spinner', 'snake', 'repulsar', 'blackhole']
  const reseed = () => {
    app.world.elapsed = 600
    while (app.world.enemies.length < 100) {
      const enemy = app.world.spawnEnemy(kinds[app.world.enemies.length % kinds.length], (Math.random() - 0.5) * 600, (Math.random() - 0.5) * 1200)
      enemy.spawnTimer = 0
    }
    // Model the real 180-projectile ceiling: replace stale seeded rounds with a
    // fresh mixed volley instead of accumulating beyond the gameplay budget.
    app.world.bullets.length = 0
    for (let index = 0; index < 60; index += 1) {
      app.world.bullets.push({
        x: (Math.random() - 0.5) * 600,
        y: (Math.random() - 0.5) * 1200,
        vx: 0,
        vy: 0,
        angle: Math.random() * Math.PI * 2,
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
  assert.equal(app.renderer.capacity, capacityAfterWarmup)
  assert.equal(app.renderer.stats.grows, growsAtWarmup)
  assert.ok(sink.maxVertices < 131072, `vertex budget exceeded: ${sink.maxVertices}`)
  assert.ok(sink.maxVertices > 1000, `expected heavy combat frames, got ${sink.maxVertices}`)
})

test('every enemy bends the grid toward itself in proportion to its bulk', function () {
  // Given: a playing field whose lattice point at rest sits at (304, 0), well
  // clear of the player's own grid dimple, and an enemy pulling from (280, 0).
  // The under-damped lattice rings while the enemy chases the player, so the
  // meaningful measurement is the peak bend toward the enemy.
  function warpFrom(kind, frames) {
    const { app } = makeApp()
    app.world.reset()
    const enemy = app.world.spawnEnemy(kind, 280, 0)
    enemy.spawnTimer = 0
    app.update(1 / 60)
    let probeIndex = -1
    let probeDistance = Infinity
    const points = app.gridLattice.points
    for (let index = 0; index < points.length; index += 1) {
      const distance = Math.abs(points[index].x - 304) + Math.abs(points[index].y)
      if (distance < probeDistance) {
        probeDistance = distance
        probeIndex = index
      }
    }
    assert.ok(probeDistance < 30, `could not locate the lattice point near (304, 0), best ${probeDistance.toFixed(0)}`)
    let peakBend = 0
    for (let frame = 0; frame < frames; frame += 1) {
      app.update(1 / 60)
      peakBend = Math.max(peakBend, 304 - points[probeIndex].x)
    }
    return { app, enemy, probe: points[probeIndex], peakBend }  }

  // When: a grunt and a blackhole of equal footing each occupy the same spot.
  const gruntRun = warpFrom('grunt', 60)
  const holeRun = warpFrom('blackhole', 60)

  // Then: both bend the neighboring lattice point toward themselves, and the
  // heavier blackhole bends it far more than the grunt.
  assert.ok(gruntRun.peakBend > 5, `grunt barely warped the grid: ${gruntRun.peakBend.toFixed(2)}`)
  assert.ok(holeRun.peakBend > gruntRun.peakBend * 2, `expected bulk-proportional warp, got ${holeRun.peakBend.toFixed(2)} vs ${gruntRun.peakBend.toFixed(2)}`)

  // And: the bend relaxes back once the enemy is gone.
  gruntRun.enemy.dead = true
  for (let frame = 0; frame < 150; frame += 1) gruntRun.app.update(1 / 60)
  assert.ok(304 - gruntRun.probe.x < gruntRun.peakBend * 0.5, 'grid did not relax after the enemy died')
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
  assert.equal(platform.storage.get('geometry-fighter-high-score'),'200')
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
  assert.equal(platform.storage.get('geometry-fighter-high-score'),'200')
  assert.equal(platform.sets.length,2)
})

test('particle bursts reuse the fixed pool through expiry and quality changes', () => {
  const {app}=makeApp()
  const initial=new Set(app.particlePool)
  for(let cycle=0;cycle<12;cycle++) {
    app.spawnBurst({x:0,y:0,color:'#ffffff',count:640,speed:235})
    assert.ok(app.particles.every(p=>initial.has(p)))
    app.updateVisualState(2)
    assert.equal(app.particles.length,0)
    assert.equal(new Set(app.particlePool).size,640)
  }
  app.spawnBurst({x:0,y:0,color:'#ffffff',count:640,speed:235})
  app.frameCost=30
  app.evaluateQuality(1)
  assert.ok(app.particles.length<=app.particleBudget)
  assert.equal(app.particles.length+app.particlePool.length,640)
})

test('dense kill feedback stays inside camera and particle budgets without slowing movement', () => {
  const {app} = makeApp()
  app.startMode('survival')
  app.updateVisualState(0)
  app.updateVisualState(2)
  const recycled = new Set(app.particlePool)
  const playerBefore = {...app.world.player}
  for (let count = 0; count < 150; count += 1) {
    app.processWorldEvents([{kind:'kill', x:0, y:0, color:'#ff4488', amount:100, text:'', weight:84, angle:0}])
  }
  assert.ok(app.shakeIntensity <= 4.5)
  assert.equal(app.slowMotion, 0)
  assert.deepEqual(app.world.player, playerBefore)
  assert.ok(app.particles.length <= app.particleBudget)
  assert.ok(app.particles.every(p => recycled.has(p)))
  assert.equal(app.particles.length + app.particlePool.length, 640)
  app.updateFeedback(0.2)
  assert.ok(app.shakeIntensity < 0.3)
  app.updateVisualState(0.6)
  assert.equal(app.particles.length, 0)
  app.startMode('survival')
  assert.equal(app.shakeIntensity, 0)
  assert.equal(app.ripples.length, 0)
})

test('muzzle and impact bursts stay local and damage feedback does not shake the camera', () => {
  const {app} = makeApp()
  app.startMode('survival')
  const sounds = []
  app.synth.tone = (...args) => sounds.push(args)
  app.processWorldEvents([{kind:'shoot', x:40, y:50, color:'#ffff00', amount:1, text:'', weight:0, angle:Math.PI / 2}])
  assert.equal(app.particles.length, 3)
  assert.ok(app.particles.every(p => Math.abs(p.x - 40) < 1e-8 && p.y > 50 && p.maxLife <= 0.075))
  assert.equal(app.ripples.length, 0)
  app.processWorldEvents([{kind:'hit', x:80, y:90, color:'#ff4488', amount:1, text:'', weight:0, angle:0}])
  assert.equal(app.particles.length, 9)
  assert.ok(app.particles.slice(3).every(p => p.x === 80 && p.y === 90 && p.maxLife <= 0.18))
  assert.equal(app.shakeIntensity, 0)
  assert.equal(sounds[0][3], 'square')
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

test('adaptive quality recovers on a healthy 60 Hz display and ignores brief spikes', () => {
  const {app}=makeApp()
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

test('mode cards start distinct runs and preserve both record namespaces', () => {
  const platform = new MockPlatform()
  platform.storage.set('geometry-fighter-high-score', '1200')
  platform.storage.set('geometry-fighter-deadline-high-score', '800')
  const app = new GameApp(platform, new RecordingSink())
  app.start()
  app.update(0)
  const card = app.labelsByName.get('deadline')
  platform.touchHandlers.start({id: 9, x: 195 + card.x / app.unitsPerCssPixel, y: 422 - card.y / app.unitsPerCssPixel})
  assert.equal(app.world.mode, 'deadline')
  assert.equal(app.world.state, 'playing')
  assert.equal(app.world.highScore, 800)
  assert.equal(app.controls.engaged, false)
  app.world.highScore = 1800
  app.world.state = 'gameover'
  platform.keyHandlers.down({key: '1'})
  assert.equal(platform.storage.get('geometry-fighter-deadline-high-score'), '1800')
  assert.equal(platform.storage.get('geometry-fighter-high-score'), '1200')
  assert.equal(app.world.mode, 'survival')
  assert.equal(app.world.highScore, 1200)
  app.world.highScore = 1400
  app.world.state = 'gameover'
  platform.keyHandlers.down({key: '2'})
  assert.equal(platform.storage.get('geometry-fighter-high-score'), '1400')
  assert.equal(app.world.highScore, 1800)
  assert.equal(app.world.score, 0)
})

test('deadline clock uses actual foreground time through stalls and death slow motion', () => {
  const {app, platform} = makeApp()
  app.start()
  platform.keyHandlers.down({key: '2'})
  app.slowMotion = 0.9
  platform.clock = 1000
  platform.scheduledFrames.shift()()
  assert.equal(app.world.remainingTime, 179)
  assert.ok(app.world.elapsed < 0.034)
  platform.visibilityListener(false)
  platform.clock = 61000
  platform.visibilityListener(true)
  const resumedFrames = platform.scheduledFrames.splice(0)
  for (const frame of resumedFrames) frame()
  assert.equal(app.world.remainingTime, 179)
  platform.keyHandlers.down({key: 'p'})
  platform.clock += 1000
  platform.scheduledFrames.shift()()
  assert.equal(app.world.remainingTime, 178)
})

test('deadline HUD exposes countdown and recovery rules and closes the round visibly', () => {
  const {app, platform} = makeApp()
  app.start()
  platform.keyHandlers.down({key: '2'})
  app.update(0.016)
  assert.match(app.labelsByName.get('status').string, /◇ ∞/)
  assert.equal(app.labelsByName.get('timer').string, '3:00')
  assert.equal(app.labelsByName.get('deadline').visible, false)
  app.world.roundElapsed = 179.9
  app.update(0.016, 0.2)
  assert.equal(app.world.state, 'gameover')
  assert.equal(app.labelsByName.get('title').string, '挑战完成')
  assert.equal(app.labelsByName.get('survival').visible, true)
  assert.equal(app.labelsByName.get('deadline').visible, true)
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
  assert.ok(app.world.bullets.every(b=>b.vx>700 && Math.abs(b.vy)<0.01))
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

test('quality reacts to sustained 50fps and does not carry recovery time into overload', () => {
  const {app}=makeApp()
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
  app.frameCost=17.8
  app.evaluateQuality(10)
  assert.equal(app.qualityTier,0)
})

test('landscape mode cards clear the home indicator', () => {
  const {app}=makeApp({width:844,height:390,safeTop:0,safeBottom:34,menuBottom:0})
  app.update(0)
  const mode=app.labelOf('survival')
  const safeBottom=-app.world.height/2+34*app.unitsPerCssPixel
  assert.ok(mode.y-mode.config.height/2>=safeBottom)
  assert.equal(app.labelOf('score').visible,false)
})


test('ally wings emit mirrored connections at every heading', () => {
  const {app} = makeApp()
  for (const angle of [0,Math.PI / 2,0.72,-2.3]) {
    const lines = []
    const renderer = {setWidth(){},setColor(){},ring(){},segment(...line){lines.push(line)}}
    app.drawAlly(renderer,{x:31,y:-42,angle},false)
    const local = lines.map(line => [0,2].map(i => {
      const x = line[i] - 31, y = line[i+1] + 42
      return [Math.round((x*Math.cos(angle)+y*Math.sin(angle))*1e6)/1e6,Math.round((-x*Math.sin(angle)+y*Math.cos(angle))*1e6)/1e6]
    }))
    for (const segment of local) assert.ok(local.some(other => segment.every((p,i) => p[0] === other[i][0] && Math.abs(p[1]+other[i][1]) < 1e-6)))
    assert.equal(lines.length,4)
  }
})

test('carrier hull and panel geometry is symmetric and finite on phone and landscape surfaces', () => {
  const {app} = makeApp()
  app.world.reset()
  app.world.activateSuperWeapon('mothership')
  app.world.superTimer = 2.5
  for (const [width,height] of [[720,1558],[1200,640]]) {
    app.world.resize(width,height)
    app.world.updateMothership(0)
    const paths = []
    const renderer = {setWidth(){},setColor(){},ring(){},disc(){},segment(){},polyline(points){paths.push(points.slice())}}
    app.drawCarrier(renderer,false)
    const hull = paths[0]
    assert.deepEqual(hull.slice(-2),hull.slice(0,2))
    for (let i=0;i<hull.length;i+=2) assert.ok(hull.some((x,j) => j%2===0 && Math.abs(x+hull[i]) < 1e-6 && hull[j+1] === hull[i+1]))
    for (let i=0;i<paths[1].length;i+=2) {
      assert.equal(paths[1][i],-paths[2][i])
      assert.equal(paths[1][i+1],paths[2][i+1])
    }
    assert.ok(paths.flat().every(Number.isFinite))
  }
})

test('shield electric arcs follow the player and charge HUD shows banked cooldown', () => {
  const {app} = makeApp()
  app.world.reset()
  app.world.activateSuperWeapon('shield')
  app.world.player.x=50
  app.world.player.y=-80
  const paths=[]
  const renderer={setWidth(){},setColor(){},ring(){},polyline(points){paths.push(points.slice())}}
  app.drawSupport(renderer,false)
  assert.equal(paths.length,3)
  for (const path of paths) for (let i=0;i<path.length;i+=2) {
    const radius=Math.hypot(path[i]-50,path[i+1]+80)/app.unitsPerCssPixel
    assert.ok(radius>26 && radius<30)
  }
  app.world.supportCharge=24
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').string,'充能\n24/48')
  assert.equal(app.labelOf('charge').visible,true)
  app.world.supportCharge=48
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').string,'待命\n32s')
  app.world.state='title'
  app.updateInterface(1)
  assert.equal(app.labelOf('charge').visible,false)
})
