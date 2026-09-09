'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, normalizeInto, snakeSegmentRadius, SPAWN_MIN_DISTANCE, MAX_SUPPLIES, MAX_GEOMS, MAX_MULTIPLIER, DEADLINE_SECONDS } = require('../assets/scripts/simulation.ts')
const { ENEMY_ART_COLOR, SUPER_EVENT_ART, SUPER_WEAPON_ART } = require('../assets/scripts/design-tokens.ts')

test('normalizeInto reuses caller storage for hot-loop vectors', function () {
  // Given: caller-owned storage used repeatedly by the simulation hot path.
  const output = { x: 99, y: -99 }

  // When: a vector is normalized into that storage.
  const result = normalizeInto(3, 4, output)

  // Then: no replacement object is created and the normalized value is correct.
  assert.strictEqual(result, output)
  assert.deepEqual(output, { x: 0.6, y: 0.8 })
})

test('smart bomb has no remaining simulation inventory or action surface', function () {
  // Given: a freshly reset world after the secondary action was removed.
  const world = new GeometryWorld()
  world.reset()

  // When: the public gameplay surface is inspected.
  const hasInventory = 'bombs' in world
  const hasAction = 'useBomb' in world

  // Then: neither a finite bomb inventory nor an activation action remains.
  assert.equal(hasInventory, false)
  assert.equal(hasAction, false)
})

test('timed super supplies require eight hits and activate their stored effect', () => {
  const world = new GeometryWorld()
  world.reset()
  world.supplyClock = 0
  world.update(0.016, idleControls())
  assert.equal(world.supplies.length, 1)
  const supply = world.supplies[0]
  supply.effect = 'overload'
  supply.spawnTimer = 0
  for (let hit = 0; hit < 8; hit += 1) {
    world.bullets.push(movingBullet(supply.x, supply.y, 0, 0))
    world.resolveCollisions()
    assert.equal(world.overloadTimer, hit < 7 ? 0 : 6)
  }
  assert.equal(supply.dead, true)
  assert.equal(supply.health, 0)
  assert.equal(world.overloadTimer, 6)
})

test('score milestones preserve points and cannot bypass the supply clock', () => {
  const world = new GeometryWorld()
  world.reset()
  world.score = 99900
  const clock = world.supplyClock
  world.killEnemy(world.spawnEnemy('grunt',120,0))
  assert.equal(world.score,100000)
  assert.equal(world.supplies.length,0)
  assert.equal(world.supplyClock,clock)
  assert.equal('bombs' in world,false)
})

test('an occupied supply slot cannot refresh its life or overwrite its eighth-hit reward', () => {
  const world = new GeometryWorld()
  world.reset()
  const supply = world.spawnSupply(100,0,'overload')
  world.updateSupplies(2)
  supply.spawnTimer = 0
  for (let hit = 0; hit < 7; hit += 1) {
    world.bullets.push(movingBullet(100,0,0,0))
    world.resolveCollisions()
  }
  const before = {...supply}
  assert.strictEqual(world.spawnSupply(-100,0,'allies'),supply)
  world.score = 99900
  world.killEnemy(world.spawnEnemy('grunt',240,0))
  assert.equal(world.supplies.length,MAX_SUPPLIES)
  assert.equal(MAX_SUPPLIES,1)
  assert.deepEqual(supply,before)
  world.bullets.push(movingBullet(100,0,0,0))
  world.resolveCollisions()
  assert.equal(world.overloadTimer,6)
  assert.equal(world.events.filter(e => e.kind === 'super').length,1)
})

test('expired supplies release the slot but start a new waiting period', () => {
  const world = new GeometryWorld()
  world.reset()
  const expired = world.spawnSupply(0,100,'overload')
  expired.life = 0
  world.updateSupplies(0)
  assert.equal(expired.dead,true)
  assert.ok(world.supplyClock >= 30 && world.supplyClock <= 42)
  assert.ok(world.supportCooldown >= 24)
  world.cleanup()
  world.update(0.034,idleControls())
  assert.equal(world.supplies.length,0)
  world.supplyClock = world.supportCooldown = 0
  world.update(0.034,idleControls())
  assert.equal(world.supplies.length,1)
  assert.notStrictEqual(world.supplies[0],expired)
  assert.equal(world.supplies[0].health,8)
  assert.ok(world.supplies[0].spawnTimer > 0)
})

test('collecting a supply and crossing a score milestone in one volley cannot chain rewards', () => {
  const world = new GeometryWorld()
  world.reset()
  world.score = 99900
  const supply = world.spawnSupply(100,0,'overload')
  supply.spawnTimer = 0
  supply.health = 1
  const enemy = world.spawnEnemy('grunt',240,0)
  enemy.spawnTimer = 0
  world.bullets.push(movingBullet(100,0,0,0),movingBullet(240,0,0,0),movingBullet(0,0,0,0))
  world.resolveCollisions()
  assert.equal(supply.dead,true)
  assert.strictEqual(world.supplies[0],supply)
  assert.equal(world.supplies.filter(s => !s.dead).length,0)
  assert.equal(world.bullets[2].life,1)
  assert.equal(world.overloadTimer,6)
  assert.equal(world.score,100000)
  assert.ok(world.supportCooldown >= 30)
})

test('large score catch-up awards extra lives without generating a stockpile of supers', () => {
  const world = new GeometryWorld()
  world.reset()
  world.score = 17000000
  world.killEnemy(world.spawnEnemy('grunt',100,0))
  assert.equal(world.score,17000100)
  assert.equal(world.lives,3 + Math.floor(world.score / 75000))
  assert.equal(world.supplies.length,0)
  assert.equal(world.events.filter(e => e.kind === 'supply').length,0)
})

test('a long reward loop keeps crystals bounded and never generates kill-based supplies', () => {
  const world = new GeometryWorld()
  world.reset()
  let expectedScore = 0
  for (let kill = 0; kill < 1000; kill += 1) {
    const enemy = world.spawnEnemy('blackhole',0,0)
    expectedScore += enemy.value * world.multiplier
    world.killEnemy(enemy)
    world.updateGeoms(0)
    world.updateSupplies(0.1)
    assert.equal(world.events.filter(e => e.kind === 'supply').length,0)
    world.consumeEvents()
    world.cleanup()
    assert.equal(world.supplies.length,0)
    assert.ok(world.geoms.length <= MAX_GEOMS)
    assert.ok(world.multiplier <= MAX_MULTIPLIER)
    assert.equal(world.enemies.length,0)
  }
  assert.equal(world.score,expectedScore)
  assert.equal(world.geomTotal,4000)
  assert.equal(world.multiplier,MAX_MULTIPLIER)
})

test('historical supers retain distinct effects but reject overlapping activations', () => {
  const world = new GeometryWorld()
  world.reset()
  const first = world.spawnEnemy('grunt',100,0)
  const second = world.spawnEnemy('weaver',140,0)
  assert.equal(world.activateSuperWeapon('detonation'),true)
  assert.ok(first.selfDestruct > 0)
  assert.ok(second.selfDestruct > first.selfDestruct)
  assert.equal(world.activateSuperWeapon('allies'),false)
  assert.equal(world.allies.length,0)
  world.reset()
  assert.equal(world.activateSuperWeapon('allies'),true)
  assert.equal(world.allies.length,2)
  assert.ok(world.allies.every(ally => ally.life === 8))
  assert.equal(world.activateSuperWeapon('overload'),false)
  assert.equal(world.overloadTimer,0)
  world.reset()
  assert.equal(world.activateSuperWeapon('overload'),true)
  assert.equal(world.overloadTimer,6)
  assert.equal('bombs' in world,false)
})

test('overdrive fires a nine-lane barrage of dedicated energy pulses', function () {
  // Given: an active overdrive super weapon with an empty projectile field.
  const world = new GeometryWorld()
  world.reset()
  world.bullets.length = 0
  world.overloadTimer = 8

  // When: one volley is fired.
  world.fire(0)

  // Then: all nine lanes use the overload visual kind instead of arrow-like standard bolts.
  assert.equal(world.bullets.length, 9)
  assert.ok(world.bullets.every(function (bullet) { return bullet.kind === 'overload' }))
})

test('destroying a spinner does not grant or refresh homing missiles', () => {
  for (const remaining of [0,1.5]) {
    const world = new GeometryWorld()
    world.reset()
    world.missileTimer = remaining
    const spinner = world.spawnEnemy('spinner',40,0)
    spinner.spawnTimer = 0
    world.bullets.push(movingBullet(40,0,0,0))
    world.resolveCollisions()
    assert.equal(world.missileTimer,remaining)
    assert.equal(world.events.some(e => e.text.includes('MISSILE')),false)
    world.fire(0)
    assert.equal(world.bullets.at(-1).kind,remaining ? 'missile' : 'bullet')
  }
})

test('crowded collision broad phase avoids scanning every enemy for every bullet', function () {
  // Given: 100 enemies far from 180 live bullets, with radius access counting candidate checks.
  const world = crowdedWorld('grunt')
  let checks = 0
  for (const enemy of world.enemies) {
    const radius = enemy.radius
    Object.defineProperty(enemy, 'radius', {
      configurable: true,
      get: function () { checks += 1; return radius },
      set: function () {}
    })
  }

  // When: projectile collisions are resolved.
  world.resolveCollisions()

  // Then: a local broad phase replaces the previous 18,000 radius checks.
  assert.ok(checks < 1000, `expected fewer than 1000 candidate checks, got ${checks}`)
})

test('bullet forces scan a filtered repulsar list once per frame', function () {
  // Given: a crowded wave containing no repulsars.
  const world = crowdedWorld('grunt')
  let kindReads = 0
  for (const enemy of world.enemies) {
    const kind = enemy.kind
    Object.defineProperty(enemy, 'kind', {
      configurable: true,
      get: function () { kindReads += 1; return kind },
      set: function () {}
    })
  }

  // When: all bullets update for one frame.
  world.updateBullets(0)

  // Then: enemies are classified once instead of 100 times per projectile.
  assert.ok(kindReads < 500, `expected fewer than 500 kind reads, got ${kindReads}`)
})

test('cleanup compacts entity arrays without replacing their backing storage', function () {
  // Given: live and expired entities in arrays observed by the renderer.
  const world = new GeometryWorld()
  world.reset()
  world.bullets.push({ x: 0, y: 0, vx: 0, vy: 0, angle: 0, life: 1, radius: 3 })
  world.bullets.push({ x: 0, y: 0, vx: 0, vy: 0, angle: 0, life: 0, radius: 3 })
  const liveEnemy = world.spawnEnemy('grunt', 100, 100)
  const deadEnemy = world.spawnEnemy('grunt', 120, 100)
  deadEnemy.dead = true
  const bullets = world.bullets
  const enemies = world.enemies

  // When: expired objects are removed.
  world.cleanup()

  // Then: the arrays are reused and only live objects remain.
  assert.strictEqual(world.bullets, bullets)
  assert.strictEqual(world.enemies, enemies)
  assert.deepEqual(world.bullets, [bullets[0]])
  assert.deepEqual(world.enemies, [liveEnemy])
})

test('spawnWave admits a 100th live enemy without exceeding the measured budget', function () {
  // Given: a maximum-difficulty world with 99 live enemies.
  const world = new GeometryWorld()
  world.reset()
  world.elapsed = 1000
  world.events.length = 0
  for (let index = 0; index < 99; index += 1) world.spawnEnemy('grunt', -300 + index * 5, 240)

  // When: the next wave batch is requested.
  world.spawnWave()

  // Then: the higher density limit admits exactly one more enemy.
  assert.equal(world.enemies.length, 100)
})

test('fire bends a volley toward a live target inside the assistance cone', function () {
  // Given: a target close to, but not centered on, the player's firing direction.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  const target = world.spawnEnemy('grunt', 200, 30)
  target.spawnTimer = 0

  // When: the player fires straight to the right.
  world.fire(0)

  // Then: the launch direction is corrected to the selected target once.
  assert.ok(Math.abs(world.bullets[0].angle - Math.atan2(30, 200)) < 1e-9)
})

test('fire preserves player direction when every target is outside the assistance cone', function () {
  // Given: a target beyond the visible 52-degree forward assistance sector.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  const target = world.spawnEnemy('grunt', 200, 110)
  target.spawnTimer = 0

  // When: the player fires straight to the right.
  world.fire(0)

  // Then: aim assistance does not take over the player's chosen direction.
  assert.equal(world.bullets[0].angle, 0)
})

test('resolveCollisions forgives a four-pixel near miss', function () {
  // Given: a bullet passing four pixels beyond the visible collision radii.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  const target = world.spawnEnemy('grunt', 100, 0)
  target.spawnTimer = 0
  world.bullets.push({ x: 82, y: 0, vx: 0, vy: 0, angle: 0, life: 1, radius: 3 })

  // When: projectile collisions are resolved.
  world.resolveCollisions()

  // Then: the near miss counts as a hit without enlarging player collision damage.
  assert.equal(target.dead, true)
})

test('continuous automatic fire remains inside the mobile projectile budget', function () {
  // Given: a long burst at the highest weapon tier.
  const world = new GeometryWorld()
  world.reset()
  world.score = 60000
  world.events.length = 0

  // When: enough volleys are requested to exceed any legitimate on-screen lifetime.
  for (let volley = 0; volley < 100; volley += 1) world.fire(0)

  // Then: collision and rendering work stay within the production mobile ceiling.
  assert.equal(world.bullets.length, 180)
})

test('enemy colors match the video reference palette and retain super-event colors', function () {
  // Given: the production world and the updated red repulsar palette.
  const world = new GeometryWorld()
  const expected = {
    wanderer: '#9d61ff',
    grunt: '#43f6ff',
    weaver: '#73ff80',
    spinner: '#ff48ed',
    snake: '#ffe45c',
    repulsar: '#ff6658',
    blackhole: '#ff506d'
  }

  // Then: live enemy and super-effect colors retain the reviewed palette.
  assert.deepEqual(ENEMY_ART_COLOR, expected)
  assert.deepEqual(SUPER_EVENT_ART, {
    detonation: '#ff6d77', overload: '#fff36a', allies: '#43f6ff', missiles: '#ff9f2f', mothership: '#ae97ff', shield: '#73ff80'
  })
  assert.equal(SUPER_WEAPON_ART.glow, '#bcff49')
  for (const [kind, color] of Object.entries(expected)) {
    assert.equal(world.enemyColor(kind), color)
  }

  const colors = []
  for (const effect of ['detonation','overload','allies','missiles','mothership','shield']) {
    world.reset()
    world.consumeEvents()
    world.activateSuperWeapon(effect)
    colors.push(world.consumeEvents()[0].color)
  }
  assert.deepEqual(colors,Object.values(SUPER_EVENT_ART))
})

test('kills drop magnetized geoms that raise the multiplier and reset on death', function () {
  // Given: six grunts destroyed near the player.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  for (let index = 0; index < 6; index += 1) {
    const enemy = world.spawnEnemy('grunt', 60 + index * 4, 0)
    enemy.spawnTimer = 0
    world.killEnemy(enemy)
  }
  assert.equal(world.geoms.length, 6)

  // When: the dropped crystals magnetize to the stationary player over time.
  let guard = 0
  while (world.geoms.some(function (geom) { return !geom.dead }) && guard < 2000) {
    world.updateGeoms(0.033)
    guard += 1
  }

  // Then: every geom is collected, the multiplier climbs, and death resets it.
  assert.equal(world.geomTotal, 6)
  assert.equal(world.multiplier, 2)
  assert.ok(world.events.some(function (event) { return event.kind === 'geom' }))
  world.player.invulnerable = 0
  world.loseLife()
  assert.equal(world.multiplier, 1)
  assert.equal(world.geomTotal, 0)
})

test('chain detonation clears enemies without dropping multiplier geoms', function () {
  // Given: three live grunts and the detonation super weapon.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  for (let index = 0; index < 3; index += 1) world.spawnEnemy('grunt', -120 + index * 90, 200)
  world.activateSuperWeapon('detonation')

  // When: the staggered self-destruct chain resolves.
  for (let step = 0; step < 40; step += 1) world.updateEnemies(0.05)

  // Then: every enemy is gone and no geoms entered the field.
  assert.ok(world.enemies.every(function (enemy) { return enemy.dead }))
  assert.equal(world.geoms.length, 0)
})

test('a fed black hole devours enemies and erupts into a grunt ring', function () {
  // Given: an active black hole with a wanderer drifting beside it.
  const world = new GeometryWorld()
  world.reset()
  world.events.length = 0
  world.enemies.length = 0
  const blackhole = world.spawnEnemy('blackhole', 220, 0)
  blackhole.spawnTimer = 0
  const snack = world.spawnEnemy('wanderer', 258, 0)
  snack.spawnTimer = 0

  // When: repeated frames pull the wanderer in while bullets feed the core.
  let guard = 0
  while (!blackhole.dead && guard < 4000) {
    world.bullets.push({ x: blackhole.x, y: blackhole.y, vx: 0, vy: 0, angle: 0, life: 1, radius: 3, kind: 'bullet', source: 'player' })
    world.updateEnemies(0.016)
    world.bullets.length = 0
    guard += 1
  }

  // Then: the snack is consumed for no score and the eruption spawns six grunts.
  assert.equal(blackhole.dead, true)
  assert.equal(snack.dead, true)
  assert.equal(world.score, blackhole.value * world.multiplier)
  const grunts = world.enemies.filter(function (enemy) { return enemy.kind === 'grunt' })
  assert.equal(grunts.length, 6)
  assert.ok(world.events.some(function (event) { return event.kind === 'super' && event.text === 'BLACK HOLE ERUPTED' }))
})

test('weavers sidestep approaching fire', function () {
  // Given: a weaver in the path of an incoming player bullet.
  const world = new GeometryWorld()
  world.reset()
  const weaver = world.spawnEnemy('weaver', 100, 0)
  weaver.spawnTimer = 0
  world.bullets.length = 0
  world.bullets.push({ x: 30, y: 0, vx: 790, vy: 0, angle: 0, life: 1, radius: 3, kind: 'bullet', source: 'player', target: null })

  // When: one enemy update observes the threat.
  world.updateEnemies(0.016)

  // Then: the weaver receives a lateral dodge impulse and enters cooldown.
  assert.ok(Math.abs(weaver.vy) > 100)
  assert.ok(weaver.dodgeTimer > 0)
})

test('geom collection caps the multiplier at the documented ceiling', function () {
  // Given: a long collection streak simulated directly through the economy.
  const world = new GeometryWorld()
  world.reset()

  // When: far more geoms than the ceiling are collected.
  for (let index = 0; index < 300; index += 1) {
    world.spawnGeoms(0, 0, 1)
    world.geoms[world.geoms.length - 1].x = world.player.x
    world.geoms[world.geoms.length - 1].y = world.player.y
    world.updateGeoms(0.016)
    world.cleanup()
  }

  // Then: the multiplier stops at the design ceiling.
  assert.equal(world.multiplier, 25)
})

test('a three-minute soak run keeps every interacting subsystem inside its budget', function () {
  // Given: a deterministic world driven by a circling one-thumb player.
  const world = new GeometryWorld()
  world.reset()
  const controls = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: true, start: false, pause: false }
  let heading = 0

  // When: three minutes of continuous play advance frame by frame.
  for (let frame = 0; frame < 60 * 180; frame += 1) {
    heading += 0.031
    controls.move.x = Math.cos(heading)
    controls.move.y = Math.sin(heading)
    world.update(1 / 60, controls)
    if (world.state !== 'playing') world.reset()
    assert.ok(world.enemies.length <= 100, `enemy budget exceeded at frame ${frame}`)
    assert.ok(world.geoms.length <= 91, `geom budget exceeded at frame ${frame}`)
    assert.ok(world.multiplier <= 25, `multiplier ceiling exceeded at frame ${frame}`)
    assert.ok(Number.isFinite(world.score) && world.score >= 0, `score corrupted at frame ${frame}`)
    world.consumeEvents()
  }

  // Then: the run survived, scored, and exercised the drop economy without drifting out of budget.
  assert.ok(world.score > 0 || world.kills > 0)
  assert.ok(world.geoms.length <= 90)
})

test('beat snapshots quantize spawn waves onto the eighth-note grid', function () {
  // Given: a playing world paced at two beats per second with the next boundary a quarter second away.
  const world = new GeometryWorld()
  world.reset()
  world.enemies.length = 0
  const beat = { secondsPerBeat: 0.5, nextBeatIn: 0.25, nextBeatIndex: 4100 }

  // When: frames advance until the opening wave fires on the aligned beat.
  for (let frame = 0; frame < 40 && world.enemies.length === 0; frame += 1) {
    world.update(0.016, idleControls(), beat)
  }

  // Then: the opening wave fired exactly once and the next wave lands on the grid.
  assert.equal(world.enemies.length, 1)
  assert.equal(world.spawnClock, 1)
})

test('downbeat landings spawn one extra enemy per opening batch', function () {
  const batches = [4100, 4101].map(function (nextBeatIndex) {
    const world = new GeometryWorld()
    world.reset()
    world.elapsed = 250
    world.enemies.length = 0
    world.beat = { secondsPerBeat: 0.5, nextBeatIn: 0.1, nextBeatIndex }

    // When: a wave spawns onto that grid position.
    world.spawnWave()
    return world.enemies.length
  })

  // Then: the downbeat batch grows by one over the plain beat batch.
  assert.equal(batches[0], batches[1] + 1)
})

test('runs without a beat keep the legacy jittered pacing', function () {
  // Given: a freshly reset world with no beat context (unmapped track or tests).
  const world = new GeometryWorld()
  world.reset()

  // When: the opening wave schedules the next one.
  world.spawnWave()

  // Then: the legacy interval-with-jitter band is preserved.
  assert.ok(world.spawnClock >= 0.2 * 0.78 - 1e-9)
  assert.ok(world.spawnClock <= 1.08 * 1.24 + 1e-9)
})

test('on-screen manifest spawns stay inside the arena and clear of the player', function () {
  // Given: a freshly reset world with the player resting at the origin.
  const world = new GeometryWorld()
  world.reset()
  world.enemies.length = 0

  // When: twenty enemies manifest on screen back to back.
  for (let index = 0; index < 20; index += 1) {
    const enemy = world.spawnEnemyOnscreen('grunt')
    const dx = enemy.x - world.player.x
    const dy = enemy.y - world.player.y
    const distance = Math.sqrt(dx * dx + dy * dy)
    const halfWidth = world.width * 0.5
    const halfHeight = world.height * 0.5
    const insideArena = Math.abs(enemy.x) <= halfWidth - 120 && Math.abs(enemy.y) <= halfHeight - 120

    // Then: in-arena manifests keep the documented berth and long telegraph,
    // and any fallback still comes from outside the arena.
    if (insideArena) {
      assert.ok(distance >= 380, `manifest at (${enemy.x.toFixed(0)}, ${enemy.y.toFixed(0)}) only ${distance.toFixed(0)} from player`)
      assert.equal(enemy.spawnTimer, 1)
      assert.equal(enemy.spawnGrace, 1)
    } else {
      assert.ok(
        Math.abs(enemy.x) >= halfWidth + 34 || Math.abs(enemy.y) >= halfHeight + 34,
        'fallback must come from outside the arena'
      )
    }
  }
})

test('manifest spawns ramp in only after the early game', function () {
  // Given: an early world far below the manifest threshold.
  const early = new GeometryWorld()
  early.reset()
  early.elapsed = 20
  for (let wave = 0; wave < 10; wave += 1) {
    early.enemies.length = 0
    early.spawnWave()
    for (const enemy of early.enemies) {
      assert.ok(
        Math.abs(enemy.x) >= early.width * 0.5 + 34 || Math.abs(enemy.y) >= early.height * 0.5 + 34,
        'early waves must only stream in from the edges'
      )
    }
  }

  // And: a late world well past it, where manifests carry the longer grace.
  const late = new GeometryWorld()
  late.reset()
  late.elapsed = 170
  let manifests = 0
  for (let wave = 0; wave < 10; wave += 1) {
    late.enemies.length = 0
    late.spawnWave()
    for (const enemy of late.enemies) {
      if (enemy.spawnGrace === 1) manifests += 1
    }
  }

  // Then: pressure builds inside the arena in the late game.
  assert.ok(manifests >= 1, `expected at least one manifest across 10 late waves, saw ${manifests}`)
})

test('edge spawns carry the standard short materializing grace', function () {
  // Given: a freshly reset world issuing a plain edge spawn.
  const world = new GeometryWorld()
  world.reset()
  const enemy = world.spawnEnemy('grunt')

  // Then: the materializing window is recorded alongside its countdown.
  assert.equal(enemy.spawnTimer, 0.45)
  assert.equal(enemy.spawnGrace, 0.45)
})

test('fast bullets hit the first enemy along their sweep regardless of insertion order', function () {
  const world = new GeometryWorld()
  world.reset()
  const far = world.spawnEnemy('grunt', 100, 0)
  const near = world.spawnEnemy('grunt', 0, 0)
  far.spawnTimer = 0
  near.spawnTimer = 0
  const bullet = movingBullet(-200, 0, 12000, 0)
  world.bullets.push(bullet)

  world.updateBullets(1 / 30)
  world.resolveCollisions()

  assert.equal(near.dead, true)
  assert.equal(far.dead, false)
  assert.equal(bullet.life, 0)
  assert.ok(Math.abs(bullet.x + 19) < 1e-9, 'impact stops at the first circle entry')
})

test('supply and enemy impacts compete by surface entry rather than iteration or center order', function () {
  for (const supplyRadius of [22, 40]) {
    const world = new GeometryWorld()
    world.reset()
    const enemy = world.spawnEnemy('grunt', 70, 0)
    const supply = world.spawnSupply(90, 0, 'overload')
    enemy.spawnTimer = 0
    supply.spawnTimer = 0
    supply.radius = supplyRadius
    world.bullets.push(movingBullet(-100, 0, 9000, 0))

    world.updateBullets(1 / 30)
    world.resolveCollisions()

    const supplyFirst = supplyRadius === 40
    assert.equal(enemy.dead, !supplyFirst)
    assert.equal(supply.health, supplyFirst ? 7 : 8)
  }
})

test('bullets finish their valid sweep on the frame they expire or leave the arena', function () {
  for (const expires of [true, false]) {
    const world = new GeometryWorld()
    world.reset()
    const enemy = world.spawnEnemy('grunt', expires ? 60 : 380, 0)
    enemy.spawnTimer = 0
    const bullet = movingBullet(expires ? 0 : 300, 0, 12000, 0)
    if (expires) bullet.life = 0.01
    world.bullets.push(bullet)

    world.updateBullets(0.034)
    assert.ok(bullet.life <= 0)
    world.resolveCollisions()

    assert.equal(enemy.dead, true)
  }
})

test('expired bullets cannot travel beyond their remaining lifetime', function () {
  const world = new GeometryWorld()
  world.reset()
  const enemy = world.spawnEnemy('grunt', 200, 0)
  enemy.spawnTimer = 0
  const bullet = movingBullet(0, 0, 12000, 0)
  bullet.life = 0.01
  world.bullets.push(bullet)

  world.updateBullets(0.034)
  world.resolveCollisions()

  assert.equal(enemy.dead, false)
  assert.equal(bullet.x, 120)
})

test('a bullet leaving the arena cannot hit a target beyond its retirement boundary', function () {
  const world = new GeometryWorld()
  world.reset()
  const enemy = world.spawnEnemy('grunt', 500, 0)
  enemy.spawnTimer = 0
  const bullet = movingBullet(300, 0, 12000, 0)
  world.bullets.push(bullet)

  world.updateBullets(0.034)
  world.resolveCollisions()

  assert.equal(enemy.dead, false)
  assert.equal(bullet.life, 0)
  assert.equal(bullet.x, world.width * 0.56)
})

test('swept collision rejects near misses and does not replay an already resolved path', function () {
  const world = new GeometryWorld()
  world.reset()
  const enemy = world.spawnEnemy('grunt', 0, 19.01)
  enemy.spawnTimer = 0
  const bullet = movingBullet(-100, 0, 6000, 0)
  world.bullets.push(bullet)
  world.updateBullets(1 / 30)
  world.resolveCollisions()
  assert.equal(enemy.dead, false)
  assert.ok(bullet.life > 0)

  enemy.y = 0
  world.updateEnemies(0)
  world.resolveCollisions()

  assert.equal(enemy.dead, false, 'a later collision pass cannot replay the previous sweep')
})

test('snake tails far from the head block swept fire without taking damage', function () {
  const world = new GeometryWorld()
  world.reset()
  const snake = world.spawnEnemy('snake', 240, 0)
  snake.spawnTimer = 0
  snake.segments = [{ x: 0, y: 0, angle: 0 }]
  const targetBehindTail = world.spawnEnemy('grunt', 70, 0)
  targetBehindTail.spawnTimer = 0
  const bullet = movingBullet(-100, 0, 6000, 0)
  world.bullets.push(bullet)

  world.updateBullets(1 / 30)
  world.resolveCollisions()

  assert.equal(bullet.life, 0)
  assert.equal(snake.health, 2)
  assert.equal(targetBehindTail.dead, false)
  assert.ok(Math.abs(bullet.x + snakeSegmentRadius(1, 0) + bullet.radius) < 1e-9)
  const impact = world.events.find(event => event.kind === 'hit')
  assert.equal(impact.amount, 0)
  assert.equal(impact.x, bullet.x)
  assert.equal(snake.hitFlash, 0)
})

test('snake head damage remains available when the body is outside the shot path', function () {
  const world = new GeometryWorld()
  world.reset()
  const snake = world.spawnEnemy('snake', 0, 0)
  snake.spawnTimer = 0
  snake.segments = [{ x: -100, y: 100, angle: 0 }]
  world.bullets.push(movingBullet(-100, 0, 6000, 0))

  world.updateBullets(1 / 30)
  world.resolveCollisions()

  assert.equal(snake.health, 1)
  assert.equal(snake.dead, false)
  assert.equal(snake.hitFlash, 0.09)
  assert.equal(world.events.find(event => event.kind === 'hit').amount, 1)
})

test('surviving swept impacts report the contact point and fatal shots emit only one kill', () => {
  const world = new GeometryWorld()
  world.reset()
  world.player.x = -250
  const enemy = world.spawnEnemy('repulsar', 50, 0)
  enemy.spawnTimer = 0
  for (let hit = 0; hit < 3; hit += 1) {
    world.consumeEvents()
    const bullet = movingBullet(-100, 0, 6000, 0)
    world.bullets.push(bullet)
    world.updateBullets(1 / 30)
    world.resolveCollisions()
    const events = world.consumeEvents().filter(event => event.kind === 'hit' || event.kind === 'kill')
    assert.equal(events.length, 1)
    assert.equal(events[0].kind, hit === 2 ? 'kill' : 'hit')
    assert.equal(events[0].angle, 0)
    if (hit < 2) {
      assert.equal(events[0].x, bullet.x)
      assert.ok(events[0].x < enemy.x)
    }
    world.resolveCollisions()
    assert.equal(world.consumeEvents().length, 0)
  }
  assert.equal(world.kills, 1)
})

test('hit highlights freeze while paused and expire without changing enemy health', () => {
  const world = new GeometryWorld()
  world.reset()
  const enemy = world.spawnEnemy('repulsar', 180, 0)
  enemy.hitFlash = 0.09
  world.state = 'paused'
  world.update(1, idleControls())
  assert.equal(enemy.hitFlash, 0.09)
  world.state = 'playing'
  for (let frame = 0; frame < 8; frame += 1) world.update(1 / 60, idleControls())
  assert.equal(enemy.hitFlash, 0)
  assert.equal(enemy.health, 3)
})

test('new snake heads remain exposed in front of their tails on narrow and wide displays', function () {
  for (const unitsPerPixel of [0.5, 720 / 1024, 1, 2]) {
    for (const side of [-1, 1]) {
      const world = new GeometryWorld()
      world.resize(720, 1280, unitsPerPixel)
      world.reset()
      world.player.x = side * 200
      const snake = world.spawnEnemy('snake', 0, 0)
      snake.spawnTimer = 0
      const bullet = movingBullet(side * 100, 0, -side * 6000, 0)
      bullet.radius *= unitsPerPixel
      world.bullets.push(bullet)

      world.updateBullets(1 / 30)
      world.resolveCollisions()

      assert.equal(snake.health, 1, `head was shielded at display scale ${unitsPerPixel}`)
      assert.ok(Math.abs(Math.hypot(snake.segments[0].x - snake.x, snake.segments[0].y - snake.y) - 19) < 1e-9)
    }
  }
})

test('a full snake wave still queries local collision bodies instead of every segment per bullet', function () {
  const world = crowdedWorld('snake')
  let candidateChecks = 0
  for (const enemy of world.enemies) {
    const dead = enemy.dead
    Object.defineProperty(enemy, 'dead', {
      configurable: true,
      get: function () { candidateChecks += 1; return dead }
    })
  }

  world.resolveCollisions()

  assert.ok(candidateChecks < 1000, `expected local queries below 1000 checks, got ${candidateChecks}`)
})

test('snake segment collision uses the drawn world-space size at different display scales', function () {
  for (const unitsPerPixel of [1, 2]) {
    for (const offset of [-0.01, 0.01]) {
      const world = new GeometryWorld()
      world.resize(720, 1280, unitsPerPixel)
      world.reset()
      const snake = world.spawnEnemy('snake', 240, 0)
      snake.spawnTimer = 0
      snake.segments = [{ x: 0, y: 0, angle: 0 }]
      const bullet = movingBullet(-100, snakeSegmentRadius(1, 0) + 3 + offset, 6000, 0)
      world.bullets.push(bullet)

      world.updateBullets(1 / 30)
      world.resolveCollisions()

      assert.equal(bullet.life <= 0, offset < 0)
      assert.equal(snake.health, 2)
    }
  }
})

test('snake body contact is dangerous only after the spawn telegraph completes', function () {
  for (const materializing of [true, false]) {
    const world = new GeometryWorld()
    world.reset()
    world.player.invulnerable = 0
    const snake = world.spawnEnemy('snake', 240, 0)
    snake.spawnTimer = materializing ? 0.2 : 0
    snake.segments = [{ x: 0, y: 0, angle: 0 }]
    const bullet = movingBullet(0, 0, 0, 0)
    world.bullets.push(bullet)

    world.resolveCollisions()

    assert.equal(world.player.alive, materializing)
    assert.equal(bullet.life > 0, materializing)
    assert.equal(snake.health, 2)
  }
})

test('spinner kills release three smaller pursuit enemies with a safe nonrecursive telegraph', function () {
  const world = new GeometryWorld()
  world.reset()
  const spinner = world.spawnEnemy('spinner', 200, 0)
  world.killEnemy(spinner)
  const children = world.enemies.filter(function (enemy) { return !enemy.dead })

  assert.equal(children.length, 3)
  for (const child of children) {
    assert.equal(child.kind, 'spinner')
    assert.equal(child.splitGeneration, 1)
    assert.equal(child.childScale, 0.58)
    assert.equal(child.radius, spinner.radius * child.childScale)
    assert.equal(child.spawnGrace, 0.35)
    assert.equal(child.spawnTimer, 0.35)
    assert.ok(child.speed > spinner.speed)
  }
  const child = children[0]
  const position = { x: child.x, y: child.y }
  world.player.x = child.x
  world.player.y = child.y
  world.player.invulnerable = 0
  world.bullets.push(movingBullet(child.x, child.y, 0, 0))
  world.updateEnemies(0.1)
  world.resolveCollisions()
  assert.deepEqual({ x: child.x, y: child.y }, position)
  assert.equal(world.player.alive, true)
  assert.equal(child.dead, false)

  world.player.invulnerable = 1
  child.spawnTimer = 0
  world.updateEnemies(0)
  world.resolveCollisions()
  assert.equal(child.dead, true)
  assert.equal(world.missileTimer, 0, 'children do not refresh the parent missile reward')
  assert.equal(world.enemies.length, 4, 'children cannot split a second time')
  const score = world.score
  world.killEnemy(spinner)
  assert.equal(world.score, score, 'repeated kill callbacks cannot award or split twice')
})

test('spinner children steer directly toward the player instead of orbiting', function () {
  const world = new GeometryWorld()
  world.reset()
  const spinner = world.spawnEnemy('spinner', 200, 0)
  world.killEnemy(spinner)
  const child = world.enemies[1]
  child.x = 100
  child.y = 0
  child.vx = 0
  child.vy = 0
  child.phase = Math.PI / 2
  child.spawnTimer = 0

  world.updateEnemies(0.02)

  assert.ok(child.vx < 0)
  assert.equal(child.vy, 0)
})

test('spinner splitting and black-hole eruptions stay within the 100-live-enemy budget', function () {
  for (const kind of ['spinner', 'blackhole']) {
    const world = new GeometryWorld()
    world.reset()
    const enemy = world.spawnEnemy(kind, 0, 0)
    for (let index = 0; index < 99; index += 1) world.spawnEnemy('grunt', 200, 100)

    if (kind === 'spinner') world.killEnemy(enemy)
    else world.eruptBlackhole(enemy)

    assert.equal(world.enemies.filter(function (other) { return !other.dead }).length, 100)
  }
})

test('chain detonation and black-hole feeding do not release spinner children', function () {
  for (const cause of ['detonation', 'blackhole']) {
    const world = new GeometryWorld()
    world.reset()
    const spinner = world.spawnEnemy('spinner', 200, 0)
    spinner.spawnTimer = 0

    if (cause === 'detonation') {
      world.activateSuperWeapon('detonation')
      world.updateEnemies(0.2)
    } else {
      const blackhole = world.spawnEnemy('blackhole', 200, 0)
      blackhole.spawnTimer = 0
      world.applyBlackhole(blackhole, 0)
      assert.equal(world.score, 0)
    }

    assert.equal(spinner.dead, true)
    assert.equal(world.enemies.some(function (enemy) { return enemy.splitGeneration > 0 }), false)
  }
})

test('failed edge-spawn retries choose a deterministic far corner safely beyond the player', function () {
  const world = new GeometryWorld()
  world.resize(640, 360)
  world.reset()
  world.player.x = -290
  world.player.y = 0
  let draws = 0
  world.random = function () {
    draws += 1
    return draws % 2 === 1 ? 0 : 0.5
  }

  const enemy = world.spawnEnemy('grunt')

  assert.equal(draws, 11, 'five unsafe attempts are followed by one phase draw')
  assert.equal(enemy.x, 354)
  assert.equal(enemy.y, 214)
  assert.ok(Math.hypot(enemy.x - world.player.x, enemy.y - world.player.y) >= SPAWN_MIN_DISTANCE)
  assert.equal(enemy.spawnTimer, 0.45)
})

test('player acceleration and coast produce the same velocity and distance at 30, 60 and 120 Hz', function () {
  const snapshots = []
  for (const frequency of [30, 60, 120]) {
    const world = new GeometryWorld()
    world.reset()
    world.player.vx = 26
    world.player.vy = -17
    world.fireClock = 100
    const moving = idleControls()
    moving.move = { x: 0.6, y: 0.8 }
    for (let frame = 0; frame < frequency / 2; frame += 1) world.updatePlayer(1 / frequency, moving)
    for (let frame = 0; frame < frequency / 2; frame += 1) world.updatePlayer(1 / frequency, idleControls())
    const { x, y, vx, vy } = world.player
    snapshots.push({ x, y, vx, vy })
  }

  for (const actual of snapshots) {
    for (const key of ['x', 'y', 'vx', 'vy']) assert.ok(Math.abs(actual[key] - snapshots[1][key]) < 1e-9)
  }
  assert.ok(snapshots[1].x > 55 && snapshots[1].x < 60)
  assert.ok(snapshots[1].vx > 0 && snapshots[1].vx < 4, 'release retains a short controlled coast')
})

test('directional aiming converges consistently across frame rates and takes the short angle path', function () {
  const headings = []
  for (const frequency of [30, 60, 120]) {
    const world = new GeometryWorld()
    world.reset()
    world.hasFireHeading = true
    world.fireHeading = Math.PI - 0.1
    world.fireClock = 100
    const controls = idleControls()
    const desired = -Math.PI + 0.1
    controls.move = { x: Math.cos(desired), y: Math.sin(desired) }
    controls.engaged = true
    for (let frame = 0; frame < frequency / 2; frame += 1) world.updatePlayer(1 / frequency, controls)
    headings.push(world.fireHeading)
  }

  for (const heading of headings) {
    assert.ok(Math.abs(heading - headings[1]) < 1e-9)
    assert.ok(heading > Math.PI && heading < Math.PI + 0.1, 'rotation crosses the nearby wrap boundary')
  }
})

test('deadline uses independent active time through slow motion and physics frame clamping', function () {
  const world = new GeometryWorld()
  world.reset('deadline')

  world.update(0.003, idleControls(), null, 0.5)
  world.update(1, idleControls(), null, 2)

  assert.equal(world.remainingTime, DEADLINE_SECONDS - 2.5)
  assert.equal(world.roundElapsed, 2.5)
  assert.equal(world.elapsed, 0.003 + 0.034)
  world.reset()
  world.update(0.05, idleControls())
  assert.equal(world.remainingTime, DEADLINE_SECONDS - 0.05)
  assert.equal(world.elapsed, 0.034)
})

test('deadline clock stops on title, pause and game over, then restarts in the selected mode', function () {
  const world = new GeometryWorld()
  world.mode = 'deadline'
  world.update(1, idleControls(), null, 10)
  assert.equal(world.remainingTime, DEADLINE_SECONDS)
  world.reset()
  world.update(0.016, idleControls(), null, 2)
  const togglePause = { ...idleControls(), pause: true }
  world.update(0.016, togglePause, null, 10)
  world.update(0.016, idleControls(), null, 10)
  assert.equal(world.state, 'paused')
  assert.equal(world.remainingTime, DEADLINE_SECONDS - 2)
  world.update(0.016, togglePause, null, 1)
  assert.equal(world.remainingTime, DEADLINE_SECONDS - 3)
  world.update(0.016, idleControls(), null, DEADLINE_SECONDS)
  world.update(0.016, idleControls(), null, 10)
  assert.equal(world.remainingTime, 0)
  assert.equal(world.state, 'gameover')

  world.update(0, { ...idleControls(), start: true }, null, 0)

  assert.equal(world.mode, 'deadline')
  assert.equal(world.state, 'playing')
  assert.equal(world.roundElapsed, 0)
  assert.equal(world.remainingTime, DEADLINE_SECONDS)
})

test('deadline deaths keep consuming time and respawn beyond the survival life limit with the same penalties', function () {
  const world = new GeometryWorld()
  world.reset('deadline')
  world.lives = 0
  world.spawnClock = 1000
  world.supplyClock = 1000
  world.missileTimer = 5
  world.overloadTimer = 8
  for (let death = 0; death < 4; death += 1) {
    world.multiplier = 7
    world.geomTotal = 36
    world.kills = 8
    world.player.invulnerable = 0

    world.loseLife()

    assert.equal(world.lives, 0)
    assert.equal(world.multiplier, 1)
    assert.equal(world.geomTotal, 0)
    assert.equal(world.kills, 0)
    assert.equal(world.missileTimer, 0)
    assert.equal(world.overloadTimer, 0)
    assert.equal(world.player.alive, false)
    for (let frame = 0; frame < 36; frame += 1) world.update(0.034, idleControls(), null, 1 / 30)
    assert.equal(world.player.alive, true)
    assert.equal(world.state, 'playing')
    assert.ok(world.player.invulnerable > 0)
  }
  assert.ok(world.roundElapsed > 4)
  assert.equal(world.events.some(function (event) { return event.text === 'GRID COLLAPSED' }), false)
})

test('deadline scoring cannot bypass support cooldown and skips extra life awards', function () {
  const world = new GeometryWorld()
  world.reset('deadline')
  world.score = 99900
  const lives = world.lives

  world.killEnemy(world.spawnEnemy('grunt', 200, 0))

  assert.equal(world.score, 100000)
  assert.equal(world.lives, lives)
  assert.equal(world.supplies.length, 0)
  assert.equal(world.events.some(function (event) { return event.text === 'EXTRA LIFE' }), false)
})

test('deadline expiration ends before exact-boundary or overrun collisions, chain kills and respawns', function () {
  for (const overrun of [0, 1]) {
    const world = new GeometryWorld()
    world.reset('deadline')
    world.roundElapsed = DEADLINE_SECONDS - 0.02
    world.score = 321
    world.player.alive = false
    world.player.respawnTimer = 0.001
    const enemy = world.spawnEnemy('grunt', 100, 0)
    enemy.spawnTimer = 0
    enemy.selfDestruct = 0.001
    const bullet = movingBullet(100, 0, 0, 0)
    world.bullets.push(bullet)

    world.update(0.034, idleControls(), null, world.remainingTime + overrun)

    assert.equal(world.state, 'gameover')
    assert.equal(world.remainingTime, 0)
    assert.equal(world.roundElapsed, DEADLINE_SECONDS)
    assert.equal(world.elapsed, 0)
    assert.equal(world.score, 321)
    assert.equal(world.highScore, 321)
    assert.equal(enemy.dead, false)
    assert.equal(bullet.life, 1)
    assert.equal(world.player.alive, false)
  }
})

test('deadline finishes at exactly 180 active seconds at 30, 60 and 120 Hz without a floating-point bonus frame', function () {
  for (const frequency of [30, 60, 120]) {
    const world = new GeometryWorld()
    world.reset('deadline')
    for (let frame = 0; frame < DEADLINE_SECONDS * frequency - 1; frame += 1) world.update(0, idleControls(), null, 1 / frequency)
    assert.equal(world.state, 'playing')
    const enemy = world.spawnEnemy('grunt', 100, 0)
    enemy.spawnTimer = 0
    world.bullets.push(movingBullet(100, 0, 0, 0))

    world.update(0, idleControls(), null, 1 / frequency)

    assert.equal(world.state, 'gameover', `deadline did not finish at ${frequency} Hz`)
    assert.equal(world.remainingTime, 0)
    assert.equal(world.score, 0)
    assert.equal(enemy.dead, false)
  }
})

test('survival remains the default and preserves life exhaustion, rewards and mode-specific resets', function () {
  const world = new GeometryWorld()
  assert.equal(world.mode, 'survival')
  world.reset('deadline')
  world.update(0.016, idleControls(), null, 10)
  world.reset('survival')
  assert.equal(world.roundElapsed, 0)
  world.update(0.016, idleControls(), null, DEADLINE_SECONDS + 1)
  assert.equal(world.state, 'playing')
  assert.equal(world.roundElapsed, 0)
  world.lives = 1
  world.player.invulnerable = 0
  world.loseLife()
  assert.equal(world.lives, 0)
  world.updatePlayer(1.2, idleControls())
  assert.equal(world.state, 'gameover')

  world.reset()
  world.score = 74900
  world.killEnemy(world.spawnEnemy('grunt', 200, 0))

  assert.equal(world.mode, 'survival')
  assert.equal(world.lives, 4)
  assert.ok(world.events.some(function (event) { return event.text === 'EXTRA LIFE' }))
})

test('held fire preserves its cadence at 30, 60 and 120 Hz including exact cycle boundaries', function () {
  const scenarios = [
    { score: 0, overload: false, seconds: 10, shots: 112 },
    { score: 30000, overload: false, seconds: 10, shots: 134 },
    { score: 0, overload: true, seconds: 10, shots: 239 },
    { score: 0, overload: false, seconds: 9, shots: 101 },
    { score: 30000, overload: false, seconds: 9, shots: 121 },
    { score: 0, overload: true, seconds: 10.5, shots: 251 }
  ]
  for (const scenario of scenarios) {
    for (const frequency of [30, 60, 120]) {
      const world = new GeometryWorld()
      world.resize(1280, 720)
      world.reset()
      world.score = scenario.score
      world.overloadTimer = scenario.overload ? 8 : 0
      const controls = { ...idleControls(), aim: { x: 1, y: 0 } }
      let shots = 0
      for (let frame = 0; frame < frequency * scenario.seconds; frame += 1) {
        world.updatePlayer(1 / frequency, controls)
        const frameShots = world.consumeEvents().filter(function (event) { return event.kind === 'shoot' }).length
        assert.ok(frameShots <= 1, 'one simulation step cannot emit a catch-up burst')
        if (frame === 0) assert.equal(frameShots, 1, 'the first press fires immediately')
        shots += frameShots
        world.bullets.length = 0
      }
      assert.equal(shots, scenario.shots, `${frequency} Hz cadence changed for ${JSON.stringify(scenario)}`)
      assert.ok(world.fireClock > 0)
    }
  }
})

test('releasing aim discards firing debt and re-engagement never catches up the idle interval', function () {
  for (const frequency of [30, 60, 120]) {
    const world = new GeometryWorld()
    world.resize(1280, 720)
    world.reset()
    world.overloadTimer = 8
    const held = { ...idleControls(), aim: { x: 1, y: 0 } }
    world.updatePlayer(1 / frequency, held)
    world.consumeEvents()
    world.bullets.length = 0
    world.updatePlayer(1 / frequency, idleControls())
    const clockOnRelease = world.fireClock
    for (let frame = 0; frame < frequency * 2; frame += 1) world.updatePlayer(1 / frequency, idleControls())
    assert.equal(world.fireClock, clockOnRelease)
    assert.equal(world.consumeEvents().length, 0)
    let shots = 0
    for (let frame = 0; frame < frequency; frame += 1) {
      world.updatePlayer(1 / frequency, held)
      const frameShots = world.consumeEvents().filter(function (event) { return event.kind === 'shoot' }).length
      assert.ok(frameShots <= 1)
      shots += frameShots
      world.bullets.length = 0
    }
    assert.ok(shots >= 23 && shots <= 24, `release caused a deferred burst of ${shots} shots`)
    world.fireClock = -1
    world.updatePlayer(1 / frequency, idleControls())
    assert.equal(world.fireClock, 0)
  }
})

test('public fire remains one immediate volley and resets its own cycle without carrying old debt', function () {
  const world = new GeometryWorld()
  world.reset()
  world.score = 30000
  world.fireClock = -0.033

  world.fire(0)

  assert.equal(world.bullets.length, 3)
  assert.equal(world.fireClock, 0.075)
  world.fire(0)
  assert.equal(world.bullets.length, 6)
  assert.equal(world.fireClock, 0.075)
  world.overloadTimer = 8
  world.fire(0)
  assert.equal(world.bullets.length, 15)
  assert.equal(world.fireClock, 0.042)
})

test('weapon changes use the new shot period while preserving only the previous cycle remainder', function () {
  const world = new GeometryWorld()
  world.resize(1280, 720)
  world.reset()
  const controls = { ...idleControls(), aim: { x: 1, y: 0 } }
  world.fire(0)
  world.bullets.length = 0
  world.updatePlayer(0.034, controls)
  world.overloadTimer = 8
  world.updatePlayer(0.034, controls)
  assert.equal(world.bullets.length, 0)

  world.updatePlayer(0.034, controls)

  assert.equal(world.bullets.length, 9)
  assert.ok(world.bullets.every(function (bullet) { return bullet.kind === 'overload' }))
  assert.ok(Math.abs(world.fireClock - 0.03) < 1e-9)
  world.overloadTimer = 0
  world.bullets.length = 0
  world.updatePlayer(0.034, controls)
  assert.equal(world.bullets.length, 1)
  assert.equal(world.bullets[0].kind, 'bullet')
  assert.ok(Math.abs(world.fireClock - 0.086) < 1e-9)
})

test('portrait independent aiming separates movement and firing and stops on aim release', function () {
  const world = new GeometryWorld()
  world.reset()
  const controls = { ...idleControls(), independentAim: true, engaged: true, move: { x: -1, y: 0 }, aim: { x: 0, y: 1 } }

  world.updatePlayer(1 / 30, controls)

  assert.ok(world.player.x < 0)
  assert.equal(world.player.y, 0)
  assert.equal(world.player.angle, Math.PI / 2)
  assert.equal(world.bullets.length, 1)
  assert.equal(world.bullets[0].angle, Math.PI / 2)
  world.consumeEvents()
  const x = world.player.x
  for (let frame = 0; frame < 30; frame += 1) world.updatePlayer(1 / 30, { ...controls, aim: { x: 0, y: 0 } })
  assert.ok(world.player.x < x)
  assert.equal(world.consumeEvents().length, 0)
  assert.equal(world.hasFireHeading, false)
})

test('portrait independent aim can fire while stationary and retains the established aiming threshold', function () {
  for (const strength of [0, 0.22, 0.22001, 1]) {
    const world = new GeometryWorld()
    world.reset()
    const controls = { ...idleControls(), independentAim: true, aim: { x: strength, y: 0 } }

    world.updatePlayer(1 / 60, controls)

    assert.equal(world.bullets.length, strength > 0.22 ? 1 : 0)
    assert.equal(world.player.x, 0)
    assert.equal(world.player.y, 0)
  }
})

test('explicit single-handed control follows movement even in landscape and keeps center hold until release', function () {
  const world = new GeometryWorld()
  world.resize(1280, 720)
  world.reset()
  const controls = { ...idleControls(), independentAim: false, engaged: true, move: { x: 0, y: 1 }, aim: { x: 1, y: 0 } }

  world.updatePlayer(1 / 60, controls)

  assert.equal(world.bullets.length, 1)
  assert.equal(world.bullets[0].angle, Math.PI / 2)
  assert.ok(world.player.y > 0)
  world.bullets.length = 0
  for (let frame = 0; frame < 10; frame += 1) world.updatePlayer(1 / 60, { ...controls, move: { x: 0, y: 0 } })
  assert.ok(world.bullets.length > 0)
  assert.ok(world.bullets.every(function (bullet) { return bullet.angle === Math.PI / 2 }))
  world.consumeEvents()
  for (let frame = 0; frame < 10; frame += 1) world.updatePlayer(1 / 60, { ...controls, engaged: false, move: { x: 0, y: 0 } })
  assert.equal(world.consumeEvents().length, 0)
  assert.equal(world.hasFireHeading, false)
})

function movingBullet(x, y, vx, vy) {
  return { x, y, vx, vy, angle: Math.atan2(vy, vx), life: 1, radius: 3, kind: 'bullet', source: 'player', target: null }
}

function idleControls() {
  return { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, start: false, pause: false }
}

function crowdedWorld(kind) {
  const world = new GeometryWorld()
  world.reset()
  world.enemies.length = 0
  world.bullets.length = 0
  for (let index = 0; index < 100; index += 1) {
    const enemy = world.spawnEnemy(kind, -320 + index % 10 * 64, -520 + Math.floor(index / 10) * 80)
    enemy.spawnTimer = 0
  }
  for (let index = 0; index < 180; index += 1) {
    world.bullets.push({ x: -340 + index % 18 * 40, y: 610, vx: 0, vy: 0, angle: 0, life: 1, radius: 3, kind: 'bullet', source: 'player' })
  }
  return world
}

test('formations share an edge, keep their warning window and respect player safety', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const world = new GeometryWorld()
    world.reset()
    world.seed = seed
    world.player.x = (seed % 3 - 1) * world.width * 0.4
    world.player.y = (seed % 5 - 2) * world.height * 0.2
    world.spawnFormation('grunt', 7)
    assert.equal(world.enemies.length, 7)
    assert.ok(world.enemies.every(e => e.kind === 'grunt' && e.spawnGrace === 0.7 && e.spawnTimer === 0.7))
    assert.ok(world.enemies.every(e => Math.hypot(e.x-world.player.x, e.y-world.player.y) >= SPAWN_MIN_DISTANCE))
  }
  const world = new GeometryWorld()
  world.reset()
  world.spawnFormation('weaver', 7)
  const first = world.enemies[0]
  const vertical = Math.abs(first.x) > world.width/2
  assert.ok(world.enemies.every(e => vertical ? e.x === first.x : e.y === first.y))
  const along = world.enemies.map(e => vertical ? e.y : e.x)
  assert.equal(new Set(along).size, 7)
  world.spawnFormation('spinner', 200)
  assert.equal(world.enemies.length, 100)
})

test('natural spawning caps live black holes at three and frees dead slots', () => {
  const world = new GeometryWorld()
  world.reset()
  world.elapsed = 100
  world.random = () => 0.05
  for (let i = 0; i < 3; i++) {
    assert.equal(world.pickEnemy(), 'blackhole')
    world.spawnEnemy('blackhole', 400, i * 80)
  }
  for (let i = 0; i < 20; i++) assert.notEqual(world.pickEnemy(), 'blackhole')
  world.enemies[0].dead = true
  assert.equal(world.pickEnemy(), 'blackhole')
})
