'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { bake, draw, pack, roles } = require('../scripts/aircraft/bake.js')
const { AircraftLayer, fleetPixels, FLEET_STRIDE, FLEET_SIZE } = require('../assets/scripts/aircraft.ts')
const { RECTS, MODEL, MODEL_COUNT, PORT_MAP, PAPER_MAP } = require('../assets/scripts/aircraft-data.ts')
const { ERAS, MONO, NEON, PAPER, COAST, EraDeck } = require('../assets/scripts/visual-era.ts')
const { BossFight, BOSS_NAMES } = require('../assets/scripts/boss-run.ts')
const { MAX_BULLETS, MAX_LIVE_ENEMIES } = require('../assets/scripts/simulation.ts')

function tileAt(layer, quad) {
  const first = quad * 6 * FLEET_STRIDE
  for (let i = 0; i < RECTS.length; i += 4) {
    if (RECTS[i] === layer.data[first + 2] * FLEET_SIZE && RECTS[i + 1] === layer.data[first + 3] * FLEET_SIZE) return i / 4
  }
  throw new Error('Unmapped aircraft texture coordinates')
}

test('source models and shipped atlas match pixel for pixel with transparent, non-overlapping gutters', () => {
  assert.ok(bake() === fs.readFileSync(require.resolve('../assets/scripts/aircraft-data.ts'), 'utf8'),
    'Run node scripts/aircraft/bake.js to bake the current models')
  const plates = draw(), pixels = pack(plates), rgba = fleetPixels()
  assert.equal(plates.length, MODEL_COUNT * ERAS.length + 2)
  assert.equal(roles.length, MODEL_COUNT)
  assert.equal(rgba.length, 4 * 1024 * 1024)
  const occupied = new Uint8Array(pixels.length)
  const distinct = new Set()
  for (const [index, p] of plates.entries()) {
    assert.deepEqual([...RECTS.slice(index * 4, index * 4 + 4)], [p.x, p.y, p.w, p.h])
    assert.ok(p.x >= 1 && p.y >= 1 && p.x + p.w < FLEET_SIZE && p.y + p.h < FLEET_SIZE)
    for (let row = p.y - 1; row <= p.y + p.h; row++) {
      const start = row * FLEET_SIZE + p.x - 1
      assert.equal(occupied.subarray(start, start + p.w + 2).includes(1), false)
      occupied.fill(1, start, start + p.w + 2)
      if (index < PORT_MAP && (row === p.y - 1 || row === p.y + p.h)) {
        assert.equal(pixels.subarray(start, start + p.w + 2).some(Boolean), false)
      }
    }
    assert.ok(p.pixels.some(Boolean))
    distinct.add(Buffer.from(p.pixels.buffer).toString('base64'))
  }
  assert.equal(distinct.size, plates.length)
  for (let i = 0; i < pixels.length; i++) {
    const j = i * 4
    if (pixels[i] !== (rgba[j] << 16 | rgba[j+1] << 8 | rgba[j+2]) || rgba[j+3] !== (pixels[i] ? 255 : 0)) {
      assert.fail('Atlas decoded incorrectly at pixel ' + i)
    }
  }
})

test('all seven missiles have a tapered nose, wider tail fins and a distinct hostile shell', () => {
  const tiles = draw()
  const layer = new AircraftLayer()
  for (const era of ERAS) {
    const p = tiles[era * MODEL_COUNT + MODEL.missile]
    const widths = Array.from({ length: p.h }, (_, i) => {
      const row = p.pixels.subarray(i * p.w, (i + 1) * p.w)
      return row.findLastIndex(Boolean) - row.findIndex(Boolean) + Number(row.some(Boolean))
    })
    const waist = widths[Math.floor(p.h * 0.4)]
    assert.ok(widths.find(Boolean) < waist)
    assert.ok(Math.max(...widths.slice(Math.ceil(p.h * 0.58))) > waist)
    layer.begin(0, era, null, true)
    layer.missile({ x: 42, y: 0, angle: Math.PI / 2 })
    layer.missile({ x: 42, y: 0, angle: Math.PI / 2, drone: true })
    layer.tracer({ x: 0, y: 0, vx: -15, vy: 0, angle: 0 }, true, false)
    layer.enemy({ x: 0, y: 0, angle: 0, kind: 'rocket' }, 21, 1)
    assert.equal(layer.vertices, 24)
    assert.equal(tileAt(layer, 0), era * MODEL_COUNT + MODEL.missile)
    assert.equal(tileAt(layer, 1), era * MODEL_COUNT + MODEL.battery)
    assert.equal(tileAt(layer, 2), era * MODEL_COUNT + MODEL.tracer)
    assert.equal(tileAt(layer, 3), era * MODEL_COUNT + MODEL.rocket)
    assert.ok(layer.data[1] > 0 && layer.data[FLEET_STRIDE + 1] < 0)
    assert.ok(layer.data[12 * FLEET_STRIDE] < 0 && layer.data[13 * FLEET_STRIDE] > 0)
  }
})

test('a single visitor stands out among identical aircraft across all 210 trios without perturbing future cards', () => {
  const layer = new AircraftLayer(), trios = new Set()
  for (let seed = 0; seed < 200; seed++) {
    const deck = new EraDeck(seed), reference = new EraDeck(seed)
    for (let i = 0; i < 42; i++) {
      const home = deck.at(i), boss = deck.at(i + 1)
      assert.equal(home, reference.at(i))
      assert.equal(boss, reference.at(i + 1))
      const craft = { x: 0, y: 0, angle: 1.57, kind: 'weaver', spawnGrace: 0.72 }
      const wave = { expedition: { cleared: i, approach: 20 }, enemies: [craft], elapsed: i * 45 + 10 }
      for (let j = 0; j < 20; j++) {
        deck.considerBatch(wave, 0, i * 20 + j)
        if (deck.guest) break
      }
      if (!deck.guest) continue
      const other = deck.guest.era
      assert.equal(deck.guest.enemy, craft)
      assert.notEqual(home, other)
      assert.notEqual(boss, other)
      const key = '' + home + other + boss
      if (trios.has(key)) continue
      trios.add(key)
      layer.begin(0, home, deck.guest, true)
      layer.player(craft, null, 0)
      layer.enemy({ ...craft }, 20, 1)
      layer.enemy(craft, 20, 1)
      layer.boss({ ...craft, parts: [], kind: 'rift', radius: 50 }, boss, 1)
      assert.deepEqual([0,1,2,3].map(j => Math.floor(tileAt(layer, j) / MODEL_COUNT)), [home, home, other, boss])
    }
  }
  assert.equal(trios.size, 7 * 6 * 5)
  const old = new EraDeck(5, '40213')
  assert.equal([...new EraDeck(10, old.openings).openings].sort().join(''), '0123456')
})

test('sustained hits keep hull details visible and the ink flash fades in the opposite direction', () => {
  const layer = new AircraftLayer()
  const boss = new BossFight('clock', '#ff6ba6', 1)
  boss.layout(720, 1558, 720 / 390)
  boss.update(0.016, { x: 55, y: -250 }, 720, 1558)
  for (const home of [NEON, PAPER]) {
    let previous = 0.32
    for (const time of [0.11, 0.08, 0.04, 0.02]) {
      layer.begin(0, home, null, true)
      boss.hitFlash = time
      layer.boss(boss, COAST, 1)
      const shade = layer.data[4] * (home === PAPER ? 1 : -1)
      assert.ok(shade >= 0 && shade < previous)
      previous = shade
    }
    assert.equal(previous, 0)
  }
})

test('every boss uses real destructible part positions and drops dead mounts on the next frame', () => {
  const layer = new AircraftLayer()
  for (const era of ERAS) for (const kind of Object.keys(BOSS_NAMES)) {
    const boss = new BossFight(kind, '#ff6ba6', 1)
    boss.layout(720, 1558, 720 / 390)
    boss.update(0.016, { x: 55, y: -250 }, 720, 1558)
    for (const phase of ['warning', 'strike', 'open']) {
      boss.phase = phase
      if (phase === 'open' && boss.parts.length) boss.parts[0].dead = true
      const before = JSON.stringify(boss)
      layer.begin(0, PAPER, null, false)
      layer.boss(boss, era, 1)
      assert.equal(layer.vertices, 6 * (boss.livingParts + 1))
      assert.ok(layer.data.subarray(0, layer.vertices * FLEET_STRIDE).every(Number.isFinite))
      const visible = [boss, ...boss.parts.filter(p => !p.dead)]
      for (let j = 0; j < visible.length; j++) {
        const offset = j * 6 * FLEET_STRIDE
        assert.equal(Math.floor(tileAt(layer, j) / MODEL_COUNT), era)
        assert.ok(Math.abs((layer.data[offset] + layer.data[offset + 2 * FLEET_STRIDE]) / 2 - visible[j].x) < 0.001)
        assert.ok(Math.abs((layer.data[offset+1] + layer.data[offset + 2 * FLEET_STRIDE+1]) / 2 - visible[j].y) < 0.001)
      }
      assert.equal(JSON.stringify(boss), before)
    }
  }
})

test('maximum simultaneous friendly shots and hostiles fit even with shadows, a banking pilot and a tall screen', () => {
  const layer = new AircraftLayer(), first = layer.data
  for (const home of [COAST,PAPER]) {
    const b = { x: 10, y: -15, angle: 0.25 }
    layer.begin(0, home, null, false)
    layer.chart(720, 2800, 240, 1)
    assert.equal(tileAt(layer, 0), home === COAST ? PORT_MAP : PAPER_MAP)
    for (let i = 0; i < MAX_BULLETS; i++) layer.missile(b)
    for (let i = 0; i < MAX_LIVE_ENEMIES; i++) layer.enemy({ ...b, kind: 'spinner' }, 25, 1)
    for (let i = 0; i < 8; i++) layer.escort(i, 0, 1, MONO, 1, 44)
    layer.boss(new BossFight('avalanche', '#ff6ba6', 1), NEON, 1)
    layer.player(b, 'shear', 0.8)
    assert.equal(layer.data, first)
    assert.ok(layer.vertices * FLEET_STRIDE <= layer.data.length)
    assert.ok(layer.data.subarray(0, layer.vertices * FLEET_STRIDE).every(Number.isFinite))
  }
})
