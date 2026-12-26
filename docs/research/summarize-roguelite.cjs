'use strict'

// node docs/research/summarize-roguelite.cjs out.json > summary.json
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { seeds, hz, limit, results } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const { CORE_FROM_BOSS } = require('../../assets/scripts/flight-core.ts')
if (results[0]?.clock) {
  const a = results.filter(r => !r.clock.preview)
  const b = results.filter(r => r.clock.preview)
  function measure(rows) {
    const count = k => rows.filter(r => r.clock[k]).length
    return {
      n:rows.length, entered:count('entered'), opponents:new Set(rows.map(r => r.clock.boss)).size,
      near:count('nearby'), automatic:count('demo'), natural:count('skims'), slowed:count('effective'),
      hullDamage:rows.reduce((n,r) => n+r.clock.damage,0), cleared:rows.filter(r => r.cleared===2).length
    }
  }
  const damage = {less:0, same:0, more:0}
  assert.equal(a.length, 2 * seeds)
  assert.equal(b.length, a.length)
  a.forEach((r,i) => {
    for (const key of ['seed','side','wing','cores']) assert.deepEqual(r[key],b[i][key])
    assert.equal(r.cores[0], 'clock')
    const diff = b[i].clock.damage - r.clock.damage
    damage[diff < 0 ? 'less' : diff > 0 ? 'more' : 'same']++
  })
  console.log(JSON.stringify({seeds, hz, limit, current:measure(a), preview:measure(b), damage},null,2))
  process.exit(0)
}
const families = Object.values(CORE_FROM_BOSS)
const pairs = families.length * (families.length - 1)
const different = families.reduce((n,c) => n + families.filter(other => other !== c).length, 0)
function median(times) {
  const sorted = times.filter(t => t != null).sort((a,b) => a-b)
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  return +((sorted[mid] + sorted[Math.floor((sorted.length-1)/2)]) / 2).toFixed(2)
}
function summarize(rows) {
  const count = predicate => rows.filter(predicate).length
  const faults = rows.flatMap(r => r.faults)
  const lost = faults.filter(f => f.result === 'lost')
  const trigger = {}
  for (const core of new Set(families)) {
    const values = rows.flatMap(r => r.triggers.filter((_,i) => r.cores[i] === core && r.kills[i+1]))
    trigger[core] = {full:values.length, silent:values.filter(v => !v).length}
  }
  return {
    n:rows.length,
    refits:[0,1,2].map(i => ({n:count(r => r.refits[i]), median:median(rows.map(r => r.refits[i]))})),
    firstBefore20:count(r => r.refits[0] <= 20),
    bosses:[0,1,2].map(i => count(r => r.kills[i])),
    draft:count(r => r.drafts[0]), draftMedian:median(rows.map(r => r.drafts[0]?.at)),
    alternate:count(r => r.drafts[0]?.core), evolved:count(r => r.evolved),
    faults:faults.length, unresolved:faults.filter(f => f.result==='pending').length,
    lost:lost.length, lostWing:lost.filter(f => f.kind==='mod').length,
    lostEvolved:lost.filter(f => f.kind==='mod' && f.evolved).length,
    alive:count(r => r.alive), trigger
  }
}
const summary = {seeds, hz, limit, different, pairs}
for (const pilot of ['circle','seek']) {
  const a = results.filter(r => r.pilot===pilot && r.cost===12)
  const b = results.filter(r => r.pilot===pilot && r.cost===8)
  assert.equal(a.length, 4 * seeds)
  assert.equal(a.length, b.length)
  const delta = {added:0, missed:0, same:0}
  a.forEach((r,i) => {
    for (const key of ['seed','side','wing','pilot','cores']) assert.deepEqual(r[key],b[i][key])
    assert.equal(r.refits[0], b[i].refits[0])
    const difference = Number(!!b[i].drafts[0])-Number(!!r.drafts[0])
    delta[difference===0 ? 'same' : difference>0 ? 'added' : 'missed']++
  })
  summary[pilot] = { current:summarize(a), alternative:summarize(b), firstDraftDelta:delta }
}
console.log(JSON.stringify(summary,null,2))
