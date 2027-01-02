'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer, INSTANCE_WORDS, INSTANCE_NEON_MODE, INSTANCE_SPARK_MODE, INSTANCE_ORB_MODE, INSTANCE_RING_MODE } = require('../assets/scripts/renderer.ts')
const { ReactiveGridLattice, gridBounds, gridPointIndex, GRID_SPACING } = require('../assets/scripts/presentation.ts')
const { FireworkEffects, FIREWORK_CAPACITY } = require('../assets/scripts/effects.ts')
const {
  GeometryWorld,
  GAME_MODES,
  GEOMS_PER_MULTIPLIER,
  weaponTier,
  BLACKHOLE_ERUPT_MASS,
  BLACKHOLE_ERUPT_PROTONS,
  HOMING_BURST_COUNT,
  MINE_COUNT,
  SPINNER_CHILD_COUNT,
  PLAYER_CRUISE_SPEED
} = require('../assets/scripts/simulation.ts')
const { DEATH_COPY } = require('../assets/scripts/design-tokens.ts')

function neutralControls(overrides = {}) {
  return {
    move: { x: 0, y: 0 },
    aim: { x: 0, y: 0 },
    engaged: false,
    start: false,
    pause: false,
    ...overrides
  }
}

test('GPU instanced renderer encodes all neon primitive modes and expands cleanly for direct fallback', () => {
  const renderer = new VectorRenderer(1024, true)
  renderer.begin()
  renderer.setBlendMode('additive')
  renderer.setRgb(66, 239, 255, 220)
  renderer.neonSegment(0, 0, 100, 0, 0.8)
  renderer.spark(10, 10, 40, 20, 6, 0.9)
  renderer.glowOrb(50, 50, 30, 1.2, 0.95)
  renderer.shockRing(0, 0, 80, 14, 0.8)
  assert.strictEqual(renderer.instanceCount, 4)

  const words = new Uint32Array(renderer.instances.buffer)
  assert.strictEqual((words[8] & 0xff000000) >>> 0, INSTANCE_NEON_MODE >>> 0)
  assert.strictEqual((words[INSTANCE_WORDS + 8] & 0xff000000) >>> 0, INSTANCE_SPARK_MODE >>> 0)
  assert.strictEqual((words[INSTANCE_WORDS * 2 + 8] & 0xff000000) >>> 0, INSTANCE_ORB_MODE >>> 0)
  assert.strictEqual((words[INSTANCE_WORDS * 3 + 8] & 0xff000000) >>> 0, INSTANCE_RING_MODE >>> 0)

  const expandedVertices = renderer.expand()
  assert.strictEqual(expandedVertices, 24)
  assert.strictEqual(renderer.isInstanced, false)
})

test('coupled spring-mass lattice propagates explosion waves to neighbor cells and decays luminous heat', () => {
  const layout = gridBounds(720, 1280, GRID_SPACING)
  const lattice = new ReactiveGridLattice(76, 6.4, 36)
  const zeroTarget = (_x, _y, out) => { out.x = 0; out.y = 0 }
  lattice.advance(layout, GRID_SPACING, 1 / 60, zeroTarget)

  lattice.applyExplosion(layout, GRID_SPACING, 0, 0, 120, 600, 255, 140, 60, 0.95)
  const centerIdx = gridPointIndex(layout, 0, 0)
  const neighborIdx = gridPointIndex(layout, 1, 0)
  const farIdx = gridPointIndex(layout, 2, 0)
  assert.ok(lattice.heat[centerIdx] > 0.5)
  assert.ok(lattice.heat[neighborIdx] > 0.1)

  // Step forward and confirm wave couples outward into column 2 while staying non-inverting.
  for (let i = 0; i < 12; i += 1) lattice.advance(layout, GRID_SPACING, 1 / 60, zeroTarget)
  const farOffset = Math.hypot(lattice.points[farIdx].x - 2 * GRID_SPACING, lattice.points[farIdx].y)
  assert.ok(farOffset > 0.25, `expected neighbor spring coupling to reach col 2, got ${farOffset}`)
  const initialHeat = lattice.heat[centerIdx]
  for (let i = 0; i < 90; i += 1) lattice.advance(layout, GRID_SPACING, 1 / 60, zeroTarget)
  assert.ok(lattice.heat[centerIdx] < initialHeat)
})

test('FireworkEffects runs a zero-alloc 2048 SoA pool with wall bounce, black hole swirl, shards, flares, and popups', () => {
  const fx = new FireworkEffects()
  fx.spawnFirework({ x: 355, y: 0, color: '#43f6ff', count: 300, minSpeed: 400, maxSpeed: 800, duration: 1.0, angle: 0, spread: 0.4 })
  fx.spawnShatter(0, 0, 22, '#ff48ed', 6, 200)
  fx.spawnFlare(0, 0, 70, '#ffffff', 0.2, 1.2)
  fx.spawnShockwave({ x: 0, y: 0, radius: 10, speed: 500, life: 0.4, strength: 40, color: '#ff9f2f', bandWidth: 16 })
  fx.spawnPopup(0, 0, '击破部件 +8', '#ffe45c', 1.2, 0.9)
  assert.strictEqual(fx.particleCount, 300)

  // Update against arena half-extents (360 x 640) with an active black hole gravity source.
  for (let i = 0; i < 10; i += 1) fx.update(1 / 60, 360, 640, [{ x: 100, y: 80, mass: 1.5 }])
  const renderer = new VectorRenderer(4096, true)
  renderer.begin()
  renderer.setBlendMode('additive')
  fx.render(renderer, 0.5, 2)
  assert.ok(renderer.instanceCount > 300, 'expected sparks, shards, flares, shockwaves and vector popup segments')

  // Pool cap clamps cleanly without throwing.
  fx.spawnFirework({ x: 0, y: 0, color: '#ff48ed', count: FIREWORK_CAPACITY + 200, minSpeed: 100, maxSpeed: 300, duration: 1.0 })
  assert.strictEqual(fx.particleCount, FIREWORK_CAPACITY)
})

test('Chinese battle popups draw full-height glyphs alongside the original numeric score glyphs', () => {
  const fx = new FireworkEffects()
  const rectangles = []
  const renderer = { setRgb() {}, rectFill: (...rect) => rectangles.push(rect) }
  fx.spawnPopup(0, 0, '超新星爆发！', '#ffe45c')
  fx.spawnPopup(350, 0, '+500', '#ffe45c')
  fx.render(renderer, 0, 0)
  const chinese = rectangles.filter(([x]) => x < 100)
  const score = rectangles.filter(([x]) => x > 100)
  const height = glyph => Math.max(...glyph.map(([, y, , h]) => y + h)) - Math.min(...glyph.map(([, y]) => y))
  assert.ok(height(chinese) > 14, 'Chinese glyphs must not fall back to question marks')
  assert.equal(height(score), 14)
})

test('every current pickup and combat caption uses the pixel face and stays inside the playfield', () => {
  const { WEAPON_PICKUP_LABELS } = require('../assets/scripts/design-tokens.ts')
  const { POPUP_GLYPHS } = require('../assets/scripts/popup-data.ts')
  const labels = [...Object.values(WEAPON_PICKUP_LABELS), '借势破盾', '击破部件', '擦弹', '淬炼', '地雷', '奇点', '超新星爆发！']
  const fx = new FireworkEffects()
  const shapes = new Set()
  for (const c of new Set(labels.join(''))) {
    assert.match(POPUP_GLYPHS[c], /^[01]{12}( [01]{12}){11}$/, c)
    assert.ok(!shapes.has(POPUP_GLYPHS[c]), c)
    shapes.add(POPUP_GLYPHS[c])
  }
  for (const x of [-357, 357]) {
    fx.clear()
    fx.spawnPopup(x, 0, '借势破盾', '#42efff')
    const bars = []
    fx.render({ setRgb() {}, rectFill: (left, y, width) => bars.push([left, left + width]) }, 0, 2, true, 400, 360)
    assert.ok(bars.length > 40)
    assert.ok(bars.every(([left, right]) => left >= -348 && right <= 348))
  }
})

test('only boss expedition is available', () => {
  assert.deepStrictEqual(GAME_MODES, ['expedition'])
})

test('portrait one-thumb Smart Kiting Aim locks onto close pursuers behind the ship', () => {
  const world = new GeometryWorld()
  world.resize(720, 1280, 1)
  world.reset(7)
  world.enemies.length = 0
  world.player.x = 0
  world.player.y = 0
  const pursuer = world.spawnEnemy('grunt', -95, 0, false)
  pursuer.spawnTimer = 0

  // Drag RIGHT (running away from pursuer on the LEFT) -> turret should fire LEFT at the pursuer!
  world.update(0.016, neutralControls({ move: { x: 1, y: 0 }, engaged: true }))
  assert.ok(world.bullets.length >= 2, 'tier 1 starts with twin parallel streams')
  assert.ok(world.bullets[0].vx < -400, `expected kiting shot toward rear pursuer, got vx=${world.bullets[0].vx}`)
  assert.strictEqual(world.aimTarget, pursuer)
})

test('opening geoms grant +1 multiplier per geom and 5-tier weapon evolution scales cleanly', () => {
  assert.strictEqual(GEOMS_PER_MULTIPLIER, 12)
  assert.strictEqual(weaponTier(0), 1)
  assert.strictEqual(weaponTier(10000), 2)
  assert.strictEqual(weaponTier(45000), 3)
  assert.strictEqual(weaponTier(140000), 4)
  assert.strictEqual(weaponTier(350000), 5)

  const world = new GeometryWorld()
  world.reset(7)
  world.spawnGeoms(world.player.x, world.player.y, 12)
  for (const g of world.geoms) { g.x = world.player.x; g.y = world.player.y; g.vx = 0; g.vy = 0 }
  world.update(0.016, neutralControls())
  assert.strictEqual(world.multiplier, 13, '12 collected geoms must immediately advance multiplier from x1 to x13')
  assert.ok(world.events.some((e) => e.kind === 'milestone' && e.amount === 10))
})

test('Black Holes start dormant, awaken on hit, reward Supernova on kill, and erupt into Protons on overload', () => {
  const world = new GeometryWorld()
  world.reset(7)
  world.enemies.length = 0
  const bh = world.spawnEnemy('blackhole', 200, 0, false)
  bh.spawnTimer = 0
  assert.strictEqual(bh.awake, false)

  // Awaken and destroy -> Supernova!
  bh.awake = true
  bh.devoured = 4
  bh.health = 1
  const victim = world.spawnEnemy('grunt', 240, 0, false)
  victim.spawnTimer = 0
  world.bullets.push({
    x: 185, y: 0, previousX: 170, previousY: 0, sweepPending: true,
    vx: 800, vy: 0, angle: 0, life: 1, radius: 4, kind: 'bullet', source: 'player', target: null
  })
  world.resolveCollisions()
  assert.strictEqual(bh.dead, true)
  assert.strictEqual(victim.dead, true, 'supernova shockwave must destroy nearby enemies')
  assert.ok(world.events.some((e) => e.kind === 'supernova'))
  assert.ok(world.geoms.length >= 12, 'supernova must rain bonus geoms proportional to devoured enemies')

  // Overloaded black hole erupts into fast Protons.
  world.enemies.length = 0
  const bh2 = world.spawnEnemy('blackhole', -180, 0, false)
  bh2.spawnTimer = 0
  bh2.awake = true
  bh2.mass = BLACKHOLE_ERUPT_MASS - 0.01
  const snack = world.spawnEnemy('grunt', -180, 0, false)
  snack.spawnTimer = 0
  world.applyBlackhole(bh2, 0.016)
  const protons = world.enemies.filter((e) => !e.dead && e.kind === 'proton')
  assert.strictEqual(protons.length, BLACKHOLE_ERUPT_PROTONS)
})

test('Canonical GW enemies: Pinwheel bounces off walls, Spinner splits into 2 Tiny Spinners, Rocket sweeps straight edge-to-edge', () => {
  const world = new GeometryWorld()
  world.reset(7)
  world.enemies.length = 0

  // 1. Pinwheel bounces cleanly off arena right wall without homing onto player.
  const pinwheel = world.spawnEnemy('wanderer', world.width * 0.5 - 18, 0, false)
  pinwheel.spawnTimer = 0
  pinwheel.vx = 120
  pinwheel.vy = 0
  world.updateEnemies(0.05)
  assert.ok(pinwheel.vx < 0, `expected Pinwheel to bounce off right wall, got vx=${pinwheel.vx}`)

  // 2. Spinner splits into exactly 2 Tiny Spinners (generation 1) which do NOT re-split.
  world.enemies.length = 0
  const spinner = world.spawnEnemy('spinner', 120, 120, false)
  spinner.spawnTimer = 0
  world.killEnemy(spinner, true, true, true)
  const children = world.enemies.filter((e) => !e.dead && e.kind === 'spinner')
  assert.strictEqual(children.length, SPINNER_CHILD_COUNT)
  assert.strictEqual(children[0].splitGeneration, 1)
  world.killEnemy(children[0], true, true, true)
  const afterChildKill = world.enemies.filter((e) => !e.dead && e.kind === 'spinner')
  assert.strictEqual(afterChildKill.length, 1, 'Tiny Spinners must not split a third generation')

  // 3. Rocket wall sweep flies straight across the arena and bursts at the opposite wall.
  world.enemies.length = 0
  const rockets = world.spawnRocketWallSweep(5, 0)
  assert.ok(rockets.length >= 3)
  const rocket = rockets[0]
  assert.strictEqual(rocket.angle, 0)
  rocket.spawnTimer = 0
  const startY = rocket.y
  for (let i = 0; i < 60; i += 1) world.updateEnemies(0.05)
  assert.strictEqual(rocket.dead, true, 'rocket must terminate upon reaching opposite arena wall')
  assert.ok(Math.abs(rocket.y - startY) < 0.01, 'rocket must travel straight without homing')
})

test('Canonical GW enemies: Repulsor blocks frontal shots with shield arc but takes damage from rear flank', () => {
  const world = new GeometryWorld()
  world.reset(7)
  world.enemies.length = 0
  const rep = world.spawnEnemy('repulsar', 0, 0, false)
  rep.spawnTimer = 0
  rep.angle = 0 // facing +X (shield faces right)
  rep.health = 2
  rep.maxHealth = 2

  // Frontal bullet hitting +X shield arc -> deflected, 0 damage!
  world.bullets.push({
    x: 12, y: 0, previousX: 30, previousY: 0, sweepPending: true,
    vx: -800, vy: 0, angle: Math.PI, life: 1, radius: 4, kind: 'bullet', source: 'player', target: null
  })
  world.resolveCollisions()
  assert.strictEqual(rep.health, 2, 'frontal shield arc must block direct bullets')
  assert.ok(world.events.some((e) => e.kind === 'deflect'))

  // Rear flank bullet hitting -X side -> full damage!
  world.bullets.push({
    x: -12, y: 0, previousX: -30, previousY: 0, sweepPending: true,
    vx: 800, vy: 0, angle: 0, life: 1, radius: 4, kind: 'bullet', source: 'player', target: null
  })
  world.resolveCollisions()
  assert.strictEqual(rep.health, 1, 'flanking rear/side shot must bypass frontal shield')
})

test('Canonical GW enemies: Mutator hunts Pinwheels/Grunts and mutates them into faster high-value Biohazard Mutants', () => {
  const world = new GeometryWorld()
  world.reset(7)
  world.enemies.length = 0
  const mutator = world.spawnEnemy('mutator', 180, 0, false)
  mutator.spawnTimer = 0
  const grunt = world.spawnEnemy('grunt', 198, 0, false)
  grunt.spawnTimer = 0
  const baseSpeed = grunt.speed
  const baseValue = grunt.value

  world.updateEnemies(0.016)
  assert.strictEqual(grunt.mutated, true, 'Mutator contact must infect Grunt')
  assert.ok(grunt.speed > baseSpeed * 1.3, 'mutated enemy must accelerate')
  assert.ok(grunt.value >= Math.max(200, baseValue * 2), 'mutated enemy must award higher score')
  assert.ok(world.events.some((e) => e.kind === 'mutate'))
})

test('GW3 Super Weapons: Auto-Turret, Homing Swarm, Proximity Mines, Friendly Singularity, and Attack+Collector Drones', () => {
  const freshWorld = () => {
    const w = new GeometryWorld()
    w.reset(7)
    w.enemies.length = 0
    w.supportCooldown = 0
    return w
  }

  // 1. Auto-Turret deploys and fires twin plasma bolts at enemies.
  const wTurret = freshWorld()
  const target = wTurret.spawnEnemy('grunt', 160, 0, false)
  target.spawnTimer = 0
  assert.strictEqual(wTurret.activateSuperWeapon('turret'), true)
  assert.strictEqual(wTurret.turrets.length, 1)
  wTurret.updateTurrets(0.15)
  assert.ok(wTurret.bullets.length >= 2, 'Auto-Turret must fire twin bolts')

  // 2. Homing Swarm launches immediate 360-degree missile volley + homing timer.
  const wHoming = freshWorld()
  assert.strictEqual(wHoming.activateSuperWeapon('homing'), true)
  assert.strictEqual(wHoming.bullets.filter((b) => b.kind === 'missile').length, HOMING_BURST_COUNT)
  assert.ok(wHoming.missileTimer > 4)

  // 3. Proximity Minefield deploys 6 mines that detonate on enemy proximity and chain.
  const wMines = freshWorld()
  assert.strictEqual(wMines.activateSuperWeapon('mines'), true)
  assert.strictEqual(wMines.mines.length, MINE_COUNT)
  for (const m of wMines.mines) m.armTimer = 0
  const victim = wMines.spawnEnemy('grunt', wMines.mines[0].x + 10, wMines.mines[0].y, false)
  victim.spawnTimer = 0
  wMines.updateMines(0.02)
  assert.strictEqual(victim.dead, true, 'Proximity mine blast must destroy nearby enemy')
  assert.ok(wMines.events.some((e) => e.kind === 'mine'))

  // 4. Friendly Singularity pulls and crushes enemies for full score + Geoms without harming player.
  const wSing = freshWorld()
  assert.strictEqual(wSing.activateSuperWeapon('singularity'), true)
  assert.strictEqual(wSing.singularities.length, 1)
  const hole = wSing.singularities[0]
  const pulled = wSing.spawnEnemy('grunt', hole.x + 18, hole.y, false)
  pulled.spawnTimer = 0
  wSing.updateSingularities(0.05)
  assert.strictEqual(pulled.dead, true, 'Friendly Singularity must crush drawn-in enemies')
  assert.ok(wSing.score > 0 && wSing.geoms.length > 0, 'Friendly Singularity kills award score and Geoms')

  // 5. Attack + Collector Drone Wing: Collector Drone autonomously vacuums distant Geoms!
  const wDrone = freshWorld()
  assert.strictEqual(wDrone.activateSuperWeapon('drone'), true)
  assert.strictEqual(wDrone.allies.length, 2)
  assert.ok(wDrone.allies.some((a) => a.role === 'attack'))
  assert.ok(wDrone.allies.some((a) => a.role === 'collector'))
  wDrone.spawnGeoms(180, 0, 3)
  for (const g of wDrone.geoms) { g.x = 180; g.y = 0; g.vx = 0; g.vy = 0 }
  for (let i = 0; i < 40; i += 1) wDrone.updateAllies(0.02)
  assert.ok(wDrone.multiplier >= 4, `Collector Drone must vacuum distant Geoms and raise multiplier, got x${wDrone.multiplier}`)

  // 6. Dual-activation Prism Pickup: flying over it immediately activates the super!
  const wPickup = freshWorld()
  const supply = wPickup.spawnSupply(wPickup.player.x, wPickup.player.y, 'overload')
  supply.spawnTimer = 0
  wPickup.updateSupplies(0.016)
  assert.strictEqual(supply.dead, true)
  assert.strictEqual(wPickup.activeSuper, 'overload')
})

test('Clearance-Accelerated Spawn Director pulls next wave forward when board is swept clean', () => {
  const world = new GeometryWorld()
  world.reset(7)
  world.elapsed = world.expedition.waveElapsed = 12
  world.expedition.approach = 18
  world.enemies.length = 0
  world.spawnClock = 2.4
  world.update(0.016, neutralControls())
  assert.ok(world.spawnClock <= 0.35, `expected clearance-accelerated spawnClock <= 0.35, got ${world.spawnClock}`)
})

test('Ship movement is responsive and high-speed, and center death copy uses Simplified Chinese', () => {
  const world = new GeometryWorld()
  world.reset(7)
  // Accelerate right for 0.12s -> should already exceed 90% of snappy cruise speed (>= 320 u/s).
  for (let i = 0; i < 8; i += 1) world.update(1 / 60, neutralControls({ move: { x: 1, y: 0 }, engaged: true }))
  assert.ok(world.player.vx > PLAYER_CRUISE_SPEED * 0.9, `expected rapid acceleration > 90% cruise, got vx=${world.player.vx}`)
  assert.ok(PLAYER_CRUISE_SPEED >= 340, `expected crisp cruise speed >= 340, got ${PLAYER_CRUISE_SPEED}`)

  // Reverse left for 0.12s -> must flip strongly negative without floaty lag.
  for (let i = 0; i < 8; i += 1) world.update(1 / 60, neutralControls({ move: { x: -1, y: 0 }, engaged: true }))
  assert.ok(world.player.vx < -PLAYER_CRUISE_SPEED * 0.8, `expected snappy reversal, got vx=${world.player.vx}`)

  // Both lines of each death notice use Chinese.
  const cjk = /[\u4e00-\u9fff]/
  for (const [title, subtitle] of Object.values(DEATH_COPY)) {
    assert.strictEqual(cjk.test(title), true, `expected Chinese in death title: ${title}`)
    assert.strictEqual(cjk.test(subtitle), true, `expected Chinese in death subtitle: ${subtitle}`)
  }
})
