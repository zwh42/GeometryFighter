'use strict'

// Paired deterministic input traces, without invulnerability, added loot or score persistence.
// Follow targets after 400 ms, or keep circling. Stop at the first draft or after 165 s.
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const { FRAME_FITS } = require('../assets/scripts/boss-run.ts')
const assert = require('node:assert/strict')

for (const style of ['orbit', 'route']) {
  const counts = { gates: [0, 0], comet: [0, 0], charge: [0, 0], swap: [0, 0] }
  let drafts = 0
  for (let i = 1; i <= 48; i++) {
    const w = new GeometryWorld()
    w.resize(720, 1558, 720 / 390)
    w.reset(Math.imul(i, 2654435761) >>> 0, 'expedition')
    const r = w.expedition
    const move = { x: 0, y: 0 }
    const controls = { engaged: true, move, aim: { x: 0, y: 0 } }
    let active
    for (let f = 0; f < 165 * 60 && w.player.alive; f++) {
      if (r.choosing) {
        if (r.drafting && r.cleared < 3) { assert.ok(w.chooseUpgrade(0)); continue }
        if (r.drafting) {
          drafts++
          assert.ok(r.stages[2].choices.some(c => FRAME_FITS[w.build.frame].includes(c)))
          break
        }
        assert.ok(w.chooseUpgrade(w.build.frame ? 2 : i % 2))
      }
      const target = w.flightTarget
      move.x = Math.cos(w.elapsed * 1.3)
      move.y = Math.sin(w.elapsed * 1.3)
      if (target && style === 'route' && target.age > 0.4) {
        const x = target.x - w.player.x, y = target.y - w.player.y
        const distance = Math.max(120, Math.hypot(x, y))
        move.x = x / distance
        move.y = y / distance
      }
      w.update(1 / 60, controls)
      for (const event of w.consumeEvents()) {
        if (event.kind === 'flight_target') {
          active = w.flightTarget.kind
          counts[active][0]++
        }
        if (event.kind === 'flight_reward') counts[active][1]++
      }
    }
  }
  console.log(style, { runs: 48, offeredAndCompleted: counts, drafts })
}
