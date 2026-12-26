'use strict'
// Repeatable traces. No health, speed or damage overrides, no injected drops.
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const count = Number(process.argv[2] || 24)
const hz = Number(process.argv[3] || 60)
const allowRevive = process.argv.includes('--revive')
for (const lane of [0, 1]) {
  const first = [], bosses = [], drafts = [], elapsed = [], stages = [], frames = new Set()
  let revivals = 0, losses = 0, procs = 0, bounties = 0
  for (let i = 1; i <= count; i++) {
    const w = new GeometryWorld()
    w.resize(720, 1558, 720 / 390)
    w.reset(Math.imul(i, 2654435761) >>> 0, 'expedition')
    const run = w.expedition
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
      for(const e of w.consumeEvents()) if(e.kind==='build_lost') losses++
    }
    procs += w.build.resonances || 0
    bounties += run.bounties || 0
    elapsed.push(w.elapsed)
    stages.push(run.cleared)
  }
  function median(values) {
    if (!values.length) return null
    const sorted = values.slice().sort((x, y) => x - y)
    const center = (sorted.length - 1) / 2
    return Math.round((sorted[Math.floor(center)] + sorted[Math.ceil(center)]) * 5) / 10
  }
  console.log({lane,hz,count,revivals,frames:[...frames],first:[first.length,median(first)],boss:[bosses.length,median(bosses)],draft:[drafts.length,median(drafts)],losses,procs,bounties,medianTime:median(elapsed),clears:stages.reduce((x,y)=>x+y,0),threeBoss:stages.filter(x=>x>=3).length})
}
