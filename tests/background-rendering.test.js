'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { BACKGROUND_THEMES } = require('../assets/scripts/design-tokens.ts')
const { selectBackgroundTheme, ReactiveGridLattice, gridBounds } = require('../assets/scripts/presentation.ts')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GameApp } = require('../assets/scripts/game-app.ts')
const { EraDeck } = require('../assets/scripts/visual-era.ts')

test('each arena palette reaches the rendered frame and survives restart and resize', () => {
  const random = Math.random
  try {
    for (let index = 0; index < BACKGROUND_THEMES.length; index++) {
      const theme = BACKGROUND_THEMES[index]
      let samples = 0
      Math.random = () => { samples++; return (index + 0.5) / BACKGROUND_THEMES.length }
      const metrics = { width: 390, height: 844, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0, menuBottom: 0 }
      const frames = []
      const app = new GameApp({
        glCanvas: { width: 0, height: 0 },
        createRaster: (width, height) => ({ width, height }),
        rasterizeLabel: label => { label.dirty = false },
        storageGet: () => '',
        metrics: () => metrics
      }, { drawFrame: (renderer, labels, options) => frames.push(options.background) })
      assert.equal(samples, 1)
      app.render()
      const color = Number.parseInt(theme.grid.slice(1), 16)
      const firstGridVertex = Array.from(new Uint8Array(app.renderer.data.buffer, 8, 3))
      assert.deepEqual(firstGridVertex, [color >> 16 & 255, color >> 8 & 255, color & 255])
      app.world.reset()
      metrics.height = 700
      app.resizeWorld()
      app.render()
      assert.deepEqual(frames, [theme.background, theme.background])
      assert.equal(app.backgroundTheme, theme)
    }
  } finally {
    Math.random = random
  }
  assert.equal(selectBackgroundTheme(() => 0), BACKGROUND_THEMES[0])
  assert.equal(selectBackgroundTheme(() => 1 - Number.EPSILON), BACKGROUND_THEMES.at(-1))
})

test('arena themes stay distinct and dim enough for combat colors', () => {
  assert.equal(new Set(BACKGROUND_THEMES.map(theme => theme.grid)).size, 6)
  for (const theme of BACKGROUND_THEMES) {
    assert.ok(Math.max(...theme.background) < 0.045)
    const color = Number.parseInt(theme.grid.slice(1), 16)
    const lightness = 0.2126 * (color >> 16 & 255) + 0.7152 * (color >> 8 & 255) + 0.0722 * (color & 255)
    assert.ok(lightness < 80, `${theme.name} grid overwhelms combat colors`)
  }
})

test('arc rotation retains endpoints and winding with a constant trigonometry budget', () => {
  const renderer = new VectorRenderer()
  const originalSin = Math.sin
  const originalCos = Math.cos
  for (const [radius, start, end] of [[80, -0.4, 5.6], [30, 5.6, -0.4], [14, 0, Math.PI * 2], [100, 0.5, 0.501]]) {
    const segments = []
    renderer.segment = (...points) => segments.push(points)
    let calls = 0
    Math.sin = angle => { calls++; return originalSin(angle) }
    Math.cos = angle => { calls++; return originalCos(angle) }
    try {
      renderer.arc(15, -20, radius, start, end)
    } finally {
      Math.sin = originalSin
      Math.cos = originalCos
    }
    assert.equal(calls, 4)
    for (let index = 0; index < segments.length; index++) {
      const from = start + (end - start) * index / segments.length
      const to = start + (end - start) * (index + 1) / segments.length
      const expected = [15 + originalCos(from) * radius, -20 + originalSin(from) * radius, 15 + originalCos(to) * radius, -20 + originalSin(to) * radius]
      segments[index].forEach((value, coordinate) => assert.ok(Math.abs(value - expected[coordinate]) < 1e-10))
    }
  }
})

test('grid wakes retain radial force and exclude cells outside the wake', () => {
  const bounds = gridBounds(720, 1280, 76)
  const lattice = new ReactiveGridLattice(90, 7.5, 0)
  const rest = (x, y, output) => { output.x = 0; output.y = 0 }
  lattice.advance(bounds, 76, 1 / 60, rest)
  const before = lattice.points.map(point => ({ ...point }))
  lattice.kick(bounds, 76, 12, 19, 80, 40)
  lattice.advance(bounds, 76, 1 / 60, rest)
  for (let index = 0; index < before.length; index++) {
    const point = before[index]
    const dx = point.x - 12
    const dy = point.y - 19
    const distance = Math.max(1, Math.hypot(dx, dy))
    const force = distance <= 80 ? (1 - distance / 80) * 40 * (1 - 7.5 / 60) / 60 : 0
    assert.ok(Math.abs(lattice.points[index].x - (point.x + dx / distance * force)) < 1e-4)
    assert.ok(Math.abs(lattice.points[index].y - (point.y + dy / distance * force)) < 1e-4)
  }
})

test('local well accumulation matches all-pairs reference through overlap, edges and resize', () => {
  const { GridWellField, gridPointIndex } = require('../assets/scripts/presentation.ts')
  const field = new GridWellField()
  const wells = [-140, 60, 280, 1.2, 0, 0, 360, 8, 0, 0, 360, 8, 900, -100, 120, 2, 76, 76, 76, 1]
  let seed = 123
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 120; i++) wells.push((random() - 0.5) * 1600, (random() - 0.5) * 2000, 80 + random() * 400, random() * 8)
  for (const [width, height, spacing] of [[720, 1560, 76], [1280, 720, 76], [720, 1280, 40]]) {
    const layout = gridBounds(width, height, spacing)
    for (const input of [wells, [], wells.slice(0, 4)]) {
      field.build(layout, spacing, input)
      const storage = field.density
      field.build(layout, spacing, input)
      assert.equal(field.density, storage, 'same layout must reuse storage')
      for (let c = layout.minimumColumn; c <= layout.maximumColumn; c++) {
        for (let r = layout.minimumRow; r <= layout.maximumRow; r++) {
          let density = 0, pullX = 0, pullY = 0
          for (let i = 0; i < input.length; i += 4) {
            const dx = input[i] - c * spacing, dy = input[i + 1] - r * spacing
            const squared = dx * dx + dy * dy, reach = input[i + 2]
            if (squared >= reach * reach) continue
            const falloff = 1 - squared / (reach * reach)
            const weight = falloff * falloff * falloff * input[i + 3]
            density += weight; pullX += dx * weight; pullY += dy * weight
          }
          const index = gridPointIndex(layout, c, r)
          assert.deepEqual([field.density[index], field.pullX[index], field.pullY[index]], [density, pullX, pullY])
        }
      }
    }
  }
})

test('neonPolygon preserves transformed regular geometry with two trigonometric calls', () => {
  const actual = new VectorRenderer(), expected = new VectorRenderer()
  const square = [1, 0, 0, 1, -1, 0, 0, -1]
  for (const rotation of [-3.1, 0, 0.8, 7.2]) {
    actual.begin(); expected.begin()
    const sin = Math.sin, cos = Math.cos
    let calls = 0
    Math.sin = x => { calls++; return sin(x) }
    Math.cos = x => { calls++; return cos(x) }
    try {
      actual.setColor('#00ffff', 130)
      actual.neonPolygon(square, 123, -64, 19, rotation)
    } finally { Math.sin = sin; Math.cos = cos }
    assert.equal(calls, 2)
    assert.equal(actual.vertexCount, 24)
  }
})

test('the shaft tracks flight behind a fixed combat camera, freezes on pause and yields to wireframe at low quality', () => {
  const metrics = { width: 390, height: 844, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0, menuBottom: 0 }
  let frame
  const app = new GameApp({
    glCanvas: { width: 0, height: 0 },
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: label => { label.dirty = false },
    storageGet: () => '',
    metrics: () => metrics
  }, { drawFrame: (renderer, labels, options) => { frame = options } })
  app.world.reset(7)
  app.eras = new EraDeck(3332) // mono → coast → neon in this fixture
  app.render()
  assert.equal(frame.depth, undefined, 'the opening dot field skips the depth shader')
  app.world.expedition.cleared = 2
  app.world.player.x = 300
  app.updateVisualState(1 / 60)
  app.render()
  const depth = frame.depth
  assert.ok(depth.eyeX < 0 && depth.eyeX > -15)
  for (let i = 0; i < 60; i++) app.updateVisualState(1 / 60)
  assert.ok(depth.eyeX < -100)
  assert.equal(app.world.player.x, 300)
  assert.equal(Math.abs(frame.camera.offsetX), 0)
  assert.equal(frame.camera.halfWidth, app.world.width / 2)

  app.world.state = 'paused'
  const paused = { ...depth }
  app.world.player.x = -300
  app.updateVisualState(1 / 30)
  assert.deepEqual({ ...depth }, paused)
  metrics.height = 667
  app.resizeWorld()
  assert.equal(depth.halfHeight, app.world.height / 2)

  app.world.state = 'playing'
  app.qualityTier = 0
  app.updateVisualState(1 / 60)
  app.render()
  assert.equal(frame.depth, undefined)
  assert.ok(depth.eyeX > paused.eyeX)
  app.qualityTier = 1
  app.render()
  assert.equal(frame.depth, depth)
})
