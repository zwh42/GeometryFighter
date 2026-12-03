'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld } = require('../assets/scripts/simulation.ts')
const { BOSS_NAMES, BOSS_WAVE_INTERVAL, BOSS_WARNING_LEAD, BossFight, hazardTouches } = require('../assets/scripts/boss-run.ts')
const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, independentAim: false }

function start(seed = 47) {
  const world = new GeometryWorld()
  world.resize(720, 844 * 720 / 390, 720 / 390)
  world.reset('expedition', seed)
  return world
}

test('each expedition draws distinct bosses, colors and upgrade pairs, and a seed reproduces its route', () => {
  const routes = new Set()
  const colors = new Map()
  for (let seed = 1; seed <= 256; seed++) {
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
  assert.equal(routes.size, 24)
  assert.deepEqual([...colors.values()].map(set => set.size), [5, 5, 5, 5])
  assert.deepEqual(start().expedition.stages, start().expedition.stages)
})

test('every boss telegraphs the attack and a bomb or resize gives a fresh warning without erasing its health', () => {
  for (const kind of Object.keys(BOSS_NAMES)) {
    const world = start()
    const boss = world.expedition.boss = new BossFight(kind, '#ff48ed', 1)
    boss.layout(world.width, world.height, 1)
    for (let i = 0; i < 75; i++) world.update(1 / 60, idle)
    assert.equal(boss.phase, 'warning')
    assert.ok(boss.hazards.length > 0)
    assert.equal(boss.strikes(world.player, world.player.radius), false)
    boss.health -= 12
    const health = boss.health
    assert.equal(world.useBomb(), true)
    assert.equal(boss.hazards.length, 0)
    assert.equal(boss.health, health)
    world.resize(720, 360, 1)
    assert.equal(boss.phase, 'arrival')
    world.state = 'paused'
    world.update(1, idle)
    assert.equal(boss.timer, 1.2)
    world.state = 'playing'
    for (let i = 0; i < 180; i++) world.update(1 / 60, idle)
    assert.equal(world.lives, 2, kind + ' can damage a stationary unprotected ship')
    assert.equal(boss.health, health)
  }
  assert.equal(hazardTouches({ ax: 0, ay: 0, bx: 0, by: 0, radius: 12 }, { x: 18, y: 0 }, 6), true)
})

test('a single-thumb run can clear all stages and choose exactly one upgrade at each stop', () => {
  for (const fps of [30, 60, 120]) {
    const world = start(5)
    const run = world.expedition
    const choices = []
    for (let frame = 0; frame < fps * 240 && world.state === 'playing'; frame++) {
      if (run.choosing) {
        const time = world.elapsed
        world.update(1, idle)
        assert.equal(world.elapsed, time)
        assert.equal(world.useBomb(), false)
        assert.equal(world.chooseUpgrade(2), false)
        choices.push(run.stages[run.cleared - 1].choices[0])
        assert.equal(world.chooseUpgrade(0), true)
        assert.equal(world.chooseUpgrade(0), false)
      }
      const angle = frame / fps * 1.3
      world.update(1 / fps, { ...idle, engaged: true, move: { x: Math.cos(angle), y: Math.sin(angle) } })
      world.consumeEvents()
    }
    assert.equal(world.state, 'gameover')
    assert.equal(run.cleared, 3)
    assert.equal(choices.length, 2)
    assert.equal(Object.values(run.upgrades).reduce((a, b) => a + b), 2)
    assert.ok(world.score >= 72000)
    world.reset('expedition', 5)
    assert.equal(world.expedition.cleared, 0)
    assert.equal(world.expedition.upgrades[choices[0]], 0)
    world.reset('survival')
    assert.equal(world.expedition, null)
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

  // Defeat Boss 1 and pick an upgrade -> returns to a fresh 30s wave phase before Boss 2!
  run.boss.health = 0
  world.update(1 / 60, idle)
  assert.equal(run.choosing, true)
  assert.equal(run.boss, null)
  assert.equal(world.chooseUpgrade(0), true)
  assert.equal(run.approach, BOSS_WAVE_INTERVAL)
  assert.equal(run.warningTriggered, false)
  assert.equal(run.boss, null)
})

test('the last expedition life ends the run and repeated updates cannot award another boss clear', () => {
  const world = start()
  world.lives = 1
  world.player.invulnerable = 0
  world.loseLife()
  for (let frame = 0; frame < 100; frame++) world.update(1 / 60, idle)
  assert.equal(world.state, 'gameover')
  assert.equal(world.expedition.cleared, 0)
  assert.equal(world.score, 0)
})

test('drafted upgrades change thrust, firing cadence, shell damage and reserves within their promised scope', () => {
  function withUpgrade(upgrade) {
    const world = start()
    const run = world.expedition
    run.cleared = 1
    run.choosing = true
    run.stages[0].choices = [upgrade]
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
  assert.equal(reserve.lives, normal.lives + 1)
  assert.equal(reserve.bombs, normal.bombs + 1)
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
  overclock.activateWeapon('lightning')
  const base = start()
  base.activateWeapon('lightning')
  assert.ok(Math.abs(overclock.weaponTimer / base.weaponTimer - 1.4) < 1e-8)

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
    const boss = world.expedition.boss = new BossFight(kind, '#ff48ed', 1)
    boss.layout(world.width, world.height, 1)
    assert.ok(boss.parts.length >= 2, `${kind} has articulated sub-parts`)
    boss.phase = 'warning'
    boss.timer = 0.01
    world.update(1 / 60, idle)
    // Advancing into strike emits geometric projectiles for non-lance bosses immediately, and mid-dash for lance.
    for (let i = 0; i < 25; i++) world.update(1 / 60, idle)
    assert.ok(boss.bullets.length > 0 || kind === 'lance', `${kind} fires geometric projectiles`)

    // Destroying all sub-parts drops weapon pickups and staggers the boss core open.
    boss.phase = 'warning'
    boss.timer = 1.2
    const initialCore = boss.health
    for (const part of boss.parts) {
      part.health = 1
      world.bullets = [{ x: part.x, y: part.y, radius: 4, vx: 100, vy: 0, angle: 0, life: 1, kind: 'bullet', source: 'player', target: null }]
      world.resolveCollisions()
    }
    assert.equal(boss.livingParts, 0)
    assert.equal(boss.phase, 'open')
    assert.equal(boss.armorBroken, true)
    assert.ok(boss.health < initialCore, 'breaking parts splashes damage into core HP')
    assert.ok(world.weaponPickups.some((p) => !p.dead), 'destroying boss parts drops a weapon pickup')

    // Rendering every geometric boss in instanced & direct modes succeeds cleanly.
    const r = new VectorRenderer(8192, true)
    r.begin()
    r.setBlendMode('additive')
    drawBoss(r, boss, 2.4)
    assert.ok(r.instanceCount > 15, `${kind} emits rich geometric primitives`)
    assert.ok(r.expand() > 0)
  }
})
