'use strict'

// Compare two source trees with identical frozen encounters. This times CPU-side
// rendering, not the GPU, presentation, device heat or the game's frame rate.
// node scripts/benchmark-visual-eras.js [path/to/assets/scripts] [--direct] [--fallback]
const { performance } = require('node:perf_hooks')
const { resolve } = require('node:path')

const scenes = [
  // Name, elapsed time, bosses down, visual seed. Keep old combat fixtures comparable.
  ['mono', 1, 0, 321], ['pixel', 16, 0, 214], ['facet', 50, 1, 529], ['neon', 90, 2, 838],
  ['stardust', 130, 3, 425], ['coast', 160, 4, 43], ['paper', 190, 5, 797], ['acid', 220, 6, 73],
  ['carnival', 250, 7, 399], ['belfry', 280, 8, 590], ['highland', 310, 9, 164], ['basalt', 340, 10, 152],
  ['harvest', 370, 11, 24], ['wash', 400, 12, 624], ['grove', 430, 13, 505], ['dunes', 460, 14, 43],
  ['silhouette', 490, 15, 350], ['press', 520, 16, 176]
]

function stageScene(app, BossFight, index, dense) {
  const [, elapsed, cleared, visualSeed] = scenes[index]
  app.runHandsFreeDemo(false)
  app.demoMode = null
  if (app.eras) {
    // Match both the sector and the incoming boss across historical shuffles.
    const legacy = { 5: [12, 2, 9, 3, 12], 7: [213, 14, 36, 25, 35, 100, 20],
      8: [727, 134, 43, 51, 107, 12, 100, 2] }
    const seed = legacy[app.eras.cards.length]?.[index] ?? visualSeed
    app.eras = new app.eras.constructor(seed)
    if (app.eras.at(cleared) !== index) throw Error('Mismatch in visual benchmark fixture')
  }
  const { world } = app
  const run = world.expedition
  app.time = world.elapsed = elapsed
  world.wave = cleared + 1
  run.cleared = cleared
  // Preserve the original fixture's extra block, then cover later sectors too.
  do { run.extend() } while (run.stages.length <= cleared)
  if (index) world.build.install(1)
  world.player.y = -220
  world.enemies.length = 0
  run.boss = new BossFight('rift', '#ff6ba6', 1)
  run.boss.layout(world.width, world.height, app.unitsPerCssPixel)
  run.boss.update(0.016, world.player, world.width, world.height)
  const kinds = ['grunt', 'spinner', 'snake', 'mutator', 'rocket', 'repulsar']
  for (let i = 0; i < (dense ? 72 : 12); i++) {
    const enemy = world.spawnEnemy(kinds[i % 6], (i % 8 - 3.5) * 82, (Math.floor(i / 8) - 4) * 130)
    enemy.spawnTimer = 0
  }
  for (let i = 0; i < (dense ? 120 : 24); i++) world.bullets.push({ kind: 'bullet',
    x: (i % 12 - 5.5) * 55, y: (Math.floor(i / 12) - 4.5) * 120, vx: 0, vy: 600, angle: 1.57, life: 5 })
  if (dense) app.effects.spawnFirework({ x: 0, y: 0, color: '#00ffff', count: 800,
    minSpeed: 120, maxSpeed: 640, duration: 2 })
  app.frameDt = 1 / 60
  app.updateInterface(0)
}

function benchmark(source, instanced, fallback) {
  const { GameApp } = require(resolve(source, 'game-app.ts'))
  const { BossFight } = require(resolve(source, 'boss-run.ts'))
  const original = Math.random
  const results = []
  try {
    for (const dense of [false, true]) {
      for (let index = 0; index < scenes.length; index++) {
        let seed = 1234
        Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
        const app = new GameApp({
          kind: 'web', glCanvas: { width: 0, height: 0 },
          metrics: () => ({ width: 390, height: 844, safeTop: 47, safeBottom: 34, safeLeft: 0, safeRight: 0, menuBottom: 88 }),
          createRaster: (width, height) => ({ width, height }),
          rasterizeLabel: label => { label.dirty = false },
          storageGet: () => '', storageSet() {}, now: () => performance.now()
        }, { drawFrame() {}, prepareScenery: current => !fallback && Boolean(current) })
        // The linear release had no deck. Never label a repeated final
        // starfield in a previous build as the harbor or paper stage.
        if (index >= (app.eras?.cards.length ?? 5)) break
        app.renderer.setInstanced(instanced)
        stageScene(app, BossFight, index, dense)
        for (let i = 0; i < 600; i++) app.render()
        const times = []
        for (let i = 0; i < 1800; i++) {
          const start = performance.now()
          app.render()
          times.push(performance.now() - start)
        }
        times.sort((a, b) => a - b)
        const { vertexCount, batches, instanceCount } = app.renderer
        const aircraft = app.frameOptions.aircraft?.vertices || 0
        results.push({ name: scenes[index][0], dense, instanced,
          vertices: vertexCount + aircraft, instances: instanceCount,
          instancesAndQuads: instanced ? instanceCount + aircraft / 6 : undefined,
          aircraftQuads: aircraft / 6, batches: batches.length + Number(!!aircraft),
          p50Ms: times[900], p95Ms: times[1710] })
      }
    }
  } finally {
    Math.random = original
  }
  return results
}

if (require.main === module) {
  const src = process.argv.slice(2).find(arg => !arg.startsWith('--')) || resolve(__dirname, '../assets/scripts')
  console.log(JSON.stringify(benchmark(src, !process.argv.includes('--direct'), process.argv.includes('--fallback'))))
}

module.exports = { stageScene, scenes }
