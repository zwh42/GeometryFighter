'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, MAX_HULL, START_HULL } = require('../assets/scripts/simulation.ts')
const { BOSS_CELEBRATION_DURATION, BOSS_NAMES, BOSS_WAVE_INTERVAL, BOSS_WARNING_LEAD, BossFight, hazardTouches } = require('../assets/scripts/boss-run.ts')
const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, independentAim: false }

function start(seed = 47) {
  const world = new GeometryWorld()
  world.resize(720, 844 * 720 / 390, 720 / 390)
  world.reset(seed)
  return world
}

test('each expedition draws distinct bosses, colors and upgrade pairs, and a seed reproduces its route', () => {
  const routes = new Set()
  const colors = new Map()
  const bossKinds = Object.keys(BOSS_NAMES)
  assert.equal(bossKinds.length, 24)
  for (let seed = 1; seed <= 512; seed++) {
    const { stages } = start(Math.imul(seed, 2654435761) >>> 0).expedition
    assert.equal(new Set(stages.map(s => s.kind)).size, 3)
    assert.equal(new Set(stages.map(s => s.color)).size, 3)
    for (const { kind, color, choices } of stages) {
      assert.equal(new Set(choices).size, 2)
      if (!colors.has(kind)) colors.set(kind, new Set())
      colors.get(kind).add(color)
    }
    routes.add(stages.map(s => s.kind).join('/'))
  }
  assert.ok(routes.size > 250, `24 bosses produce rich route variety (${routes.size})`)
  assert.equal(colors.size, bossKinds.length)
  for (const kind of bossKinds) assert.equal(colors.get(kind).size, 10, kind)
  assert.deepEqual(start().expedition.stages, start().expedition.stages)
})

test('every boss telegraphs the attack and a resize gives a fresh warning without erasing its health', () => {
  for (const kind of Object.keys(BOSS_NAMES)) {
    const world = start()
    world.fireClock = 100 // isolate boss behavior from automatic fire
    const boss = world.expedition.boss = new BossFight(kind, '#ff48ed', 1)
    boss.layout(world.width, world.height, 1)
    for (let i = 0; i < 75; i++) world.update(1 / 60, idle)
    assert.equal(boss.phase, 'warning')
    assert.ok(boss.hazards.length > 0)
    assert.equal(boss.hitDamage(world.player, world.player.radius), 0)
    boss.health -= 12
    const health = boss.health
    world.resize(720, 360, 1)
    assert.equal(boss.hazards.length, 0)
    assert.equal(boss.health, health)
    assert.equal(boss.phase, 'arrival')
    world.state = 'paused'
    world.update(1, idle)
    assert.equal(boss.timer, 1.2)
    world.state = 'playing'
    for (let i = 0; i < 180; i++) world.update(1 / 60, idle)
    if (kind === 'gate') {
      assert.equal(world.hull, START_HULL, 'the second gate leaves the center clear')
      for (let i = 0; i < 220; i++) world.update(1 / 60, idle)
    }
    assert.ok(world.hull < START_HULL, kind + ' can damage a stationary unprotected ship')
    assert.equal(boss.health, health)
  }
  assert.equal(hazardTouches({ ax: 0, ay: 0, bx: 0, by: 0, radius: 12 }, { x: 18, y: 0 }, 6), true)
})

test('a single-thumb run can continue past the third boss and choose exactly one upgrade at each stop', () => {
  for (const fps of [30, 60, 120]) {
    const world = start(3)
    const run = world.expedition
    const choices = []
    for (let frame = 0; frame < fps * 240 && world.state === 'playing'; frame++) {
      if (run.choosing) {
        const time = world.elapsed
        world.update(1, idle)
        assert.equal(world.elapsed, time)
        if (!run.drafting) { assert.ok(world.chooseUpgrade(1)); continue }
        choices.push(run.stages[run.cleared - 1].choices[0])
        assert.equal(world.chooseUpgrade(0), true)
        assert.equal(world.chooseUpgrade(0), false)
        if (world.wave === 4) break
      }
      const angle = world.elapsed * 1.3
      world.update(1 / fps, { ...idle, engaged: true, move: { x: Math.cos(angle), y: Math.sin(angle) } })
      world.consumeEvents()
    }
    assert.equal(world.state, 'playing')
    assert.equal(world.wave, 4)
    assert.equal(run.cleared, 3)
    assert.equal(choices.length, 3)
    assert.equal(Object.values(run.upgrades).reduce((a, b) => a + b), 3)
    assert.ok(world.score >= 72000)
    world.reset(1)
    assert.equal(world.expedition.cleared, 0)
    assert.equal(world.expedition.upgrades[choices[0]], 0)
  }
})

test('expedition starts with ~30s of normal enemy waves, warns before arrival, spawns a boss, and repeats the rhythm after each upgrade', () => {
  const world = start(7)
  const run = world.expedition
  assert.equal(BOSS_WAVE_INTERVAL, 30)
  assert.equal(run.approach, 30)
  assert.equal(run.boss, null)

  // First 26 seconds: pure wave combat with diverse enemies, no Boss yet, no warning yet.
  const seenKinds = new Set()
  let warned = false
  for (let frame = 0; frame < 60 * 26; frame += 1) {
    if (run.choosing) assert.ok(world.chooseUpgrade(1))
    const angle = frame / 60 * 1.4
    world.update(1 / 60, { ...idle, engaged: true, move: { x: Math.cos(angle), y: Math.sin(angle) } })
    for (const enemy of world.enemies) seenKinds.add(enemy.kind)
    for (const event of world.consumeEvents()) {
      if (event.kind === 'boss_warning') warned = true
    }
  }
  assert.equal(run.boss, null, 'boss must not spawn early during the opening 30s wave phase')
  assert.equal(warned, false, 'warning fires only inside the final countdown window')
  assert.ok(seenKinds.size >= 3, 'opening wave spawns varied classic enemies')
  assert.ok(world.kills >= 10, 'player clears normal enemies before the first boss')

  // Advance into the final 3-second warning window (26s -> 28.5s): warning fires, still no Boss.
  for (let frame = 0; frame < Math.floor(60 * 2.5); frame += 1) {
    world.update(1 / 60, { ...idle, engaged: true, move: { x: 1, y: 0 } })
    for (const event of world.consumeEvents()) {
      if (event.kind === 'boss_warning') warned = true
    }
  }
  assert.equal(warned, true, 'boss incoming warning triggers within final countdown')
  assert.ok(run.approach > 0 && run.approach <= BOSS_WARNING_LEAD)
  assert.equal(run.boss, null)

  // Finish the 30s countdown -> Boss 1 arrives cleanly!
  for (let frame = 0; frame < 60 * 3 && !run.boss; frame += 1) {
    world.update(1 / 60, { ...idle, engaged: true, move: { x: 1, y: 0 } })
    world.consumeEvents()
  }
  assert.ok(run.boss, 'first boss spawns right after the 30s wave phase')
  assert.equal(run.boss.stage, 0)

  // Defeat Boss 1 -> launches full-screen firework celebration before opening upgrade choice!
  run.boss.health = 0
  world.update(1 / 60, idle)
  assert.equal(run.boss, null)
  assert.equal(run.choosing, false, 'celebration fireworks play before upgrade modal opens')
  assert.ok(run.celebrationTimer > 0 && run.celebrationTimer <= BOSS_CELEBRATION_DURATION)
  const defeatEvents = world.consumeEvents()
  assert.ok(defeatEvents.some((e) => e.kind === 'boss_defeat'), 'emits boss_defeat centerpiece firework')

  // Step through the firework celebration -> spawns multiple aerial firework bursts, no enemies, then opens upgrade choice.
  let fireworkCount = 0
  for (let frame = 0; frame < 180 && !run.choosing; frame += 1) {
    world.update(1 / 60, idle)
    for (const event of world.consumeEvents()) {
      if (event.kind === 'boss_firework') fireworkCount += 1
    }
  }
  assert.ok(fireworkCount >= 5, `celebration fires multi-burst screen fireworks (got ${fireworkCount})`)
  assert.equal(run.choosing, true, 'opens upgrade selection once fireworks finish')
  assert.equal(world.enemies.length, 0, 'no enemies spawn during firework celebration')
  assert.equal(world.chooseUpgrade(0), true)
  assert.equal(run.approach, BOSS_WAVE_INTERVAL)
  assert.equal(run.warningTriggered, false)
  assert.equal(run.boss, null)
})

test('zero hull ends the expedition and repeated updates cannot award another boss clear', () => {
  const world = start()
  world.hull = 1
  world.player.invulnerable = 0
  world.takePlayerHit()
  for (let frame = 0; frame < 100; frame++) world.update(1 / 60, idle)
  assert.equal(world.state, 'gameover')
  assert.equal(world.expedition.cleared, 0)
  assert.equal(world.score, 0)
})

test('boss rounds deal one hull point and a telegraphed strike deals two without draining hull every frame', () => {
  for (const strike of [false, true]) {
    const world = start(1)
    const boss = world.expedition.boss = new BossFight('rift', '#fff', 0)
    boss.layout(world.width, world.height, 1)
    boss.phase = strike ? 'strike' : 'warning'
    boss.timer = 10
    world.player.invulnerable = 0
    if (strike) boss.hazards.push({ ax: -100, ay: 0, bx: 100, by: 0, radius: 15, shape: 'band' })
    boss.bullets.push({ x: 0, y: 0, vx: 0, vy: 0, radius: 5, angle: 0, life: 5, shape: 'orb', color: '#fff', dead: false })
    world.update(1 / 60, idle)
    assert.equal(world.hull, START_HULL - (strike ? 2 : 1))
    assert.equal(boss.phase, strike ? 'strike' : 'warning')
    assert.equal(world.player.alive, true)
    for (let i = 0; i < 60; i++) world.update(1 / 60, idle)
    assert.equal(world.hull, START_HULL - (strike ? 2 : 1))
  }
})

test('drafted upgrades change thrust, firing cadence, shell damage and hull capacity within their promised scope', () => {
  function withUpgrade(upgrade, hull = START_HULL, maxHull = START_HULL) {
    const world = start()
    const run = world.expedition
    run.cleared = 1
    run.drafting = run.choosing = true
    run.stages[0].choices = [upgrade]
    world.hull = hull
    world.maxHull = maxHull
    assert.ok(world.chooseUpgrade(0))
    return world
  }
  const normal = start()
  normal.expedition.cleared = 1
  const engine = withUpgrade('engine')
  const move = { ...idle, move: { x: 1, y: 0 }, engaged: true }
  normal.updatePlayer(1 / 60, move)
  engine.updatePlayer(1 / 60, move)
  assert.ok(Math.abs(engine.player.vx / normal.player.vx - 1.18) < 1e-8)
  normal.fire(0)
  const rapid = withUpgrade('rapid')
  rapid.fire(0)
  assert.ok(Math.abs(normal.fireClock / rapid.fireClock - 1.2) < 1e-8)
  const reserve = withUpgrade('reserve')
  assert.equal(reserve.hull, normal.hull + 1)
  assert.equal(reserve.maxHull, normal.maxHull + 1)
  assert.equal(withUpgrade('reserve', MAX_HULL, MAX_HULL).hull, MAX_HULL)
  const damaged = withUpgrade('reserve', 2, MAX_HULL)
  assert.equal(damaged.hull, 4, 'reserve and patrol each restore one point')
  assert.equal(damaged.maxHull, MAX_HULL)
  const impact = withUpgrade('impact')
  const boss = impact.expedition.boss = new BossFight('rift', '#ff48ed', 1)
  function hit(phase) {
    boss.phase = phase
    const before = boss.health
    impact.bullets = [{ x: boss.x, y: boss.y, radius: 3, vx: 120, vy: 0, angle: 0, life: 1, kind: 'bullet', source: 'player' }]
    impact.resolveCollisions()
    return before - boss.health
  }
  assert.equal(hit('arrival'), 0)
  assert.equal(hit('warning'), 0.5)
  assert.equal(hit('open'), 1)

  const overclock = withUpgrade('overclock')
  overclock.fire(0)
  assert.ok(Math.abs(overclock.bullets[0].vx / normal.bullets[0].vx - 1.2) < 1e-8)
  assert.equal(overclock.fireClock, normal.fireClock)

  const salvo = withUpgrade('salvo')
  salvo.fire(0)
  const baseline = start()
  baseline.expedition.cleared = 1
  baseline.fire(0)
  assert.ok(salvo.bullets.length > baseline.bullets.length)
})

test('geometric bosses construct destructible sub-parts, stagger on armor break, fire volleys, and render cleanly', () => {
  const { VectorRenderer } = require('../assets/scripts/renderer.ts')
  const { drawBoss } = require('../assets/scripts/boss-art.ts')
  for (const kind of Object.keys(BOSS_NAMES)) {
    const world = start(9)
    world.fireClock = 100 // isolate boss behavior from automatic fire
    const boss = world.expedition.boss = new BossFight(kind, '#ff48ed', 1)
    boss.layout(world.width, world.height, 1)
    assert.ok(boss.parts.length >= 2, `${kind} has articulated sub-parts`)
    boss.phase = 'warning'
    boss.timer = 0.01
    world.update(1 / 60, idle)
    // Advancing into strike emits geometric projectiles for non-lance bosses immediately, and mid-dash for lance.
    for (let i = 0; i < 25; i++) world.update(1 / 60, idle)
    assert.ok(boss.bullets.length > 0 || kind === 'lance', `${kind} fires geometric projectiles`)

    // Destroying all sub-parts releases salvage, converts cleared boss bullets, and staggers the boss core open.
    boss.phase = 'warning'
    boss.timer = 1.2
    const initialCore = boss.health
    const liveBossBullets = boss.bullets.filter(b => !b.dead).length
    for (const part of boss.parts) {
      part.health = 1
      world.bullets = [{ x: part.x, y: part.y, radius: 4, vx: 100, vy: 0, angle: 0, life: 1, kind: 'bullet', source: 'player', target: null }]
      world.resolveCollisions()
    }
    assert.equal(boss.livingParts, 0)
    assert.equal(boss.phase, 'open')
    assert.equal(boss.armorBroken, true)
    assert.ok(boss.health < initialCore, 'breaking parts splashes damage into core HP')
    assert.equal(world.geoms.filter(g => !g.noHeal).length, boss.parts.length * 5)
    assert.equal(world.geoms.filter(g => g.noHeal).length, Math.min(8, liveBossBullets))
    assert.equal(world.weaponPickups.length, 0)

    // Rendering every geometric boss in instanced & direct modes succeeds cleanly.
    const r = new VectorRenderer(8192, true)
    r.begin()
    r.setBlendMode('additive')
    drawBoss(r, boss, 2.4)
    assert.ok(r.instanceCount > 15, `${kind} emits rich geometric primitives`)
    assert.ok(r.expand() > 0)
  }
})

test('expeditions continue through two full decks with live drafts and no automatic ending', () => {
  for (const mode of ['expedition']) {
    const world = start()
    world.reset(184, mode)
    const run = world.expedition
    const deck = []
    for (let stage = 0; stage < 49; stage++) {
      if (run.choosing) {
        assert.ok(world.chooseUpgrade(0))
        world.update(1 / 60, { ...idle, engaged: true })
      }
      run.approach = 0
      world.update(1 / 60, idle)
      const boss = run.boss
      assert.ok(boss, JSON.stringify({mode,stage,choosing:run.choosing,waiting:world.awaitingPilot}))
      deck.push(boss.kind)
      boss.health = 0
      world.update(1 / 60, idle)
      for (let i = 0; i < 90 && run.celebrationTimer > 0; i++) world.update(1 / 30, idle)
      {
        assert.ok(run.drafting)
        assert.equal(new Set(run.stages[stage].choices).size, 2)
        assert.ok(world.chooseUpgrade(stage % 2))
      }
      assert.equal(world.wave, stage + 2)
      assert.equal(world.state, 'playing')
      assert.ok(run.stages[run.cleared])
      world.consumeEvents()
    }
    assert.equal(new Set(deck.slice(0, 24)).size, 24)
    assert.equal(new Set(deck.slice(24, 48)).size, 24)
    assert.notEqual(deck[23], deck[24])
    assert.notEqual(deck[47], deck[48])
  }
})

test('a siege turret loses its own warning immediately when destroyed', () => {
  const boss = new BossFight('siege', '#ffffff', 10)
  boss.layout(720, 1400, 1)
  boss.update(1.21, { x: 0, y: -100, vx: 0, vy: 0 }, 720, 1400)
  assert.equal(boss.hazards.length, 5)
  const part = boss.parts[1]
  boss.damagePart(part, part.health)
  assert.equal(boss.hazards.length, 4)
  assert.ok(boss.hazards.every(h => h.source !== part))
})

test('periodic weapon upgrades overlap on the same volley', () => {
  const world = start()
  Object.assign(world.expedition.upgrades, { rebound: 1, cascade: 1, drill: 1 })
  for (let n = 1; n <= 30; n++) {
    world.bullets.length = 0
    world.fire(0)
    assert.equal(world.bullets.filter(b => b.fragmentsOnImpact).length, Number(n % 5 === 0))
    assert.ok(world.bullets.every(b => b.pierces === (n % 3 === 0)))
    assert.ok(world.bullets.every(b => (b.kind === 'ricochet') === (n % 2 === 0)))
  }
})

test('rescue offers one optional escort per sector and clears it after the fight', () => {
  for (const choice of [0, 1, -1]) {
    const world = start()
    const run = world.expedition
    run.cleared = 1
    run.approach = 24.01
    world.update(0.02, idle)
    assert.equal(world.rescue.length, 2)
    if (choice >= 0) {
      world.player.x = world.rescue[choice].x
      world.player.y = world.rescue[choice].y
      world.update(0.02, idle)
      assert.equal(world.allies.length, 1)
      assert.equal(world.allies[0].role, choice ? 'collector' : 'attack')
    } else {
      world.player.invulnerable = 100
      for (let i = 0; i < 310; i++) world.update(1 / 30, idle)
      assert.equal(world.allies.length, 0)
    }
    assert.equal(world.rescue.length, 0)
    run.approach = 0
    world.update(0.02, idle)
    run.boss.health = 0
    for (let i = 0; i < 80; i++) world.update(1 / 30, idle)
    assert.ok(world.chooseUpgrade(0))
    assert.equal(world.allies.length, 0)
  }
})

test('chrono slows only nearby bullets and preserves warning time', () => {
  const boss = new BossFight('rift', '#fff', 0)
  boss.layout(720, 1400, 1)
  for (const x of [80, 200]) boss.spawnBullet(x, 0, 0, 100, 'orb', '#fff')
  boss.update(0.1, { x: 0, y: 0, vx: 0, vy: 0 }, 720, 1400, 2)
  assert.deepEqual(boss.bullets.map(b => b.x), [86, 210])
  assert.ok(Math.abs(boss.timer - 1.1) < 1e-8)
})

test('boss windup and strike each emit a single sound event, and stagger interrupts the warning', () => {
  const w = start()
  const boss = w.expedition.boss = new BossFight('rift', '#fff', 0)
  boss.layout(w.width, w.height, 1)
  function transition() {
    boss.timer = 0.01
    for (let i = 0; i < 3; i++) w.update(1 / 60, idle)
    return w.consumeEvents().map(e => e.kind).filter(k => ['boss_lock', 'boss_strike'].includes(k))
  }
  assert.deepEqual(transition(), ['boss_lock'])
  assert.deepEqual(transition(), ['boss_strike'])
  assert.deepEqual(transition(), [])
  assert.deepEqual(transition(), ['boss_lock'])
  boss.staggerOpen(1)
  assert.deepEqual(transition(), ['boss_lock'])
})
