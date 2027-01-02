'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { BOSS_CELEBRATION_DURATION, BOSS_NAMES, BossFight } = require('../assets/scripts/boss-run.ts')
const { drawAcidSignal } = require('../assets/scripts/acid-art.ts')
const { drawScenery } = require('../assets/scripts/scenery-art.ts')
const { MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER, ACID, ERAS, EraDeck, OPENING_KEY, visualEra, unfold, victoryCaption, transformationPhase,
  drawStardust, drawBossMaterial, bossMaterialSlots } = require('../assets/scripts/visual-era.ts')
const { CARNIVAL, BELFRY, HIGHLAND, BASALT, HARVEST, WASH, GROVE, DUNES, SILHOUETTE, PRESS,
  PAINTINGS, paintingFor } = require('../assets/scripts/scenery.ts')
const { wingFold, drawTransformation } = require('../assets/scripts/transform-art.ts')
const { VectorRenderer, INSTANCE_WORDS } = require('../assets/scripts/renderer.ts')
const { FLEET_WIDTH, FLEET_HEIGHT, FLEET_STRIDE } = require('../assets/scripts/aircraft.ts')
const { MODEL, MODEL_COUNT, RECTS, SPRITES } = require('../assets/scripts/aircraft-data.ts')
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

const all = [MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER, ACID,
  CARNIVAL, BELFRY, HIGHLAND, BASALT, HARVEST, WASH, GROVE, DUNES, SILHOUETTE, PRESS]
const names = ['单色星空', '彩色点阵', '多边形机库', '霓虹网格', '节拍星尘', '赤翼海港', '纸上空战', '酸蚀电波',
  '云端马戏', '幽蓝钟楼', '晴空草海', '方块浮岛', '麦田水车', '水墨云山', '流萤秘林', '流金沙海', '雾中剪影', '赤色分镜']
const cycle = all.length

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
    drawn.push([this.data[offset + 2] * FLEET_WIDTH, this.data[offset + 3] * FLEET_HEIGHT])
  }
  for (const first of all) for (const choice of [0, 1]) {
    world.reset(42, 'expedition')
    app.eras = new EraDeck(42, all.filter(id => id !== first).map(id => id.toString(36)).join(''))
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
  assert.deepEqual(ERAS, all)
  assert.equal(scenes.length, cycle)
  const starts = new Set(), pairs = new Set(), orders = new Set()
  for (let seed = 0; seed < 256; seed++) {
    const deck = new EraDeck(seed)
    const trace = Array.from({ length: cycle * 10 }, (_, i) => deck.at(i))
    starts.add(trace[0])
    orders.add(trace.slice(0, cycle).join(','))
    for (let i = 0; i < trace.length; i += cycle) assert.deepEqual(trace.slice(i, i + cycle).sort((a,b) => a-b), all)
    for (let i = 1; i < trace.length; i++) {
      assert.notEqual(trace[i], trace[i - 1])
      pairs.add([trace[i - 1], trace[i]].join(','))
    }
    assert.equal(deck.cards.length, cycle)
    // Jump, rewind and replay with different frequencies of boss previews.
    for (const i of [2, 43, 44, 45, 44, 11, 8, 2, 0, 59]) assert.equal(deck.at(i), trace[i])
  }
  assert.deepEqual([...starts].sort((a,b) => a-b), all)
  assert.equal(pairs.size, cycle * (cycle - 1))
  assert.ok(orders.size > 80)
})

test('cold starts and retries share the opening shuffle, but previews and pauses never consume it', () => {
  const saved = new Map(), keys = []
  const storage = {
    storageGet: key => saved.get(key) ?? '',
    storageSet: (key, value) => { if (key === OPENING_KEY) keys.push(value); saved.set(key, value) }
  }
  const firsts = []
  for (let i = 0; i < cycle; i++) {
    const app = makeApp(true, storage)
    app.runHandsFreeDemo('play')
    app.update(0)
    assert.equal(keys.length, firsts.length)
    for (let j = 0; j < 2; j++) {
      let requested = false
      app.sink.prepareScenery = scene => { requested = scene; return false }
      app.startMode()
      assert.equal(requested, paintingFor(app.eras.first))
      app.update(0)
      assert.notEqual(app.era, firsts.at(-1))
      firsts.push(app.era)
      assert.equal(keys.length, firsts.length)
      assert.equal(parseInt(keys.at(-1).slice(-1), 36), app.era)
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
  assert.deepEqual(firsts.slice(0, cycle).sort((a,b) => a-b), all)
  assert.deepEqual(firsts.slice(cycle).sort((a,b) => a-b), all)
  assert.ok(keys.every(value => value.length <= cycle))
})

test('old opening histories continue in place and all eighteen styles occupy one character each', () => {
  assert.equal(all.map(id => id.toString(36)).join(''), '0123456789abcdefgh')
  for (const prefix of ['40213', '4021365', '40213657', 'ead18']) {
    for (let seed = 0; seed < 64; seed++) {
      let history = prefix
      for (let i = prefix.length; i < cycle; i++) {
        const deck = new EraDeck(seed + i, history)
        assert.equal(deck.openings, history + deck.first.toString(36))
        if (prefix.length === 8) assert.ok(deck.first >= CARNIVAL)
        history = deck.openings
      }
      assert.equal([...history].sort().join(''), '0123456789abcdefgh')
      const next = new EraDeck(seed, history)
      assert.equal(next.openings, next.first.toString(36))
      assert.notEqual(history.at(-1), next.openings)
    }
  }
  assert.equal(new EraDeck(0, '402136589abcdefgh').first, ACID)
})

test('corrupt or unavailable local history cannot interrupt the in-memory rotation or overwrite unread storage', () => {
  for (const value of ['121', 'x', 123, {}, '3201456i', '7x', '0000', '012345677', '8aa', 'AB', '0123456789abcdefghi']) {
    assert.equal(new EraDeck(20, value).openings, new EraDeck(20).openings)
  }
  for (const readable of [false, true]) {
    let writes = 0
    const app = makeApp(true, {
      storageGet(key) { if (key === OPENING_KEY && !readable) throw Error('denied'); return '' },
      storageSet(key) { if (key === OPENING_KEY) { writes++; throw Error('full') } }
    })
    const starts = []
    for (let i = 0; i < cycle; i++) {
      app.startMode()
      app.update(0)
      starts.push(app.era)
    }
    assert.deepEqual(starts.sort((a,b) => a-b), all)
    assert.equal(writes, Number(readable))
  }
})

test('every boss previews the actual next sector, with a single handoff inside the existing fireworks', () => {
  const app = makeApp(), w = app.world
  w.reset(120, 'expedition')
  w.build.install(0)
  const run = w.expedition, deck = new EraDeck(w.seed)
  app.eras = deck
  const kinds = new Set()
  assert.equal(visualEra(null, deck), NEON)
  for (let cleared = 1; cleared <= 32; cleared++) {
    const previous = visualEra(run, deck)
    w.updateExpedition(run, run.approach)
    kinds.add(run.boss.kind)
    app.render()
    const preview = app.bossEra
    assert.notEqual(preview, previous)
    run.boss.health = 0
    w.updateExpedition(run, 0)
    assert.equal(run.cleared, cleared)
    assert.equal(w.consumeEvents().filter(e => e.kind === 'boss_defeat').length, 1)
    assert.equal(visualEra(run, deck), previous)
    assert.match(victoryCaption(run, deck), /击破/)
    assert.equal(transformationPhase(run), null)
    w.updateExpedition(run, 0.67)
    assert.equal(visualEra(run, deck), previous)
    assert.ok(transformationPhase(run) < 0)
    assert.ok(wingFold(transformationPhase(run)) > 0.99)
    assert.ok(unfold(run) < 0.02)
    app.updateInterface(0.67)
    app.render()
    assert.match(app.labelOf('status').string, /首领已击破/)
    assert.equal(app.era, previous)
    // Cross the handoff between regular HUD ticks. The name and fleet must agree.
    w.updateExpedition(run, 0.02)
    app.updateInterface(0.02)
    app.render()
    assert.equal(app.era, preview)
    assert.ok(transformationPhase(run) > 0)
    assert.ok(app.labelOf('status').string.includes(names[preview]))
    assert.equal(visualEra(run, deck), preview)
    assert.ok(unfold(run) > 0 && unfold(run) < 0.02)
    assert.ok(victoryCaption(run, deck).includes(names[preview]))
    w.updateExpedition(run, run.celebrationTimer)
    assert.equal(transformationPhase(run), null)
    assert.equal(unfold(run), 1)
    assert.ok(run.drafting && run.choosing)
    assert.ok(w.chooseUpgrade(cleared % 2))
    assert.equal(visualEra(run, deck), preview)
  }
  assert.equal(kinds.size, Object.keys(BOSS_NAMES).length)
})

test('a 60 Hz flight switches into and out of Acid Radio once per kill, even with a pause during fireworks', () => {
  const app = makeApp(), w = app.world
  w.reset(3746424094, 'expedition')
  app.eras = new EraDeck(42) // Paper → Acid → Coast, same combat fixture.
  const run = w.expedition
  const move = { x: 0, y: 0 }
  app.leftStick.active = true
  app.controls.move = move
  app.update(0)
  const seen = [app.era]
  const pilot = app.fleet.player
  let pose = 0
  app.fleet.player = function (...args) {
    pose = args[3]
    return pilot.apply(this, args)
  }
  let cleared = 0, frames = 0, preview = app.bossEra
  for (let step = 0; step < 6000 && !(cleared === 2 && run.drafting); step++) {
    if (run.choosing) assert.ok(w.chooseUpgrade(run.drafting || !w.build.frame ? 0 : 2))
    move.x = Math.cos(w.elapsed * 1.3)
    move.y = Math.sin(w.elapsed * 1.3)
    if (run.boss) preview = app.bossEra
    app.update(1 / 60)
    if (run.cleared !== cleared) {
      cleared++
      assert.equal(run.cleared, cleared)
      assert.equal(app.era, seen.at(-1))
      frames = 0
    } else if (run.celebrationTimer) {
      frames++
      const phase = transformationPhase(run)
      assert.equal(phase !== null, frames >= 15 && frames < 89)
      assert.equal(pose, phase === null ? 0 : wingFold(phase))
      if (frames === 64) assert.ok(pose < -0.2)
      if (frames === 40) {
        const timer = run.celebrationTimer
        const frozen = pose
        assert.ok(frozen > 0.99)
        app.controls.pause = true
        app.update(1 / 60)
        app.update(1 / 60)
        assert.equal(w.state, 'paused')
        assert.equal(run.celebrationTimer, timer)
        assert.equal(app.era, seen.at(-1))
        assert.equal(pose, frozen)
        app.controls.pause = true
        app.update(0)
      }
    }
    if (app.era !== seen.at(-1)) {
      assert.equal(frames, 41)
      assert.ok(pose > 0.99)
      assert.equal(app.era, preview)
      assert.ok(app.labelOf('status').string.includes(names[preview]))
      seen.push(app.era)
    }
  }
  assert.equal(cleared, 2)
  assert.deepEqual(seen, [PAPER, ACID, COAST])
  assert.equal(app.runTracked, false)
})

test('transformation has one fold and release at the material swap, regardless of refresh rate', () => {
  assert.equal(transformationPhase(null), null)
  assert.equal(transformationPhase({ cleared: 0, celebrationTimer: 1.5 }), null)
  const run = { cleared: 1, celebrationTimer: BOSS_CELEBRATION_DURATION - 0.68 }
  assert.equal(transformationPhase(run), 0)
  assert.equal(wingFold(0), 1)
  const deck = new EraDeck(18)
  for (const hz of [24, 30, 60, 90, 120, 144]) {
    let starts = 0, swaps = 0, ends = 0, last = null
    for (let n = 0; n <= hz * BOSS_CELEBRATION_DURATION; n++) {
      run.celebrationTimer = BOSS_CELEBRATION_DURATION - n / hz
      const phase = transformationPhase(run)
      if (phase !== null) {
        if (last === null) starts++
        else {
          assert.ok(phase > last)
          if (last < 0 && phase >= 0) swaps++
        }
        assert.equal(visualEra(run, deck), deck.at(phase < 0 ? 0 : 1))
        assert.ok(wingFold(phase) >= -0.23 && wingFold(phase) <= 1)
      } else if (last !== null) ends++
      last = phase
    }
    assert.deepEqual([starts, swaps, ends], [1, 1, 1])
  }
})

test('all wing effects follow the cockpit, freeze on redraw and fit both rendering paths', () => {
  const r = new VectorRenderer(2048, true), direct = new VectorRenderer(2048, false)
  for (const compact of [false, true]) {
    const signatures = new Set()
    for (const era of ERAS) for (const phase of [-0.6, -0.04, 0, 0.28, 0.76]) {
      const player = { x: -23, y: -174, angle: 2.37 }
      const render = () => {
        r.begin()
        drawTransformation(r, player, phase, era, compact)
        assert.equal(r.batches.length, 1)
        assert.equal(r.batches[0].blendMode, 'additive')
        assert.ok(r.instanceCount > 0 && r.instanceCount <= (compact ? 48 : 88))
        return r.instances.slice(0, r.instanceCount * INSTANCE_WORDS)
      }
      const pose = render()
      assert.deepEqual(render(), pose)
      if (phase === 0.28) signatures.add(Buffer.from(pose.buffer).toString('base64'))
      player.x += 108
      player.y -= 37
      const moved = render()
      assert.equal(moved.length, pose.length)
      for (let i = 0; i < moved.length; i += INSTANCE_WORDS) {
        assert.ok(Math.abs(moved[i] - pose[i] - 108) < 0.001)
        assert.ok(Math.abs(moved[i+1] - pose[i+1] + 37) < 0.001)
      }
      direct.begin()
      drawTransformation(direct, player, phase, era, compact)
      assert.ok(direct.vertexCount > 0 && direct.vertexCount <= 720)
      assert.ok(direct.data.subarray(0, direct.vertexCount * 4).every(Number.isFinite))
      assert.equal(r.stats.grows + direct.stats.grows, 0)
    }
    assert.equal(signatures.size, ERAS.length)
  }
})

test('victory notices stay on the opposite side chosen at impact while the pilot can move through the swap', () => {
  const app = makeApp(), w = app.world
  for (const y of [-90, 90]) {
    w.reset(1321, 'expedition')
    w.build.install(0)
    const run = w.expedition
    w.updateExpedition(run, run.approach)
    w.player.y = y
    run.boss.health = 0
    w.updateExpedition(run, 0)
    app.processWorldEvents(w.consumeEvents())
    app.updateInterface(0)
    app.render()
    const label = app.labelOf('message'), at = label.y
    assert.ok(label.visible && at * y < 0)
    w.player.y = -y
    w.updateExpedition(run, 0.75)
    app.updateInterface(0.75)
    app.render()
    assert.equal(label.y, at)
    assert.equal(w.player.y, -y)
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
  for (let i = 0; i < cycle; i++) {
    run.cleared = i
    app.synth.beatSnapshot = () => beat
    app.render()
    const era = app.eras.at(i)
    assert.equal(app.era, era)
    assert.equal(Boolean(app.frameOptions.depth), era === NEON)
    assert.equal(Boolean(app.frameOptions.acid), era === ACID)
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

test('the acid signal follows flight time, fades to zero and fits all three quality budgets', () => {
  const r = new VectorRenderer(16384, true), direct = new VectorRenderer(16384, false)
  for (const tier of [0, 1, 2]) {
    function sample(time, fade) {
      for (const renderer of [r, direct]) {
        renderer.begin()
        drawAcidSignal(renderer, 720, 1558, time, tier, fade)
        assert.equal(renderer.stats.grows, 0)
      }
      assert.equal(r.instanceCount * 6, direct.vertexCount)
      assert.ok(r.instanceCount <= [520, 640, 860][tier])
      assert.ok(direct.data.subarray(0, direct.vertexCount * 4).every(Number.isFinite))
      return r.instances.slice(0, r.instanceCount * INSTANCE_WORDS)
    }
    assert.equal(sample(16, 0).length, 0)
    const frozen = sample(16, 1)
    assert.ok(frozen.length > 0)
    assert.deepEqual(sample(16, 1), frozen)
    assert.notDeepEqual(sample(17, 1), frozen)
    assert.notDeepEqual(sample(16, 0.5), frozen)
  }
})

test('the acid planet and ribbons pause with the expedition and survive loss of the fleet atlas', () => {
  const app = makeApp()
  stageScene(app, BossFight, ACID, false)
  const w = app.world
  app.sink.prepareAircraft = () => false
  app.render()
  assert.equal(app.frameOptions.aircraft, undefined)
  assert.deepEqual(app.frameOptions.acid, { time: w.elapsed, fade: 1 })
  const start = w.elapsed
  w.update(0.03, { pause: true })
  app.update(0.03)
  assert.equal(w.state, 'paused')
  assert.equal(app.era, ACID)
  assert.equal(app.frameOptions.acid.time, start)
  let probes = 0
  app.sink.prepareAcid = () => { probes++; return false }
  app.render()
  assert.equal(probes, 1)
  assert.equal(app.frameOptions.acid, undefined)
  const fallback = app.renderer.instances.slice(0, 500 * INSTANCE_WORDS)
  app.qualityTier = 0
  app.render()
  assert.equal(app.frameOptions.acid, undefined)
  assert.equal(probes, 1)
  assert.deepEqual(app.renderer.instances.slice(0, fallback.length), fallback)
  assert.equal(app.era, ACID)
  assert.ok(app.renderer.instanceCount > 500)
})

test('all ten vistas share compact, indexed pixel art across hosts and have stable, unique names', () => {
  const { readFileSync } = require('node:fs')
  const { join, basename } = require('node:path')
  assert.equal(new Set(PAINTINGS.map(p => p.src)).size, 10)
  let bytes = 0
  for (const id of all) {
    const scene = paintingFor(id)
    if (id < CARNIVAL) {
      assert.equal(scene, undefined)
      continue
    }
    assert.equal(scene.id, id)
    assert.equal(scene.name, names[id])
    assert.match(scene.src, /^skies\/[a-z]+\.png$/)
    const root = join(__dirname, '../art')
    const plate = readFileSync(join(root, scene.src))
    const original = readFileSync(join(root, 'skies', basename(scene.src, '.png') + '.jpg'))
    assert.ok(plate.length < original.length)
    assert.equal(plate.toString('hex', 0, 8), '89504e470d0a1a0a')
    const width = plate.readUInt32BE(16)
    assert.ok(width >= 180 && width <= 240)
    assert.equal(plate.readUInt32BE(20), 424)
    assert.equal(plate[25], 3, 'indexed colour')
    const palette = plate.indexOf('PLTE')
    assert.ok(palette > 0 && plate.readUInt32BE(palette - 4) / 3 <= 64)
    assert.equal(plate.toString('ascii', plate.length - 8, plate.length - 4), 'IEND')
    bytes += plate.length
  }
  assert.ok(bytes <= 512 * 1024, 'keep the shared set within the WeChat art budget')
})

test('atmosphere and vector-only panoramas follow the flight clock in every quality tier', () => {
  for (const instanced of [true, false]) {
    const r = new VectorRenderer(16384, instanced)
    for (const scene of PAINTINGS) for (const tier of [0, 1, 2]) for (const painted of [true, false]) {
      const sample = (time, fade) => {
        r.begin()
        drawScenery(r, scene, 720, 1558, time, tier, fade, painted)
        assert.equal(r.stats.grows, 0)
        assert.ok(r.instanceCount <= (painted ? 128 : 288))
        assert.ok(r.vertexCount <= (painted ? 672 : 1700))
        return instanced ? r.instances.slice(0, r.instanceCount * INSTANCE_WORDS) : r.data.slice(0, r.vertexCount * 4)
      }
      assert.equal(sample(16, 0).length, 0)
      const still = sample(16, 1)
      assert.ok(still.length > 0)
      assert.deepEqual(sample(16, 1), still)
      assert.notDeepEqual(sample(17, 1), still)
      assert.notDeepEqual(sample(16, 0.5), still)
    }
  }
})

test('only the announced lighting is prepared, without waking the hangar or low quality effects', () => {
  for (const [next, wanted] of [[NEON,'neon'], [STARDUST,'stardust'], [ACID,'acid'], [COAST,undefined]]) {
    const app = makeApp(), w = app.world
    w.reset(38,'expedition')
    app.eras.at = sector => sector ? next : GROVE
    app.render()
    assert.equal(app.frameOptions.upcoming, undefined)
    w.expedition.warningTriggered = true
    app.render()
    assert.equal(app.frameOptions.upcoming, wanted)
    assert.equal(app.frameOptions.bloomIntensity, 0)
    assert.equal(app.frameOptions.depth, undefined)
    assert.equal(app.frameOptions.acid, undefined)
    app.qualityTier = 0
    app.render()
    assert.equal(app.frameOptions.upcoming, undefined)
    app.qualityTier = 2
    w.expedition.choosing = true
    app.render()
    assert.equal(app.frameOptions.upcoming, undefined)
    w.expedition.choosing = false
    w.state = 'paused'
    app.render()
    assert.equal(app.frameOptions.upcoming, undefined)
  }
})

test('only the incoming vista is prefetched during the warning and the hangar stays unobstructed', () => {
  const app = makeApp()
  const w = app.world
  w.reset(38, 'expedition')
  const seed = w.seed, run = w.expedition
  app.eras = new EraDeck(112) // Belfry → Grove
  let request
  app.sink.prepareScenery = (current, next) => {
    request = [current?.id, next?.id]
    return true
  }
  app.render()
  assert.deepEqual(request, [BELFRY, undefined])
  run.warningTriggered = true
  app.render()
  assert.deepEqual(request, [BELFRY, GROVE])
  assert.equal(app.frameOptions.scenery.painting.id, BELFRY)
  run.warningTriggered = false
  run.cleared++
  run.celebrationTimer = BOSS_CELEBRATION_DURATION - 0.66
  app.render()
  assert.deepEqual(request, [BELFRY, GROVE])
  const state = { ...app.frameOptions.scenery }
  w.state = 'paused'
  app.update(0.03)
  assert.deepEqual(app.frameOptions.scenery, state)
  assert.deepEqual(request, [BELFRY, GROVE])
  w.state = 'playing'
  run.celebrationTimer -= 0.04
  app.render()
  assert.deepEqual(request, [GROVE, undefined])
  assert.equal(app.frameOptions.scenery.painting.id, GROVE)
  assert.ok(app.frameOptions.scenery.fade > 0 && app.frameOptions.scenery.fade < 0.05)
  run.celebrationTimer = 0
  run.choosing = true
  app.render()
  assert.equal(app.frameOptions.scenery, undefined)
  assert.deepEqual(request, [GROVE, undefined])
  run.choosing = false
  app.sink.prepareAircraft = () => false
  app.render()
  assert.equal(app.frameOptions.scenery.painting.id, GROVE)
  assert.equal(app.frameOptions.aircraft, undefined)
  assert.equal(w.seed, seed)
  w.state = 'title'
  app.render()
  assert.deepEqual(request, [undefined, undefined])
  assert.equal(app.frameOptions.scenery, undefined)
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
        if (era === ACID) assert.equal(instanced.instanceCount, 12)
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
  for (let i = 0; i < 5000 && pairs.size < cycle * (cycle - 1); i++) {
    run.cleared = i
    run.boss = boss
    run.celebrationTimer = 0
    app.render()
    const current = app.era, next = app.bossEra
    pairs.add([current, next].join(','))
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
  assert.equal(pairs.size, cycle * (cycle - 1))
})

test('different opening histories change only the artwork when restarting from identical randomness', () => {
  const app = makeApp()
  const original = Math.random
  const stages = [], starts = []
  try {
    Math.random = () => 0.15
    for (let i = 0; i < 2 * cycle; i++) {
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
  assert.notEqual(starts[cycle - 1], starts[cycle])
  assert.deepEqual(starts.slice(0, cycle).sort((a,b) => a-b), all)
  assert.deepEqual(starts.slice(cycle).sort((a,b) => a-b), all)
})

test('dense encounters stay within the previous peak on both backends without buffer growth', () => {
  // 8cc006f on the same fixture at the end of each 8-frame tier window.
  // The initial grid deformation peaks above the steady-state benchmark.
  const vertices = [23058, 23523, 24585, 24579, 24579, 24579, 24579, 24579]
  const instances = [3691, 3794, 3884, 3884, 3884, 3884, 3884, 3884]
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
        assert.ok(textured > 0 && textured <= app.fleet.data.length / FLEET_STRIDE)
        assert.ok(r.batches.length + 1 <= 7)
        assert.ok(r.vertexCount + textured <= (vertices[i] ?? 24579), scenes[i][0] + ' direct vertex budget')
        if (instanced) assert.ok(r.instanceCount + textured / 6 <= (instances[i] ?? 3884), scenes[i][0] + ' instance budget')
        if (!tier) {
          assert.equal(app.frameOptions.depth, undefined)
          assert.equal(app.frameOptions.acid, undefined)
          assert.equal(app.frameOptions.bloomIntensity, 0)
        }
      }
    }
  }
})

test('full harbour lighting and a maximum salvo both fit the initial fleet buffer during chain explosions', () => {
  const { MAX_BULLETS, MAX_LIVE_ENEMIES } = require('../assets/scripts/simulation.ts')
  const { MAX_BOSS_BULLETS } = require('../assets/scripts/boss-run.ts')
  // The last frame before adaptive simplification can use as many quads as
  // maximum density, since it still draws each long jet, reflection and shadow.
  for (const instanced of [true, false]) for (const [shots, rockets, incoming] of [
    [72,32,8], [MAX_BULLETS, MAX_LIVE_ENEMIES, MAX_BOSS_BULLETS]
  ]) {
    const app = makeApp(instanced), w = app.world
    stageScene(app, BossFight, COAST, false)
    const initial = app.fleet.data
    w.bullets.length = w.enemies.length = w.expedition.boss.bullets.length = 0
    for (let i = 0; i < shots; i++) w.bullets.push({ kind: 'missile', x: 15, y: i, angle: Math.PI * 0.6 })
    for (let i = 0; i < rockets; i++) w.spawnEnemy('rocket', 0, i).spawnTimer = 0
    for (let i = 0; i < incoming; i++) w.expedition.boss.bullets.push({ shape: 'diamond', x: 12, y: i, angle: 1, radius: 10 })
    for (let i = 0; i < 36; i++) app.effects.bursts.explode(i * 2, i, 125)
    app.render()
    assert.equal(w.incomingShots.length, incoming)
    assert.equal(app.compactArt, shots === MAX_BULLETS)
    assert.equal(app.renderer.stats.grows, 0)
    assert.strictEqual(app.fleet.data, initial)
    assert.ok(initial.subarray(0, app.fleet.vertices * FLEET_STRIDE).every(Number.isFinite))
  }
})

test('each special shot has its own silhouette, with incoming rounds still on top of the blast', () => {
  const shots = { aux: 'pellet', pulse: 'pulse', echo: 'ripple', cluster: 'capsule',
    shard: 'fragment', ricochet: 'rebound', overload: 'overdrive' }
  const app = makeApp(), w = app.world
  for (const era of [NEON, PAPER, HARVEST]) for (const quality of [0, 2]) {
    stageScene(app, BossFight, era, false)
    app.qualityTier = quality
    w.bullets.length = w.enemies.length = 0
    w.expedition.boss = null
    for (const kind of Object.keys(shots)) w.bullets.push({ kind, x: 0, y: 0, angle: 0.42, radius: 8.5, life: 1 })
    w.swarmShots.push({ x: 0, y: 0, radius: 10, angle: 0.1, shape: 'diamond' })
    app.effects.bursts.explode(0, 0, 122)
    app.render()
    const layer = app.frameOptions.aircraft, seen = []
    for (let i = 0; i < layer.vertices * FLEET_STRIDE; i += 6 * FLEET_STRIDE) {
      const x = layer.data[i+2] * FLEET_WIDTH, y = layer.data[i+3] * FLEET_HEIGHT
      for (const name of ['blast', ...Object.values(shots), 'diamond']) {
        const at = SPRITES[name].id * 4
        if (x === RECTS[at] && y === RECTS[at+1]) seen.push(name)
      }
    }
    assert.deepEqual(seen, ['blast', ...Object.values(shots), 'diamond'])
    assert.ok(layer.data.subarray(0, layer.vertices * FLEET_STRIDE).every(Number.isFinite))
  }
})

test('a boss shockwave displaces at most two art pixels at every screen height', () => {
  const app = makeApp()
  stageScene(app, BossFight, NEON, false)
  app.effects.spawnShockwave({ x: 30, y: 0, radius: 28, speed: 880, life: 0.9, strength: 90, color: '#ffffff', bandWidth: 18 })
  for (const height of [922, 1560, 2800]) {
    app.world.resize(720, height, 720 / 390)
    app.render()
    const { lenses, camera, pixelColumns } = app.frameOptions
    assert.equal(lenses.length, 1)
    const pixels = lenses[0].strength * camera.halfHeight * pixelColumns / camera.halfWidth
    assert.ok(pixels > 0 && pixels <= 2.001)
  }
})

test('shots, impacts and explosions keep their cels during pause, but never follow a run to the title', () => {
  for (const era of [NEON, COAST, PAPER, GROVE]) for (const quality of [0, 2]) {
    const app = makeApp()
    stageScene(app, BossFight, era, false)
    const w = app.world
    app.qualityTier = quality
    w.bullets.length = w.enemies.length = 0
    w.expedition.boss = null
    const effects = ['blast','muzzle','contact','jet']
    const matches = new Map()
    for (const name of effects) {
      const strip = SPRITES[name]
      for (let i = 0; i < strip.count; i++) {
        const base = (strip.id + i) * 4
        matches.set([RECTS[base], RECTS[base+1]].join(','), name + i)
      }
    }
    const visible = () => {
      app.render()
      const layer = app.frameOptions.aircraft, hits = []
      for (let at = 0; at < layer.vertices * FLEET_STRIDE; at += 6 * FLEET_STRIDE) {
        const key = [layer.data[at+2] * FLEET_WIDTH, layer.data[at+3] * FLEET_HEIGHT].join(',')
        if (matches.has(key)) hits.push(matches.get(key))
      }
      return hits
    }
    w.bullets.push({ kind: 'missile', x: 0, y: 24, angle: Math.PI / 2 })
    app.processWorldEvents(['shoot','hit','kill'].map(kind => ({
      kind, x: 40, y: 61, color: '#ff4488', amount: 1, text: '', weight: 14, angle: 0
    })))
    app.updateVisualState(1 / 60)
    const live = visible()
    for (const name of ['blast0','muzzle0','contact0']) assert.ok(live.includes(name), name)
    assert.equal(live.some(name => name.startsWith('jet')), quality > 0)
    w.state = 'paused'
    app.time += 3
    app.updateVisualState(3)
    assert.deepEqual(visible(), live)
    w.state = 'playing'
    app.updateVisualState(0.16)
    assert.deepEqual(visible().filter(name => !name.startsWith('jet')), ['blast3'])
    app.handleLeaderboardAction('menu')
    assert.equal(w.state, 'title')
    assert.deepEqual(visible(), [])
  }
})

test('the active loadout, missiles and hangar previews use the current sector fleet, including on paper', () => {
  const { MODEL, MODEL_COUNT, RECTS } = require('../assets/scripts/aircraft-data.ts')
  const { FLEET_WIDTH, FLEET_HEIGHT, FLEET_STRIDE } = require('../assets/scripts/aircraft.ts')
  const { MAX_BULLETS } = require('../assets/scripts/simulation.ts')
  function instances(app, type) {
    const base = (app.era * MODEL_COUNT + MODEL[type]) * 4
    let count = 0
    const layer = app.frameOptions.aircraft
    for (let i = 0; i < layer.vertices * FLEET_STRIDE; i += FLEET_STRIDE * 6) {
      if (layer.data[i+2] * FLEET_WIDTH === RECTS[base] && layer.data[i+3] * FLEET_HEIGHT === RECTS[base+1]) count++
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
    assert.equal(app.frameOptions.acid, undefined)
    assert.equal(instances(app, 'missile'), 0)
    for (const starter of w.build.starters) assert.equal(instances(app, starter), 1)
    w.build.frame = 'relay'
    run.drafting = true
    app.render()
    assert.equal(instances(app, 'relay'), 1)
    assert.equal(app.era, era)
  }
})
