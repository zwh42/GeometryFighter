'use strict'

// node scripts/aircraft/bake.js [--check]
// No build dependencies, no downloaded art, no platform-specific image decoder.
const fs = require('node:fs')
const path = require('node:path')
const { encode } = require('./encode.js')
const { illustrated } = require('./illustrated.js')
const { Plate } = require('./paint.js')
const { mono, pixel } = require('./arcade.js')
const { facets, neon, stardust } = require('./space.js')
const harbor = require('./harbor.js')
const paper = require('./paper.js')
const acid = require('./acid.js')
const { orbital } = require('./station.js')
const chart = require('./chart.js')
const ordnance = require('./ordnance.js')

const width = 1024, height = 1024
const airframes = ['scout','flanker','dive','interceptor','weaver','spinner','wanderer','shield','mine']
const originals = ['starter','lance','shear','relay',...airframes,
  'fortress','scythe','wing','battery','tracer','missile','rocket','orbital']
const variants = [
  ...airframes.map(role => ({ role, name: role + 'B', series: 1 })),
  ...airframes.map(role => ({ role, name: role + 'C', series: 2 })),
  { role: 'serpent', name: 'serpent', series: 1 }
]
const roles = [...originals, ...variants.map(v => v.name)]
const painters = [mono, pixel, facets, neon, stardust]
// Design space is 720 units across. Most fighter texels occupy 2–3 units.
// Preserve the two deliberately coarser 8-bit fleets and their hand-cut masks.
const sizes = [
  // pilot, hostile, flagship, turret, squadron
  [20,20,40,20,20], [32,24,64,24,24], [36,22,64,22,22], [36,22,64,22,22],
  [38,24,64,24,22], [40,24,72,24,24], [40,24,72,24,24], [38,24,64,24,22],
  ...illustrated.map(() => [36,22,62,24,22])
]
const port = roles.length * sizes.length
const decorations = ordnance.decorations(port + 2)

// Remove only matched pairs of empty rows/columns. Keeping the original
// center allows banking, shadows and engine hardpoints to share one pivot.
function trim(p) {
  let mx = p.w, my = p.h
  for (let i = 0; i < p.pixels.length; i++) {
    if (!p.pixels[i]) continue
    const x = i % p.w, y = Math.floor(i / p.w)
    mx = Math.min(mx, x, p.w - 1 - x)
    my = Math.min(my, y, p.h - 1 - y)
  }
  if (mx === p.w) throw Error('Empty aircraft')
  if (!mx && !my) return p
  const cut = new Plate(p.w - 2 * mx, p.h - 2 * my, 0)
  cut.fullWidth = p.w
  cut.fullHeight = p.h
  for (let y = 0; y < cut.h; y++) {
    const start = (y + my) * p.w + mx
    cut.pixels.set(p.pixels.subarray(start, start + cut.w), y * cut.w)
  }
  return cut
}

function draw() {
  const tiles = []
  for (let era = 0; era < sizes.length; era++) {
    const [fighter, enemy, flagship, mount, extra] = sizes[era]
    const isAcid = era === 7, scene = illustrated[era - 8]
    for (const [id, role] of originals.entries()) {
      const pilot = id < 4, boss = id >= 13 && id < 16
      const side = pilot ? fighter : boss ? flagship : id === 16 ? mount : enemy
      if (role === 'orbital') {
        const orb = new Plate(Math.min(120, flagship))
        if (scene) scene.paint(orb, role)
        else if (isAcid) acid.orbital(orb)
        else orbital(orb, era)
        tiles.push(trim(orb))
        continue
      }
      if (ordnance.ammo.includes(role)) {
        tiles.push(ordnance.cell(role, era))
        continue
      }
      const p = new Plate(side, boss ? Math.ceil(side * 0.875) : side)
      if (scene) {
        scene.paint(p, role)
      } else if (isAcid) {
        acid.aircraft(p, role, pilot, boss)
      } else if (painters[era]) {
        painters[era](p, role, pilot, boss)
      } else {
        const shop = era === 5 ? harbor : paper
        if (boss) shop.fortress(p, role)
        else if (['spinner','wanderer','mine','battery'].includes(role)) shop.rotor(p, role)
        else shop.fighter(p, role, pilot)
      }
      tiles.push(trim(p))
    }
    for (const { role, series } of variants) {
      const p = new Plate(extra)
      if (scene) scene.paint(p, role, series)
      else if (painters[era]) painters[era](p, role, false, false, series)
      else [harbor, paper, acid][era - painters.length].squadron(p, role, series)
      tiles.push(trim(p))
    }
  }
  for (const drawMap of [chart.harbor, chart.paper]) {
    const p = new Plate(224, 512, 0)
    drawMap(p)
    if (p.pixels.includes(0)) throw Error('Scenery must cover the full tile')
    tiles.push(p)
  }
  return tiles.concat(decorations.tiles)
}

// Keep a transparent gutter around every plate. Use integer texels even for
// the narrowest rounds, and keep the maps out of the UI texture cache.
function pack(tiles) {
  const placed = [], pixels = new Uint32Array(width * height)
  // Revisit gaps under overhangs. At a given height, skip past every
  // intersecting plate in left-to-right order, including both gutters.
  // Keep nearly equal heights together, widest first. Placing the narrow
  // clips last in each six-row band lets them fill gaps left by the horizons.
  const sorted = tiles.slice().sort((a, b) => Math.floor(b.h / 6) - Math.floor(a.h / 6) || b.w - a.w || b.h - a.h)
  for (const tile of sorted) {
    const { w, h } = tile
    // Adjacent cells may share one *empty* gutter. Only the two scrolling
    // maps need their own wrapped rows inside that gutter.
    const wrap = h === 512 ? 1 : 0
    const span = w + 1, rows = h + 1 + 2 * wrap
    let top = 0, left = 0
    while (top + rows < height) {
      let next = height
      left = 0
      for (const other of placed) {
        if (other.left >= left + span) break
        if (other.bottom <= top || other.top >= top + rows) continue
        left = Math.max(left, other.right)
        next = Math.min(next, other.bottom)
      }
      if (left + span < width) break
      top = next
    }
    if (top + rows >= height) throw Error('Fleet atlas overflow at ' + w + 'x' + h)
    tile.x = left + 1
    tile.y = top + 1 + wrap
    placed.push({ top, left, bottom: top + rows, right: left + span })
    placed.sort((a, b) => a.left - b.left)
    if (wrap) {
      pixels.set(tile.pixels.subarray((h - 1) * w), (tile.y - 1) * width + tile.x)
      pixels.set(tile.pixels.subarray(0, w), (tile.y + h) * width + tile.x)
    }
    for (let row = 0; row < h; row++) {
      pixels.set(tile.pixels.subarray(row * w, (row + 1) * w), (tile.y + row) * width + tile.x)
    }
  }
  return pixels
}

function bake() {
  const tiles = draw()
  const { palette, data, tree, hi, lo } = encode(pack(tiles))
  const rects = tiles.map(p => [p.x, p.y, p.w, p.h].join(', ')).join(',\n  ')
  const scales = tiles.map(p => p.fullWidth ? p.w + '/' + p.fullWidth + ', ' + p.h + '/' + p.fullHeight : '1, 1')
  return [
    '// Generated by node scripts/aircraft/bake.js. Edit the source models, not this file.',
    'export const FLEET_WIDTH = ' + width + ', FLEET_HEIGHT = ' + height,
    'export const MODEL_COUNT = ' + roles.length,
    'export const MODEL = { ' + roles.map((r,i) => r + ': ' + i).join(', ') + ' } as const',
    'export const PORT_MAP = ' + port + ', PAPER_MAP = ' + (port + 1),
    'export const SPRITES = ' + JSON.stringify(decorations.clips) + ' as const',
    'export const RECTS = new Uint16Array([\n  ' + rects + '\n])',
    'export const TILE_SCALE = new Float32Array([\n  ' + scales.join(',\n  ') + '\n])',
    'export const PALETTE = [' + palette.map(v => '0x' + v.toString(16).padStart(6, '0')).join(', ') + ']',
    'export const DISTANCE_HIGH = ' + hi + ', DISTANCE_LOW = ' + lo,
    'export const CODE_TREE = new Int16Array([' + tree.join(',') + '])',
    'export const FLEET_BITS =\n  ' + data.match(/.{1,4096}/g).map(s => "'" + s + "'").join(' +\n  '),
    ''
  ].join('\n')
}

module.exports = { bake, draw, pack, roles, width, height }

if (require.main === module) {
  const target = path.resolve(__dirname, '../../assets/scripts/aircraft-data.ts')
  const text = bake()
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== text) throw Error('Rebake the aircraft with node scripts/aircraft/bake.js')
  } else fs.writeFileSync(target, text)
  console.log(roles.length * sizes.length + ' models, 2 maps, ' + decorations.tiles.length + ' extra cells, ' + Buffer.byteLength(text) + ' source bytes.')
}
