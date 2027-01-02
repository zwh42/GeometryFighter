'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { bake, draw, pack, roles } = require('../scripts/aircraft/bake.js')
const { AircraftLayer, fleetPixels, FLEET_STRIDE, FLEET_WIDTH, FLEET_HEIGHT } = require('../assets/scripts/aircraft.ts')
const { RECTS, TILE_SCALE, MODEL, MODEL_COUNT, PORT_MAP, PAPER_MAP, SPRITES } = require('../assets/scripts/aircraft-data.ts')
const { ERAS, MONO, NEON, PAPER, COAST, EraDeck } = require('../assets/scripts/visual-era.ts')
const { BossFight, BOSS_NAMES, MAX_BOSS_BULLETS } = require('../assets/scripts/boss-run.ts')
const { MAX_BULLETS, MAX_LIVE_ENEMIES, MAX_WEAPON_PICKUPS } = require('../assets/scripts/simulation.ts')
const { Pyrotechnics } = require('../assets/scripts/pyrotechnics.ts')

function tileAt(layer, quad) {
  const first = quad * 6 * FLEET_STRIDE
  for (let i = 0; i < RECTS.length; i += 4) {
    if (RECTS[i] === layer.data[first + 2] * FLEET_WIDTH && RECTS[i + 1] === layer.data[first + 3] * FLEET_HEIGHT) return i / 4
  }
  throw new Error('Unmapped aircraft texture coordinates')
}

test('coloured light follows the near wing and missile, joins both hinge edges and resets every frame', () => {
  const layer = new AircraftLayer(), center = { x: 0, y: 0, angle: Math.PI / 2 }
  const light = vertex => Array.from(layer.data.slice(vertex * FLEET_STRIDE + 6, (vertex + 1) * FLEET_STRIDE))
  for (const side of [-1, 1]) {
    layer.begin(0, NEON, null, false)
    layer.lamp(side * 50, 0, 100, 0xff8032, 0.6, 1)
    layer.player(center, 'shear', 0)
    layer.missile(center)
    for (const first of [6, 12]) {
      const near = light(side === 1 ? first + 4 : first)
      const far = light(side === 1 ? first : first + 4)
      assert.ok(near[0] > far[0] && near[0] > near[1] && near[1] > near[2])
    }
    layer.player(center, 'shear', 0.65, 0.6)
    for (let hinge = 18; hinge < 36; hinge += 6) {
      assert.deepEqual(light(hinge + 4), light(hinge + 6))
      assert.deepEqual(light(hinge + 2), light(hinge + 7))
    }
    layer.begin(0, NEON, null, false)
    layer.player(center, 'shear', 0)
    layer.missile(center)
    for (let v = 0; v < layer.vertices; v++) assert.deepEqual(light(v), [0,0,0])
  }
})

test('a broad flash casts the harbour hull and missile shadows away from it without selecting a winner', () => {
  const layer = new AircraftLayer(), body = { x: 0, y: 0, angle: Math.PI / 2 }
  const offset = (left, right) => {
    layer.begin(0, COAST, null, false)
    layer.lamp(-70, 0, 210, 0xff8e23, left, 1.4)
    layer.lamp(70, 0, 210, 0xff8e23, right, 1.4)
    layer.lamp(20, 0, 34, 0xff6a19, 0.7, 1)
    const first = layer.vertices
    layer.missileShadow(body, 0.4)
    layer.player(body, 'shear', 0.52, 0.74)
    const x = v => layer.data[(first + v) * FLEET_STRIDE]
    const shift = x(6) - x(30)
    for (let v = 1; v < 24; v++) assert.ok(Math.abs(x(6+v) - x(30+v) - shift) < 0.0001)
    return [(x(0) + x(2)) / 2, shift]
  }
  const initial = offset(0,0), left = offset(1,0), right = offset(0,1)
  assert.equal(initial[0], 8)
  const even = offset(0.5,0.5), near = offset(0.501,0.499)
  for (const i of [0,1]) {
    assert.ok(left[i] > initial[i] && right[i] < 0)
    assert.ok(even[i] > 0 && even[i] < initial[i])
    assert.ok(Math.abs(near[i] - even[i]) < 0.1)
  }
  assert.deepEqual(offset(0,0), initial)
})

test('blast cels play once, with four delayed bursts ending before the sector handoff', () => {
  const fx = new Pyrotechnics(), layer = new AircraftLayer()
  const draw = (explosions = true) => {
    layer.begin(0, COAST, null, false)
    fx.render(layer, false, explosions)
    return Array.from({ length: layer.vertices / 6 }, (_, i) => tileAt(layer, i))
  }
  const { blast, muzzle, contact } = SPRITES
  assert.deepEqual([blast.count, blast.ms, muzzle.count, muzzle.ms, contact.count, contact.ms], [10,48,3,29,5,30])
  fx.explode(0, 0, 82)
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(draw(), [blast.id + i])
    fx.update(i ? 0.048 : 0.049)
  }
  assert.deepEqual(draw(), [])
  fx.muzzle(5, 0, 0)
  fx.contact(10, 0)
  fx.explode(0, 0, 216, true)
  assert.deepEqual(draw(false), [muzzle.id, contact.id])
  assert.deepEqual(draw(), [blast.id])
  fx.update(0.059)
  assert.deepEqual(draw(false), [muzzle.id + 2, contact.id + 1])
  assert.deepEqual(draw(), [blast.id + 1, blast.id])
  fx.update(0.108)
  assert.deepEqual(draw(false), [])
  assert.equal(draw().length, 5)
  fx.update(0.476)
  assert.deepEqual(draw(), [blast.id + 9])
  fx.update(0.002)
  assert.deepEqual(draw(), [])
  fx.explode(0, 0, 216, true)
  fx.clear()
  fx.update(0.16)
  assert.deepEqual(draw(), [])
})

test('a harbour blast reflects on the waves and keeps its main light at low quality', () => {
  const fx = new Pyrotechnics(), layer = new AircraftLayer()
  fx.explode(12, 35, 103)
  const count = (compact, water) => {
    layer.begin(0, water ? COAST : MONO, null, compact)
    fx.illuminate(layer, compact, water)
    for (let i = 0; i < layer.vertices / 6; i++) assert.equal(tileAt(layer, i), SPRITES.lamp.id)
    return layer.vertices / 6
  }
  assert.equal(count(false, true), count(false, false) + 3)
  assert.equal(count(true, true), 1)
  const power = layer.data[5]
  fx.update(0.18)
  assert.equal(count(true, false), 1)
  assert.ok(layer.data[5] > 0 && layer.data[5] < power)
  fx.update(0.31)
  assert.equal(count(false, true), 0)
})

test('source models and shipped atlas match pixel for pixel with transparent, non-overlapping gutters', () => {
  assert.ok(bake() === fs.readFileSync(require.resolve('../assets/scripts/aircraft-data.ts'), 'utf8'),
    'Run node scripts/aircraft/bake.js to bake the current models')
  const plates = draw(), pixels = pack(plates), rgba = fleetPixels()
  assert.equal(PORT_MAP, MODEL_COUNT * ERAS.length)
  assert.equal(PAPER_MAP, PORT_MAP + 1)
  assert.equal(plates.length, PAPER_MAP + 1 + Object.values(SPRITES).reduce((n, clip) => n + clip.count, 0))
  assert.equal(roles.length, MODEL_COUNT)
  assert.equal(TILE_SCALE.length, plates.length * 2)
  assert.equal(rgba.length, 4 * 1024 * 1024)
  const occupied = new Uint8Array(pixels.length)
  const distinct = new Set()
  for (const [index, p] of plates.entries()) {
    assert.deepEqual([...RECTS.slice(index * 4, index * 4 + 4)], [p.x, p.y, p.w, p.h])
    assert.equal(TILE_SCALE[index * 2], Math.fround(p.w / (p.fullWidth ?? p.w)))
    assert.equal(TILE_SCALE[index * 2 + 1], Math.fround(p.h / (p.fullHeight ?? p.h)))
    assert.ok(p.x >= 1 && p.y >= 1 && p.x + p.w < FLEET_WIDTH && p.y + p.h < FLEET_HEIGHT)
    const wrap = Number(index === PORT_MAP || index === PAPER_MAP)
    const top = p.y - 1 - wrap, bottom = p.y + p.h + wrap
    for (let row = top; row <= bottom; row++) {
      const start = row * FLEET_WIDTH + p.x
      // An empty guard texel may be shared, never an art or a wrapped texel.
      if (row === top || row === bottom) {
        assert.equal(pixels.subarray(start - 1, start + p.w + 1).some(Boolean), false)
      } else {
        assert.equal(pixels[start - 1], 0)
        assert.equal(pixels[start + p.w], 0)
        assert.equal(occupied.subarray(start, start + p.w).includes(1), false)
        occupied.fill(1, start, start + p.w)
      }
    }
    if (wrap) {
      const first = p.y * FLEET_WIDTH + p.x
      const after = first + p.h * FLEET_WIDTH
      assert.deepEqual(pixels.subarray(first - FLEET_WIDTH, first - FLEET_WIDTH + p.w), p.pixels.slice(-p.w))
      assert.deepEqual(pixels.subarray(after, after + p.w), p.pixels.subarray(0, p.w))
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

test('all nine ordinary threats have three stable silhouettes per era, also on visiting aircraft', () => {
  const profiles = {
    grunt: 'scout', flanker: 'flanker', pouncer: 'dive', interceptor: 'interceptor', weaver: 'weaver',
    spinner: 'spinner', wanderer: 'wanderer', repulsar: 'shield', mutator: 'mine'
  }
  const tiles = draw(), layer = new AircraftLayer(), seen = new Set()
  function outline(p) {
    // Compare opacity at the same displayed size. Palette changes or a
    // different source resolution alone do not count as new silhouettes.
    const w = p.fullWidth ?? p.w, h = p.fullHeight ?? p.h
    let mask = ''
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const col = Math.floor((x + 0.5) * w / 32) - (w - p.w) / 2
      const row = Math.floor((y + 0.5) * h / 32) - (h - p.h) / 2
      mask += col >= 0 && col < p.w && p.pixels[row * p.w + col] ? '#' : '.'
    }
    return mask
  }
  for (const era of ERAS) {
    const base = era * MODEL_COUNT
    for (const [kind, model] of Object.entries(profiles)) {
      const masks = new Set()
      for (const [phase, suffix] of [[0, ''], [Math.PI, 'B'], [-1, 'C']]) {
        const e = { kind, phase, x: 17, y: -2, angle: Math.PI / 2, hitFlash: 0 }
        const id = base + MODEL[model + suffix]
        layer.begin(0, era, null, true)
        layer.enemy(e, 20, 1)
        assert.equal(tileAt(layer, 0), id)
        assert.equal(layer.vertices, 6)
        const size = 20 * (kind === 'grunt' ? 2.58 : 2.42)
        assert.ok(Math.abs(layer.data[0] - (e.x - size / 2 * TILE_SCALE[2 * id])) < 0.001)
        assert.ok(Math.abs(layer.data[1] - (e.y + size / 2 * TILE_SCALE[2 * id + 1])) < 0.001)
        masks.add(outline(tiles[id]))
        seen.add(id)
        Object.assign(e, { x: -80, y: 27, angle: -2, age: 20, mutated: true, hitFlash: 0.1 })
        layer.begin(0, (era + 1) % ERAS.length, { enemy: e, era }, true)
        layer.enemy({ ...e }, 20, 1)
        layer.enemy(e, 20, 0.8)
        assert.equal(tileAt(layer, 1), id)
        assert.equal(tileAt(layer, 0), ((era + 1) % ERAS.length) * MODEL_COUNT + MODEL[model + suffix])
      }
      assert.equal(masks.size, 3, kind + ' in era ' + era)
    }
    layer.begin(0, era, null, true)
    for (const kind of ['blackhole', 'proton', 'snake', 'rocket']) {
      layer.enemy({ kind, phase: Math.PI, x: 0, y: 0, angle: 0 }, 20, 1)
    }
    assert.equal(layer.vertices, 12)
    assert.equal(tileAt(layer, 0), base + MODEL.serpent)
    assert.equal(tileAt(layer, 1), base + MODEL.rocket)
    seen.add(tileAt(layer, 0))
  }
  assert.equal(seen.size, 28 * ERAS.length)
})

test('folding panels keep UV seams, cockpit pivot, bank and carrier shadow aligned on every hull', () => {
  const layer = new AircraftLayer(), p = { x: 15.25, y: -12.5, angle: 0.72 }
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + ' vs ' + b)
  for (const era of ERAS) for (const frame of [null, 'lance', 'shear', 'relay']) {
    const offset = era === COAST ? 24 : 0
    const attr = (v, j) => layer.data[(offset + v) * FLEET_STRIDE + j]
    const span = () => (attr(22, 0) - attr(0, 0)) * Math.sin(p.angle) - (attr(22, 1) - attr(0, 1)) * Math.cos(p.angle)
    for (const bank of [-0.7, 0, 0.7]) {
      const widths = []
      for (const fold of [1, 0.4, -0.23]) {
        layer.begin(0, era, null, false)
        layer.player(p, frame, bank, fold)
        assert.equal(layer.vertices, offset + 24)
        assert.equal(tileAt(layer, offset / 6), era * MODEL_COUNT + MODEL[frame ?? 'starter'])
        for (let v = 0; v < 18; v += 6) for (let j = 0; j < 4; j++) {
          near(attr(v + 4, j), attr(v + 6, j))
          near(attr(v + 2, j), attr(v + 7, j))
        }
        near((attr(12, 0) + attr(13, 0)) / 2, p.x)
        near((attr(12, 1) + attr(13, 1)) / 2, p.y)
        if (offset) for (let v = 0; v < 24; v++) for (let j = 0; j < 4; j++) {
          near(layer.data[v * FLEET_STRIDE + j] - attr(v, j), layer.data[j] - attr(0, j))
        }
        widths.push(span())
      }
      assert.ok(widths[0] > 0 && widths[0] < widths[1] && widths[1] < widths[2])
      layer.begin(0, era, null, true)
      layer.player(p, frame, bank, 0)
      assert.equal(layer.vertices, bank ? 12 : 6)
    }
  }
})

test('every missile has a tapered nose, wider tail fins and a distinct hostile shell', () => {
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

test('a single visitor stands out in every sector, visitor and boss combination without perturbing future cards', () => {
  const layer = new AircraftLayer(), trios = new Set()
  const target = ERAS.length * (ERAS.length - 1) * (ERAS.length - 2)
  for (let seed = 0; seed < 4000 && trios.size < target; seed++) {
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
      const key = [home, other, boss].join(',')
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
  assert.equal(trios.size, target)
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

test('maximum simultaneous shots and hostiles fit with shadows, banking, folding wings and a tall screen', () => {
  const layer = new AircraftLayer(), first = layer.data
  for (const home of [COAST,PAPER]) {
    const b = { x: 10, y: -15, angle: 0.25 }
    layer.begin(0, home, null, false)
    layer.chart(720, 2800, 240, 1)
    assert.equal(tileAt(layer, 0), home === COAST ? PORT_MAP : PAPER_MAP)
    for (let i = 0; i < MAX_BULLETS; i++) {
      layer.missile(b)
      layer.sprite('jet', 1, 5, 1.5, i / 60)
    }
    for (let i = 0; i < MAX_LIVE_ENEMIES; i++) {
      layer.enemy({ ...b, kind: 'rocket' }, 25, 1)
      layer.sprite('jet', 40, -20, 2, i / 60)
    }
    for (let i = 0; i < MAX_BOSS_BULLETS; i++) layer.sprite('dart', i, 22, 1.5, 0, 1, i)
    for (let i = 0; i < MAX_WEAPON_PICKUPS; i++) layer.sprite('wingman', 42, 2, 3)
    for (let i = 0; i < 8; i++) layer.escort(i, 0, 1, MONO, 1, 44)
    layer.boss(new BossFight('avalanche', '#ff6ba6', 1), NEON, 1)
    const start = layer.vertices
    layer.player(b, 'shear', 0.8, 0.95)
    assert.equal(layer.vertices - start, 4 * 6 * (home === COAST ? 2 : 1))
    assert.equal(layer.data, first)
    assert.ok(layer.vertices * FLEET_STRIDE <= layer.data.length)
    assert.ok(layer.data.subarray(0, layer.vertices * FLEET_STRIDE).every(Number.isFinite))
  }
})

test('Wet Pixels clips retain the leading nozzle, foot contact and exact cel timing through rotation', () => {
  const layer = new AircraftLayer()
  for (const [name, ms, pivot] of [['jet', 70, [3, 0]], ['tender', 160, [9, 17]]]) {
    const clip = SPRITES[name]
    assert.deepEqual([clip.ms, clip.count, clip.pivot], [ms, 4, pivot])
    for (const angle of [0, Math.PI / 2, Math.PI, -1.836]) {
      for (let i = 0; i < 9; i++) {
        layer.begin(0, MONO, null, true)
        for (const elapsed of [i * ms + 0.1, (i + 1) * ms - 0.1]) {
          layer.sprite(name, 85, -15, 2, elapsed / 1000, 0.8, angle)
        }
        const id = clip.id + i % clip.count
        assert.equal(tileAt(layer, 0), id)
        assert.equal(tileAt(layer, 1), id)
        const h = RECTS[id * 4 + 3]
        const aft = ((h >> 1) - pivot[1]) * 2
        const centerX = (layer.data[0] + layer.data[FLEET_STRIDE * 2]) / 2
        const centerY = (layer.data[1] + layer.data[FLEET_STRIDE * 2 + 1]) / 2
        assert.ok(Math.abs(centerX + Math.cos(angle) * aft - 85) < 0.0001)
        assert.ok(Math.abs(centerY + Math.sin(angle) * aft + 15) < 0.0001)
      }
    }
  }
})

test('separate boss rounds share the collision centre at every angle, with distinct silhouettes', () => {
  const layer = new AircraftLayer(), pixels = fleetPixels(), masks = new Set()
  layer.begin(0, PAPER, null, false)
  for (const [index, name] of ['orb', 'hex', 'diamond', 'dart'].entries()) {
    layer.sprite(name, -12, 33, 1.2, 0, 1, index * 0.85)
    const id = SPRITES[name].id
    assert.equal(tileAt(layer, index), id)
    const start = index * 6 * FLEET_STRIDE
    assert.ok(Math.abs(layer.data[start] + layer.data[start + 2 * FLEET_STRIDE] + 24) < 0.0001)
    assert.ok(Math.abs(layer.data[start + 1] + layer.data[start + 2 * FLEET_STRIDE + 1] - 66) < 0.0001)
    const [x, y, w, h] = RECTS.slice(id * 4, id * 4 + 4)
    assert.deepEqual([w, h], [13, 13])
    const mask = Array.from({ length: 169 }, (_, i) => pixels[4 * ((y + (i / w | 0)) * FLEET_WIDTH + x + i % w) + 3])
    assert.equal(mask[84], 255)
    assert.ok(mask.includes(0))
    masks.add(mask.join())
  }
  assert.equal(masks.size, 4)
})

test('scrolling paper and harbour strips cover tall screens with a shared pixel edge at every wrap', () => {
  const layer = new AircraftLayer()
  for (const home of [COAST, PAPER]) {
    const id = home === COAST ? PORT_MAP : PAPER_MAP
    const length = 2 * Math.round(384 * RECTS[id * 4 + 3] / RECTS[id * 4 + 2])
    const wrap = length / (home === COAST ? 108 : 44)
    for (const t of [0, 1 / 60, 0.5, wrap - 0.02, wrap, wrap + 0.02, 72.718, 1859.42]) {
      layer.begin(0, home, null, false)
      layer.chart(720, 2800, t, 1)
      let last
      for (let i = 0; i < layer.vertices; i += 6) {
        if (tileAt(layer, i / 6) === SPRITES.lamp.id) continue
        assert.equal(tileAt(layer, i / 6), id)
        const top = layer.data[i * FLEET_STRIDE + 1], bottom = layer.data[(i + 1) * FLEET_STRIDE + 1]
        assert.equal(top - bottom, length)
        assert.equal(Math.abs(bottom % 2), 0)
        if (last === undefined) assert.ok(bottom <= -1424)
        else assert.equal(bottom, last)
        last = top
      }
      assert.ok(last >= 1424)
    }
  }
})
