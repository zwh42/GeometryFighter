'use strict'

// Compare the time between fitting Echo and seeing its first evolution card.
// Run both offered frames for every seed. No damage immunity or injected loot.
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const { BEATMAPS } = require('../assets/scripts/beatmaps.ts')
const maps = Object.values(BEATMAPS)
const fps = Number(process.argv[2] || 60)
const data = {}
for (let i = 1; i <= 24; i++) {
  const seed = Math.imul(i, 2654435761) >>> 0
  const track = seed % 4 < 2 ? null : maps[Math.floor(seed / 2) % maps.length]
  for (const side of [0, 1]) {
    const w = new GeometryWorld()
    w.resize(720, 844 * 720 / 390, 720 / 390)
    w.reset(seed, 'expedition')
    const b = w.build
    const record = data[b.starters[side]] ??= { installed: 0, reachedEvolution: 0, silent: 0, detached: 0 }
    const controls = { engaged: true, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } }
    for (let frame = 0; frame < fps * 180 && w.player.alive; frame++) {
      if (w.expedition.choosing) {
        if (w.expedition.drafting) { w.chooseUpgrade(0); continue }
        if (b.refits === 2) {
          if (b.mod === 'echo') {
            record.reachedEvolution++
            if (b.echoVolleys === 0) record.silent++
          }
          break
        }
        const choice = b.frame ? (b.offeredMod(2) === 'echo' ? 2 : 3) : side
        if (!w.chooseUpgrade(choice)) throw Error('Invalid refit')
        if (b.mod === 'echo') record.installed++
      }
      const t = frame / fps
      controls.move.x = Math.cos(t * 1.3)
      controls.move.y = Math.sin(t * 1.3)
      let beat = null
      if (track) {
        const secondsPerBeat = 60 / track.bpm
        const nextBeatIndex = Math.floor((t - track.offset) / secondsPerBeat) + 1
        beat = { secondsPerBeat, nextBeatIndex, nextBeatIn: track.offset + nextBeatIndex * secondsPerBeat - t }
      }
      w.update(1 / fps, controls, beat)
      w.consumeEvents()
      if (b.refits === 2 && !b.mod) { record.detached++; break }
    }
  }
}
console.table(data)
