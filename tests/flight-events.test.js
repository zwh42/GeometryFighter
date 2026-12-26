'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const { BossRun, FRAME_FITS } = require('../assets/scripts/boss-run.ts')
const { FlightTarget, SORTIES, sortieFor } = require('../assets/scripts/flight-events.ts')
const { CORE_FROM_BOSS } = require('../assets/scripts/flight-core.ts')

function expedition(seed = 1) {
  const w = new GeometryWorld()
  w.resize(720, 1558, 1.85)
  w.reset(seed, 'expedition')
  w.build.install(0)
  w.consumeEvents()
  return w
}

test('flight routes rotate before repeating without consuming the combat RNG', () => {
  const starts = new Set()
  for (let seed = 1; seed <= 60; seed++) {
    const w = expedition(seed)
    const r = w.expedition
    const sequence = [0, 1, 2].map(i => sortieFor(seed, i))
    starts.add(sequence[0])
    assert.equal(new Set(sequence).size, 3)
    const before = w.seed
    w.startFlightTarget(sequence[0])
    assert.equal(w.seed, before)
    for (const i of [0,1,2]) {
      r.cleared = i * 2
      r.approach = (i ? 23 : 14) + 0.01
      w.updateExpedition(r, 1/60)
      assert.equal(w.flightTarget.kind, sequence[i])
      assert.equal(w.rescue.length, 0)
    }
  }
  assert.equal(starts.size, 3)
})

test('even expedition sectors offer rescue', () => {
  for (const mode of ['expedition']) {
    const w = expedition()
    w.reset(42, mode)
    for (const cleared of [0,1,2,3]) {
      if (cleared % 2 === 0) continue
      w.expedition.cleared = cleared
      w.expedition.approach = 24.01
      w.rescue.length = 0
      for (let i = 0; i < 80; i++) w.updateExpedition(w.expedition, 1/60)
      assert.equal(w.rescue.length, cleared ? 2 : 0)
      assert.equal(w.flightTarget, null)
    }
  }
})

test('charge is cumulative, but swapping requires one continuous 0.8 second stay', () => {
  for (const fps of [30, 60, 120]) {
    for (const kind of ['charge', 'clock']) {
      const w=expedition()
      const b=w.build
      b.core='hive'
      w.startFlightTarget(kind)
      const t=w.flightTarget
      const stay = n => {
        w.player.x=t.x
        w.player.y=t.y
        for (let i=0; i<n; i++) w.updateExpedition(w.expedition, 1/fps)
      }
      stay(fps*0.4)
      w.player.x = w.player.y = 0
      w.updateExpedition(w.expedition, 1/fps)
      assert.equal(b.core,'hive')
      assert.equal(t.progress===0,kind==='clock')
      stay(Math.ceil((kind==='clock' ? 0.8 : 0.95)*fps)-1)
      assert.equal(w.flightTarget,t)
      stay(1)
      assert.equal(w.flightTarget,null)
      assert.equal(b.core,kind==='clock'?'clock':'hive')
      assert.equal(b.refits,1)
      assert.equal(w.consumeEvents().filter(e=>e.kind==='flight_reward').length,1)
    }
  }
})

test('timed objectives survive pause and refit, expire cleanly, and never carry over on reset', () => {
  const w=expedition()
  const r=w.expedition
  w.build.core='gravity'
  r.cleared=2
  r.stages[1].kind='web'
  w.beginNextSector(r)
  const t=w.flightTarget
  assert.equal(t.core, 'web')
  w.state='paused'
  w.update(1/30,{})
  w.state='playing'
  r.choosing=true
  w.update(1/30,{})
  r.choosing=false
  w.awaitingPilot=true
  w.update(1/30,{move:{x:0,y:0}})
  assert.equal(t.age,0)
  w.awaitingPilot=false
  for (let i=0;i<360;i++) w.updateExpedition(r,1/60)
  assert.equal(w.flightTarget,null)
  assert.equal(w.build.core,'gravity')
  r.stages[1].kind='vortex'
  w.beginNextSector(r)
  assert.equal(w.flightTarget,null)
  assert.equal(CORE_FROM_BOSS.vortex,w.build.core)
  w.startFlightTarget('gates')
  w.reset(2,'expedition')
  assert.equal(w.flightTarget,null)
  assert.equal(w.rewardTime,0)
})

test('reaching the marked targets changes actual volleys for five seconds with no persistent upgrade', () => {
  for (const kind of Object.keys(SORTIES)) {
    const w=expedition()
    const r=w.expedition
    w.fire(0)
    const baseline=w.fireClock
    w.bullets.length=0
    w.startFlightTarget(kind)
    const t=w.flightTarget
    for (let i=0; i<120 && w.flightTarget; i++) {
      w.player.x=t.x
      w.player.y=t.y
      w.updateExpedition(r, 1/60)
    }
    assert.equal(w.flightReward,kind)
    assert.equal(w.rewardTime,5)
    const events=w.consumeEvents()
    assert.equal(events.filter(e=>e.kind==='gate_pass').length,Number(kind==='gates'))
    w.fire(0)
    assert.ok(w.bullets.length>0)
    if(kind==='gates')assert.equal(w.fireClock,baseline/1.5)
    if(kind==='charge')assert.ok(w.bullets.every(b=>b.bounces===1))
    if(kind==='comet')assert.ok(w.bullets.every(b=>b.pierces))
    r.approach=6.5
    for (let i=0; i<300; i++) w.updateExpedition(r, 1/60)
    assert.equal(w.flightReward,null)
    w.bullets.length=0
    w.fire(0)
    assert.equal(w.fireClock,baseline)
    assert.ok(w.bullets.every(b=>!b.bounces && !b.pierces))
  }
})

test('a moving comet remains reachable after resizing, and an ignored event costs nothing', () => {
  const w=expedition()
  w.startFlightTarget('comet')
  w.resize(640,740,2)
  const t=w.flightTarget
  assert.ok(t instanceof FlightTarget)
  const x=t.x
  const initial=w.hull
  w.player.x=-288
  w.player.y=310
  for(let i=0;i<480;i++){
    w.updateExpedition(w.expedition,1/60)
    assert.ok(Math.abs(t.x) + t.radius < w.width/2 && Math.abs(t.y) + t.radius < w.height/2)
  }
  assert.notEqual(t.x,x)
  assert.equal(w.flightTarget,null)
  assert.equal(w.hull,initial)
  assert.equal(w.flightReward,null)
})

test('first draft draws a frame option without changing downstream RNG draws or duplicating cards', () => {
  for (const frame of Object.keys(FRAME_FITS)) for(let seed=1;seed<=60;seed++){
    const w=expedition(seed)
    const r=w.expedition
    const before=w.seed
    const plain=r.options(true,false)
    const after=w.seed
    w.seed=before
    const choices=r.options(true,false,[],frame)
    assert.equal(w.seed,after)
    assert.equal(new Set(choices).size,2)
    assert.ok(choices.some(k=>FRAME_FITS[frame].includes(k)))
    assert.equal(choices[0],plain[0])
    assert.ok(!choices.includes('salvo'))
  }
  const r=new BossRun(()=>0.5)
  Object.assign(r.upgrades,{magnet:3,chrono:2,engine:2})
  assert.ok(r.options(true,true,[],'relay').every(k=>!FRAME_FITS.relay.includes(k)))
})

test('looking ahead at a fault never advances its rotation', () => {
  const b=expedition().build
  b.install(2)
  const upcoming=b.nextFault
  assert.deepEqual(b.nextFault,upcoming)
  b.startFault()
  assert.equal(b.fault.name,upcoming.name)
  assert.equal(b.fault.kind,upcoming.kind)
})
