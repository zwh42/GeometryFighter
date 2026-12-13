'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { BossFight, BOSS_NAMES, MAX_BOSS_BULLETS } = require('../assets/scripts/boss-run.ts')
const { GeometryWorld, MAX_LIVE_ENEMIES, SPAWN_MIN_DISTANCE } = require('../assets/scripts/simulation.ts')

function arena() {
  const w = new GeometryWorld()
  w.resize(720, 1280, 1)
  w.reset(831)
  return w
}

const right = { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, independentAim: false }
const player = { x: 0, y: -220, vx: 0, vy: 0 }

function fight(kind, stage = 0) {
  const boss = new BossFight(kind, '#fff', stage)
  boss.layout(720, 1280, 1)
  boss.update(1.21, player, 720, 1280)
  return boss
}

test('the flight path selects an actual severable segment, while approaching the nose selects the head', () => {
  const w = arena()
  const snake = w.spawnEnemy('snake', 150, 114, false)
  snake.segments = Array.from({ length: 11 }, (_, i) => ({ x: 150, y: 95 - i * 19, angle: Math.PI / 2 }))
  snake.spawnTimer = 0
  w.updatePlayer(1 / 60, right)
  assert.equal(w.aimTarget, snake.segments[5])
  assert.ok(w.bullets.some(b => b.angle === 0))
  for (let i = 0; i < 12; i++) {
    w.updateBullets(1 / 60)
    w.resolveCollisions()
  }
  assert.equal(snake.segments.length, 5)
  assert.equal(w.aimedSegment, null)
  assert.equal(w.enemies[1].segments.length, 4)
  w.player.y = 150
  w.updatePlayer(1 / 60, right)
  assert.equal(w.aimTarget, snake)
})

test('a distant head does not make an in-range tail untargetable', () => {
  const w = arena()
  const snake = w.spawnEnemy('snake', 620, 0, false)
  snake.spawnTimer = 0
  snake.segments = [{ x: 520, y: 0, angle: 0 }, { x: 500, y: 0, angle: 0 }]
  w.updatePlayer(1 / 60, right)
  assert.equal(w.aimTarget, snake.segments[1])
})

test('boss lock holds through jitter, switches on deliberate movement and always takes the open core', () => {
  const w = arena()
  const b = w.expedition.boss = fight('rift')
  const [left, rightPart] = b.parts
  Object.assign(left, { x: -90, y: 100 })
  Object.assign(rightPart, { x: 90, y: 100 })
  w.aimTarget = left
  w.player.x = 2
  assert.equal(w.selectKitingTarget(0), left)
  w.player.x = 75
  assert.equal(w.selectKitingTarget(0), rightPart)
  b.phase = 'open'
  assert.equal(w.selectKitingTarget(0), b)
})

test('clock rotates live beams, spiral sends two offset blooms and a stagger cancels the second', () => {
  const clock = fight('clock')
  clock.update(clock.timer, player, 720, 1280)
  const x = clock.hazards[0].bx
  clock.update(0.45, player, 720, 1280)
  assert.notEqual(clock.hazards[0].bx, x)
  for (const cancel of [true, false]) {
    const b = fight('spiral')
    b.update(b.timer, player, 720, 1280)
    const count = b.bullets.length
    const first = b.bullets[0].angle
    assert.ok(count > 0)
    if (cancel) b.staggerOpen()
    for (let i = 0; i < 45; i++) b.update(1 / 60, player, 720, 1280)
    assert.equal(b.bullets.length, cancel ? 0 : count * 2)
    if (!cancel) assert.notEqual(b.bullets[count].angle, first)
  }
})

test('all late bosses keep a readable warning and bounded projectile count', () => {
  for (const kind of Object.keys(BOSS_NAMES)) {
    const early = fight(kind)
    const late = fight(kind, 60)
    assert.ok(late.timer >= 0.85 && late.timer <= early.timer, kind)
    late.health *= 0.45
    for (let frame = 0; frame < 900; frame++) {
      late.update(1 / 60, player, 720, 1280)
      assert.ok(late.bullets.length <= MAX_BOSS_BULLETS)
      assert.ok(late.hazards.every(h => Number.isFinite(h.ax + h.ay + h.bx + h.by)))
    }
  }
})

test('mixed formations enter in order, respect clearance and keep the pouncer windup', () => {
  const w = arena()
  w.elapsed = 120
  for (const [a, b] of [['snake','pouncer'], ['flanker','interceptor'], ['repulsar','grunt'], ['blackhole','weaver']]) {
    w.enemies.length = 0
    w.spawnSequence = 7
    w.spawnWave()
    const lead = w.enemies.find(e => e.kind === a)
    const support = w.enemies.find(e => e.kind === b)
    assert.ok(lead && support, a)
    assert.ok(support.spawnTimer > lead.spawnTimer)
    assert.ok(w.enemies.every(e => Math.hypot(e.x, e.y) >= SPAWN_MIN_DISTANCE))
    if (b === 'pouncer') {
      w.updateEnemies(support.spawnTimer)
      assert.equal(support.age, 0)
    }
  }
  w.elapsed = 500
  w.enemies.length = 0
  while (w.enemies.length < MAX_LIVE_ENEMIES - 3) w.spawnEnemy('grunt', 310, 240)
  w.spawnSequence = 7
  w.spawnWave()
  assert.equal(w.enemies.length, MAX_LIVE_ENEMIES)
})

test('late drafts always include a fresh choice after all utility caps are reached', () => {
  const run = arena().expedition
  for (const k of Object.keys(run.upgrades)) run.upgrades[k] = 100
  let previous = []
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const cards = run.options(true, true, previous)
    assert.equal(new Set(cards).size, 2)
    assert.ok(cards.some(c => !previous.includes(c)))
    cards.forEach(c => seen.add(c))
    previous = cards
  }
  assert.deepEqual([...seen].sort(), ['breach', 'close', 'focus', 'power', 'rage', 'salvage'])
})

test('range builds use the same target center as the reticle even on large cores', () => {
  for (const [distance, damage] of [[160, 1.3], [161, 1], [319, 1], [320, 1.25]]) {
    const w = arena()
    const boss = w.expedition.boss = fight('rift')
    Object.assign(boss, { x: distance, y: 0, phase: 'open', parts: [] })
    Object.assign(w.expedition.upgrades, { close: 1, focus: 1 })
    w.bullets.push({ x: distance - 24, y: 0, radius: 3, vx: 1, vy: 0, angle: 0, life: 1, kind: 'bullet', source: 'player' })
    w.resolveCollisions()
    assert.ok(Math.abs(boss.maxHealth - boss.health - damage) < 1e-7)
  }
})
