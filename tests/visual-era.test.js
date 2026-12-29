'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { BOSS_CELEBRATION_DURATION, BOSS_NAMES, BossFight, BossRun } = require('../assets/scripts/boss-run.ts')
const { MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER, EraDeck, OPENING_KEY, visualEra, unfold, victoryCaption,
  drawStardust, drawBossMaterial, bossMaterialSlots } = require('../assets/scripts/visual-era.ts')
const { VectorRenderer, INSTANCE_WORDS } = require('../assets/scripts/renderer.ts')
const { FLEET_SIZE, FLEET_STRIDE } = require('../assets/scripts/aircraft.ts')
const { MODEL, MODEL_COUNT, RECTS } = require('../assets/scripts/aircraft-data.ts')
const { stageScene, scenes } = require('../scripts/benchmark-visual-eras.js')

function makeApp(instanced = true, storage = {}) {
  const app = new GameApp({
    kind: 'web', glCanvas: { width: 0, height: 0 },
    metrics: () => ({ width: 390, height: 844, safeTop: 47, safeBottom: 34, safeLeft: 0, safeRight: 0, menuBottom: 88 }),
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: label => { label.dirty = false },
    storageGet: () => '', storageSet() {}, now: () => 0, ...storage
  }, { drawFrame() {} })
  app.renderer.setInstanced(instanced)
  return app
}

const all = [MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER]
const names = ['单色星空', '彩色点阵', '多边形机库', '霓虹网格', '节拍星尘', '赤翼海港', '纸上空战']

function guestWave(...kinds) {
  return {
    elapsed: 6, expedition: { cleared: 0, approach: 24 },
    enemies: kinds.map(kind => ({ kind, spawnGrace: 0.72, dead: false }))
  }
}

test('a formation gets one rare draw irrespective of size, and only a new aircraft can visit', () => {
  const one = guestWave('grunt')
  const many = guestWave('weaver', ...Array(10).fill('weaver'))
  const positions = new Set()
  let hits = 0
  for (let seed = 0; seed < 10000; seed++) {
    const solo = new EraDeck(seed), group = new EraDeck(seed)
    solo.considerBatch(one, 0, 1)
    group.considerBatch(many, 1, 1)
    assert.equal(Boolean(solo.guest), Boolean(group.guest))
    if (group.guest) {
      hits++
      positions.add(many.enemies.indexOf(group.guest.enemy))
    }
  }
  assert.ok(hits >= 450 && hits <= 550, 'expected about 5% of batches, got ' + hits / 100 + '%')
  assert.deepEqual([...positions].sort((a, b) => a - b), [1,2,3,4,5,6,7,8,9,10])
})

test('guest draws skip the opening, special hazards, delayed entries and boss warnings on either route', () => {
  // Batch 7 draws a visitor for this seed when the window is open.
  const deck = new EraDeck(7)
  const special = guestWave('rocket', 'snake', 'proton', 'blackhole')
  deck.considerBatch(special, 0, 7)
  assert.equal(deck.guest, null)
  for (const rush of [false, true]) {
    const w = guestWave('flanker')
    w.expedition.rush = rush
    for (const approach of [rush ? 20 : 28, 4, 3]) {
      w.expedition.approach = approach
      deck.considerBatch(w, 0, 7)
      assert.equal(deck.guest, null)
    }
    w.expedition.approach = 4.2
    w.enemies[0].spawnGrace = 1.5
    deck.considerBatch(w, 0, 7)
    assert.equal(deck.guest, null)
  }
  const mixed = guestWave('rocket', 'pouncer', 'rocket')
  deck.considerBatch(mixed, 0, 7)
  assert.equal(deck.guest.enemy, mixed.enemies[1])
})

test('visitors have eight seconds of spacing, one live slot and at most two distinct appearances per sector', () => {
  for (const culled of [false, true]) {
    const deck = new EraDeck(7)
    const w = guestWave('spinner', 'grunt')
    const [first, second] = w.enemies
    const add = sequence => deck.considerBatch(w, w.enemies.length - 1, sequence)
    w.enemies.pop()
    add(7)
    const original = deck.guest
    w.enemies.push(second)
    if (culled) {
      w.elapsed = 14
      add(12)
      assert.equal(deck.guest, original)
      w.enemies.shift()
    } else {
      first.dead = true
      w.elapsed = 13.99
      add(12)
      assert.equal(deck.guest, null)
    }
    w.elapsed = 14
    add(12)
    assert.equal(deck.guest.enemy, second)
    assert.notEqual(deck.guest.era, original.era)
    second.dead = true
    w.enemies.push({ ...second, dead: false })
    w.elapsed = 23
    add(37)
    assert.equal(deck.guest, null)
    w.expedition.cleared++
    w.elapsed = 46
    add(50)
    assert.equal(deck.guest.enemy, w.enemies.at(-1))
  }
})

test('a real expedition keeps one visitor through hit flash, pause, redraw and enemy array cleanup', () => {
  const app = makeApp(), control = makeApp()
  control.world.onEnemyBatch = undefined
  for (const a of [app, control]) {
    a.world.resize(720, 1558, 720 / 390)
    a.world.reset(387276917, 'expedition')
    a.eras = new EraDeck(a.world.seed)
  }
  const move = { x: 0, y: 0 }, inputs = { move, engaged: true, aim: { x: 0, y: 0 } }
  const w = app.world
  for (let frame = 0; frame < 360 && !app.eras.guest; frame++) {
    move.x = Math.cos(w.elapsed * 1.3)
    move.y = Math.sin(w.elapsed * 1.3)
    w.update(1 / 60, inputs)
    control.world.update(1 / 60, inputs)
    if (frame % 12 === 0) app.render()
  }
  const guest = app.eras.guest
  assert.ok(guest && w.enemies.includes(guest.enemy))
  assert.equal(w.seed, control.world.seed)
  assert.equal(w.score, control.world.score)
  assert.deepEqual(w.enemies, control.world.enemies)
  guest.enemy.hitFlash = 0.09
  guest.enemy.mutated = true
  w.enemies.reverse()
  w.cleanup()
  for (const state of ['playing', 'paused', 'playing']) {
    w.state = state
    app.render()
    assert.equal(app.eras.guest, guest)
    assert.equal(app.fleet.guest, guest)
    assert.notEqual(guest.era, app.era)
    assert.notEqual(guest.era, app.bossEra)
  }
  guest.enemy.dead = true
  app.render()
  assert.equal(app.fleet.guest, null)
})

test('both rescue beacons show the opening fleet and retain the selected hull through pickup', () => {
  const idle = { engaged: true, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } }
  const app = makeApp()
  const world = app.world, fleet = app.fleet, escort = fleet.escort
  const drawn = []
  fleet.escort = function (...args) {
    escort.apply(this, args)
    const offset = (this.vertices - 6) * FLEET_STRIDE
    drawn.push([this.data[offset + 2] * FLEET_SIZE, this.data[offset + 3] * FLEET_SIZE])
  }
  for (const first of all) for (const choice of [0, 1]) {
    world.reset(42, 'expedition')
    app.eras = new EraDeck(42, all.filter(id => id !== first).join(''))
    const expected = [MODEL.starter, MODEL.relay].map(model => {
      const pos = (first * MODEL_COUNT + model) * 4
      return [RECTS[pos], RECTS[pos + 1]]
    })
    world.expedition.cleared = 1
    world.expedition.approach = 24.01
    world.update(0.02, idle)
    drawn.length = 0
    app.render()
    assert.notEqual(app.era, first)
    assert.deepEqual(drawn, expected)
    world.player.x = world.rescue[choice].x
    world.player.y = world.rescue[choice].y
    world.update(0.02, idle)
    assert.equal(world.allies[0].role, choice ? 'collector' : 'attack')
    drawn.length = 0
    app.render()
    assert.deepEqual(drawn, [expected[choice]])
  }
})

test('a seeded shuffle covers every opening, boss preview and direction, without repeats between groups', () => {
  const starts = new Set(), pairs = new Set(), orders = new Set()
  for (let seed = 0; seed < 256; seed++) {
    const deck = new EraDeck(seed)
    const trace = Array.from({ length: 70 }, (_, i) => deck.at(i))
    starts.add(trace[0])
    orders.add(trace.slice(0, 7).join(''))
    for (let i = 0; i < trace.length; i += 7) assert.deepEqual(trace.slice(i, i + 7).sort(), all)
    for (let i = 1; i < trace.length; i++) {
      assert.notEqual(trace[i], trace[i - 1])
      pairs.add([trace[i - 1], trace[i]].join(''))
    }
    assert.equal(deck.cards.length, 7)
    // Jump, rewind and replay with different frequencies of boss previews.
    for (const i of [2, 43, 44, 45, 44, 11, 8, 2, 0, 59]) assert.equal(deck.at(i), trace[i])
  }
  assert.deepEqual([...starts].sort(), all)
  assert.equal(pairs.size, 42)
  assert.ok(orders.size > 80)
})

test('cold starts and retries share a seven-opening shuffle, but previews and pauses never consume it', () => {
  const saved = new Map(), keys = []
  const storage = {
    storageGet: key => saved.get(key) ?? '',
    storageSet: (key, value) => { if (key === OPENING_KEY) keys.push(value); saved.set(key, value) }
  }
  const firsts = []
  for (let i = 0; i < 7; i++) {
    const app = makeApp(true, storage)
    app.runHandsFreeDemo('play')
    app.update(0)
    assert.equal(keys.length, firsts.length)
    for (let j = 0; j < 2; j++) {
      app.startMode()
      app.update(0)
      assert.notEqual(app.era, firsts.at(-1))
      firsts.push(app.era)
      assert.equal(keys.length, firsts.length)
      assert.equal(Number(keys.at(-1).slice(-1)), app.era)
      app.world.elapsed = 28
      app.render()
      assert.equal(app.era, firsts.at(-1))
      app.world.state = 'paused'
      app.resizeWorld()
      app.update(1 / 60)
      assert.equal(app.era, firsts.at(-1))
      assert.equal(keys.length, firsts.length)
    }
  }
  assert.deepEqual(firsts.slice(0, 7).sort(), all)
  assert.deepEqual(firsts.slice(7, 14).sort(), all)
  assert.ok(keys.every(value => value.length <= 7))
})

test('corrupt or unavailable local history cannot interrupt the in-memory rotation or overwrite unread storage', () => {
  for (const value of ['121', 'x', 123, {}, '32014567', '0000']) {
    assert.equal(new EraDeck(20, value).openings, new EraDeck(20).openings)
  }
  for (const readable of [false, true]) {
    let writes = 0
    const app = makeApp(true, {
      storageGet(key) { if (key === OPENING_KEY && !readable) throw Error('denied'); return '' },
      storageSet(key) { if (key === OPENING_KEY) { writes++; throw Error('full') } }
    })
    const starts = []
    for (let i = 0; i < 7; i++) {
      app.startMode()
      app.update(0)
      starts.push(app.era)
    }
    assert.deepEqual(starts.sort(), all)
    assert.equal(writes, Number(readable))
  }
})

test('every boss previews the actual next sector, with a single handoff inside the existing fireworks', () => {
  const run = new BossRun(() => 0.37), deck = new EraDeck(120)
  assert.equal(visualEra(null, deck), NEON)
  for (let cleared = 1; cleared <= 32; cleared++) {
    const previous = visualEra(run, deck)
    const preview = deck.at(cleared)
    assert.notEqual(preview, previous)
    run.cleared = cleared
    run.rush = cleared % 2 === 1
    run.celebrationTimer = BOSS_CELEBRATION_DURATION
    assert.equal(visualEra(run, deck), previous)
    assert.match(victoryCaption(run, deck), /击破/)
    run.celebrationTimer -= 0.67
    assert.equal(visualEra(run, deck), previous)
    assert.ok(unfold(run) < 0.02)
    run.celebrationTimer -= 0.02
    assert.equal(visualEra(run, deck), preview)
    assert.ok(unfold(run) > 0 && unfold(run) < 0.02)
    assert.ok(victoryCaption(run, deck).includes(names[preview]))
    run.celebrationTimer = 0
    assert.equal(unfold(run), 1)
    assert.equal(visualEra(run, deck), preview)
  }
})

test('the visual shuffle leaves the stage generator intact and freezes on pause and revive', () => {
  const app = makeApp()
  const w = app.world
  w.reset(123)
  app.eras = new EraDeck(12)
  const run = w.expedition
  run.extend()
  const before = JSON.stringify(run.stages)
  const seed = w.seed
  const beat = { secondsPerBeat: 0.5, nextBeatIn: 0.48, nextBeatIndex: 7 }
  w.elapsed = 60
  for (let i = 0; i < 10; i++) {
    run.cleared = i
    app.synth.beatSnapshot = () => beat
    app.render()
    const era = app.eras.at(i)
    assert.equal(app.era, era)
    assert.equal(Boolean(app.frameOptions.depth), era === NEON)
    assert.equal(app.frameOptions.bloomIntensity > 0, era === NEON || era === STARDUST)
    assert.equal(app.frameOptions.trailStrength > 0, era === NEON || era === STARDUST)
    if (era === STARDUST) {
      w.state = 'paused'
      app.synth.beatSnapshot = () => null
      app.render()
      assert.equal(app.dustBeat, beat)
      assert.equal(app.era, STARDUST)
      w.state = 'playing'
    }
  }
  assert.equal(w.seed, seed)
  assert.equal(JSON.stringify(run.stages), before)
  assert.equal(w.mode, 'expedition')
  const last = app.era
  w.hull = 1
  w.player.invulnerable = 0
  w.takePlayerHit()
  w.update(0, {}, null, 1.15)
  assert.equal(w.revive(), true)
  app.render()
  assert.equal(app.era, last)
})

test('the departing stardust keeps its colour and position on the boss defeat frame', () => {
  const app = makeApp()
  stageScene(app, BossFight, STARDUST, false)
  const run = app.world.expedition
  run.stages[run.cleared - 1].color = '#99ff46'
  run.stages[run.cleared].color = '#40ffd5'
  const field = () => {
    app.render()
    assert.equal(app.era, STARDUST)
    return app.renderer.instances.slice(0, 12 * INSTANCE_WORDS)
  }
  const before = field()
  run.boss = null
  run.cleared++
  run.celebrationTimer = BOSS_CELEBRATION_DURATION
  assert.deepEqual(field(), before)
})

test('the dust field responds to music with a bounded fallback and avoids the flight center', () => {
  function sample(quality, beat) {
    const r = new VectorRenderer(4096, true)
    drawStardust(r, 720, 1558, 3, beat, 0x336699, quality, 1)
    assert.ok(r.instanceCount <= [144, 400, 640][quality])
    for (let i = 0; i < r.instanceCount; i++) assert.ok(Math.abs(r.instances[i * INSTANCE_WORDS]) > 100)
    return r.instances.slice(0, r.instanceCount * INSTANCE_WORDS)
  }
  const down = { secondsPerBeat: 0.5, nextBeatIn: 0.5, nextBeatIndex: 1 }
  for (const quality of [0, 1, 2]) {
    assert.deepEqual(sample(quality, down), sample(quality, null))
    assert.notDeepEqual(sample(quality, down), sample(quality, { ...down, nextBeatIn: 0.25 }))
  }
})

test('all boss materials leave combat geometry and phases intact, including open cores', () => {
  const r = new VectorRenderer()
  const instanced = new VectorRenderer(4096, true)
  for (const kind of Object.keys(BOSS_NAMES)) {
    const boss = new BossFight(kind, '#cc77ff', 1)
    boss.layout(720, 1558, 720 / 390)
    for (const phase of ['warning', 'strike', 'open']) {
      boss.phase = phase
      const before = JSON.stringify(boss)
      for (const era of all) {
        r.begin()
        instanced.begin()
        drawBossMaterial(r, boss, era, 42)
        drawBossMaterial(instanced, boss, era, 42)
        assert.ok(instanced.instanceCount <= bossMaterialSlots(era, boss))
        assert.ok(bossMaterialSlots(era, boss) <= 56)
        assert.equal(JSON.stringify(boss), before)
        if (era === NEON) assert.equal(r.vertexCount, 0)
        if (era <= PIXEL) assert.ok(r.vertexCount > 0 && r.vertexCount <= 24 * 6)
        if (era === STARDUST) assert.equal(r.vertexCount, 24 * 6)
        assert.ok(r.data.subarray(0, r.vertexCount * 4).every(Number.isFinite))
      }
    }
  }
})

test('every pairing shows its actual preview, drops stale glow, and keeps the same combat seed', () => {
  const app = makeApp()
  const pairs = new Set()
  const w = app.world
  w.reset(38)
  const run = w.expedition
  const boss = new BossFight('avalanche', '#ff6ba6', 1)
  boss.layout(w.width, w.height, app.unitsPerCssPixel)
  const seed = w.seed
  w.elapsed = 30
  app.eras = new EraDeck(32)
  for (let i = 0; i < 560; i++) {
    run.cleared = i
    run.boss = boss
    run.celebrationTimer = 0
    app.render()
    const current = app.era, next = app.bossEra
    pairs.add([current, next].join(''))
    assert.notEqual(next, current)
    run.boss = null
    run.cleared++
    run.celebrationTimer = BOSS_CELEBRATION_DURATION - 0.6
    app.render()
    assert.equal(app.era, current)
    run.celebrationTimer -= 0.2
    app.updateInterface(0.2)
    app.render()
    assert.equal(app.era, next)
    assert.ok(app.labelOf('status').string.includes(names[next]))
    assert.equal(app.frameOptions.trailDecay, 0)
    app.render()
    assert.equal(app.frameOptions.trailDecay > 0, next === NEON || next === STARDUST)
    assert.equal(w.seed, seed)
    assert.equal(app.renderer.stats.grows, 0)
  }
  assert.equal(pairs.size, 42)
})

test('different opening histories change only the artwork when restarting from identical randomness', () => {
  const app = makeApp()
  const original = Math.random
  const stages = [], starts = []
  try {
    Math.random = () => 0.15
    for (let i = 0; i < 14; i++) {
      app.startMode()
      app.update(0)
      starts.push(app.era)
      const w = app.world
      stages.push(JSON.stringify([w.seed, w.expedition.stages, w.build, w.player, w.mode]))
    }
  } finally {
    Math.random = original
  }
  assert.equal(new Set(stages).size, 1)
  assert.notEqual(starts[6], starts[7])
  assert.deepEqual(starts.slice(0, 7).sort(), all)
  assert.deepEqual(starts.slice(7).sort(), all)
})

test('dense encounters stay within the previous peak on both backends without buffer growth', () => {
  // 8cc006f on the same fixture at the end of each 8-frame tier window.
  // The initial grid deformation peaks above the steady-state benchmark.
  const vertices = [23058, 23523, 24585, 24579, 24579, 24579, 24579]
  const instances = [3691, 3794, 3884, 3884, 3884, 3884, 3884]
  for (const instanced of [false, true]) {
    for (let i = 0; i < scenes.length; i++) {
      const app = makeApp(instanced)
      stageScene(app, BossFight, i, true)
      for (const tier of [2, 1, 0, 2]) {
        app.qualityTier = tier
        for (let j = 0; j < 8; j++) app.render()
        const r = app.renderer
        assert.equal(app.era, i)
        assert.equal(r.stats.grows, 0)
        const textured = app.frameOptions.aircraft.vertices
        assert.ok(textured > 0 && textured <= app.fleet.data.length / 6)
        assert.ok(r.batches.length + 1 <= 7)
        assert.ok(r.vertexCount + textured <= vertices[i], scenes[i][0] + ' direct vertex budget')
        if (instanced) assert.ok(r.instanceCount + textured / 6 <= instances[i], scenes[i][0] + ' instance budget')
        if (!tier) {
          assert.equal(app.frameOptions.depth, undefined)
          assert.equal(app.frameOptions.bloomIntensity, 0)
        }
      }
    }
  }
})

test('the active loadout, missiles and hangar previews use the current sector fleet, including on paper', () => {
  const { MODEL, MODEL_COUNT, RECTS } = require('../assets/scripts/aircraft-data.ts')
  const { FLEET_SIZE, FLEET_STRIDE } = require('../assets/scripts/aircraft.ts')
  const { MAX_BULLETS } = require('../assets/scripts/simulation.ts')
  function instances(app, type) {
    const base = (app.era * MODEL_COUNT + MODEL[type]) * 4
    let count = 0
    const layer = app.frameOptions.aircraft
    for (let i = 0; i < layer.vertices * FLEET_STRIDE; i += FLEET_STRIDE * 6) {
      if (layer.data[i+2] * FLEET_SIZE === RECTS[base] && layer.data[i+3] * FLEET_SIZE === RECTS[base+1]) count++
    }
    return count
  }
  for (const era of all) {
    const app = makeApp()
    stageScene(app, BossFight, era, false)
    const w = app.world, run = w.expedition
    w.enemies.length = 0
    run.boss = null
    w.build.frame = 'shear'
    w.bullets.length = 0
    for (let j = 0; j < MAX_BULLETS; j++) w.bullets.push({ kind: 'missile', x: 0, y: j, angle: Math.PI * 0.5 })
    app.render()
    assert.equal(instances(app, 'missile'), MAX_BULLETS)
    assert.equal(instances(app, 'shear'), 1)
    assert.ok(app.renderer.stats.segments >= MAX_BULLETS, 'each guided projectile has a live wake')
    w.state = 'paused'
    app.render()
    assert.equal(app.frameOptions.ink, era === PAPER)
    w.state = 'playing'
    run.choosing = true
    run.drafting = false
    w.build.frame = null
    app.updateInterface(0)
    app.render()
    assert.equal(app.frameOptions.ink, false)
    assert.equal(instances(app, 'missile'), 0)
    for (const starter of w.build.starters) assert.equal(instances(app, starter), 1)
    w.build.frame = 'relay'
    run.drafting = true
    app.render()
    assert.equal(instances(app, 'relay'), 1)
    assert.equal(app.era, era)
  }
})
