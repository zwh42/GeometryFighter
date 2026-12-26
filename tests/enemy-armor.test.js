'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { BLACKHOLE_ERUPT_PROTONS, GeometryWorld, SPINNER_CHILD_COUNT } = require('../assets/scripts/simulation.ts')
const { sampleDifficulty } = require('../assets/scripts/progression.ts')

function worldAt(seconds, random = 0) {
  const world = new GeometryWorld()
  world.reset()
  world.elapsed = seconds
  world.random = () => random
  return world
}

test('durability grows at interval boundaries, slows after 195 seconds, and never heals existing enemies', () => {
  for (const [time, bonus] of [[0, 0], [64.99, 0], [65, 1], [129.99, 1], [130, 2], [195, 3], [290, 4], [3600, 38]]) {
    const world = worldAt(time, 0.99)
    for (const [kind, base] of [['grunt',1],['snake',2],['repulsar',2],['blackhole',12]]) {
      const enemy = world.spawnEnemy(kind, 300, 400)
      assert.equal(enemy.health, base + bonus)
      assert.equal(enemy.maxHealth, enemy.health)
    }
  }
  const world = worldAt(65, 0.99)
  const survivor = world.spawnEnemy('grunt', 300, 400)
  survivor.health = 1
  world.elapsed = 600
  world.updateEnemies(0)
  assert.equal(survivor.health, 1)
  assert.equal(survivor.maxHealth, 2)
  world.reset()
  assert.equal(world.spawnEnemy('grunt', 300, 400).health, 1)
})

test('armor is absent before 42 seconds, rare afterwards, capped at three live enemies and excluded from black holes', () => {
  assert.equal(worldAt(41.999).spawnEnemy('grunt', 300, 400).armored, false)
  assert.equal(worldAt(42, 0.0549).spawnEnemy('grunt', 300, 400).armored, true)
  assert.equal(worldAt(42, 0.055).spawnEnemy('grunt', 300, 400).armored, false)
  const out = {}
  sampleDifficulty(3600, out)
  assert.equal(out.armoredChance, 0.11)
  const world = worldAt(180)
  for (let i = 0; i < 10; i++) world.spawnEnemy('grunt', 300, 400)
  assert.equal(world.enemies.filter(e => e.armored).length, 3)
  world.killEnemy(world.enemies[0])
  assert.equal(world.spawnEnemy('grunt', 300, 400).armored, true)
  assert.equal(world.enemies.filter(e => !e.dead && e.armored).length, 3)
  assert.equal(world.spawnEnemy('blackhole', -300, 400).armored, false)
})

test('armored motion remains much slower through difficulty growth and incoming-fire dodges', () => {
  const world = worldAt(45)
  const armor = world.spawnEnemy('weaver', 300, 0)
  const normal = world.spawnEnemy('weaver', -300, 0, false)
  armor.spawnTimer = normal.spawnTimer = 0
  for (const elapsed of [45,120,600]) {
    world.elapsed = elapsed
    world.updateEnemies(0)
    assert.ok(Math.abs(armor.speed / normal.speed - 0.38) < 1e-12)
    armor.x = 300
    armor.y = 0
    armor.vx = armor.vy = 0
    world.bullets = [{ x: 230, y: 0, vx: 600, vy: 0, life: 1, source: 'player' }]
    assert.equal(world.dodgeIncomingFire(armor), true)
    world.updateEnemies(1 / 60)
    assert.ok(Math.hypot(armor.vx, armor.vy) <= armor.speed + 1e-10)
    assert.ok(Math.hypot(armor.x - 300, armor.y) <= armor.speed / 60 + 1e-10)
  }
})

test('armor obeys spawn grace, takes one damage per shot and dies only on its last hit', () => {
  const world = worldAt(45)
  const enemy = world.spawnEnemy('grunt', 200, 0)
  assert.equal(enemy.health, 6)
  const shoot = () => {
    world.bullets = [{
      x: 200, y: 0, previousX: 200, previousY: 0, vx: 1, vy: 0,
      radius: 3, life: 1, angle: 0, source: 'player'
    }]
    world.resolveCollisions()
  }
  shoot()
  assert.equal(enemy.health, 6)
  enemy.spawnTimer = 0
  world.updateEnemies(0)
  for (let hit = 1; hit <= 6; hit++) {
    shoot()
    assert.equal(enemy.health, 6 - hit)
    assert.equal(enemy.dead, hit === 6)
    world.resolveCollisions()
    assert.equal(enemy.health, 6 - hit)
  }
  assert.equal(world.kills, 1)
  assert.equal(world.score, 100)
})

test('armored spinner children and eruption Protons stay unarmored', () => {
  const world = worldAt(130)
  const parent = world.spawnEnemy('spinner', 200, 0)
  assert.equal(parent.armored, true)
  assert.equal(parent.health, 9)
  world.killEnemy(parent)
  const children = world.enemies.filter(e => !e.dead)
  assert.equal(children.length, SPINNER_CHILD_COUNT)
  for (const child of children) {
    assert.equal(child.armored, false)
    assert.equal(child.health, 3)
    assert.equal(child.spawnGrace, 0.32)
    assert.equal(child.splitGeneration, 1)
    assert.ok(child.speed > parent.speed * 2)
  }
  world.eruptBlackhole(world.spawnEnemy('blackhole', -300, 400))
  const protons = world.enemies.filter(e => e.kind === 'proton')
  assert.equal(protons.length, BLACKHOLE_ERUPT_PROTONS)
  assert.ok(protons.every(e => !e.armored && e.health === 1 && e.spawnTimer === 0.25))
})

test('a repulsar never stacks armor and the sixth frontal contact in one volley hits the hull', () => {
  const w = worldAt(130)
  const e = w.spawnEnemy('repulsar', 0, 0)
  assert.equal(e.armored, false)
  e.angle = e.spawnTimer = 0
  w.bullets = Array.from({ length: 6 }, () => ({
    x: 12, y: 0, previousX: 30, previousY: 0, sweepPending: true,
    vx: -800, vy: 0, angle: Math.PI, life: 1, radius: 4, source: 'player'
  }))
  w.resolveCollisions()
  assert.equal(w.events.filter(event => event.kind === 'deflect').length, 5)
  assert.equal(e.health, e.maxHealth - 1)
  assert.equal(e.shieldHits, 0)
  const shot = { x: 90, y: 0, vx: -800, vy: 0, angle: Math.PI, life: 1, radius: 4 }
  w.bullets = [shot]
  w.updateBullets(0.01)
  assert.equal(shot.vx, -800)
})
