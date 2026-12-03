'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  BOMB_AWARD_MILESTONES,
  EXTRA_LIFE_MILESTONES,
  GAME_MODES,
  GeometryWorld,
  MAX_BOMBS,
  MAX_LIVES,
  MAX_MULTIPLIER,
  ONSCREEN_SPAWN_GRACE,
  START_BOMBS,
  weaponTier
} = require('../assets/scripts/simulation.ts')

const FRAME = 1 / 60
// One tick longer than a manifest's telegraph.
const GRACE_ELAPSED = ONSCREEN_SPAWN_GRACE + 0.05

function fresh(mode) {
  const world = new GeometryWorld()
  world.resize(720, 1558, 2)
  world.reset(mode)
  world.consumeEvents()
  return world
}

// ---------------------------------------------------------------- The modes

test('active modes initialize with their starting inventory', () => {
  assert.deepEqual([...GAME_MODES], ['expedition', 'survival'])
  for (const mode of GAME_MODES) {
    const world = fresh(mode)
    assert.equal(world.mode, mode)
    assert.equal(world.bombs, START_BOMBS, `${mode}: bomb count matches mode rules`)
  }
})

// ------------------------------------------------------------ Spawn fairness

test('a telegraph that completes under the ship keeps waiting, but not forever', () => {
  const world = fresh('survival')
  const enemy = world.spawnEnemyOnscreen('grunt')
  assert.equal(enemy.spawnTimer, ONSCREEN_SPAWN_GRACE)
  enemy.x = world.player.x
  enemy.y = world.player.y
  const origin = { x: enemy.x, y: enemy.y }

  world.updateEnemies(GRACE_ELAPSED)
  assert.ok(enemy.spawnTimer > 0, 'the enemy stays immaterial while the ship sits on it')
  assert.deepEqual({ x: enemy.x, y: enemy.y }, origin)
  world.player.invulnerable = 0
  world.resolveCollisions()
  assert.equal(world.player.alive, true, 'an immaterial enemy cannot collide')

  // Leaving the footprint lets it materialize on the next tick.
  world.player.x = 900
  world.updateEnemies(0.21)
  assert.equal(enemy.spawnTimer, 0)

  // Camping the spot delays it by about one second, never more.
  const camper = fresh('survival')
  const stubborn = camper.spawnEnemyOnscreen('grunt')
  stubborn.x = camper.player.x
  stubborn.y = camper.player.y
  let waited = 0
  while (stubborn.spawnTimer > 0 && waited < 5) {
    camper.updateEnemies(FRAME)
    waited += FRAME
  }
  assert.ok(waited > 1.9 && waited < 2.2, `camping delayed materialization by ${waited.toFixed(2)}s`)
})

// --------------------------------------------------------- Awards and tiers

test('bombs restock on an escalating difficulty curve up to five', () => {
  const world = fresh('survival')
  assert.equal(world.bombs, START_BOMBS)
  world.score = BOMB_AWARD_MILESTONES[0] - 1
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.bombs, START_BOMBS + 1)
  assert.equal(world.events.filter((event) => event.kind === 'award').length, 1)
  // Staying below the second escalating milestone must NOT award a second bomb.
  world.score = BOMB_AWARD_MILESTONES[1] - 100
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.bombs, START_BOMBS + 1)
  // Crossing high milestones fills up to MAX_BOMBS and caps there.
  world.score = 20000000
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.bombs, MAX_BOMBS, 'the rack never exceeds five')
  assert.equal(world.events.filter((event) => event.kind === 'award').length, MAX_BOMBS - START_BOMBS, 'no award event once full')
})

test('extra lives arrive on a steep escalating curve and stop at five', () => {
  const world = fresh('survival')
  world.score = EXTRA_LIFE_MILESTONES[0] - 1
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.lives, 4)
  // Staying well below the second milestone (5M) does not award another life.
  world.score = EXTRA_LIFE_MILESTONES[1] - 1000
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.lives, 4)
  world.score = 60000000
  world.killEnemy(world.spawnEnemy('wanderer', 300, 0))
  assert.equal(world.lives, MAX_LIVES)
})

test('expedition restocks bombs on score milestones and skips endless extra lives', () => {
  const expedition = fresh('expedition')
  expedition.score = 20000000
  expedition.killEnemy(expedition.spawnEnemy('wanderer', 300, 0))
  assert.equal(expedition.bombs, MAX_BOMBS, 'expedition still restocks bombs')
  assert.equal(expedition.events.filter((event) => event.kind === 'reward').length, 0)
})

test('weapon tiers follow the 5-tier score milestones', () => {
  assert.equal(weaponTier(0), 1)
  assert.equal(weaponTier(9999), 1)
  assert.equal(weaponTier(10000), 2)
  assert.equal(weaponTier(44999), 2)
  assert.equal(weaponTier(45000), 3)
  assert.equal(weaponTier(139999), 3)
  assert.equal(weaponTier(140000), 4)
  assert.equal(weaponTier(349999), 4)
  assert.equal(weaponTier(350000), 5)
})

test('the multiplier grows +1 per geom like Geometry Wars 2 without the old 25 cap', () => {
  const world = fresh('survival')
  for (let index = 0; index < 250; index += 1) {
    world.spawnGeoms(0, 0, 1)
    const geom = world.geoms[world.geoms.length - 1]
    geom.x = world.player.x
    geom.y = world.player.y
    world.updateGeoms(FRAME)
    world.cleanup()
  }
  assert.equal(world.multiplier, 251)
  assert.equal(MAX_MULTIPLIER, 999)
})
