'use strict'
// Repeatable traces. No health, speed or damage overrides, no injected drops.
// node scripts/benchmark-expedition.js 48 60 --visitors
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const [count = 24, hz = 60] = process.argv.slice(2).filter(arg => !arg.startsWith('--')).map(Number)
if (!Number.isInteger(count) || count < 1 || !Number.isFinite(hz) || hz <= 0) {
  throw Error('Usage: node scripts/benchmark-expedition.js [count] [hz] [--revive] [--visitors]')
}
const allowRevive = process.argv.includes('--revive')
const trackVisitors = process.argv.includes('--visitors')
const EraDeck = trackVisitors && require('../assets/scripts/visual-era.ts').EraDeck
for (const lane of [0, 1]) {
  const first = [], bosses = [], drafts = [], elapsed = [], stages = [], frames = new Set()
  const selected = [0, 0, 0], visible = [0, 0, 0]
  let revivals = 0, losses = 0, procs = 0, bounties = 0
  for (let i = 1; i <= count; i++) {
    const w = new GeometryWorld()
    w.resize(720, 1558, 720 / 390)
    w.reset(Math.imul(i, 2654435761) >>> 0, 'expedition')
    const run = w.expedition
    const draws = [], entries = []
    let pending = null
    if (trackVisitors) {
      const deck = new EraDeck(w.seed)
      w.onEnemyBatch = (start, sequence) => {
        const last = deck.guest
        deck.considerBatch(w, start, sequence)
        const guest = deck.guest
        if (guest && guest !== last) {
          pending = guest.enemy
          draws[run.cleared] = (draws[run.cleared] || 0) + 1
        }
      }
    }
    const move = {x:0,y:0}
    const controls = { engaged:true, move, aim:{x:0,y:0} }
    let bossSeen = false, picked = false
    for (let f=0; f<180*hz; f++) {
      if (!w.player.alive) {
        // Each seed starts on a fresh device. Exclude the death animation and video from flight time.
        if (!allowRevive || w.hasRevived || w.elapsed < 60 || !run.cleared) break
        w.update(0, controls, null, 1.15)
        if (!w.revive()) throw Error('blocked revive')
        revivals++
      }
      if (!bossSeen && run.boss) { bosses.push(w.elapsed); bossSeen = true }
      if (run.choosing) {
        if (run.drafting && !picked) { drafts.push(w.elapsed); picked = true }
        if (!w.build.frame && !run.drafting) first.push(w.elapsed)
        const pick = run.drafting ? lane : !w.build.frame ? i%2 : 2
        if (!w.chooseUpgrade(pick)) throw Error('blocked choice')
        frames.add(w.build.frame)
      }
      move.x=Math.cos(w.elapsed*1.3)
      move.y=Math.sin(w.elapsed*1.3)
      w.update(1/hz,controls)
      // An aircraft can die at the edge before its center enters the screen.
      if (pending) {
        if (pending.dead || !w.enemies.includes(pending)) pending = null
        else if (pending.spawnTimer <= 0 && Math.abs(pending.x) < w.width / 2 && Math.abs(pending.y) < w.height / 2) {
          entries[run.cleared] = (entries[run.cleared] || 0) + 1
          pending = null
        }
      }
      for(const e of w.consumeEvents()) if(e.kind==='build_lost') losses++
    }
    procs += w.build.resonances || 0
    bounties += run.bounties || 0
    elapsed.push(w.elapsed)
    stages.push(run.cleared)
    if (trackVisitors) for (let s = 0; s < run.cleared; s++) {
      selected[draws[s] || 0]++
      visible[entries[s] || 0]++
    }
  }
  function median(values) {
    if (!values.length) return null
    const sorted = values.slice().sort((x, y) => x - y)
    const center = (sorted.length - 1) / 2
    return Math.round((sorted[Math.floor(center)] + sorted[Math.ceil(center)]) * 5) / 10
  }
  console.log({lane,hz,count,revivals,frames:[...frames],first:[first.length,median(first)],boss:[bosses.length,median(bosses)],draft:[drafts.length,median(drafts)],losses,procs,bounties,medianTime:median(elapsed),clears:stages.reduce((x,y)=>x+y,0),threeBoss:stages.filter(x=>x>=3).length})
  if (trackVisitors) console.log({ lane, visitorsPerClearedSector: { selected, visible } })
}
