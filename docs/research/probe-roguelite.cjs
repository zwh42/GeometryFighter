'use strict'

// Offline 3.4.1 paired replay. No changing the shipped game's balance or save data.
// node docs/research/probe-roguelite.cjs [seeds] [Hz] [seconds] > out.json
const { GeometryWorld } = require('../../assets/scripts/simulation.ts')
const { FIELD_REPAIR_COST, FIELD_REPAIR_SECONDS } = require('../../assets/scripts/airframe.ts')
const { CORE_FROM_BOSS, DILATION_RADIUS } = require('../../assets/scripts/flight-core.ts')
const { BEATMAPS } = require('../../assets/scripts/beatmaps.ts')
const assert = require('node:assert/strict')
const clockStudy = process.argv.includes('--clock')
const maps = Object.values(BEATMAPS)
const [seeds = 24, hz = 60, limit = 180] = process.argv.slice(2).filter(arg => arg !== '--clock').map(Number)
assert.ok(Number.isInteger(seeds) && seeds > 0 && hz >= 30 && limit > 0)
assert.equal(FIELD_REPAIR_COST, 12)
assert.equal(FIELD_REPAIR_SECONDS, 5)
function run(seed, pilot, side, wing, cost, preview = false) {
  const w = new GeometryWorld()
  w.resize(720, 844 * 720 / 390, 720 / 390)
  w.reset(seed, 'forge', false)
  const b = w.build, r = w.expedition
  const track = seed % 4 < 2 ? null : maps[Math.floor(seed / 2) % maps.length]
  const controls = { engaged: true, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } }
  const cores = r.stages.map(s => CORE_FROM_BOSS[s.kind])
  const out = { seed, side, pilot, wing, cost, frame:b.starters[side], cores,
    refits:[], drafts:[], kills:[], triggers:[0,0], faults:[], evolved:null, hadWingAtDraft:null }
  const time = () => +w.elapsed.toFixed(3)
  const clock = { preview, boss: r.stages[1].kind, entered:false, nearby:false, demo:false, skims:0, effective:false, damage:0 }
  const fault = b.startFault.bind(b)
  b.startFault = function () {
    fault()
    if (!this.fault) return
    // Credit initial fragments only in the counterfactual. The deadline, drops,
    // healing and the normal failure consequences all stay in the game code.
    this.fault.collected = FIELD_REPAIR_COST - cost
    out.faults.push({ at:time(), kind:this.fault.kind, evolved:Boolean(out.evolved), result:'pending' })
  }
  for (let f = 0; f < limit * hz && w.player.alive; f++) {
    if (r.choosing) {
      let index = side
      if (r.drafting) {
        out.drafts.push({at:time(), core:w.offeredCore})
        if (out.hadWingAtDraft === null) out.hadWingAtDraft = !!b.mod
        index = 0
      } else {
        out.refits.push(time())
        if (b.frame && !b.mod) index = b.offeredMod(2) === wing ? 2 : 3
        if (b.mod) { index = 2; out.evolved = time() }
      }
      assert.ok(w.chooseUpgrade(index))
    }
    const t = f / hz
    controls.move.x = Math.cos(t * 1.3)
    controls.move.y = Math.sin(t * 1.3)
    if (pilot === 'seek' && b.fault) {
      let best = Infinity
      for (const item of w.geoms) {
        if (item.dead) continue
        const x = item.x - w.player.x, y = item.y - w.player.y
        const d = Math.hypot(x,y)
        if (d > 1 && d < best) {
          best = d
          controls.move.x = x / d
          controls.move.y = y / d
        }
      }
    }
    let beat = null
    if (track) {
      const secondsPerBeat = 60 / track.bpm
      const nextBeatIndex = Math.floor((t - track.offset) / secondsPerBeat) + 1
      beat = { secondsPerBeat, nextBeatIndex, nextBeatIn: track.offset + nextBeatIndex * secondsPerBeat - t }
    }
    const active = b.fault
    const sector = r.cleared
    // Instrument the exact projectile integration point of the second boss.
    if (clockStudy && sector === 1 && r.boss && !clock.entered) {
      clock.entered = true
      const update = r.boss.update.bind(r.boss)
      r.boss.update = function (dt, player, width, height, chrono, field, dilation) {
        const nearby = this.bullets.some(x => !x.dead && (x.x-player.x)**2 + (x.y-player.y)**2 < DILATION_RADIUS**2)
        if (nearby) {
          if (preview && !clock.nearby && clock.skims === 0) {
            clock.demo = true
            b.dilation = 0.6
            dilation = true
          }
          clock.nearby = true
          if (dilation) clock.effective = true
        }
        update(dt, player, width, height, chrono, field, dilation)
      }
    }
    w.update(1/hz, controls, beat)
    for (const e of w.consumeEvents()) {
      if (clockStudy && clock.entered && e.core === 'clock') clock.skims++
      if (clockStudy && clock.entered && e.kind === 'hull_hit') clock.damage += e.amount
      if (e.kind === 'boss_defeat') out.kills.push(time())
      if (e.kind === 'core_trigger' && (sector === 1 || sector === 2)) out.triggers[sector-1]++
    }
    if (clockStudy && r.cleared >= 2) break
    if (active && !b.fault) {
      const record = out.faults.at(-1)
      record.result = active.collected === FIELD_REPAIR_COST ? 'fixed' : 'lost'
      record.picked = active.collected - (FIELD_REPAIR_COST - cost)
    }
  }
  if (clockStudy) out.clock = clock
  return { ...out, alive:w.player.alive, time:time(), cleared:r.cleared, score:w.score }
}
const results = []
const scout = new GeometryWorld()
let accepted = 0
for (let i = 1; accepted < seeds; ++i) {
  const seed = Math.imul(i, 2654435761) >>> 0
  if (clockStudy) {
    scout.reset(seed, 'forge', false)
    if (CORE_FROM_BOSS[scout.expedition.stages[0].kind] !== 'clock') continue
    for (const side of [0,1]) for (const preview of [false,true]) {
      results.push(run(seed, 'circle', side, accepted % 2 ? 'echo' : 'guard', 12, preview))
    }
  } else {
    for (const pilot of ['circle','seek']) for (const side of [0,1]) for (const wing of ['echo','guard']) {
      for (const cost of [12,8]) results.push(run(seed,pilot,side,wing,cost))
    }
  }
  accepted++
}
console.log(JSON.stringify({seeds,hz,limit,results}))
