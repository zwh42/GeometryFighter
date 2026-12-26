'use strict'

// Replay the same seeds and controls against different tuning revisions.
// These are repeatable input patterns, not a model of the player population.
const { GeometryWorld, GAME_MODES } = require('../assets/scripts/simulation.ts')
const { hazardTouches } = require('../assets/scripts/boss-run.ts')
const { BEATMAPS } = require('../assets/scripts/beatmaps.ts')
const maps = Object.values(BEATMAPS)
const runs = Number(process.argv[2] || 12)
const fps = Number(process.argv[3] || 60)
const limit = 240

// Pick a clear heading at a fixed interval using only current positions and velocities.
function evade(w) {
  const p = w.player
  const boss = w.expedition.boss
  const threats = (boss ? boss.bullets : w.enemies.concat(w.swarmShots ?? [])).filter(e =>
    !e.dead && !(e.spawnTimer > 0.4) && Math.hypot(e.x - p.x, e.y - p.y) < 390)
  let best = Infinity, heading
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8
    const move = { x: Math.cos(angle), y: Math.sin(angle) }
    let risk = 0
    for (const t of [0.2, 0.45]) {
      const x = p.x + move.x * 360 * t, y = p.y + move.y * 360 * t
      if (Math.abs(x) > w.width / 2 - 38 || Math.abs(y) > w.height / 2 - 38) risk += 4
      for (const e of threats) {
        const d = Math.hypot(e.x + e.vx * t - x, e.y + e.vy * t - y) - e.radius - p.radius
        risk += 600 / (8 + Math.max(0, d)) ** 2
      }
      if (boss) for (const h of boss.hazards) if (hazardTouches(h, { x, y }, p.radius + 16)) risk += 5
    }
    if (risk < best) { best = risk; heading = move }
  }
  return heading
}

function play(mode, pilot, seed) {
  const w = new GeometryWorld()
  w.resize(720, 844 * 720 / 390, 720 / 390)
  w.reset(seed, mode)
  const run = w.expedition
  // Isolate an upgraded ship parked in sector four, without any boss damage.
  const parked = pilot === 'parked'
  if (parked) {
    w.elapsed = 120
    w.wave = 4
    w.score = 2000000
    w.enemies.length = 0
    run.waveElapsed = 90
    run.bossElapsed = 23.4
    run.extend()
    run.cleared = 3
    if (w.build) for (const choice of [0, 1, 0]) w.build.install(choice)
  }
  const track = seed % 4 < 2 ? null : maps[Math.floor(seed / 2) % maps.length]
  const controls = { engaged: true, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } }
  let waveHits = 0, waveRepairs = 0, faults = 0, losses = 0
  for (let frame = 0; frame < (parked ? 27 : limit) * fps && w.player.alive; frame++) {
    if (run.choosing && !w.chooseUpgrade(seed % 2)) throw Error('Invalid upgrade')
    const t = frame / fps
    if (pilot === 'sweep') controls.move.x = Math.cos(t * 1.6)
    if (pilot === 'circle') controls.move = { x: Math.cos(t * 1.3), y: Math.sin(t * 1.3) }
    if (pilot === 'evade' || pilot === 'react') {
      const interval = pilot === 'react' ? 0.55 : 0.15
      if (frame % Math.round(fps * interval) === 0) controls.move = evade(w)
    }
    let beat = null
    if (track) {
      const secondsPerBeat = 60 / track.bpm
      const nextBeatIndex = Math.floor((t - track.offset) / secondsPerBeat) + 1
      beat = { secondsPerBeat, nextBeatIndex, nextBeatIn: track.offset + nextBeatIndex * secondsPerBeat - t }
    }
    const wave = !run.boss && !run.celebrationTimer
    w.update(1 / fps, controls, beat)
    for (const event of w.consumeEvents()) {
      if (event.kind === 'build_fault') faults++
      if (event.kind === 'build_lost') losses++
      if (wave && event.kind === 'hull_hit') waveHits++
      if (wave && event.kind === 'hull_repair') waveRepairs++
    }
  }
  return { time: w.elapsed - (parked ? 120 : 0), faults, losses, waveDeath: !w.player.alive && !run.boss, waveHits, waveRepairs, score: w.score }
}

for (const mode of GAME_MODES) {
  for (const pilot of ['parked', 'sweep', 'circle', 'react', 'evade']) {
    const results = Array.from({ length: runs }, (_, i) => play(mode, pilot, i + 1))
    const mean = key => +(results.reduce((sum, r) => sum + r[key], 0) / runs).toFixed(1)
    const sorted = results.map(r => r.time).sort((a, b) => a - b)
    console.log(mode, pilot, {
      medianSeconds: Math.round((sorted[Math.floor((runs - 1) / 2)] + sorted[Math.floor(runs / 2)]) / 2),
      under180: pilot === 'parked' ? null : results.filter(r => r.time < 180).length,
      waveDeaths: results.filter(r => r.waveDeath).length,
      faults: mean('faults'), losses: mean('losses'), waveHits: mean('waveHits'), waveRepairs: mean('waveRepairs'), avgScore: mean('score')
    })
  }
}
