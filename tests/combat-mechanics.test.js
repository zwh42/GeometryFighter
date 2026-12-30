const test = require('node:test')
const assert = require('node:assert/strict')
const { GeometryWorld, HULL_REPAIR_COST, START_HULL } = require('../assets/scripts/simulation.ts')
const { BossFight } = require('../assets/scripts/boss-run.ts')
const {
  FAULT_OVERDRIVE_FIRE_SCALE,
  FAULT_SURGE_DURATION,
  FIELD_REPAIR_COST
} = require('../assets/scripts/airframe.ts')

const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false, start: false, pause: false }

function start(seed = 7) {
  const w = new GeometryWorld()
  w.resize(390, 844, 1)
  w.reset(seed, 'expedition', true)
  w.player.invulnerable = 0
  w.enemies.length = 0
  w.spawnClock = 999
  w.consumeEvents()
  return w
}

test('boss strike hazards and awakened black holes temper geoms for 3x economy progress (#086)', () => {
  const w = start(11)
  w.build.install(0)
  const boss = w.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.layout(w.width, w.height, 1)
  boss.phase = 'strike'
  boss.timer = 0.5
  boss.hazards = [{ ax: -120, ay: 120, bx: 120, by: 120, radius: 24, shape: 'band' }]
  w.geoms.push({ x: 0, y: 120, vx: 0, vy: 0, life: 1.2, phase: 0, dead: false })
  w.geoms.push({ x: 0, y: -140, vx: 0, vy: 0, life: 1.2, phase: 0, dead: false })

  w.updateGeoms(1 / 60)
  assert.equal(w.geoms[0].tempered, true)
  assert.ok(w.geoms[0].life > 8, 'tempering refreshes geom lifetime')
  assert.equal(w.geoms[1].tempered, undefined)
  assert.ok(w.consumeEvents().some(e => e.kind === 'geom_temper'))

  // Collecting a tempered geom awards 3x multiplier, salvage, and fault/hull progress.
  w.geoms[0].x = w.player.x
  w.geoms[0].y = w.player.y
  w.updateGeoms(1 / 60)
  assert.equal(w.geomTotal, 3)
  assert.equal(w.build.salvage, 3)

  // Dormant black hole does not temper; awakened black hole tempers nearby geoms.
  w.expedition.boss = null
  const bh = w.spawnEnemy('blackhole', 80, 80, false)
  bh.spawnTimer = 0
  bh.awake = false
  w.geoms = [{ x: 140, y: 80, vx: 0, vy: 0, life: 2, phase: 0, dead: false }]
  w.updateGeoms(1 / 60)
  assert.equal(w.geoms[0].tempered, undefined)
  bh.awake = true
  w.updateGeoms(1 / 60)
  assert.equal(w.geoms[0].tempered, true)

  // Tempered geom gives 3x economy/salvage/fault progress while keeping hull repair at 1x (preserving 3-min curve).
  w.hull = START_HULL - 1
  w.repairFragments = 0
  w.geoms[0].x = w.player.x
  w.geoms[0].y = w.player.y
  w.updateGeoms(1 / 60)
  assert.equal(w.repairFragments, 1)
  assert.equal(w.geomTotal, 6)
})

test('dashing pouncers and erupting black holes shatter nearby repulsar shields without disturbing RNG (#087)', () => {
  const w = start(19)
  const repulsar = w.spawnEnemy('repulsar', 80, 0, false)
  repulsar.spawnTimer = 0
  assert.ok(repulsar.shieldHits > 0)

  const pouncer = w.spawnEnemy('pouncer', 60, 0, false)
  pouncer.spawnTimer = 0
  pouncer.age = 2.05 // active dash window (>= 1.95)
  pouncer.angle = 0

  const seedBefore = w.seed
  w.updateEnemies(1 / 60)
  assert.equal(repulsar.shieldHits, 0)
  assert.equal(w.seed, seedBefore, 'bonus shield-shatter drops do not perturb combat RNG')
  assert.ok(w.geoms.filter(g => g.noHeal).length >= 2)
  assert.ok(w.consumeEvents().some(e => e.kind === 'deflect' && e.text === '借势破盾'))

  // Erupting black hole shatters repulsar shields within blast radius too.
  const rep2 = w.spawnEnemy('repulsar', -60, 0, false)
  rep2.spawnTimer = 0
  const bh = w.spawnEnemy('blackhole', 0, 0, false)
  bh.spawnTimer = 0
  w.eruptBlackhole(bh)
  assert.equal(rep2.shieldHits, 0)
})

test('cleared enemy bullets convert to non-healing multiplier crystals via gravity resonance and Armor III (#208)', () => {
  const w = start(23)
  w.build.install(0) // fire 1
  w.build.core = 'gravity'
  w.expedition.upgrades.magnet = 1
  const boss = w.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.layout(w.width, w.height, 1)
  boss.phase = 'strike'
  boss.bullets = Array.from({ length: 12 }, (_, i) => ({
    x: boss.x + (i - 6) * 10, y: boss.y, vx: 0, vy: 120, radius: 6, angle: Math.PI / 2,
    life: 2, shape: 'orb', color: '#ff554d', dead: false
  }))
  w.aimTarget = boss
  w.build.counter = true
  const seedBefore = w.seed
  w.updateAirframe(1 / 60, Math.atan2(boss.y - w.player.y, boss.x - w.player.x))
  assert.equal(w.seed, seedBefore, 'bullet conversion does not consume combat RNG')
  assert.equal(w.geoms.filter(g => g.noHeal).length, 10, 'capped at 10 converted bullets per burst')

  // Collecting non-healing converted crystals raises multiplier without healing hull.
  w.hull = START_HULL - 1
  w.repairFragments = 0
  const beforeTotal = w.geomTotal
  for (const g of w.geoms) { g.x = w.player.x; g.y = w.player.y }
  w.updateGeoms(1 / 60)
  assert.equal(w.geomTotal, beforeTotal + 10)
  assert.equal(w.repairFragments, 0, 'converted bullet crystals do not dilute hull repair difficulty')

  // Armor III deflection converts deflected bullets to non-healing geoms.
  const w2 = start(29)
  w2.build.install(1)
  w2.build.install(1)
  w2.build.install(1)
  w2.player.angle = 0
  w2.swarmShots = [
    { x: 20, y: 0, vx: -100, vy: 0, radius: 6, angle: Math.PI, life: 2, shape: 'orb', color: '#ff554d', dead: false },
    { x: 35, y: 5, vx: -100, vy: 0, radius: 6, angle: Math.PI, life: 2, shape: 'orb', color: '#ff554d', dead: false }
  ]
  w2.takePlayerHit(1)
  assert.equal(w2.geoms.filter(g => g.noHeal).length, 2)
})

test('consecutive boss grazes build a near-miss streak, tighten cooldown, drop crystals, and reset on hull hit (#104)', () => {
  const w = start(31)
  w.build.install(0)
  const boss = w.expedition.boss = new BossFight('rift', '#ff48ed', 0)
  boss.layout(w.width, w.height, 1)
  boss.phase = 'open'
  boss.timer = 20
  const move = { ...idle, move: { x: 0, y: 1 }, engaged: true }
  const radius = 5.8
  const gap = w.player.radius + radius * 0.68 + 7

  const passShot = () => {
    w.player.x = 0; w.player.y = 0; w.player.vx = 0; w.player.vy = 450
    w.build.counter = false
    w.build.slipCooldown = 0
    const vx = 240, vy = 0
    const dx = vx - w.player.vx, dy = vy - w.player.vy
    const speed = Math.hypot(dx, dy)
    boss.bullets = [{
      x: -dy / speed * gap - dx * 0.09, y: dx / speed * gap - dy * 0.09,
      vx, vy, radius, angle: 0, life: 5, shape: 'orb', color: '#ff554d', dead: false
    }]
    for (let i = 0; i < 12; i++) w.update(1 / 60, move)
  }

  const countNoHeal = () => w.geoms.filter(g => !g.dead && g.noHeal).length

  let before = w.geomTotal
  passShot()
  assert.equal(w.build.slipStreak, 1)
  const cd1 = w.build.slipCooldown
  assert.equal((w.geomTotal - before) + countNoHeal(), 1)
  w.geoms.length = 0

  before = w.geomTotal
  passShot()
  assert.equal(w.build.slipStreak, 2)
  assert.ok(w.build.slipCooldown < cd1, 'second consecutive graze shortens cooldown')
  assert.equal((w.geomTotal - before) + countNoHeal(), 2)
  assert.ok(w.consumeEvents().some(e => e.kind === 'slip_counter' && e.amount === 2))
  w.geoms.length = 0

  before = w.geomTotal
  passShot()
  assert.equal(w.build.slipStreak, 3)
  assert.equal((w.geomTotal - before) + countNoHeal(), 3)

  // Hull damage breaks the graze streak.
  w.player.invulnerable = 0
  w.takePlayerHit(1)
  assert.equal(w.build.slipStreak, 0)
})

test('component malfunction grants overdrive and clutch repair triggers overclock surge (#255)', () => {
  const w = start(37)
  w.build.install(0) // fire 1
  w.build.install(w.build.offeredMod(2) === 'guard' ? 2 : 3) // guard wing
  w.build.guardCharge = 0
  w.build.guardCooldown = 6

  // Baseline fire clock without fault.
  w.fire(0)
  const baseInterval = w.fireClock

  // Trigger fault -> active overdrive speeds up fire rate and cruise speed.
  w.build.startFault()
  assert.equal(w.build.faultOverdrive, true)
  w.fire(0)
  assert.ok(Math.abs(w.fireClock - baseInterval / FAULT_OVERDRIVE_FIRE_SCALE) < 1e-6)

  // Advance fault into clutch window (remaining <= 1.5s) and finish repair.
  w.build.fault.remaining = 1.1
  w.build.fault.collected = FIELD_REPAIR_COST - 1
  w.geoms = [{ x: w.player.x, y: w.player.y, vx: 0, vy: 0, life: 5, phase: 0, dead: false }]
  w.updateGeoms(1 / 60)

  assert.equal(w.build.fault, null)
  assert.equal(w.build.faultSurge, FAULT_SURGE_DURATION)
  assert.equal(w.build.faultOverdrive, true)
  assert.equal(w.build.guardReady, true, 'clutch repair instantly tops off guard wing shield')
  assert.ok(w.consumeEvents().some(e => e.kind === 'fault_surge'))

  // Fault surge freezes during boss arrival so it carries into active boss combat.
  const boss = w.expedition.boss = new BossFight('rift', '#ff48ed', 1)
  boss.layout(w.width, w.height, 1)
  boss.phase = 'arrival'
  boss.timer = 1
  const beforeArrival = w.build.faultSurge
  w.update(1 / 60, idle)
  assert.equal(w.build.faultSurge, beforeArrival)
  boss.phase = 'open'
  w.update(1 / 60, idle)
  assert.ok(w.build.faultSurge < beforeArrival)
})

test('counterattack healing clears repair delay on active close-range kills, not while stationary, and rallies in boss fights (#210)', () => {
  const w = start(41)
  w.expedition.extend()
  w.expedition.cleared = 3 // sector 4 -> repairDelay = 4.5s
  w.takePlayerHit(1)
  assert.equal(w.repairDelay, 4.5)
  assert.equal(w.rallyTimer, 2.5)
  w.repairFragments = HULL_REPAIR_COST

  // Stationary close-range elite kill must NOT trigger rally (anti-AFK balance).
  const stationaryTarget = w.spawnEnemy('grunt', 60, 0, false)
  stationaryTarget.armored = true
  stationaryTarget.spawnTimer = 0
  w.player.vx = w.player.vy = 0
  w.build.motionX = w.build.motionY = 0
  w.killEnemy(stationaryTarget, false, false, false)
  assert.equal(w.repairDelay, 4.5)
  assert.equal(w.hull, START_HULL - 1)

  // Active piloting diving toward a close-range elite kill cuts repairDelay by 2s and starts cooldown.
  w.build.motionX = 180
  w.build.motionY = 0
  const elite = w.spawnEnemy('grunt', 80, 0, false)
  elite.armored = true
  elite.spawnTimer = 0
  w.killEnemy(elite, false, false, false)
  assert.equal(w.repairDelay, 2.5)
  assert.equal(w.rallyTimer, 0)
  assert.ok(w.rallyCooldown > 0)
  assert.ok(w.consumeEvents().some(e => e.kind === 'rally'))

  // After cooldown clears, a second hit with a shorter delay (sector 2 -> 1.5s) is cleared completely and heals immediately!
  w.rallyCooldown = 0
  w.expedition.cleared = 1
  w.player.invulnerable = 0
  w.takePlayerHit(1)
  assert.equal(w.repairDelay, 1.5)
  assert.equal(w.rallyTimer, 2.5)
  w.repairFragments = HULL_REPAIR_COST
  const elite2 = w.spawnEnemy('grunt', 80, 0, false)
  elite2.armored = true
  elite2.spawnTimer = 0
  w.build.motionX = 180
  w.build.motionY = 0
  w.killEnemy(elite2, false, false, false)
  assert.equal(w.repairDelay, 0)
  assert.equal(w.hull, START_HULL - 1)

  // During a boss fight, breaking a boss part within the rally window grants +1 repair fragment.
  w.rallyCooldown = 0
  const boss = w.expedition.boss = new BossFight('siege', '#ff48ed', 1)
  boss.layout(w.width, w.height, 1)
  boss.phase = 'warning'
  w.player.invulnerable = 0
  w.takePlayerHit(1)
  assert.equal(w.rallyTimer, 2.5)
  w.repairFragments = HULL_REPAIR_COST - 1
  const part = boss.parts[0]
  part.health = 1
  w.bullets = [{ x: part.x, y: part.y, radius: 4, vx: 100, vy: 0, angle: 0, life: 1, kind: 'bullet', source: 'player', target: null }]
  w.resolveCollisions()
  assert.equal(w.hull, START_HULL - 1, 'rally +1 fragment completes the hull repair immediately')
  assert.ok(w.consumeEvents().some(e => e.kind === 'rally'))
})

test('new combat mechanics render cleanly and surface HUD status cues', () => {
  const { dispatchWorldEvents } = require('../assets/scripts/world-feedback.ts')
  const { FireworkEffects } = require('../assets/scripts/effects.ts')
  const { ReactiveGridLattice } = require('../assets/scripts/presentation.ts')
  const { VectorRenderer } = require('../assets/scripts/renderer.ts')
  const { renderCombatEntities } = require('../assets/scripts/combat-renderer.ts')
  const { EraDeck } = require('../assets/scripts/visual-era.ts')

  const w = start(43)
  w.build.install(0)
  w.build.startFault()
  w.geoms.push({ x: 30, y: 30, vx: 0, vy: 0, life: 5, phase: 0.4, dead: false, tempered: true })
  w.geoms.push({ x: -30, y: 30, vx: 0, vy: 0, life: 5, phase: 0.8, dead: false, noHeal: true })

  const r = new VectorRenderer(4096, true)
  r.begin()
  renderCombatEntities({
    world: w,
    effects: new FireworkEffects(),
    exhaust: null,
    fleet: null,
    frameOptions: {},
    eras: new EraDeck(43),
    era: 3,
    bossEra: 4,
    compactArt: false,
    qualityTier: 2,
    unitsPerCssPixel: 1,
    time: 1.5,
    refitTimer: 0,
    refitSystem: -1,
    flightArt: { gunOffset: 0, armorOffset: 0, modOffset: 0, guardReady: false, bank: 0, podAway: false, muzzleFlash: false }
  }, r)
  assert.ok(r.instanceCount > 10)

  const messages = []
  const cues = []
  const ctx = {
    world: w,
    effects: new FireworkEffects(),
    gridLattice: new ReactiveGridLattice(),
    gridLayout: { left: -195, right: 195, bottom: -422, top: 422, cols: 8, rows: 14 },
    synth: { cue: name => cues.push(name), shoot() {}, boss() {}, cancelLock() {} },
    platform: {},
    unitsPerCssPixel: 1,
    qualityTier: 2,
    shakeIntensity: 0,
    flashIntensity: 0,
    chromaIntensity: 0,
    borderPulse: 0,
    cameraZoom: 1,
    hudClock: 0,
    hullWarningAt: -Infinity,
    hullWarningY: null,
    addShake() {},
    showMessage: text => messages.push(text)
  }
  dispatchWorldEvents(ctx, [
    { kind: 'geom_temper', x: 0, y: 0, color: '#ffe45c', amount: 3, text: '淬炼金晶！', weight: 0 },
    { kind: 'fault_surge', x: 0, y: 0, color: '#ffe45c', amount: 1, text: '压哨超频 · 火力过载', weight: 0 },
    { kind: 'rally', x: 0, y: 0, color: '#4dff67', amount: 1, text: '反击夺回 · 立即修复', weight: 0 },
    { kind: 'slip_counter', x: 0, y: 0, color: '#77e8d5', amount: 2, text: '擦弹连击 ×2', weight: 0 },
    { kind: 'deflect', x: 0, y: 0, color: '#42efff', amount: 1, text: '借势破盾', weight: 16, angle: 0 }
  ])
  assert.ok(messages.includes('压哨超频 · 火力过载'))
  assert.ok(messages.includes('反击夺回 · 立即修复'))
  assert.ok(cues.includes('powerUp'))
  assert.ok(cues.includes('recharge'))
  assert.ok(cues.includes('shieldBreak'))
})
