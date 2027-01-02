'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, GAME_MODES, MAX_BULLETS } = require('../assets/scripts/simulation.ts')
const { RANKING_KEYS, parseRankingMessage } = require('../assets/scripts/open-data.ts')
const { LocalLeaderboard, LEADERBOARD_KEY } = require('../assets/scripts/leaderboard.ts')
const { BossFight, LINKS, BOSS_NAMES, RUSH_SECONDS } = require('../assets/scripts/boss-run.ts')
const { CORE_FROM_BOSS, CORES } = require('../assets/scripts/flight-core.ts')

function ship(seed = 1) {
  const world = new GeometryWorld()
  world.resize(720, 1558, 1.85)
  world.reset(seed, 'expedition', true)
  world.build.install(0)
  world.consumeEvents()
  return world
}

function win(w) {
  const r = w.expedition
  r.boss = new BossFight(r.stages[r.cleared].kind, '#fff', r.cleared)
  r.boss.health = 0
  w.updateExpedition(r, 0)
  w.updateExpedition(r, 3)
  assert.ok(r.drafting && r.choosing)
}

test('retired challenges, cloud keys and saves cannot open a parallel game', () => {
  assert.deepEqual(GAME_MODES, ['expedition'])
  assert.deepEqual(RANKING_KEYS, ['expedition'])
  const world = ship()
  world.reset(3, 'forge')
  assert.equal(world.mode, 'expedition')
  assert.ok(world.build)
  assert.equal(parseRankingMessage({ type: 'publish', key: 'forge', viewer: 'old', score: 999 }), null)
  const legacy = {id:'run-1', score:999, mode:'forge', legacy:false}
  let data = JSON.stringify({version:1,entries:[legacy],legacyImported:['forge']})
  const board = new LocalLeaderboard({
    storageGet: () => data, storageSet: (key, v) => { assert.equal(key, LEADERBOARD_KEY); data = v }
  })
  board.beginRun('expedition')
  const result = board.record(10)
  assert.equal(result.total, 1)
  assert.equal(result.entries[0].score, 10)
  assert.equal(result.persistence,'saved')
  assert.deepEqual(JSON.parse(data).entries.find(e => e.id === 'run-1'), legacy)
})

test('first boss offers a real link in either slot and selecting a branch commits its advertised boss', () => {
  const slots = new Set(), cores = new Set()
  for (let i = 1; i <= 128; i++) {
    const w = ship(Math.imul(i, 2654435761) >>> 0)
    const r = w.expedition
    win(w)
    const core = CORE_FROM_BOSS[r.stages[0].kind]
    cores.add(core)
    assert.equal(w.build.core, core)
    const choices = r.stages[0].choices
    const slot = choices.indexOf(LINKS[core].part)
    assert.ok(slot >= 0)
    slots.add(slot)
    assert.notEqual(r.routeBoss(true), r.routeBoss(false))
    const boss = r.routeBoss(slot === 1)
    assert.equal(w.chooseUpgrade(2), false)
    assert.ok(w.chooseUpgrade(slot))
    assert.equal(w.chooseUpgrade(slot), false)
    assert.equal(r.stages[1].kind, boss)
    assert.equal(r.upgrades[LINKS[core].part], 1)
    assert.equal(r.approach, slot ? RUSH_SECONDS : 30)
    assert.equal(r.refitDelay, 5)
  }
  assert.equal(slots.size, 2)
  assert.equal(cores.size, 7)
})

test('rerolls are earned, capped, freeze in pause, change both upgrades and preserve enemies and bosses', () => {
  const w = ship()
  const r = w.expedition
  for (let i=0; i<3; i++) {
    w.startFlightTarget('charge')
    const t = w.flightTarget
    w.player.x = t.x
    w.player.y = t.y
    w.advanceFlightTarget(t, 1.4)
  }
  assert.equal(r.rerolls, 2)
  assert.equal(w.rerollUpgrades(), false)
  win(w)
  const route = r.stages.map(s => s.kind)
  const seed = w.seed
  w.state = 'paused'
  assert.equal(w.rerollUpgrades(), false)
  w.state = 'playing'
  for (let i = 0; i < 2; i++) {
    const old = r.stages[0].choices
    assert.ok(w.rerollUpgrades())
    assert.equal(new Set([...old, ...r.stages[0].choices]).size, 4)
    assert.deepEqual(r.stages.map(s => s.kind), route)
    assert.equal(w.seed, seed)
    assert.ok(r.choosing)
  }
  assert.equal(w.rerollUpgrades(), false)
  assert.equal(r.rerolls, 0)
  w.reset()
  assert.equal(w.expedition.rerolls, 0)
  assert.equal(w.expedition.rush, false)
})

test('patrol repairs once, assault alone risks a fault and awards double boss points', () => {
  for (const lane of [0, 1]) {
    const w = ship()
    const r = w.expedition
    win(w)
    w.hull = 2
    w.repairFragments = 4
    assert.ok(w.chooseUpgrade(lane))
    assert.equal(w.hull, lane ? 2 : 3)
    assert.equal(w.repairFragments, 4)
    r.approach = 8.01
    w.updateExpedition(r, 0.02)
    assert.equal(!!w.build.fault, !!lane)
    const score = w.score
    win(w)
    assert.equal(w.score-score, lane ? 48000 : 24000)
    assert.equal(r.bounties, lane)
  }
})

test('mixed route choices preserve three complete decks without repeating at boundaries', () => {
  const size = Object.keys(BOSS_NAMES).length
  for (let i = 1; i <= 48; i++) {
    const w = ship(i)
    const r = w.expedition
    let previous = null
    for (let k=0; k<3; k++) {
      const seen = new Set()
      for (let j=0; j<size; j++) {
        const kind = r.stages[r.cleared].kind
        assert.notEqual(previous, kind)
        seen.add(kind)
        previous = kind
        win(w)
        assert.ok(w.chooseUpgrade((j + i + k) % 2))
      }
      assert.equal(seen.size, size)
    }
  }
})

test('all seven resonances require their part and a successful maneuver, with bounded secondary fire', () => {
  for (const core of Object.keys(CORES)) {
    const w = ship()
    const b = w.build
    const target = w.spawnEnemy('grunt', 215, 0, false)
    target.spawnTimer = 0
    target.health = 100
    w.aimTarget = target
    w.swarmShots.push({x:215, y:0, dead:false})
    b.core = core
    b.counter = true
    w.updateAirframe(0, 0)
    assert.equal(b.resonances, 0)
    w.bullets.length = 0
    w.expedition.upgrades[LINKS[core].part] = 1
    b.counter = true
    w.updateAirframe(0, 0)
    assert.equal(b.resonances, 1)
    assert.equal(w.consumeEvents().filter(e => e.kind === 'resonance').length, 1)
    if (core === 'gravity') assert.equal(w.swarmShots[0].dead,true)
    else if (core === 'clock') assert.equal(b.dilation,1.2)
    else if (core === 'web') assert.equal(target.health,98)
    else assert.equal(w.bullets.filter(e => e.secondary).length, {hive:2, mirror:3, prism:3, fission:9}[core])
    w.bullets.length = MAX_BULLETS
    b.counter = true
    w.updateAirframe(0, 0)
    assert.equal(b.resonances, 1)
    assert.equal(w.bullets.length, MAX_BULLETS)
  }
})

test('the delivery, focus and pulse follow the same expedition across legacy starts, frame rates and retries', () => {
  const input = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, pause: false, start: false }
  for (const hz of [30, 60, 120]) {
    for (const key of ['expedition', 'forge', 'classic']) {
      const w = new GeometryWorld()
      w.resize(720, 1558, 1.85)
      w.reset(412, key, true)
      assert.equal(w.mode, 'expedition')
      const r = w.expedition
      for (let i = 0; i < hz * 4; i++) w.update(1 / hz, input)
      assert.equal(w.weaponPickups.length, 0)
      const fly = { ...input, move: { x: 0, y: 1 }, focus: true }
      w.update(1 / hz, fly)
      assert.deepEqual(w.weaponPickups.map(p => p.kind), ['homing'])
      for (let i = 0; i < hz; i++) w.update(1 / hz, fly)
      assert.equal(w.activeWeapon, 'homing')
      assert.ok(w.bullets.some(b => b.kind === 'missile'))
      assert.equal(w.drive.polarity, 'azure')
      w.drive.add(100)
      w.update(1 / hz, { ...fly, bomb: true })
      assert.equal(w.drive.pulses, 1)
      assert.equal(w.expedition, r)
      w.endTemporaryWeapon()
      w.update(1 / hz, fly)
      assert.equal(w.weaponPickups.length, 0)
      w.reset(412, key)
      assert.deepEqual([w.mode, w.activeWeapon, w.guns.podCount, w.drive.polarity, w.drive.pulses, w.drive.charge],
        ['expedition', null, 0, 'amber', 0, 0])
      assert.equal(w.expedition.cleared, 0)
      assert.equal(w.score, 0)
    }
  }
})

test('celebrations, refits and pause cannot spend a hidden pulse', () => {
  const w = ship()
  const r = w.expedition
  const input = { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, bomb: true }
  w.drive.add(100)
  r.celebrationTimer = 1
  w.update(1 / 60, input)
  r.celebrationTimer = 0
  r.choosing = true
  w.update(1 / 60, input)
  r.choosing = false
  w.state = 'paused'
  w.update(1 / 60, input)
  assert.equal(w.drive.charge, 100)
  assert.equal(w.drive.pulses, 0)
  assert.deepEqual(GAME_MODES, ['expedition'])
  assert.deepEqual(RANKING_KEYS, GAME_MODES)
})
