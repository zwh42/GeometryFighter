'use strict'

// Deterministic CPU benchmark; no GL, audio device or storage is involved.
// Compare revisions with: node scripts/benchmark-performance.js /path/to/assets/scripts
// GPU/driver timing must be measured separately in WeChat DevTools or on-device.
const { resolve } = require('node:path')
const { performance } = require('node:perf_hooks')
const source = resolve(process.argv[2] || resolve(__dirname, '../assets/scripts'))
const { GameApp } = require(resolve(source, 'game-app.ts'))
let seed = 1234
const originalRandom = Math.random
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)

function makeApp() {
  return new GameApp({
    kind: 'web', glCanvas: { width: 0, height: 0 },
    metrics: () => ({ width: 390, height: 844, safeTop: 47, safeBottom: 34, safeLeft: 0, safeRight: 0, menuBottom: 88 }),
    createRaster: (width, height) => ({ width, height }),
    rasterizeLabel: label => { label.dirty = false },
    storageGet: () => '', storageSet() {}, now: () => performance.now()
  }, { drawFrame() {} })
}

function sample(app, name, frames) {
  const samples = []
  let vertices = 0
  for (let frame = 0; frame < frames; frame++) {
    const start = performance.now()
    app.update(1 / 60)
    samples.push(performance.now() - start)
    vertices += app.renderer.vertexCount
  }
  samples.sort((a, b) => a - b)
  return { name, frames, meanMs: samples.reduce((a, b) => a + b) / frames,
    p95Ms: samples[Math.floor(frames * 0.95)], meanVertices: vertices / frames,
    finalEnemies: app.world.enemies.length, score: app.world.score, seed: app.world.seed }
}

try {
  const app = makeApp()
  app.runHandsFreeDemo(false)
  app.world.player.invulnerable = 1e9
  app.evaluateQuality = () => {} // Same full quality throughout both revisions.
  sample(app, 'warmup', 1200)
  const combat = sample(app, '60s deterministic combat', 3600)
  const dense = makeApp()
  dense.runHandsFreeDemo(false)
  dense.demoMode = null
  dense.world.enemies.length = 0
  const kinds = ['grunt', 'spinner', 'snake', 'mutator', 'rocket', 'repulsar']
  for (let i = 0; i < 72; i++) {
    const enemy = dense.world.spawnEnemy(kinds[i % 6], (i % 8 - 3.5) * 82, (Math.floor(i / 8) - 4) * 130)
    enemy.spawnTimer = 0
  }
  for (let i = 0; i < 120; i++) dense.world.bullets.push({ kind: 'bullet', x: (i % 12 - 5.5) * 55,
    y: (Math.floor(i / 12) - 4.5) * 120, vx: 0, vy: 600, angle: 1.57, life: 5 })
  dense.effects.spawnFirework({ x: 0, y: 0, color: '#00ffff', count: 800, minSpeed: 120, maxSpeed: 640, duration: 2 })
  // Freeze simulation/effect lifetimes to maintain the exact dense draw load.
  dense.world.update = dense.updateVisualState = dense.evaluateQuality = () => {}
  sample(dense, 'dense warmup', 600)
  const rendering = sample(dense, '72 enemies + 120 bullets + 800 firework sparks', 3600)
  process.stdout.write(`${JSON.stringify({ source, combat, rendering })}\n`)
} finally {
  Math.random = originalRandom
}
