/* Paste this file into the WeChat DevTools gameContext console. Test only:
 * replaces simulation with a fixed dense scene, locks tier 2 for A/B, then
 * restores methods and leaves the game paused. Recompile to return to normal.
 * 420 real scheduled frames: discard 60 warmup; GPU queries are asynchronous.
 * Does not represent natural gameplay or actual phone performance.
 */
(() => {
  const app = globalThis.__geometryFighter
  if (!app) throw new Error('Select gameContext first')
  const gl = app.sink.gl
  const extension = gl.getExtension('EXT_disjoint_timer_query')
  let seed = 12345
  const random = Math.random
  Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  app.world.seed = 0x7219af13
  app.time = 0
  app.gridLattice = new app.gridLattice.constructor(90, 16)
  app.particlePool.push(...app.particles)
  app.particles.length = 0
  app.ripples.length = 0
  app.runHandsFreeDemo(false)
  app.demoMode = null
  app.world.enemies.length = 0
  const kinds = ['grunt', 'spinner', 'snake', 'orbiter', 'lancer', 'repulsar']
  for (let i = 0; i < 72; i++) {
    const enemy = app.world.spawnEnemy(kinds[i % 6], (i % 8 - 3.5) * 82, (Math.floor(i / 8) - 4) * 130)
    enemy.spawnTimer = 0
  }
  app.world.bullets.length = 0
  for (let i = 0; i < 120; i++) app.world.bullets.push({ kind: 'bullet', x: (i % 12 - 5.5) * 55,
    y: (Math.floor(i / 12) - 4.5) * 120, vx: 0, vy: 600, angle: 1.57, life: 5 })
  app.spawnBurst({ x: 0, y: 0, color: '#00ffff', count: 400, speed: 300, duration: 2 })
  app.qualityTier = 2
  const original = app.update, worldUpdate = app.world.update
  const visual = app.updateVisualState, quality = app.evaluateQuality
  app.world.update = app.updateVisualState = app.evaluateQuality = () => {}
  const cpu = [], gpu = [], interval = [], pending = []
  let frame = 0, last = performance.now(), bytes = 0, vertices = 0, draws = 0, uploads = 0
  const draw = gl.drawArrays.bind(gl), upload = gl.bufferSubData.bind(gl)
  gl.drawArrays = (...args) => { draws++; return draw(...args) }
  gl.bufferSubData = (...args) => { uploads++; bytes += args[2].byteLength; return upload(...args) }
  app.update = function () {
    const now = performance.now()
    const query = extension ? extension.createQueryEXT() : null
    if (query) extension.beginQueryEXT(extension.TIME_ELAPSED_EXT, query)
    const start = performance.now()
    original.call(app, 1 / 60)
    const work = performance.now() - start
    if (query) {
      extension.endQueryEXT(extension.TIME_ELAPSED_EXT)
      pending.push({ query, keep: frame >= 60 })
    }
    if (frame >= 60) {
      cpu.push(work); interval.push(now - last); vertices += app.renderer.vertexCount
    }
    last = now
    while (pending.length && extension.getQueryObjectEXT(pending[0].query, extension.QUERY_RESULT_AVAILABLE_EXT)) {
      const item = pending.shift()
      const valid = !gl.getParameter(extension.GPU_DISJOINT_EXT)
      const value = extension.getQueryObjectEXT(item.query, extension.QUERY_RESULT_EXT) / 1e6
      extension.deleteQueryEXT(item.query)
      if (item.keep && valid) gpu.push(value)
    }
    if (++frame !== 420) return
    app.update = original; app.world.update = worldUpdate
    app.updateVisualState = visual; app.evaluateQuality = quality
    app.world.state = 'paused'
    Math.random = random; gl.drawArrays = draw; gl.bufferSubData = upload
    for (const item of pending) extension.deleteQueryEXT(item.query)
    const summarize = values => {
      values.sort((a, b) => a - b)
      return { n: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
        p95: values[Math.floor(values.length * 0.95)] }
    }
    globalThis.__perfResult = { cpu: summarize(cpu), gpu: summarize(gpu), interval: summarize(interval),
      vertices: vertices / 360, draws: draws / 420, uploads: uploads / 420, bytes: bytes / 420, tier: app.qualityTier }
    console.log('PERF_RESULT', JSON.stringify(globalThis.__perfResult))
  }
  return 'started 420 frames, first 60 warmup'
})()
