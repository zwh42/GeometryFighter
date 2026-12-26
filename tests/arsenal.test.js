'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  GAME_MODES,
  GeometryWorld,
  MAX_MULTIPLIER,
  ONSCREEN_SPAWN_GRACE,
  weaponTier
} = require('../assets/scripts/simulation.ts')

const FRAME = 1 / 60
// One tick longer than a manifest's telegraph.
const GRACE_ELAPSED = ONSCREEN_SPAWN_GRACE + 0.05

function fresh() {
  const world = new GeometryWorld()
  world.resize(720, 1558, 2)
  world.reset(7)
  world.consumeEvents()
  return world
}

// ---------------------------------------------------------------- The modes

test('only expedition is available and initialize with five hull points', () => {
  assert.deepEqual([...GAME_MODES], ['expedition'])
  const world = fresh()
  assert.equal(world.mode, 'expedition')
  assert.equal(world.hull, 5)
  assert.ok(world.expedition)
})

test('a telegraph that completes under the ship keeps waiting, but not forever', () => {
  const world = fresh()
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
  const camper = fresh()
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

test('the multiplier grows every fragment to ×50 and every twelve thereafter', () => {
  const world = fresh()
  for (let index = 0; index < 250; index += 1) {
    world.spawnGeoms(0, 0, 1)
    const geom = world.geoms[world.geoms.length - 1]
    geom.x = world.player.x
    geom.y = world.player.y
    world.updateGeoms(FRAME)
    world.cleanup()
    if (index === 48 || index === 59) assert.equal(world.multiplier, 50)
    if (index === 60) assert.equal(world.multiplier, 51)
  }
  assert.equal(world.multiplier, 66)
  assert.equal(MAX_MULTIPLIER, 999)
})
