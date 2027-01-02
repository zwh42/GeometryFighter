import { FlightTarget, REWARD_SECONDS, SORTIES, sortieFor } from './flight-events.ts'
import type { Sortie } from './flight-events.ts'
import { CORES, CORE_FROM_BOSS, RECALL_RANGE, RECALL_TIME, FIELD_RADIUS, DILATION_RADIUS, WELL_RADIUS, availableLanes, mirrorPosition } from './flight-core.ts'
import type { CoreKind, Echo } from './flight-core.ts'
import {
  AirframeBuild,
  BUILD_GOLD,
  BUILD_TEAL,
  ECHO_DELAY,
  ECHO_PORT,
  FAULT_OVERDRIVE_DAMAGE_BONUS,
  FAULT_OVERDRIVE_FIRE_SCALE,
  FAULT_OVERDRIVE_SPEED_SCALE,
  FLIGHT_MODS,
  GUN_SIDE,
  LANCE_TIP,
  RELAY_PORT,
  SLIP_BANK_TIME,
  WING_PORT,
  gunForward
} from './airframe.ts'
import { COMBAT_ART_SCALE } from './design-tokens.ts'
import { Gunnery, BANK_SINE, FRAGMENT_CONE, MISSILE_SPEED, steerMissile } from './gunnery.ts'
import {
  AZURE_DROP, CombatDrive, CORE_PX, FOCUS_SPEED, GRAZE_PX, LAST_CHANCE, RUSH_RANGE, crossesCore, polarityColor
} from './combat-drive.ts'
import { BossRun, BossFight, CLOSE_DISTANCE, FOCUS_DISTANCE, BOSS_BULLET_HIT_SCALE, BOSS_CELEBRATION_DURATION, BOSS_NAMES, BOSS_WAVE_INTERVAL, BOSS_WARNING_LEAD, LINKS, RUSH_FAULT_AT, RUSH_SECONDS, UPGRADES, hazardTouches } from './boss-run.ts'
import type { BossBullet, BossKind, BossPart } from './boss-run.ts'
import { COLORS, ENEMY_ART_COLOR, GEOM_ART, LIGHTNING_ART, MUTATED_ART, REPULSAR_SHIELD_ART, SUPER_EVENT_ART, SUPER_WEAPON_ART, WEAPON_PICKUP_ART, WEAPON_PICKUP_LABELS } from './design-tokens.ts'
import {
  angleDelta,
  clamp,
  length,
  movingCircleEntry,
  normalized,
  normalizeInto,
  segmentCircleEntry,
  snakeSegmentRadius
} from './simulation-math.ts'
import type { MovingPoint } from './simulation-math.ts'
export {
  clamp,
  length,
  normalized,
  normalizeInto,
  snakeSegmentRadius
} from './simulation-math.ts'
import {
  MAX_LIVE_ENEMIES,
  ONSCREEN_SPAWN_GRACE,
  ONSCREEN_SPAWN_MARGIN,
  SPAWN_MIN_DISTANCE,
  SPAWN_MIN_DISTANCE_ONSCREEN,
  pickEnemyKind,
  spawnEnemyOnscreenPos,
  spawnMutatorOutbreakFormation,
  spawnRocketWallSweepFormation,
  spawnWaveBatch,
  type WaveDirectorContext
} from './simulation-waves.ts'
export {
  MAX_LIVE_ENEMIES,
  ONSCREEN_SPAWN_GRACE,
  ONSCREEN_SPAWN_MARGIN,
  SPAWN_MIN_DISTANCE,
  SPAWN_MIN_DISTANCE_ONSCREEN
} from './simulation-waves.ts'
import {
  HOMING_BURST_COUNT,
  MAX_SUPPLIES,
  MINE_BLAST_RADIUS,
  MINE_COUNT,
  MINE_TRIGGER_RADIUS,
  SINGULARITY_PULL_RADIUS,
  SUPER_DURATIONS,
  SUPPLY_HITS,
  SUPPORT_GAP,
  activateSuperWeaponSupport,
  collectSupplyBeacon,
  endSuperWeaponSupport,
  spawnAllyBullet,
  spawnSupplyBeacon,
  updateAllyUnits,
  updateMineUnits,
  updateSingularityUnits,
  updateSupplyBeacons,
  updateTurretUnits,
  type SupportContext
} from './simulation-support.ts'
export {
  HOMING_BURST_COUNT,
  MAX_SUPPLIES,
  MINE_BLAST_RADIUS,
  MINE_COUNT,
  MINE_TRIGGER_RADIUS,
  SINGULARITY_PULL_RADIUS,
  SUPER_DURATIONS,
  SUPPLY_HITS,
  SUPPORT_GAP
} from './simulation-support.ts'
import { SpatialIndex } from './spatial-index.ts'
import { sampleDifficulty } from './progression.ts'
import type { Difficulty } from './progression.ts'
import type { BeatState } from './core-types.ts'
import {
  DEFAULT_MODE,
  GAME_MODES,
  WEAPON_DURATIONS,
  WEAPON_PICKUP_KINDS
} from './simulation-types.ts'
import type {
  Ally,
  Bullet,
  ControlState,
  DroneRole,
  Enemy,
  EnemyKind,
  FriendlySingularity,
  GameMode,
  GameState,
  Geom,
  LightningArc,
  Mine,
  Player,
  ShotKind,
  SnakeSegment,
  SuperWeaponKind,
  Supply,
  TemporaryWeaponKind,
  Turret,
  Vector,
  WeaponPickup,
  WeaponPickupKind,
  Wingman,
  WorldEvent,
  WorldEventKind
} from './simulation-types.ts'
export {
  DEFAULT_MODE,
  GAME_MODES,
  WEAPON_DURATIONS,
  WEAPON_PICKUP_KINDS
} from './simulation-types.ts'
export type {
  Ally,
  Bullet,
  ControlState,
  DroneRole,
  Enemy,
  EnemyKind,
  FriendlySingularity,
  GameMode,
  GameState,
  Geom,
  LightningArc,
  Mine,
  Player,
  ShotKind,
  SnakeSegment,
  SuperWeaponKind,
  Supply,
  Turret,
  Vector,
  WeaponPickup,
  WeaponPickupKind,
  Wingman,
  WorldEvent,
  WorldEventKind
} from './simulation-types.ts'

interface EnemyCollider extends Vector {
  previousX?: number
  previousY?: number
  enemy: Enemy
  radius: number
  segment?: Vector
  head: boolean
}

const ENEMY_VALUE: Record<EnemyKind, number> = {
  wanderer: 25,
  grunt: 50,
  weaver: 100,
  spinner: 100,
  flanker: 135, pouncer: 135, interceptor: 135,
  snake: 150,
  rocket: 100,
  repulsar: 150,
  blackhole: 150,
  mutator: 150,
  proton: 75
}

const KILL_PARTICLE_WEIGHT: Record<EnemyKind, number> = {
  wanderer: 34,
  grunt: 42,
  weaver: 48,
  spinner: 54,
  flanker: 50, pouncer: 50, interceptor: 50,
  snake: 68,
  rocket: 52,
  repulsar: 76,
  blackhole: 135,
  mutator: 64,
  proton: 28
}

const GEOM_DROPS: Record<EnemyKind, number> = {
  wanderer: 1,
  grunt: 1,
  weaver: 1,
  spinner: 1,
  flanker: 2, pouncer: 2, interceptor: 2,
  snake: 3,
  rocket: 1,
  repulsar: 2,
  blackhole: 5,
  mutator: 2,
  proton: 1
}

const PLAYER_LOGICAL_RADIUS = 9.5
export const PLAYER_DRAG = 22
export const PLAYER_CRUISE_SPEED = 360
const PLAYER_MAX_VELOCITY = 580
const PURSUIT_RANGE = 150
const PURSUIT_SECONDS = 1.6
const ESCAPE_BOOST_DURATION = 1.25
const ESCAPE_BOOST_COOLDOWN = 3.6
const ESCAPE_BOOST_SPEED_SCALE = 1.32
const ENEMY_LOGICAL_RADIUS: Record<EnemyKind, number> = {
  wanderer: 11,
  grunt: 12,
  weaver: 12,
  spinner: 13,
  flanker: 12, pouncer: 12, interceptor: 12,
  snake: 10,
  rocket: 12,
  repulsar: 15,
  blackhole: 18,
  mutator: 13,
  proton: 7.5
}

const MAX_ARMORED_ENEMIES = 3
const ARMORED_SPEED_SCALE = 0.38
export const CONTACT_RADIUS_SCALE = 0.76
export const MAX_BULLETS = 220
// Punchy 5-tier Geometry Wars weapon evolution starting with twin parallel streams!
const WEAPON_PATTERNS: readonly (readonly number[])[] = [
  [-0.032, 0.032],
  [-0.085, 0, 0.085],
  [-0.12, -0.04, 0.04, 0.12],
  [-0.175, -0.085, 0, 0.085, 0.175],
  [-0.24, -0.155, -0.075, 0, 0.075, 0.155, 0.24]
]
const STANDARD_INTERVAL = [0.088, 0.08, 0.072, 0.064, 0.056] as const
const WEAPON_TIER_SCORES: readonly number[] = [10000, 45000, 140000, 350000]
const OVERLOAD_PATTERN: readonly number[] = [-0.28, -0.21, -0.14, -0.07, 0, 0.07, 0.14, 0.21, 0.28]
export const MAX_WEAPON_PICKUPS = 2
const WEAPON_PICKUP_LIFE = 14
const WEAPON_PICKUP_MAGNET_RANGE = 115
const WEAPON_PICKUP_RADIUS = 18
const SECTOR_DELIVERIES = ['homing', 'split', 'ricochet', 'wingman', 'lightning', 'overload', 'shield'] as const
const PICKUP_SHIELD_HITS = 2
const PICKUP_SHIELD_IMPACT_GRACE = 0.65
const DEATH_PAUSE_SECONDS = 1.15
export const REVIVE_GRACE = 3
const HULL_HIT_GRACE = 1.25
const CLUSTER_SHELL_SPEED = 620
const CLUSTER_SHELL_LIFE = 0.44
export const CLUSTER_SHARD_COUNT = 5
const CLUSTER_SHARD_SPEED = 780
const LIGHTNING_RANGE = 560
const LIGHTNING_CHAIN_RANGE = 235
const LIGHTNING_MAX_CHAINS = 3
export const MAX_LIGHTNING_ARCS = 24
const RICOCHET_BOUNCES = 3
const REPULSAR_SHIELD_DOT = Math.cos(REPULSAR_SHIELD_ART.arcHalfAngle)
const REPULSAR_SHIELD_HITS = 5
const ENEMY_INDEX_CELL_SIZE = 96
const COLLISION_QUERY_RADIUS = 64
export const AIM_INPUT_THRESHOLD = 0.1
export const AIM_HEADING_RESPONSE = 34
export const AIM_ASSIST_HALF_ANGLE = Math.PI * 26 / 180
const AUTO_LOCK_RANGE = 540
const CLOSE_THREAT_RANGE = 215
const BULLET_HIT_FORGIVENESS = 4.5

// Geometry Wars 2 Geoms: EVERY geom immediately boosts the multiplier by +1!
export const MAX_GEOMS = 220
const GEOM_LIFE = 9.5
const FIELD_REPAIR_RANGE = 68
const GEOM_MAGNET_RANGE = 126
const GEOM_STREAK_MAGNET_BONUS = 52
const GEOM_MAGNET_PULL = 2900
const GEOM_COLLECT_RADIUS = 24
const EARLY_MULTIPLIER = 50
export const GEOMS_PER_MULTIPLIER = 12
export const MAX_MULTIPLIER = 999
export const MAX_SCORE = 99999999
const MULTIPLIER_MILESTONES: readonly number[] = [10, 25, 50, 100, 150, 200, 300, 500, 750]

const MATERIALIZE_CLEARANCE = 34
const MATERIALIZE_EXTENSION = 0.2
const MATERIALIZE_EXTENSION_LIMIT = 1.0
export const BLACKHOLE_ERUPT_MASS = 2.25
export const BLACKHOLE_ERUPT_PROTONS = 8
export const BLACKHOLE_SUPERNOVA_RADIUS = 165
const WEAVER_DODGE_RANGE = 128
const WEAVER_DODGE_COOLDOWN = 0.65
const WEAVER_DODGE_IMPULSE = 280
export const SPINNER_CHILD_COUNT = 2
const SPINNER_CHILD_SCALE = 0.56
const SPINNER_CHILD_GRACE = 0.32

export const START_HULL = 5
export const MAX_HULL = 7
export const HULL_REPAIR_COST = 6

export function weaponTier(score: number): number {
  if (score >= WEAPON_TIER_SCORES[3]) return 5
  if (score >= WEAPON_TIER_SCORES[2]) return 4
  if (score >= WEAPON_TIER_SCORES[1]) return 3
  if (score >= WEAPON_TIER_SCORES[0]) return 2
  return 1
}

// allow: SIZE_OK — deterministic world state stays contiguous so frame-step ordering remains auditable.
export class GeometryWorld {
  expedition: BossRun | null = null
  width = 720
  height = 1280
  state: GameState = 'title'
  readonly mode: GameMode = DEFAULT_MODE
  build: AirframeBuild | null = null
  private routeSeed = 0
  flightTarget: FlightTarget | null = null
  flightReward: Sortie | null = null
  rewardTime = 0
  awaitingPilot = false
  private revived = false
  private volley = 0
  readonly drive = new CombatDrive()
  readonly guns = new Gunnery()
  get coreRadius(): number { return CORE_PX * this.unitsPerPixel }
  private bombHeld = false
  elapsed = 0
  score = 0
  highScore = 0
  hull = START_HULL
  maxHull = START_HULL
  repairFragments = 0
  repairDelay = 0
  rallyTimer = 0
  rallyCooldown = 0
  private bonusGeomSeq = 0
  private destructionTimer = 0
  multiplier = 1
  kills = 0
  wave = 1
  killChain = 0
  killChainTimer = 0
  geomStreak = 0
  geomStreakTimer = 0
  private nextMilestoneIndex = 0
  readonly difficulty: Difficulty = { cap: 22, batch: 2, interval: 0.96, speed: 1, healthBonus: 0, armoredChance: 0, phase: 'steady' }
  spawnClock = 0
  supportCooldown = 0
  superTimer = 0
  activeSuper: SuperWeaponKind | null = null
  activeWeapon: TemporaryWeaponKind | null = null
  pickupShieldHits = 0
  weaponTimer = 0
  weaponMaxTimer = 0
  private weaponBag: WeaponPickupKind[] = []
  private lastWeaponKind: WeaponPickupKind | null = null
  shieldCharges = 0
  private supplyBag: SuperWeaponKind[] = []
  private lastSupplyEffect: SuperWeaponKind | null = null
  beat: BeatState | null = null
  private openingTargetPending = false
  private beatSyncPending = false
  private spawnSequence = 0
  // Notify the presentation layer once per nonempty batch. The new enemies
  // occupy [first, enemies.length), including both halves of a formation.
  onEnemyBatch?: (first: number, sequence: number) => void
  private setPieceCursor = 0
  fireClock = 0
  fireHeading = 0
  hasFireHeading = false
  aimTarget: Vector | null = null
  aimedSegment: SnakeSegment | null = null
  private formationIndex = 0
  escapeBoostTimer = 0
  escapeBoostCooldown = 0
  private pursuitTimer = 0
  missileTimer = 0
  overloadTimer = 0
  private wallEventCooldown = 0
  seed = 0x7219af13
  private unitsPerPixel = 1
  player: Player = this.makePlayer()
  bullets: Bullet[] = []
  readonly swarmShots: BossBullet[] = []
  private swarmClock = 0
  private followClock = 0
  private deliverySector = -1
  enemies: Enemy[] = []
  supplies: Supply[] = []
  weaponPickups: WeaponPickup[] = []
  wingmen: Wingman[] = []
  lightningArcs: LightningArc[] = []
  allies: Ally[] = []
  rescue: Ally[] = []
  turrets: Turret[] = []
  mines: Mine[] = []
  singularities: FriendlySingularity[] = []
  geoms: Geom[] = []
  geomTotal = 0
  events: WorldEvent[] = []
  private readonly enemyIndex = new SpatialIndex<EnemyCollider>()
  private readonly colliderPool: EnemyCollider[] = []
  private readonly activeColliders: EnemyCollider[] = []
  private readonly activeEnemies: Enemy[] = []
  private readonly activeRepulsars: Enemy[] = []
  private readonly collisionCandidates: EnemyCollider[] = []
  private readonly collisionQueryPoint: Vector = { x: 0, y: 0 }
  private maximumColliderRadius = 0
  private readonly normalizationScratch: Vector = { x: 0, y: 0 }
  private readonly lightningArcPool: LightningArc[] = []
  private readonly lightningBranchPool: number[][] = []
  private readonly lightningCandidates: { x: number; y: number; enemy: Enemy | null; part: BossPart | null; boss: BossFight | null; supply: Supply | null }[] = []
  private readonly lightningVisited = new Set<number>()
  private readonly chainVisited = new Set<Enemy | BossPart | null>()
  private readonly repulsarCos: number[] = []
  private readonly repulsarSin: number[] = []
  private enemyIndexDirty = true

  bossName(kind: BossKind): string {
    return BOSS_NAMES[kind]
  }

  resize(width: number, height: number, unitsPerPixel = 1): void {
    const nextUnitsPerPixel = Math.max(0.01, unitsPerPixel)
    const radiusScale = nextUnitsPerPixel / this.unitsPerPixel
    this.unitsPerPixel = nextUnitsPerPixel
    this.player.radius *= radiusScale
    for (const bullet of this.bullets) bullet.radius *= radiusScale
    for (const shot of this.swarmShots) shot.radius *= radiusScale
    for (const enemy of this.enemies) enemy.radius *= radiusScale
    for (const supply of this.supplies) supply.radius *= radiusScale
    for (const pickup of this.weaponPickups) pickup.radius *= radiusScale
    for (const mine of this.mines) {
      mine.radius *= radiusScale
      mine.triggerRadius *= radiusScale
      mine.blastRadius *= radiusScale
    }
    for (const hole of this.singularities) {
      hole.radius *= radiusScale
      hole.pullRadius *= radiusScale
    }
    this.width = Math.max(640, width)
    this.height = Math.max(360, height)
    this.flightTarget?.place(this.width, this.height)
    this.expedition?.boss?.layout(this.width, this.height, nextUnitsPerPixel)
    this.player.x = clamp(this.player.x, -this.width * 0.48, this.width * 0.48)
    this.player.y = clamp(this.player.y, -this.height * 0.48, this.height * 0.48)
    this.enemyIndexDirty = true
  }

  makePlayer(): Player {
    return {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: Math.PI * 0.5,
      radius: PLAYER_LOGICAL_RADIUS * this.unitsPerPixel,
      alive: true,
      invulnerable: 1.8
    }
  }

  random(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0
    return this.seed / 0x100000000
  }

  reset(expeditionSeed?: number, _mode: GameMode = DEFAULT_MODE, tutorial = false): void {
    this.awaitingPilot = false
    this.revived = false
    this.drive.reset()
    this.deliverySector = -1
    this.guns.reset()
    this.bombHeld = false
    this.volley = 0
    this.formationIndex = 0
    this.aimedSegment = null
    this.seed = expeditionSeed ?? Math.floor(Math.random() * 0x100000000)
    this.routeSeed = this.seed
    this.clearFlightTarget()
    this.build = new AirframeBuild(this.seed, tutorial)
    this.expedition = new BossRun(() => this.random())
    this.state = 'playing'
    this.elapsed = 0
    this.score = 0
    this.hull = this.maxHull = START_HULL
    this.repairDelay = this.repairFragments = this.rallyTimer = this.rallyCooldown = this.destructionTimer = 0
    this.bonusGeomSeq = 0
    this.multiplier = 1
    this.kills = 0
    this.wave = 1
    this.killChain = 0
    this.killChainTimer = 0
    this.geomStreak = 0
    this.geomStreakTimer = 0
    this.nextMilestoneIndex = 0
    sampleDifficulty(0, this.difficulty)
    this.swarmShots.length = 0
    this.swarmClock = 0
    this.followClock = 0
    this.spawnClock = 0.45
    this.openingTargetPending = true
    this.beatSyncPending = true
    this.spawnSequence = 0
    this.setPieceCursor = 0
    this.supportCooldown = 0
    this.allies.length = 0
    this.colliderPool.length = 0
    this.endSuperWeapon()
    this.endTemporaryWeapon()
    this.pickupShieldHits = 0
    this.weaponBag.length = 0
    this.lastWeaponKind = null
    this.supplyBag.length = 0
    this.lastSupplyEffect = null
    this.fireClock = 0
    this.fireHeading = Math.PI * 0.5
    this.hasFireHeading = false
    this.aimTarget = null
    this.escapeBoostTimer = 0
    this.escapeBoostCooldown = 0
    this.pursuitTimer = 0
    this.missileTimer = 0
    this.overloadTimer = 0
    this.wallEventCooldown = 0
    this.player = this.makePlayer()
    this.bullets.length = 0
    this.enemies.length = 0
    this.supplies.length = 0
    this.weaponPickups.length = 0
    this.wingmen.length = 0
    this.lightningArcs.length = 0
    this.rescue.length = 0
    this.allies.length = 0
    this.turrets.length = 0
    this.mines.length = 0
    this.singularities.length = 0
    this.geoms.length = 0
    this.geomTotal = 0
    this.events.length = 0
    this.enemyIndexDirty = true
    this.pushEvent('wave', 0, 88, COLORS.cyan, 1, '第 1 波 · 清剿敌群')
  }

  get inDeathPause(): boolean {
    return this.state === 'playing' && !this.player.alive && this.destructionTimer > 0
  }

  get hasRevived(): boolean { return this.revived }

  get canRevive(): boolean {
    return this.state === 'gameover' && !this.revived && !this.player.alive && !!this.expedition
  }

  // Keep the same expedition, RNG, score, loadout and damaged boss. The death
  // animation already interrupted boss hazards. Clear the swarm salvo too.
  revive(): boolean {
    if (!this.canRevive) return false
    this.revived = true
    this.guns.reset()
    this.followClock = 0
    this.bombHeld = false
    this.hull = this.maxHull
    this.repairDelay = this.repairFragments = this.rallyTimer = this.rallyCooldown = this.destructionTimer = 0
    this.swarmShots.length = 0
    this.player.vx = this.player.vy = 0
    this.player.alive = true
    this.player.invulnerable = REVIVE_GRACE
    this.awaitingPilot = true
    this.state = 'playing'
    return true
  }

  get incomingShots(): readonly BossBullet[] { return this.expedition?.boss?.bullets ?? this.swarmShots }

  get hullDamaged(): boolean { return this.hull < this.maxHull }

  get hasRefitAhead(): boolean {
    const run = this.expedition
    return Boolean(run && this.build?.refitCost)
  }

  // The wave and the quiet interval after a clear share one refit slot.
  // Keep banking pickups through the warning, fight and victory fireworks.
  private canOpenRefit(run: BossRun): boolean {
    return this.state === 'playing' && this.player.alive && !this.hullDamaged &&
      !run.boss && !run.warningTriggered && run.approach > BOSS_WARNING_LEAD &&
      !run.drafting && run.refitDelay <= 0 && run.celebrationTimer === 0 && run.cleared < run.stages.length && !!this.build?.canRefit
  }

  update(dt: number, controls: ControlState, beat?: BeatState | null, activeDt = dt): void {
    this.beat = beat ?? null
    if (controls.start && (this.state === 'title' || this.state === 'gameover')) this.reset()
    if (controls.pause && (this.state === 'paused' || (this.state === 'playing' && this.player.alive))) {
      this.state = this.state === 'playing' ? 'paused' : 'playing'
    }
    const run = this.expedition
    if (this.state !== 'playing' || !run || run.choosing) return
    if (this.awaitingPilot) {
      if (!controls.engaged && !controls.move.x && !controls.move.y) return
      this.awaitingPilot = false
    }
    if (!this.player.alive) {
      this.destructionTimer = Math.max(0, this.destructionTimer - activeDt)
      if (this.destructionTimer <= 1e-9) this.state = 'gameover'
      return
    }

    const drive = this.drive
    const trigger = !!controls.bomb && !this.bombHeld && drive.ready && !run.celebrationTimer
    this.bombHeld = !!controls.bomb
    if (drive.critical && !trigger) {
      drive.grace = Math.max(0, drive.grace - activeDt)
      if (drive.grace <= 1e-9) this.finishDeath()
      return
    }
    const before = drive.polarity
    const lastChance = drive.critical
    if (trigger) drive.launch(this.player, this.width, this.height)
    drive.tick(activeDt, !!controls.focus, this.incomingShots.length, run.boss?.phase === 'strike' || !!run.boss?.latched)
    if (drive.polarity !== before) {
      this.pushEvent('polarity', this.player.x, this.player.y, polarityColor(drive.polarity), drive.focus ? 1 : 0, '')
    }
    if (trigger) {
      this.player.invulnerable = Math.max(this.player.invulnerable, lastChance ? 1.5 : 1.2)
      this.pushEvent('pulse', this.player.x, this.player.y, polarityColor(drive.polarity), lastChance ? 2 : 1, lastChance ? '极限脱险' : '')
    }
    const step = Math.min(dt, 0.034)
    const movement = step * drive.scale
    const value = drive.collect(activeDt, this.player)
    if (value) this.addScore(value)
    const pickup = drive.chime(value)
    if (pickup) this.pushEvent('gem', this.player.x, this.player.y, COLORS.gold, pickup, '')
    if (this.openingTargetPending && !run.cleared && !run.boss && !this.enemies.length) {
      // Put one ordinary, vulnerable target in view for the opening volley.
      const distance = Math.min(this.height * 0.28, 160 * this.unitsPerPixel)
      this.spawnEnemy('grunt', 0, distance, false).spawnTimer = 0
    }
    this.openingTargetPending = false
    this.elapsed += step
    run.refitDelay = Math.max(0, run.refitDelay - step)
    this.repairDelay = this.repairDelay > step + 1e-9 ? this.repairDelay - step : 0
    this.rallyTimer = this.rallyTimer > step + 1e-9 ? this.rallyTimer - step : 0
    this.rallyCooldown = this.rallyCooldown > step + 1e-9 ? this.rallyCooldown - step : 0
    this.wallEventCooldown = Math.max(0, this.wallEventCooldown - step)
    if (this.killChainTimer > 0) {
      this.killChainTimer = Math.max(0, this.killChainTimer - step)
      if (this.killChainTimer === 0) this.killChain = 0
    }
    if (this.geomStreakTimer > 0) {
      this.geomStreakTimer = Math.max(0, this.geomStreakTimer - step)
      if (this.geomStreakTimer === 0) this.geomStreak = 0
    }

    this.missileTimer = Math.max(0, this.missileTimer - step)
    this.overloadTimer = Math.max(0, this.overloadTimer - step)
    this.supportCooldown = Math.max(0, this.supportCooldown - step)
    if (this.superTimer > 0) {
      this.superTimer = Math.max(0, this.superTimer - step)
      if (this.superTimer === 0) this.endSuperWeapon()
    }
    if (this.weaponTimer > 0) {
      this.weaponTimer = Math.max(0, this.weaponTimer - step)
      if (this.weaponTimer === 0) this.endTemporaryWeapon()
    }

    const fault = this.build?.fault
    if (fault && this.build?.tickFault(step)) {
      this.pushEvent('build_lost', this.player.x, this.player.y, COLORS.orange, 1, fault.name + '已脱落')
    }
    if (this.build && this.build.faultSurge > 0 && run.boss?.phase !== 'arrival' && !run.celebrationTimer) {
      this.build.faultSurge = Math.max(0, this.build.faultSurge - step)
    }
    const startX = this.player.x, startY = this.player.y
    const skimBoss = this.build?.frame && this.player.invulnerable === 0 &&
      length(controls.move.x, controls.move.y) > AIM_INPUT_THRESHOLD ? run.boss : null
    this.updatePlayer(step, controls)
    if (this.build?.core && !run.celebrationTimer) this.updateCore(step, this.build)
    if (run.boss && this.player.alive) {
      const boss = run.boss
      const previousPhase = boss.phase
      const locked = boss.latched
      boss.update(movement, this.player, this.width, this.height, run.upgrades.chrono,
        this.build?.guardReady ? this.build.pod : null, !!this.build?.dilation)
      if (!locked && boss.latched && boss.hazards.some(h => h.shape === 'band')) {
        this.pushEvent('boss_latch', boss.x, boss.y, COLORS.red, 1, '')
      }
      if (boss.phase !== previousPhase && (boss.phase === 'warning' || boss.phase === 'strike')) {
        this.pushEvent(boss.phase === 'warning' ? 'boss_lock' : 'boss_strike', boss.x, boss.y, boss.color, 1, '')
      }
    }
    this.updateSupplies(step)
    this.updateWeaponPickups(step)
    this.updateEnemies(movement)
    if (!run.boss && !run.celebrationTimer) {
      this.updateSwarmShots(movement, run, startX, startY)
      if (!this.player.alive || drive.critical) return
    }
    this.updateBullets(movement)
    this.updateWingmen(step)
    this.updateLightningArcs(step)
    this.updateAllies(step)
    this.updateTurrets(step)
    this.updateMines(step)
    this.updateSingularities(step)
    this.resolveCollisions(startX, startY)
    if (drive.critical) return

    this.updateExpedition(run, step, startX, startY)
    if (drive.critical) return
    if (this.state === 'playing' && this.player.alive) {
      if (run.boss) this.repairDelay = 0
      if (this.repairFragments === HULL_REPAIR_COST && !this.repairDelay) this.repairHull()
      this.updateGeoms(step)
    }
    if (this.player.alive && this.player.invulnerable === 0) {
      this.checkGraze(startX, startY, !!skimBoss && run.boss === skimBoss)
    }
    if (this.build && this.canOpenRefit(run)) run.choosing = true
    this.cleanup()
  }

  private energize(amount: number): void {
    if (this.drive.ready) return
    this.drive.add(amount)
    if (this.drive.ready) this.pushEvent('pulse_ready', this.player.x, this.player.y, COLORS.gold, 1, '')
  }

  private cancelShots(shots: BossBullet[]): void {
    let count = 0
    for (const b of shots) if (!b.dead && !b.expires) this.drive.convert(b, this.player, count++)
    shots.length = 0
  }

  private absorb(shot: BossBullet, startX: number, startY: number): boolean {
    if (this.drive.sweep(shot, this.player)) return true
    if (shot.polarity !== this.drive.polarity || this.drive.sweeping ||
        !crossesCore(shot, this.player, startX, startY, this.coreRadius + shot.radius * BOSS_BULLET_HIT_SCALE)) return false
    this.drive.absorbed++
    shot.dead = true
    this.energize(5)
    this.pushEvent('absorb', this.player.x, this.player.y, polarityColor(shot.polarity), 5, '', 0, shot.angle)
    return true
  }

  // A pass counts once at closest approach, not every tick inside the halo.
  // Check after damage and armor, so a hit cannot also earn a near miss.
  private checkGraze(startX: number, startY: number, canCounter: boolean): void {
    const p = this.player, build = this.build
    const minLateralSpeed = 55 * this.unitsPerPixel
    for (const b of this.incomingShots) {
      if (b.dead || b.previousX === undefined || b.previousY === undefined) continue
      const counter = canCounter && build && !b.skimmed && !build.counter && build.slipCooldown <= 0
      if (b.grazed && !counter) continue
      // Only the part of the ship's path during which the round was live
      // contributes. Use the same relative closest point for both rewards.
      const until = b.until ?? 1
      const x = b.previousX - startX, y = b.previousY - startY
      const dx = b.x - b.previousX - (p.x - startX) * until
      const dy = b.y - b.previousY - (p.y - startY) * until
      const square = dx * dx + dy * dy, approach = -(x * dx + y * dy)
      if (approach < 0 || approach >= square) continue
      const t = approach / square, nearX = x + t * dx, nearY = y + t * dy
      const gap = (Math.hypot(nearX, nearY) - this.coreRadius - b.radius * BOSS_BULLET_HIT_SCALE) / this.unitsPerPixel
      if (gap <= 0 || gap > GRAZE_PX) continue
      const speed = Math.hypot(b.vx, b.vy)
      if (counter && speed && Math.abs(build.motionX * b.vy - build.motionY * b.vx) >= minLateralSpeed * speed) {
        this.bankSlip(build, b, nearX, nearY, Math.atan2(dy, dx))
      }
      if (b.grazed) continue
      b.grazed = true
      if (this.drive.grazeCooldown > 1e-9) continue
      this.drive.grazeCooldown = 0.08
      this.drive.grazes++
      this.energize(4)
      const perfect = gap <= 3 && Math.abs(p.vx * b.vy - p.vy * b.vx) > minLateralSpeed * speed
      const slow = perfect && this.drive.clutch(false)
      this.pushEvent('graze', b.previousX + (b.x - b.previousX) * t, b.previousY + (b.y - b.previousY) * t,
        slow ? COLORS.gold : AZURE_DROP, slow ? 2 : 1, '', 0, b.angle)
    }
  }

  private bankSlip(build: AirframeBuild, shot: BossBullet, nearX: number, nearY: number, direction: number): void {
    const p = this.player
    shot.skimmed = true
    build.counter = true
    build.slipStreak++
    const streakScale = build.slipStreak >= 3 ? 0.8 : build.slipStreak === 2 ? 0.9 : 1
    build.slipCooldown = build.slipInterval * streakScale
    if (build.core === 'clock') {
      build.dilation = 2
      this.coreTriggered('clock', p)
    }
    if (build.rechargeOnSlip()) this.pushEvent('shield', p.x, p.y, BUILD_TEAL, 0, '擦弹复盾')
    build.slipBankTime = SLIP_BANK_TIME
    build.slipSide = nearY * Math.cos(p.angle) - nearX * Math.sin(p.angle) >= 0 ? 1 : -1
    this.spawnBonusGeoms((p.x + shot.x) * 0.5, (p.y + shot.y) * 0.5, Math.min(3, build.slipStreak), true)
    if (this.rallyTimer > 0) this.triggerRally(p.x, p.y, true)
    this.pushEvent('slip_counter', p.x, p.y, BUILD_TEAL, build.slipStreak,
      build.slipStreak >= 2 ? `擦弹连击 ×${build.slipStreak}` : '', 0, direction)
  }

  private livingEnemyCount(): number {
    let count = 0
    for (const enemy of this.enemies) if (!enemy.dead) count += 1
    return count
  }

  private updateExpedition(run: BossRun, dt: number, startX = this.player.x, startY = this.player.y): void {
    if (!this.player.alive || this.state !== 'playing') return
    if (run.celebrationTimer > 0) {
      run.celebrationTimer = Math.max(0, run.celebrationTimer - dt)
      run.celebrationBurstClock -= dt
      if (run.celebrationBurstClock <= 0 && run.celebrationTimer > 0.15) {
        const index = run.celebrationBurstIndex
        run.celebrationBurstIndex += 1
        // Golden-ratio sky layout so each celebratory firework blossoms cleanly across the arena.
        const palette = [COLORS.gold, COLORS.cyan, COLORS.magenta, COLORS.green, COLORS.orange, COLORS.violet]
        const color = palette[index % palette.length]
        const angle = index * 2.399963229728653
        const spanX = this.width * 0.34
        const spanY = this.height * 0.32
        const fx = Math.cos(angle) * spanX * (0.45 + 0.55 * ((index * 37 % 100) / 100))
        const fy = Math.sin(angle) * spanY * (0.45 + 0.55 * ((index * 53 % 100) / 100)) + this.height * 0.06
        this.pushEvent('boss_firework', fx, fy, color, index + 1, '', 105)
        run.celebrationBurstClock = 0.29
      }
      if (run.celebrationTimer <= 0) {
        run.drafting = run.choosing = true
        run.draft(this.build!.core, this.build!.frame, this.maxHull >= MAX_HULL, this.build!.refits >= 3)
      }
      return
    }
    const boss = run.boss
    if (boss) {
      run.bossElapsed += dt
      const pull = boss.gravityPullStrength()
      if (pull > 0 && boss.phase === 'strike') {
        const dx = boss.x - this.player.x
        const dy = boss.y - this.player.y
        const dist = Math.hypot(dx, dy)
        if (dist > boss.radius * 1.4) {
          this.player.x += dx / dist * pull * dt * this.drive.scale
          this.player.y += dy / dist * pull * dt * this.drive.scale
        }
      }
      if (boss.cancelled.length) this.cancelShots(boss.cancelled)
      if (boss.phaseTwoJustTriggered) {
        boss.phaseTwoJustTriggered = false
        const warning = boss.kind === 'fission' ? '母核裂变 · 击破子核' :
          boss.kind === 'swarm' && boss.livingParts ? '蜂群加速 · 击落蜂机' : '核心超载 · 第二阶段'
        this.pushEvent('boss_phase', boss.x, boss.y, COLORS.red, 2, warning, 90)
      }
      if (boss.health <= 0) {
        this.cancelShots(boss.bullets)
        this.drive.clutch(true)
        const reward = (run.cleared + 1) * (run.rush ? 24000 : 12000)
        if (run.rush) run.bounties++
        this.addScore(reward)
        this.kills++
        this.spawnGeoms(boss.x, boss.y, Math.min(48, 24 + run.cleared * 12))
        const name = this.bossName(boss.kind)
        this.pushEvent('boss_defeat', boss.x, boss.y, boss.color, reward, run.rush ? `强袭成功 · +${reward}` : `击破 ${name}！`, 140).bossKind = boss.kind
        run.boss = null
        this.aimTarget = null
        this.bullets.length = 0
        this.weaponPickups.length = 0
        this.build?.clearFlight()
        // The first core equips automatically. The second is a voluntary field exchange.
        if (this.build && run.cleared < 2 && !this.build.core) this.build.core = CORE_FROM_BOSS[boss.kind]
        run.cleared++
        if (run.cleared >= run.stages.length) run.extend()
        run.celebrationTimer = BOSS_CELEBRATION_DURATION
        run.celebrationBurstClock = 0.2
        run.celebrationBurstIndex = 0
        this.player.invulnerable = Math.max(this.player.invulnerable, run.celebrationTimer + 0.6)
        return
      }
      for (const shot of boss.bullets) if (!shot.dead) this.absorb(shot, startX, startY)
      const damage = this.player.invulnerable <= 0 ? boss.hitDamage(this.player, this.coreRadius, startX, startY) : 0
      if (damage && this.takeProjectileHit(damage)) this.cancelShots(boss.bullets)
      return
    }

    run.waveElapsed += dt
    const previous = run.approach
    run.approach -= dt
    this.deliverWeapon(run)
    if (this.build) {
      if (this.rewardTime > 0) {
        this.rewardTime = Math.max(0, this.rewardTime - dt)
        if (this.rewardTime < 1e-9) {
          this.rewardTime = 0
          this.flightReward = null
        }
      }
      // Alternate objectives with rescue sectors. Leave time for the exchange
      // and the damage-control window. Neither events nor rewards reach a boss.
      const start = run.cleared === 0 ? 14 : run.rush ? RUSH_FAULT_AT + 8 : 23
      if (run.cleared % 2 === 0 && previous > start && run.approach <= start && run.approach > BOSS_WARNING_LEAD) {
        this.startFlightTarget(sortieFor(this.routeSeed, run.cleared / 2))
      }
      if (run.approach <= 0) this.clearFlightTarget()
      else if (run.approach <= BOSS_WARNING_LEAD) this.flightTarget = null
      else if (this.flightTarget && this.player.alive) this.advanceFlightTarget(this.flightTarget, dt)
    }
    // One service window per sector, clear of the rescue prompt and boss warning.
    if (this.build && run.rush && previous > RUSH_FAULT_AT && run.approach <= RUSH_FAULT_AT) {
      this.build.startFault()
      if (this.build.fault) {
        this.pushEvent('build_fault', this.player.x, this.player.y, COLORS.orange, 1, this.build.fault.name + '故障 · 拾碎片抢修')
      }
    }
    const rescueAt = run.rush ? 19 : 24
    if (run.cleared % 2 === 1 && previous > rescueAt && run.approach <= rescueAt) {
      // Choose a companion by flying to one of two beacons, without a modal or extra button.
      this.rescue = (['attack', 'collector'] as const).map((role, i) => ({
        role, x: (i ? 1 : -1) * this.width * 0.33, y: -Math.sign(this.player.y || 1) * this.height * 0.2,
        angle: Math.PI / 2, phase: i * Math.PI, life: 10, fireTimer: 0, target: null
      }))
      this.pushEvent('wave', 0, 0, COLORS.gold, this.wave, '靠近救援 · 左攻击 / 右采集')
    }
    for (const beacon of this.rescue) {
      beacon.life -= dt
      if (beacon.life <= 0 || run.approach <= BOSS_WARNING_LEAD) {
        this.rescue.length = 0
        break
      }
      if (Math.hypot(beacon.x - this.player.x, beacon.y - this.player.y) <= 58) {
        beacon.life = Infinity
        this.allies.push(beacon)
        this.rescue.length = 0
        const name = beacon.role === 'attack' ? '攻击僚机' : '采集僚机'
        this.pushEvent('wave', beacon.x, beacon.y, COLORS.green, this.wave, name + ' · 护航至本区结束')
        break
      }
    }
    const nextStage = run.stages[run.cleared]
    if (run.approach <= BOSS_WARNING_LEAD && !run.warningTriggered && nextStage) {
      this.cancelShots(this.swarmShots)
      this.followClock = 0
      run.warningTriggered = true
      const name = this.bossName(nextStage.kind)
      this.pushEvent('boss_warning', 0, 88, COLORS.red, run.cleared + 1, `警报 · ${name} 来袭`).bossKind = nextStage.kind
    }
    if (run.approach <= 0 && nextStage) {
      this.weaponPickups.length = 0
      this.enemies.length = 0
      this.bullets.length = 0
      this.supplies.length = 0
      this.enemyIndexDirty = true
      this.build?.resetCoreFlight()
      run.boss = new BossFight(nextStage.kind, nextStage.color, run.cleared)
      run.boss.layout(this.width, this.height, this.unitsPerPixel)
      const name = this.bossName(nextStage.kind)
      this.pushEvent('wave', 0, 88, nextStage.color, run.cleared + 1, `首领 · ${name}`).bossKind = nextStage.kind
      return
    }

    // Both routes stop spawning during the final warning.
    if (run.approach > BOSS_WARNING_LEAD) {
      if (run.waveElapsed > 4 && this.livingEnemyCount() <= 2 && this.spawnClock > 0.35) {
        this.spawnClock = 0.35
      }
      if (this.beatSyncPending && this.beat && this.spawnClock > this.beat.nextBeatIn) {
        this.spawnClock = this.beat.nextBeatIn
      }
      this.spawnClock -= dt
      if (this.spawnClock <= 0) this.spawnWave()
    }
  }

  // Only the super shield clears every incoming round when it breaks.
  private takeProjectileHit(damage: number): boolean {
    if (this.absorbPickupShieldHit()) return false
    if (this.shieldCharges > 0) {
      this.endSuperWeapon()
      this.player.invulnerable = 1.2
      this.emitShieldBreak(SUPER_EVENT_ART.shield, '护盾已破')
      return true
    }
    this.takePlayerHit(damage)
    return false
  }

  // Aimed fans commit to a line at launch. Even a fully upgraded auto-lock
  // cannot intercept them, but a lateral change of course opens a safe lane.
  private updateSwarmShots(dt: number, run: BossRun, startX: number, startY: number): void {
    if (run.cleared < 1 || run.approach <= BOSS_WARNING_LEAD) return
    const p = this.player
    let live = 0
    const pod = this.build?.guardReady && this.build.pod
    for (const shot of this.swarmShots) {
      if (shot.dead || shot.expires) continue
      shot.until = dt ? Math.min(1, shot.life / dt) : 1
      let travel = Math.min(shot.life, dt)
      if (pod && (pod.x - shot.x) ** 2 + (pod.y - shot.y) ** 2 < FIELD_RADIUS ** 2) travel *= 0.65
      if (this.build?.dilation && (p.x - shot.x) ** 2 + (p.y - shot.y) ** 2 <= DILATION_RADIUS ** 2) travel *= 0.5
      shot.previousX = shot.x
      shot.previousY = shot.y
      shot.x += shot.vx * travel
      shot.y += shot.vy * travel
      shot.life -= dt
      if (this.absorb(shot, startX, startY)) continue
      const radius = this.coreRadius + shot.radius * BOSS_BULLET_HIT_SCALE
      if (p.invulnerable <= 0 && !this.drive.critical && crossesCore(shot, p, startX, startY, radius)) {
        shot.dead = true
        if (this.takeProjectileHit(1)) {
          this.cancelShots(this.swarmShots)
          return
        }
        continue
      }
      shot.expires = shot.life <= 0 || Math.abs(shot.x) > this.width / 2 || Math.abs(shot.y) > this.height / 2
      this.swarmShots[live++] = shot
    }
    this.swarmShots.length = live
    this.swarmClock -= dt
    const second = this.followClock > 0 && this.followClock <= dt + 1e-9
    this.followClock = second ? 0 : Math.max(0, this.followClock - dt)
    if (this.difficulty.phase === 'breather' || !p.alive || this.drive.critical) return
    if (this.swarmClock <= 0) this.fireSwarmVolley()
    else if (second) this.fireSwarmVolley(true)
  }

  // Use a small window so a pilot changing direction on the fourth second
  // doesn't miss a whole sector. Do not draw from the formation RNG.
  private deliverWeapon(run: BossRun): void {
    if (this.deliverySector === run.cleared || this.activeWeapon || this.weaponPickups.length ||
        this.missileTimer || this.overloadTimer) return
    const age = (run.rush ? RUSH_SECONDS : BOSS_WAVE_INTERVAL) - run.approach
    if (age + 1e-9 < 4 || age > (run.cleared ? 5.5 : 8)) return
    const p = this.player
    const speed = Math.hypot(p.vx, p.vy)
    if (speed <= 1) return
    this.deliverySector = run.cleared
    const distance = 73 * this.unitsPerPixel / speed
    const x = clamp(p.x + p.vx * distance, 28 - this.width / 2, this.width / 2 - 28)
    const y = clamp(p.y + p.vy * distance, 28 - this.height / 2, this.height / 2 - 28)
    const crate = this.createWeaponPickup(SECTOR_DELIVERIES[run.cleared % SECTOR_DELIVERIES.length], x, y)
    crate.spawnTimer = 0.18
    crate.life = 5
    this.weaponPickups.push(crate)
  }

  private fireSwarmVolley(predict = false): void {
    const p = this.player
    const clock = this.difficultyClock()
    const speed = Math.min(450, 300 + clock)
    // Assault patrols fire a wider fan from the second sector onward.
    const spread = predict ? Math.min(2, Math.max(0, (this.expedition?.cleared ?? 1) - 1)) :
      Math.min(2, (clock < 65 ? 0 : clock < 115 ? 1 : 2) + Number(!!this.expedition?.rush))
    if (this.swarmShots.length + 2 * spread + 1 > 15) return
    let source: Enemy | null = null
    let best = Infinity
    for (const e of this.enemies) {
      if (e.dead || e.spawnTimer > 0 || e.kind === 'blackhole' || e.kind === 'rocket' || e.kind === 'proton') continue
      if (Math.abs(e.x) > this.width / 2 - e.radius || Math.abs(e.y) > this.height / 2 - e.radius) continue
      const distance = Math.hypot(e.x - p.x, e.y - p.y)
      if (distance >= speed * 0.72 && distance < best) {
        source = e
        best = distance
      }
    }
    if (!source) return
    if (!predict) {
      this.swarmClock = Math.max(1.55, 4.6 - clock * 0.022) * (this.expedition?.rush ? 0.7 : 1)
      this.followClock = 0.6
    }
    const lead = predict ? Math.min(1, best / speed) * 0.7 : 0
    const aim = Math.atan2(p.y + p.vy * lead - source.y, p.x + p.vx * lead - source.x)
    const color = predict ? AZURE_DROP : COLORS.red
    for (let i = -spread; i <= spread; i++) {
      const angle = aim + i * (predict ? 0.20 : 0.29)
      this.swarmShots.push({ x: source.x, y: source.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        radius: (predict ? 8 : 6.5) * this.unitsPerPixel, angle, life: 2.6, shape: predict ? 'orb' : 'dart',
        polarity: predict ? 'azure' : undefined, color, dead: false })
    }
    this.pushEvent('enemy_volley', source.x, source.y, color, 2 * spread + 1, '')
  }

  private clearFlightTarget(): void {
    this.flightTarget = null
    this.flightReward = null
    this.rewardTime = 0
  }

  startFlightTarget(type: Sortie | CoreKind): void {
    const t = this.flightTarget = new FlightTarget(this.player, type)
    t.place(this.width, this.height)
    this.pushEvent('flight_target', t.x, t.y, t.color, 0, '')
  }

  private advanceFlightTarget(t: FlightTarget, dt: number): void {
    const result = t.update(dt, this.player, this.width, this.height)
    if (!result) return
    if (result === 'step') {
      this.pushEvent('gate_pass', t.x, t.y, t.color, 1, '')
      t.place(this.width, this.height)
      return
    }
    this.flightTarget = null
    if (result === 'expired') return
    if (t.kind === 'swap') {
      const build = this.build!
      build.resetCoreFlight()
      build.core = t.core!
      this.pushEvent('flight_reward', t.x, t.y, t.color, 0, '已换装 · ' + CORES[t.core!].name)
    } else {
      if (this.expedition) this.expedition.rerolls = Math.min(2, this.expedition.rerolls + 1)
      this.flightReward = t.kind
      this.rewardTime = REWARD_SECONDS
      this.pushEvent('flight_reward', t.x, t.y, t.color, REWARD_SECONDS, SORTIES[t.kind].reward)
    }
  }

  private beginNextSector(run: BossRun): void {
    this.clearFlightTarget()
    if (this.build && run.cleared === 2) {
      const offered = CORE_FROM_BOSS[run.stages[1].kind]
      if (offered !== this.build.core) this.startFlightTarget(offered)
    }
    this.build?.nextSector()
    if (!run.rush && this.hullDamaged) {
      this.hull++
      if (!this.hullDamaged) this.repairFragments = 0
      this.pushEvent('hull_repair', this.player.x, this.player.y, COLORS.green, 1, '')
    }
    this.rescue.length = 0
    this.allies = this.allies.filter(ally => ally.life !== Infinity)
    run.approach = run.rush ? RUSH_SECONDS : BOSS_WAVE_INTERVAL
    run.refitDelay = 5
    run.warningTriggered = false
    this.wave = run.cleared + 1
    this.swarmClock = 2
    this.spawnClock = 0.55
  }

  get offeredCore(): CoreKind | null {
    const run = this.expedition
    if (!this.build || !run?.drafting || !run.choosing || run.cleared < 3) return null
    const core = CORE_FROM_BOSS[run.stages[run.cleared - 1].kind]
    return core !== this.build.core ? core : null
  }

  rerollUpgrades(): boolean {
    const run = this.expedition
    if (this.state !== 'playing' || !run?.choosing || !run.drafting || !run.rerolls || !this.build) return false
    // A reroll changes equipment only. Keep the combat and boss stream intact.
    let seed = this.routeSeed ^ Math.imul(run.cleared, 0x9e3779b1) ^ Math.imul(run.rerolls, 0x85ebca6b)
    const draw = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const stage = run.stages[run.cleared - 1]
    stage.choices = run.options(this.build.refits < 3, this.maxHull >= MAX_HULL, stage.choices, null, draw)
    run.rerolls--
    return true
  }

  chooseUpgrade(index: number): boolean {
    const run = this.expedition
    if (!run?.choosing || this.state !== 'playing' || !Number.isInteger(index) || index < 0 || index > 3) return false
    const build = this.build
    if (build && !run.drafting) {
      if (!this.canOpenRefit(run) || !build.refit(index)) return false
      run.choosing = false
      this.awaitingPilot = true
      this.player.invulnerable = Math.max(this.player.invulnerable, 0.6)
      const color = index >= 2 && build.mod ? FLIGHT_MODS[build.mod].color : index === 0 ? BUILD_GOLD : BUILD_TEAL
      this.pushEvent('build_refit', this.player.x, this.player.y, color, build.refits, '')
      return true
    }
    const core = this.offeredCore
    if (index === 2 && core && build) {
      build.core = core
      run.pickRoute(false)
      run.choosing = run.drafting = false
      this.beginNextSector(run)
      this.pushEvent('wave', 0, 88, CORES[core].color, this.wave, '已装配 · ' + CORES[core].name)
      return true
    }
    if (index > 1) return false
    const upgrade = run.stages[run.cleared - 1].choices[index]
    if (!upgrade) return false
    run.pickRoute(index === 1)
    run.drafting = false
    run.upgrades[upgrade]++
    if (upgrade === 'reserve') {
      this.maxHull = Math.min(MAX_HULL, this.maxHull + 1)
      this.hull = Math.min(this.maxHull, this.hull + 1)
      if (!this.hullDamaged) this.repairFragments = 0
    }
    run.choosing = false
    this.beginNextSector(run)
    this.player.invulnerable = Math.max(this.player.invulnerable, 1.4)
    const wave = run.cleared + 1
    const linked = build?.core && LINKS[build.core].part === upgrade && run.upgrades[upgrade] === 1
    const message = linked && build?.core ? '共鸣 · ' + LINKS[build.core].effect :
      `${run.rush ? '强袭' : '巡航'} · ${UPGRADES[upgrade][0]}`
    this.pushEvent('wave', 0, 88, COLORS.cyan, wave, message)
    return true
  }

  updatePlayer(dt: number, controls: ControlState): void {
    const player = this.player
    if (!player.alive) return
    player.invulnerable = Math.max(0, player.invulnerable - dt)
    if (player.invulnerable <= 1e-9) player.invulnerable = 0

    const velocity = length(player.vx, player.vy)
    if (velocity > PLAYER_MAX_VELOCITY) {
      player.vx = player.vx / velocity * PLAYER_MAX_VELOCITY
      player.vy = player.vy / velocity * PLAYER_MAX_VELOCITY
    }
    this.updateEscapeBoost(dt, controls.move)
    const cruiseSpeed = PLAYER_CRUISE_SPEED * (1 + (this.expedition?.upgrades.engine ?? 0) * 0.18) *
      (controls.focus ? FOCUS_SPEED : 1) *
      (this.escapeBoostTimer > 0 ? ESCAPE_BOOST_SPEED_SCALE : 1) *
      (this.build?.fault ? FAULT_OVERDRIVE_SPEED_SCALE : 1)
    const targetVelocityX = controls.move.x * cruiseSpeed
    const targetVelocityY = controls.move.y * cruiseSpeed
    const oldX = player.x, oldY = player.y
    const residualX = player.vx - targetVelocityX
    const residualY = player.vy - targetVelocityY
    const response = -Math.expm1(-PLAYER_DRAG * dt)
    player.x += targetVelocityX * dt + residualX * response / PLAYER_DRAG
    player.y += targetVelocityY * dt + residualY * response / PLAYER_DRAG
    player.vx += (targetVelocityX - player.vx) * response
    player.vy += (targetVelocityY - player.vy) * response
    const inset = 24
    player.x = clamp(player.x, -this.width * 0.5 + inset, this.width * 0.5 - inset)
    player.y = clamp(player.y, -this.height * 0.5 + inset, this.height * 0.5 - inset)

    const moveStrength = length(controls.move.x, controls.move.y)
    if (this.build && dt > 0) {
      this.build.motionX = (player.x - oldX) / dt
      this.build.motionY = (player.y - oldY) / dt
    }
    this.aimedSegment = null
    const movementAiming = !controls.independentAim
    let firingAngle: number | null = null
    if (movementAiming) {
      if (moveStrength > AIM_INPUT_THRESHOLD) {
        const desiredHeading = Math.atan2(controls.move.y, controls.move.x)
        this.fireHeading = this.hasFireHeading ? this.fireHeading + angleDelta(this.fireHeading, desiredHeading) : desiredHeading
        this.hasFireHeading = true
      }
      const piloting = controls.engaged || moveStrength > AIM_INPUT_THRESHOLD
      if (!piloting) this.hasFireHeading = false
      // Releasing the stick clears its heading but keeps automatic threat tracking.
      const locked = this.selectKitingTarget(this.hasFireHeading ? this.fireHeading : player.angle)
      this.aimTarget = locked
      if (locked) {
        const targetAngle = Math.atan2(locked.y - player.y, locked.x - player.x)
        firingAngle = targetAngle
        player.angle += angleDelta(player.angle, targetAngle) * -Math.expm1(-dt * AIM_HEADING_RESPONSE)
      } else if (piloting && this.hasFireHeading) {
        firingAngle = this.fireHeading
        player.angle += angleDelta(player.angle, this.fireHeading) * -Math.expm1(-dt * AIM_HEADING_RESPONSE)
      }
    } else {
      this.hasFireHeading = false
      this.aimTarget = null
      if (length(controls.aim.x, controls.aim.y) > 0.2) {
        player.angle = Math.atan2(controls.aim.y, controls.aim.x)
        firingAngle = player.angle
      } else if (moveStrength > AIM_INPUT_THRESHOLD) {
        const heading = Math.atan2(controls.move.y, controls.move.x)
        player.angle += angleDelta(player.angle, heading) * -Math.expm1(-dt * 14)
      }
    }

    this.guns.follow(dt, player, firingAngle ?? player.angle, this.primaryWeaponTier(), this.unitsPerPixel,
      this.drive.focus, this.width, this.height)
    if (firingAngle === null) {
      if (this.build) this.updateAirframe(dt, null)
      this.fireClock = clamp(this.fireClock, 0, 0.04)
      return
    }
    this.fireClock -= dt
    if (this.fireClock <= 1e-9) {
      const remainder = this.fireClock
      this.fire(firingAngle)
      this.fireClock = Math.max(0, this.fireClock + remainder)
    }
    if (this.build?.frame) this.updateAirframe(dt, firingAngle)
  }

  private repairFromCore(boss: BossFight, volley: number): void {
    if (this.build?.hitOpenCore(boss.turn, volley)) this.armorRestored()
  }

  private armorRestored(): void {
    this.pushEvent('shield', this.player.x, this.player.y, BUILD_TEAL, 0, '装甲已修复')
  }

  private buildShot(forward: number, side: number, angle: number, damage: number, kind: 'aux' | 'pulse' | 'echo' = 'pulse', pierces = false, origin?: Vector, target?: Vector, fork = false): void {
    if (this.bullets.length >= MAX_BULLETS) return
    const p = this.player
    const c = Math.cos(p.angle), s = Math.sin(p.angle)
    const x = origin?.x ?? p.x + (forward * c - side * s) * COMBAT_ART_SCALE
    const y = origin?.y ?? p.y + (forward * s + side * c) * COMBAT_ART_SCALE
    if ((kind === 'aux' || (kind === 'echo' && this.build?.activeMod === 'hunt')) && this.aimTarget) {
      angle = Math.atan2(this.aimTarget.y - y, this.aimTarget.x - x)
    }
    if (target) angle = Math.atan2(target.y - y, target.x - x)
    this.bullets.push({
      x, y, vx: Math.cos(angle) * 1000, vy: Math.sin(angle) * 1000, angle,
      radius: (kind === 'aux' ? 2.4 : 3.5) * this.unitsPerPixel, life: 1.05,
      kind, source: 'player', target: null, damage, pierces, fork
    })
  }

  private updateCore(dt: number, build: AirframeBuild): void {
    build.coreCooldown = Math.max(0, build.coreCooldown - dt)
    build.dilation = Math.max(0, build.dilation - dt)
    const well = build.well
    if (well) {
      well.life -= dt
      if (well.life <= 0) build.well = null
      else {
        const c = Math.cos(well.angle), s = Math.sin(well.angle)
        const pull = -Math.expm1(-dt * 3.6)
        for (const e of this.enemies) {
          if (e.dead || e.spawnTimer > 0 || e.kind === 'blackhole') continue
          const dx = well.x - e.x, dy = well.y - e.y
          if (dx * dx + dy * dy > WELL_RADIUS ** 2) continue
          const along = build.frame === 'lance' ? dx * c + dy * s : 0
          e.x += (dx - along * c) * pull
          e.y += (dy - along * s) * pull
        }
        this.enemyIndexDirty = true
      }
    }
    if (build.core !== 'hive' || build.coreCooldown || !this.aimTarget) return
    const origin = build.pod ?? this.player
    const heading = Math.atan2(this.aimTarget.y - origin.y, this.aimTarget.x - origin.x)
    this.coreSpread(origin, heading, build.pod ? 2 : 1, 0.52, 2.5, 'hive')
    build.coreCooldown = 1.15
  }

  // Secondary fire never rolls another core proc, repairs armor or advances a volley.
  private coreTriggered(core: CoreKind, origin: Vector): void {
    this.events.push({ kind: 'core_trigger', core, x: origin.x, y: origin.y, color: CORES[core].color, amount: 1, text: '', weight: 0 })
  }

  private coreSpread(origin: Vector, angle: number, count: number, step: number, damage: number,
    core: CoreKind | 'fork', skip?: Enemy | BossPart): void {
    const lanes = availableLanes(this.bullets.length, count, MAX_BULLETS)
    if (lanes > 0 && core !== 'fork') this.coreTriggered(core, origin)
    const speed = core === 'hive' ? MISSILE_SPEED : 940
    for (let i = 0; i < lanes; i++) {
      const heading = angle + (i - (lanes - 1) / 2) * step * count / lanes
      this.bullets.push({
        x: origin.x, y: origin.y, angle: heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed,
        kind: core === 'hive' ? 'missile' : core === 'fission' || core === 'fork' ? 'shard' : 'pulse',
        life: core === 'hive' ? 1.65 : 0.82, radius: 3 * this.unitsPerPixel,
        target: null, source: 'player', damage: damage * count / lanes, secondary: true,
        drone: core === 'hive', pierces: core === 'prism', pierced: skip
      })
    }
  }

  private onBuildImpact(shot: Bullet, target: Enemy | BossPart | null, destroyed: boolean): void {
    const build = this.build!
    if (shot.fork) {
      shot.fork = false
      if (target) this.coreSpread(shot, shot.angle, 2, 1.16, (shot.damage ?? 1) * 0.2, 'fork', target)
    }
    const core = build.core
    if (!core || build.coreCooldown > 0) return
    if (core === 'gravity') {
      this.coreTriggered(core, shot)
      build.well = { x: shot.x, y: shot.y, angle: shot.angle, life: 0.88 }
      build.coreCooldown = 1.25
    } else if (core === 'fission' && destroyed) {
      this.coreSpread(shot, shot.angle, 6, Math.PI / 3, 1.35, core, target ?? undefined)
      build.coreCooldown = 0.28
    } else if (core === 'prism') {
      this.coreSpread(shot, shot.angle, 2, 1.12, 1.85, core, target ?? undefined)
      build.coreCooldown = 0.38
    } else if (core === 'web') {
      this.chainDischarge(shot, target, build.frame === 'shear' ? 3 : 2)
      build.coreCooldown = 0.42
    }
  }

  private chainDischarge(origin: Vector, struck: Enemy | BossPart | null, hops: number): void {
    const boss = this.expedition?.boss
    const candidates = boss ? boss.parts : this.enemies
    const visited = this.chainVisited
    visited.clear()
    visited.add(struck)
    for (let i = 0; i < hops; i++) {
      let next: Enemy | BossPart | null = null
      let best = 235 ** 2
      for (const e of candidates) {
        if (visited.has(e) || e.dead || ('spawnTimer' in e && e.spawnTimer > 0)) continue
        const d = (e.x - origin.x) ** 2 + (e.y - origin.y) ** 2
        if (d < best) { best = d; next = e }
      }
      if (!next) break
      const arc = this.acquireLightningArc(false, 0.14)
      // Use a deterministic zigzag. Visual arcs must not reshuffle future waves.
      const dx = next.x - origin.x, dy = next.y - origin.y
      arc.points.push(origin.x, origin.y, origin.x + dx * 0.38 - dy * 0.08, origin.y + dy * 0.38 + dx * 0.08,
        origin.x + dx * 0.62 + dy * 0.08, origin.y + dy * 0.62 - dx * 0.08, next.x, next.y)
      this.lightningArcs.push(arc)
      const heading = Math.atan2(next.y - origin.y, next.x - origin.x)
      if ('spawnTimer' in next) {
        next.health -= 2
        next.hitFlash = 0.095
        if (next.health <= 0) {
          this.killEnemy(next, true, true, true, heading)
          if (next.kind === 'blackhole') this.triggerBlackholeSupernova(next)
        }
      } else if (boss) this.applyBossPartHit(boss, next, 2, next.x, next.y, heading)
      if (i === 0) this.coreTriggered('web', origin)
      visited.add(next)
      origin = next
    }
    visited.clear()
  }

  private fireEcho(build: AirframeBuild, echo: Echo): void {
    const split = build.activeMod === 'split'
    const hunt = build.activeMod === 'hunt'
    if (build.frame === 'shear') {
      const target = hunt ? this.aimTarget ?? echo : echo
      for (const side of [-1, 1]) {
        this.buildShot(WING_PORT.forward, side * WING_PORT.side, echo.heading, echo.damage * (hunt ? 1 : 0.5), 'echo', split, undefined, target)
      }
    } else if (build.frame === 'relay') {
      this.buildShot(0, 0, echo.heading, echo.damage * (hunt ? 2 : 1), 'echo', split, echo)
      if (split && echo.second) this.buildShot(0, 0, echo.heading, echo.damage, 'echo', true, echo.second)
    } else {
      this.buildShot(ECHO_PORT.forward, -ECHO_PORT.side, echo.heading, hunt ? echo.damage * 2 : echo.damage, 'echo', !hunt, undefined, undefined, split)
      if (split) this.buildShot(ECHO_PORT.forward, ECHO_PORT.side, echo.heading, echo.damage, 'echo', true, undefined, undefined, true)
    }
  }

  private updateAirframe(dt: number, angle: number | null): void {
    const build = this.build!
    if (!build.frame || this.expedition!.celebrationTimer > 0) return
    build.slipCooldown = Math.max(0, build.slipCooldown - dt)
    build.slipBankTime = Math.max(0, build.slipBankTime - dt)
    build.guardCooldown = Math.max(0, build.guardCooldown - dt)
    for (const echo of build.echoes) echo.delay -= dt
    while (build.echoes.length && build.echoes[0].delay <= 1e-9) {
      const echo = build.echoes.shift()!
      const before = this.bullets.length
      this.fireEcho(build, echo)
      if (this.bullets.length > before) {
        build.echoVolleys++
        const origin = build.frame === 'relay' ? echo : this.player
        this.pushEvent('build_shot', origin.x, origin.y, BUILD_GOLD, this.bullets.length - before, '', 0, this.bullets[before].angle)
      }
    }
    build.cooldown = Math.max(0, build.cooldown - dt)
    build.fold = Math.max(0, build.fold - dt)
    build.muzzleFlash = Math.max(0, build.muzzleFlash - dt)
    if (build.pod) {
      build.pod.life -= dt
      if (build.secondPod) build.secondPod.life -= dt
      if (build.pod.life <= 0 && (!build.pod.away || !this.aimTarget)) {
        build.pod = build.secondPod = null
        build.cooldown = 1.8
      }
    }
    if (angle === null) {
      build.auxClock = Math.max(0, build.auxClock - dt)
      build.charge = build.side = 0
      build.aimReference = NaN
      return
    }
    const fire = build.activeFire
    if (fire) {
      build.auxClock -= dt
      if (build.auxClock <= 0) {
        const tier = this.primaryWeaponTier()
        const contribution = WEAPON_PATTERNS[tier - 1].length * (fire === 3 ? 0.375 : 0.25)
        this.buildShot(gunForward(fire), -GUN_SIDE, angle, contribution, 'aux')
        if (fire > 1) this.buildShot(gunForward(fire), GUN_SIDE, angle, contribution, 'aux')
        build.muzzleFlash = 0.026
        build.auxClock += STANDARD_INTERVAL[tier - 1]
      }
    }
    if (!this.aimTarget || this.supplies.includes(this.aimTarget as Supply) || this.expedition!.boss?.phase === 'arrival') {
      build.charge = build.side = 0
      build.aimReference = NaN
      return
    }
    const p = this.player
    const stage = this.expedition!.cleared
    const power = 7 + 4 * stage
    const shotsBeforeManeuver = this.bullets.length
    let ready = build.counter
    let origin: Vector = p
    let second: Vector | undefined
    let remote = false
    if (build.frame === 'lance') {
      if (!Number.isFinite(build.aimReference) || Math.abs(angleDelta(build.aimReference, angle)) > Math.PI / 10) {
        build.aimReference = angle
        build.charge = 0
      }
      build.charge += dt
      ready ||= build.charge >= 0.55 && build.cooldown === 0
      if (ready) {
        if (fire === 3) {
          this.buildShot(LANCE_TIP, -4, angle, power / 2, 'pulse', true)
          this.buildShot(LANCE_TIP, 4, angle, power / 2, 'pulse', true)
        } else this.buildShot(LANCE_TIP, 0, angle, power, 'pulse', true)
        build.aimReference = angle
      }
    } else if (build.frame === 'shear') {
      const speed = Math.hypot(build.motionX, build.motionY)
      const cross = (Math.cos(angle) * build.motionY - Math.sin(angle) * build.motionX) / Math.max(1, speed)
      const side = speed >= 40 * this.unitsPerPixel && Math.abs(cross) >= 0.65 ? Math.sign(cross) : 0
      if (side === 0 || side !== build.side) build.charge = 0
      build.side = side
      if (side) build.charge += dt
      if (build.fold > 0 && side && side === -build.foldSide) {
        const lateral = side * WING_PORT.side
        const wx = p.x + (WING_PORT.forward * Math.cos(p.angle) - lateral * Math.sin(p.angle)) * COMBAT_ART_SCALE
        const wy = p.y + (WING_PORT.forward * Math.sin(p.angle) + lateral * Math.cos(p.angle)) * COMBAT_ART_SCALE
        this.buildShot(WING_PORT.forward, lateral, Math.atan2(build.crossY - wy, build.crossX - wx), power * 0.5)
        build.fold = 0
      }
      ready ||= build.charge >= 0.35 && build.cooldown === 0
      if (ready) {
        const reach = 100 * this.unitsPerPixel
        const crossX = p.x + Math.cos(angle) * reach
        const crossY = p.y + Math.sin(angle) * reach
        for (const wing of [-1, 1]) {
          const lateral = wing * WING_PORT.side
          const x = p.x + (WING_PORT.forward * Math.cos(p.angle) - lateral * Math.sin(p.angle)) * COMBAT_ART_SCALE
          const y = p.y + (WING_PORT.forward * Math.sin(p.angle) + lateral * Math.cos(p.angle)) * COMBAT_ART_SCALE
          this.buildShot(WING_PORT.forward, lateral, Math.atan2(crossY - y, crossX - x), power / 2)
        }
        if (this.bullets.length > shotsBeforeManeuver) {
          build.crossX = crossX
          build.crossY = crossY
          build.fold = fire === 3 && side !== 0 ? 1.2 : 0
          build.foldSide = side
        }
      }
    } else {
      if (!build.pod && !ready && build.cooldown === 0 && Math.hypot(build.motionX, build.motionY) > 25 * this.unitsPerPixel) {
        build.pod = { x: p.x, y: p.y, away: false, life: RECALL_TIME }
        if (build.activeMod === 'split') {
          const speed = Math.hypot(build.motionX, build.motionY)
          const span = 28 * this.unitsPerPixel / speed
          build.secondPod = {
            x: clamp(p.x - span * build.motionY, -this.width / 2 + 10, this.width / 2 - 10),
            y: clamp(p.y + span * build.motionX, -this.height / 2 + 10, this.height / 2 - 10),
            away: false, life: RECALL_TIME
          }
        }
      }
      const pod = build.pod
      if (pod) {
        const dx = p.x - pod.x, dy = p.y - pod.y, distance = Math.hypot(dx, dy)
        if (distance >= 60 * this.unitsPerPixel) pod.away = true
        if (pod.away && fire === 3 && distance > 0) {
          const step = Math.min(distance, 35 * this.unitsPerPixel * dt)
          pod.x += dx / distance * step
          pod.y += dy / distance * step
        }
        const secondPod = build.secondPod
        second = secondPod ?? undefined
        if (secondPod) {
          const sdx = p.x - secondPod.x, sdy = p.y - secondPod.y, sDist = Math.hypot(sdx, sdy)
          if (sDist >= 60 * this.unitsPerPixel) secondPod.away = true
          if (secondPod.away && fire === 3 && sDist > 0) {
            const step = Math.min(sDist, 35 * this.unitsPerPixel * dt)
            secondPod.x += sdx / sDist * step
            secondPod.y += sdy / sDist * step
          }
        }
        const near = Math.min(distance, second ? Math.hypot(p.x - second.x, p.y - second.y) : Infinity)
        const returned = pod.away && near <= RECALL_RANGE * this.unitsPerPixel
        // An abandoned armed pod still fires a weaker parting volley. Coming
        // back early earns full damage and starts the next cycle sooner.
        remote = !ready && !returned && pod.life <= 0
        ready ||= returned || remote
        if (returned && this.bullets.length < MAX_BULLETS) build.returns++
        origin = pod
      }
      if (ready) {
        this.buildShot(RELAY_PORT, 0, angle, power * (remote ? 0.65 : 1.5), 'pulse', false, remote ? origin : undefined, remote ? this.aimTarget : undefined)
        if (this.bullets.length > shotsBeforeManeuver) build.pod = build.secondPod = null
      }
    }
    if (ready) {
      const shots = this.bullets.length - shotsBeforeManeuver
      if (build.counter && shots === 0) return
      if (shots > 0) {
        build.maneuvers++
        const muzzle = remote ? origin : p
        this.triggerLink(build, muzzle, angle)
        this.pushEvent('build_shot', muzzle.x, muzzle.y, BUILD_TEAL, shots, '', 0, this.bullets[shotsBeforeManeuver].angle)
        if (build.activeMod === 'echo' || build.activeMod === 'split' || build.activeMod === 'hunt') {
          const shear = build.frame === 'shear'
          const x = shear ? build.crossX : origin.x, y = shear ? build.crossY : origin.y
          const heading = build.frame === 'relay' ? Math.atan2(this.aimTarget.y - y, this.aimTarget.x - x) : angle
          const echo = { x, y, delay: ECHO_DELAY, heading, damage: power * (remote ? 0.25 : 0.55), second }
          // A counter can overlap the second volley of a previous split.
          const last = build.echoes.length - 1
          if (last >= 0 && build.echoes[last].delay > ECHO_DELAY) build.echoes.splice(last, 0, echo)
          else build.echoes.push(echo)
          if (shear && build.activeMod === 'split') build.echoes.push({ ...echo, delay: ECHO_DELAY + 0.14 })
        }
      }
      build.cooldown = 1.8
      build.charge = 0
      build.counter = false
    }
  }

  // One bonus per successful maneuver. Secondary shots cannot recursively
  // trigger impact effects, even when split, mirrored or hitting a boss part.
  private triggerLink(build: AirframeBuild, origin: Vector, angle: number): void {
    const core = build.core
    const run = this.expedition
    if (!core || !run || !run.upgrades[LINKS[core].part] || !this.aimTarget) return
    const target = this.aimTarget
    const heading = Math.atan2(target.y - origin.y, target.x - origin.x)
    if (this.bullets.length >= MAX_BULLETS && core !== 'web' && core !== 'clock' && core !== 'gravity') return
    build.resonances++
    this.pushEvent('resonance', origin.x, origin.y, CORES[core].color, build.resonances, '')
    switch (core) {
      case 'hive': this.coreSpread(origin, heading, 2, 0.6, 2.25, core); break
      case 'fission': this.coreSpread(origin, angle, 9, Math.PI * 2 / 9, 1.6, core); break
      case 'prism': this.coreSpread(origin, heading, 3, 0.22, 1.8, core); break
      case 'mirror': {
        const side = mirrorPosition(this.player, this.width, this.height)
        this.coreSpread(side, Math.atan2(target.y - side.y, target.x - side.x), 3, 0.08, 1.65, core)
        break
      }
      case 'gravity': {
        build.well = { x: target.x, y: target.y, angle, life: 0.88 }
        let converted = 0
        for (const shot of this.incomingShots) {
          if (shot.dead || shot.expires || (shot.x - target.x) ** 2 + (shot.y - target.y) ** 2 > WELL_RADIUS ** 2) continue
          this.drive.convert(shot, this.player, converted++)
          if (converted <= 10) this.spawnBonusGeoms(shot.x, shot.y, 1, true)
        }
        this.coreTriggered(core, target)
        break
      }
      case 'clock':
        build.dilation = Math.max(build.dilation, 1.2)
        this.coreTriggered(core, this.player)
        break
      case 'web':
        this.chainDischarge(target, null, 4)
        break
    }
  }

  private selectKitingTarget(moveHeading: number): Vector | null {
    const player = this.player
    const boss = this.expedition?.boss
    if (boss && boss.health > 0) {
      if (boss.phase === 'open') return boss
      let bestPart: BossPart | null = null
      let bestPartDist = Number.POSITIVE_INFINITY
      for (const part of boss.parts) {
        if (part.dead) continue
        // Resist aim chatter at the bisector. A deliberate lateral move still switches sides.
        const dSq = ((part.x - player.x) ** 2 + (part.y - player.y) ** 2) * (part === this.aimTarget ? 0.81 : 1)
        if (dSq < bestPartDist) {
          bestPartDist = dSq
          bestPart = part
        }
      }
      return bestPart ?? boss
    }
    const maxRangeSq = (AUTO_LOCK_RANGE * this.unitsPerPixel) ** 2
    const closeRangeSq = (CLOSE_THREAT_RANGE * this.unitsPerPixel) ** 2
    const moveX = Math.cos(moveHeading)
    const moveY = Math.sin(moveHeading)
    let bestTarget: Vector | null = null
    let bestPriority = Number.POSITIVE_INFINITY

    for (const enemy of this.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      const dx = enemy.x - player.x
      const dy = enemy.y - player.y
      const distSq = dx * dx + dy * dy
      // A snake can block the flight path while its head is outside lock range.
      // Prefer taking out the head unless a body segment is closer or directly ahead.
      if (enemy.kind === 'snake') {
        for (const segment of enemy.segments) {
          const sx = segment.x - player.x
          const sy = segment.y - player.y
          const sq = sx * sx + sy * sy
          if (sq > maxRangeSq) continue
          const distance = Math.sqrt(sq)
          const ahead = sx * moveX + sy * moveY
          const lateral = Math.abs(sx * moveY - sy * moveX)
          const obstructs = ahead > 0 && lateral < 26 && sq <= closeRangeSq
          const weight = obstructs ? 0.39 : sq <= closeRangeSq ? 0.60 : 1.25
          const score = distance * weight + (obstructs ? lateral * 0.42 : 0)
          if (score < bestPriority) {
            bestPriority = score
            this.aimedSegment = segment
            bestTarget = segment
          }
        }
      }
      if (distSq > maxRangeSq) continue
      const dist = Math.sqrt(distSq)
      let priority = dist
      // Urgent threats: very close enemies or swollen black holes about to erupt.
      if (distSq <= closeRangeSq) priority *= 0.48
      if (enemy.kind === 'blackhole' && enemy.awake && enemy.mass > 1.5) priority *= 0.65
      // Slight preference for enemies ahead of current movement when at medium range.
      if (distSq > closeRangeSq && dist > 1) {
        const forwardDot = (dx * moveX + dy * moveY) / dist
        priority *= 1.0 - forwardDot * 0.16
      }
      if (priority < bestPriority) {
        bestPriority = priority
        bestTarget = enemy
      }
    }

    // Shoot super supply beacons when no enemy is immediately breathing down our neck.
    for (const supply of this.supplies) {
      if (supply.dead || supply.spawnTimer > 0) continue
      const dx = supply.x - player.x
      const dy = supply.y - player.y
      const distSq = dx * dx + dy * dy
      if (distSq > maxRangeSq) continue
      const dist = Math.sqrt(distSq)
      const priority = dist * 0.72
      if (priority < bestPriority && bestPriority > 115 * this.unitsPerPixel) {
        bestPriority = priority
        bestTarget = supply
      }
    }
    if (this.aimedSegment !== bestTarget) this.aimedSegment = null
    return bestTarget
  }

  private updateEscapeBoost(dt: number, move: Vector): void {
    this.escapeBoostTimer = Math.max(0, this.escapeBoostTimer - dt)
    this.escapeBoostCooldown = Math.max(0, this.escapeBoostCooldown - dt)
    const moveStrength = length(move.x, move.y)
    if (moveStrength <= AIM_INPUT_THRESHOLD) {
      this.escapeBoostTimer = 0
      this.pursuitTimer = 0
      return
    }
    if (this.escapeBoostTimer > 0 || this.escapeBoostCooldown > 0) {
      this.pursuitTimer = 0
      return
    }
    const player = this.player
    const speed = length(player.vx, player.vy)
    let pursued = false
    if (speed > PLAYER_CRUISE_SPEED * 0.35 && (move.x * player.vx + move.y * player.vy) > moveStrength * speed * 0.5) {
      const rangeSquared = (PURSUIT_RANGE * this.unitsPerPixel) ** 2
      for (const enemy of this.enemies) {
        if (enemy.dead || enemy.spawnTimer > 0 || enemy.kind === 'blackhole') continue
        const dx = enemy.x - player.x
        const dy = enemy.y - player.y
        const distanceSquared = dx * dx + dy * dy
        if (distanceSquared > rangeSquared || distanceSquared === 0) continue
        if (dx * move.x + dy * move.y > -Math.sqrt(distanceSquared) * moveStrength * 0.5) continue
        if (enemy.vx * dx + enemy.vy * dy >= 0) continue
        pursued = true
        break
      }
    }
    this.pursuitTimer = pursued ? this.pursuitTimer + dt : 0
    if (this.pursuitTimer + 1e-9 < PURSUIT_SECONDS) return
    this.pursuitTimer = 0
    this.pushEvent('boost', player.x, player.y, COLORS.cyan, 1, '')
    this.escapeBoostTimer = ESCAPE_BOOST_DURATION
    this.escapeBoostCooldown = ESCAPE_BOOST_DURATION + ESCAPE_BOOST_COOLDOWN
  }

  private primaryWeaponTier(): number {
    return Math.min(WEAPON_PATTERNS.length, 1 + (this.build?.installedLevels ?? 0) + (this.expedition?.upgrades.salvo ?? 0))
  }

  // Pickups can change activeWeapon before the frame's events are consumed.
  private emitShot(angle: number, tier: number, shotKind: ShotKind): void {
    const color = shotKind === 'cluster' ? WEAPON_PICKUP_ART.split : shotKind === 'ricochet' ? WEAPON_PICKUP_ART.ricochet : COLORS.yellow
    this.events.push({ kind: 'shoot', x: this.player.x, y: this.player.y, color, amount: tier, text: '', weight: 0, angle, shotKind })
  }

  fire(angle: number): void {
    this.volley++
    const tier = this.primaryWeaponTier()
    const weapon = this.activeWeapon
    const rapidScale = (this.expedition ? 1 + 0.2 * this.expedition.upgrades.rapid : 1) *
      (this.build?.faultOverdrive ? FAULT_OVERDRIVE_FIRE_SCALE : 1)

    if (weapon === 'lightning') {
      this.fireLightning(angle)
      this.fireClock = 0.115 / rapidScale
      return
    }

    this.guns.begin(this.aimTarget)
    const split = weapon === 'split'
    const bank = weapon === 'ricochet'
    const overload = !split && !bank && (this.overloadTimer > 0 || weapon === 'overload')
    const missile = !split && !bank && (this.missileTimer > 0 || weapon === 'homing')
    const patterns = split ? (tier >= 3 ? [-0.14, 0, 0.14] : [-0.075, 0.075])
      : overload ? OVERLOAD_PATTERN : WEAPON_PATTERNS[(missile || bank ? Math.min(tier, 3) : tier) - 1]
    const mods = this.expedition?.upgrades
    const rebound = this.flightReward === 'charge' || (mods?.rebound && this.volley % 2 === 0)
    const shotKind = split ? 'cluster' : bank ? 'ricochet' : missile ? 'missile' : overload ? 'overload' : rebound ? 'ricochet' : 'bullet'
    const missileTarget = missile ? this.lockedEnemy() : null
    const overclock = 1 + (mods?.overclock ?? 0) * 0.2
    const bulletSpeed = split ? CLUSTER_SHELL_SPEED : bank ? 940 + tier * 20 : missile ? MISSILE_SPEED : (860 + tier * 24) * overclock
    const lanes = this.build ? availableLanes(this.bullets.length, patterns.length, MAX_BULLETS) : patterns.length
    const target = this.aimTarget
    for (let i = 0; i < lanes; i++) {
      if (this.bullets.length >= MAX_BULLETS) break
      const center = i === Math.floor(lanes / 2)
      const raw = lanes === 1 ? 0 : patterns[Math.round(i * (patterns.length - 1) / (lanes - 1))]
      const pod = this.guns.port(i, lanes)
      const origin = pod ?? this.player
      const heading = pod && target ? Math.atan2(target.y - origin.y, target.x - origin.x) : angle
      const delta = this.guns.offset(raw, patterns[patterns.length - 1], this.drive.focus, missile)
      const shotAngle = heading + (this.aimedSegment && center ? 0 : delta)
      if (pod) pod.angle = shotAngle
      const dx = Math.cos(shotAngle), dy = Math.sin(shotAngle)
      const forward = (pod ? 5 : 18) * this.unitsPerPixel
      this.bullets.push({
        x: clamp(origin.x + dx * forward, 8 - this.width / 2, this.width / 2 - 8),
        y: clamp(origin.y + dy * forward, 8 - this.height / 2, this.height / 2 - 8),
        originX: this.player.x, originY: this.player.y, polarity: this.drive.polarity,
        vx: dx * bulletSpeed, vy: dy * bulletSpeed, angle: shotAngle,
        life: split ? CLUSTER_SHELL_LIFE : bank ? 1.85 : missile ? 2.2 : 1.15,
        radius: (split ? 5.8 : bank ? 4.1 : missile ? 4.4 : tier >= 4 ? 4 : 3.2) * this.unitsPerPixel,
        kind: shotKind, source: 'player', volley: this.volley,
        bounces: bank ? RICOCHET_BOUNCES : shotKind === 'ricochet' ? 1 : undefined,
        fragmentsOnImpact: !split && !!mods?.cascade && this.volley % 5 === 0 && center,
        damage: lanes < patterns.length ? (split ? 1.35 : 1) * patterns.length / lanes : undefined,
        pierces: !split && (this.flightReward === 'comet' || (!!mods?.drill && this.volley % 3 === 0)),
        target: missileTarget
      })
    }
    if (this.build?.core === 'mirror' && this.aimTarget && !this.expedition?.celebrationTimer && ++this.build.mirrorVolleys % 3 === 0) {
      const image = mirrorPosition(this.player, this.width, this.height)
      const heading = Math.atan2(this.aimTarget.y - image.y, this.aimTarget.x - image.x)
      this.coreSpread(image, heading, patterns.length, 0.085, 0.55, 'mirror')
    }
    this.fireClock = (split ? 0.155 : bank ? 0.088 : overload ? 0.044 : missile ? 0.095 : STANDARD_INTERVAL[tier - 1]) / rapidScale
    if (this.flightReward === 'gates') this.fireClock /= 1.5
    this.emitShot(angle, tier, shotKind)
  }

  private acquireLightningArc(primary: boolean, life: number): LightningArc {
    let arc: LightningArc | undefined
    if (this.lightningArcs.length >= MAX_LIGHTNING_ARCS) {
      arc = this.lightningArcs.shift()!
      for (const b of arc.branches) this.lightningBranchPool.push(b)
      arc.points.length = 0
      arc.branches.length = 0
    } else {
      arc = this.lightningArcPool.pop()
      if (!arc) arc = { points: [], branches: [], primary, life, maxLife: life }
    }
    arc.primary = primary
    arc.life = life
    arc.maxLife = life
    return arc
  }

  private fillJaggedBolt(arc: LightningArc, ax: number, ay: number, bx: number, by: number, segments = 7, jitterScale = 14): void {
    const dx = bx - ax
    const dy = by - ay
    const dist = Math.max(1, Math.hypot(dx, dy))
    const nx = -dy / dist
    const ny = dx / dist
    const baseAngle = Math.atan2(dy, dx)
    const points = arc.points
    const branches = arc.branches
    points.length = 0
    for (const b of branches) this.lightningBranchPool.push(b)
    branches.length = 0
    points.push(ax, ay)
    for (let i = 1; i < segments; i += 1) {
      const t = i / segments
      const envelope = Math.sin(t * Math.PI)
      const offset = (this.random() - 0.5) * 2 * jitterScale * this.unitsPerPixel * envelope
      const px = ax + dx * t + nx * offset
      const py = ay + dy * t + ny * offset
      points.push(px, py)
      if (i > 1 && i < segments - 1 && this.random() < 0.42) {
        const side = this.random() < 0.5 ? 1 : -1
        const bLen = (18 + this.random() * 28) * this.unitsPerPixel
        const ba = baseAngle + side * (0.45 + this.random() * 0.45)
        const mx = px + Math.cos(ba) * bLen * 0.55
        const my = py + Math.sin(ba) * bLen * 0.55
        const branch = this.lightningBranchPool.pop() ?? []
        branch.length = 6
        branch[0] = px
        branch[1] = py
        branch[2] = mx
        branch[3] = my
        branch[4] = mx + Math.cos(ba + side * 0.35) * bLen * 0.5
        branch[5] = my + Math.sin(ba + side * 0.35) * bLen * 0.5
        branches.push(branch)
      }
    }
    points.push(bx, by)
  }

  private fireLightning(angle: number): void {
    const originX = this.player.x + Math.cos(angle) * 18 * this.unitsPerPixel
    const originY = this.player.y + Math.sin(angle) * 18 * this.unitsPerPixel
    const range = LIGHTNING_RANGE * this.unitsPerPixel
    const chainRangeSq = (LIGHTNING_CHAIN_RANGE * this.unitsPerPixel) ** 2
    const impactScale = 1 + (this.expedition?.upgrades.impact ?? 0)

    const candidates = this.lightningCandidates
    let candidateCount = 0
    const pushCandidate = (x: number, y: number, enemy: Enemy | null, part: BossPart | null, boss: BossFight | null, supply: Supply | null = null): void => {
      let slot = candidates[candidateCount]
      if (!slot) {
        slot = { x, y, enemy, part, boss, supply }
        candidates.push(slot)
      } else {
        slot.x = x
        slot.y = y
        slot.enemy = enemy
        slot.part = part
        slot.boss = boss
        slot.supply = supply
      }
      candidateCount += 1
    }

    this.prepareEnemyIndex()
    for (const enemy of this.activeEnemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      pushCandidate(enemy.x, enemy.y, enemy, null, null, null)
    }
    for (const supply of this.supplies) {
      if (supply.dead || supply.spawnTimer > 0) continue
      pushCandidate(supply.x, supply.y, null, null, null, supply)
    }
    const boss = this.expedition?.boss ?? null
    if (boss && boss.health > 0 && boss.phase !== 'arrival') {
      for (const part of boss.parts) {
        if (!part.dead) pushCandidate(part.x, part.y, null, part, null, null)
      }
      pushCandidate(boss.x, boss.y, null, null, boss, null)
    }

    // Pick first target closest to player's aim vector within lightning range.
    const aimX = Math.cos(angle)
    const aimY = Math.sin(angle)
    let firstIndex = -1
    let bestScore = Number.POSITIVE_INFINITY
    for (let i = 0; i < candidateCount; i += 1) {
      const c = candidates[i]
      const dx = c.x - originX
      const dy = c.y - originY
      const dist = Math.hypot(dx, dy)
      if (dist > range || dist < 1) continue
      const dot = (dx * aimX + dy * aimY) / dist
      if (dot < 0.35) continue
      const score = dist * (1.45 - dot * 0.65)
      if (score < bestScore) {
        bestScore = score
        firstIndex = i
      }
    }

    if (firstIndex < 0) {
      const endX = clamp(originX + aimX * range * 0.62, -this.width * 0.49, this.width * 0.49)
      const endY = clamp(originY + aimY * range * 0.62, -this.height * 0.49, this.height * 0.49)
      const arc = this.acquireLightningArc(true, 0.17)
      this.fillJaggedBolt(arc, originX, originY, endX, endY, 8, 16)
      this.lightningArcs.push(arc)
      this.pushEvent('lightning', endX, endY, LIGHTNING_ART.primary.color, 0, '', 6, angle)
      for (let i = 0; i < candidateCount; i += 1) {
        const c = candidates[i]
        c.enemy = null
        c.part = null
        c.boss = null
        c.supply = null
      }
      return
    }

    const visited = this.lightningVisited
    visited.clear()
    let fromX = originX
    let fromY = originY
    let currentIndex = firstIndex
    for (let hop = 0; hop <= LIGHTNING_MAX_CHAINS && currentIndex >= 0; hop += 1) {
      visited.add(currentIndex)
      const current = candidates[currentIndex]
      const primary = hop === 0
      const art = primary ? LIGHTNING_ART.primary : LIGHTNING_ART.chain
      const arc = this.acquireLightningArc(primary, primary ? 0.2 : 0.16)
      this.fillJaggedBolt(arc, fromX, fromY, current.x, current.y, hop === 0 ? 8 : 5, hop === 0 ? 17 : 12)
      this.lightningArcs.push(arc)
      const zapAngle = Math.atan2(current.y - fromY, current.x - fromX)
      if (current.enemy && !current.enemy.dead) {
        const enemy = current.enemy
        if (enemy.kind === 'blackhole') enemy.awake = true
        enemy.health -= hop === 0 ? 2 : 1.35
        enemy.hitFlash = 0.12
        if (enemy.health <= 0) {
          const wasBlackhole = enemy.kind === 'blackhole'
          this.killEnemy(enemy, true, true, true, zapAngle)
          if (wasBlackhole) this.triggerBlackholeSupernova(enemy)
        } else {
          this.pushEvent('hit', enemy.x, enemy.y, art.color, 1, '', 0, zapAngle).surface = enemy.armored ? 'armor' : 'hull'
        }
      } else if (current.part && boss && !current.part.dead) {
        this.applyBossPartHit(boss, current.part, (hop === 0 ? 1.55 : 1.0) * impactScale, current.x, current.y, zapAngle)
      } else if (current.supply && !current.supply.dead) {
        current.supply.health -= hop === 0 ? 2 : 1.35
        if (current.supply.health <= 0) this.collectSupply(current.supply)
        else this.pushEvent('hit', current.x, current.y, art.color, 1, '', 0, zapAngle)
      } else if (current.boss && current.boss.health > 0) {
        const dmg = current.boss.phase === 'open' ? (hop === 0 ? 1.45 : 0.9) : 0.45 * impactScale
        current.boss.damageCore(dmg)
        if (primary && current.boss.phase === 'open') this.repairFromCore(current.boss, this.volley)
        this.pushEvent('hit', current.x, current.y, art.color, 1, '', 0, zapAngle).surface = current.boss.phase === 'open' ? 'core' : 'armor'
      }
      this.pushEvent('lightning', current.x, current.y, art.color, hop + 1, '', primary ? 22 : 8, zapAngle)

      fromX = current.x
      fromY = current.y
      let nextIndex = -1
      let nextDistSq = chainRangeSq
      for (let i = 0; i < candidateCount; i += 1) {
        if (visited.has(i)) continue
        const c = candidates[i]
        if (c.enemy?.dead || c.part?.dead || c.supply?.dead || (c.boss && c.boss.health <= 0)) continue
        const dx = c.x - fromX
        const dy = c.y - fromY
        const dSq = dx * dx + dy * dy
        if (dSq < nextDistSq) {
          nextDistSq = dSq
          nextIndex = i
        }
      }
      currentIndex = nextIndex
    }
    // Release entity references so GC can reclaim dead enemies/bosses cleanly.
    for (let i = 0; i < candidateCount; i += 1) {
      const c = candidates[i]
      c.enemy = null
      c.part = null
      c.boss = null
      c.supply = null
    }
  }

  private detonateClusterBullet(bullet: Bullet, struck?: Enemy | BossPart | BossFight): void {
    const baseAngle = bullet.angle + Math.PI / CLUSTER_SHARD_COUNT
    const lanes = this.build ? availableLanes(this.bullets.length, CLUSTER_SHARD_COUNT, MAX_BULLETS) : CLUSTER_SHARD_COUNT
    for (let i = 0; i < lanes; i += 1) {
      if (this.bullets.length >= MAX_BULLETS) break
      const spread = lanes > 1 ? i / (lanes - 1) - 0.5 : 0
      const shardAngle = struck ? bullet.angle + FRAGMENT_CONE * spread : baseAngle + i * Math.PI * 2 / lanes
      const dx = Math.cos(shardAngle)
      const dy = Math.sin(shardAngle)
      this.bullets.push({
        x: bullet.x + dx * 6 * this.unitsPerPixel,
        y: bullet.y + dy * 6 * this.unitsPerPixel,
        vx: dx * CLUSTER_SHARD_SPEED,
        vy: dy * CLUSTER_SHARD_SPEED,
        angle: shardAngle,
        life: 0.46,
        radius: 3.4 * this.unitsPerPixel,
        kind: 'shard', secondary: true,
        pierced: struck instanceof BossFight ? undefined : struck, skipCore: struck instanceof BossFight,
        damage: (struck ? (bullet.damage ?? (bullet.kind === 'cluster' ? (this.expedition?.boss ? 1.35 : 2) : 1)) * 0.6
          : this.expedition?.boss ? 0.72 : 1) * CLUSTER_SHARD_COUNT / lanes,
        source: 'player',
        target: null
      })
    }
    this.pushEvent('split', bullet.x, bullet.y, WEAPON_PICKUP_ART.split, CLUSTER_SHARD_COUNT, '', 18, bullet.angle)
  }

  private lockedEnemy(): Enemy | null {
    const locked = this.aimTarget as Enemy | null
    return locked?.segments && !locked.dead && locked.spawnTimer <= 0 ? locked : this.nearestEnemy(this.player)
  }

  private findBossTargetPoint(point: Vector): Vector | null {
    const boss = this.expedition?.boss
    if (!boss || boss.health <= 0 || boss.phase === 'arrival') return null
    if (boss.phase === 'open') return boss
    let best: Vector = boss
    let bestDistSq = (boss.x - point.x) ** 2 + (boss.y - point.y) ** 2
    for (const part of boss.parts) {
      if (part.dead) continue
      const dSq = (part.x - point.x) ** 2 + (part.y - point.y) ** 2
      if (dSq < bestDistSq) {
        bestDistSq = dSq
        best = part
      }
    }
    return best
  }

  private findHomingPoint(point: Vector): Vector | null {
    const enemy = this.nearestEnemy(point)
    const bossTarget = this.findBossTargetPoint(point)
    if (!bossTarget) return enemy
    if (!enemy) return bossTarget
    const enemyDistSq = (enemy.x - point.x) ** 2 + (enemy.y - point.y) ** 2
    const bossDistSq = (bossTarget.x - point.x) ** 2 + (bossTarget.y - point.y) ** 2
    return bossDistSq < enemyDistSq ? bossTarget : enemy
  }

  updateBullets(dt: number): void {
    this.prepareEnemyIndex()
    const repulsarCount = this.activeRepulsars.length
    const repulsarRange = 115 * this.unitsPerPixel
    const repulsarRangeSq = repulsarRange * repulsarRange
    if (repulsarCount > 0) {
      this.repulsarCos.length = repulsarCount
      this.repulsarSin.length = repulsarCount
      for (let r = 0; r < repulsarCount; r += 1) {
        const angle = this.activeRepulsars[r].angle
        this.repulsarCos[r] = Math.cos(angle)
        this.repulsarSin[r] = Math.sin(angle)
      }
    }
    const count = this.bullets.length
    for (let index = 0; index < count; index += 1) {
      const bullet = this.bullets[index]
      if (bullet.life <= 0) continue
      bullet.previousX = bullet.x
      bullet.previousY = bullet.y
      bullet.sweepPending = true
      if (bullet.kind === 'missile') {
        let homingPoint: Vector | null = bullet.target && !bullet.target.dead && bullet.target.spawnTimer <= 0 ? bullet.target : null
        if (!homingPoint) {
          const enemy = this.nearestEnemy(bullet)
          bullet.target = enemy
          homingPoint = enemy ?? this.findBossTargetPoint(bullet)
        }
        steerMissile(bullet, homingPoint, Math.min(bullet.life, dt))
      }
      let velocityChanged = false
      for (let r = 0; r < repulsarCount; r += 1) {
        const enemy = this.activeRepulsars[r]
        if (!enemy.shieldHits) continue
        const dx = bullet.x - enemy.x
        const dy = bullet.y - enemy.y
        const distSq = dx * dx + dy * dy
        if (distSq < repulsarRangeSq) {
          const distance = Math.max(1, Math.sqrt(distSq))
          const frontDot = (dx * this.repulsarCos[r] + dy * this.repulsarSin[r]) / distance
          if (frontDot > REPULSAR_SHIELD_DOT) {
            const force = (repulsarRange - distance) * 11.5
            bullet.vx += dx / distance * force * dt
            bullet.vy += dy / distance * force * dt
            velocityChanged = true
          }
        }
      }
      if (velocityChanged) bullet.angle = Math.atan2(bullet.vy, bullet.vx)
      const available = Math.min(dt, bullet.life)
      bullet.life -= dt
      this.advanceShot(bullet, available, dt, 0)
    }
  }

  // Stop at the *first* wall. Resolve that leg against actual targets before
  // emitting a bank spark or consuming the remainder of the frame.
  private advanceShot(b: Bullet, available: number, frame: number, from: number): void {
    const w = this.width * 0.5 - 8, h = this.height * 0.5 - 8
    const tx = b.vx ? (Math.sign(b.vx) * w - b.x) / b.vx : Infinity
    const ty = b.vy ? (Math.sign(b.vy) * h - b.y) / b.vy : Infinity
    const travel = Math.max(0, Math.min(available, tx, ty))
    b.from = from
    b.until = frame ? from + travel / frame : 1
    b.x += b.vx * travel
    b.y += b.vy * travel
    b.bank = undefined
    const hitX = tx <= available && tx <= ty + 1e-9
    const hitY = ty <= available && ty <= tx + 1e-9
    if (!hitX && !hitY) {
      if (b.life <= 1e-9 && b.kind === 'cluster') b.terminal = true
      return
    }
    b.x = clamp(b.x, -w, w)
    b.y = clamp(b.y, -h, h)
    const normal = hitX ? (b.x > 0 ? Math.PI : 0) : (b.y > 0 ? -Math.PI / 2 : Math.PI / 2)
    const grazing = b.kind === 'bullet' && b.source === 'player' && !b.secondary && hitX !== hitY &&
      Math.abs(hitX ? b.vx : b.vy) < Math.hypot(b.vx, b.vy) * BANK_SINE
    const budget = b.bounces ?? (grazing ? 2 : 0)
    const remaining = available - travel
    if ((b.kind === 'ricochet' || grazing) && budget > 0 && (remaining > 0 || b.life > 0)) {
      b.bounces = budget - 1
      b.bank = { duration: frame, remaining, angle: b.angle, normal }
      if (hitX) b.vx = -b.vx
      if (hitY) b.vy = -b.vy
      b.angle = Math.atan2(b.vy, b.vx)
    } else {
      b.life = 0
      b.terminal = true
    }
  }

  private finishSegment(b: Bullet): boolean {
    if (b.bank) {
      const bank = b.bank
      this.pushEvent('wall', b.x, b.y, WEAPON_PICKUP_ART.ricochet, 1, '', 8, bank.normal)
      b.bank = undefined
      if (bank.remaining <= 0) return false
      b.previousX = b.x
      b.previousY = b.y
      b.sweepPending = true
      this.advanceShot(b, bank.remaining, bank.duration, b.until ?? 0)
      return true
    }
    if (!b.terminal) return false
    b.terminal = false
    if (b.kind === 'cluster') this.detonateClusterBullet(b)
    else if (this.wallEventCooldown <= 0) {
      this.wallEventCooldown = 0.032
      const normal = Math.abs(b.x) >= this.width / 2 - 9 ? (b.x > 0 ? Math.PI : 0) : (b.y > 0 ? -Math.PI / 2 : Math.PI / 2)
      const color = b.kind === 'overload' ? COLORS.cyan : b.kind === 'ricochet' ? WEAPON_PICKUP_ART.ricochet : COLORS.yellow
      this.pushEvent('wall', b.x, b.y, color, 1, '', 5, normal)
    }
    return false
  }

  // ---- Temporary Fighter Weapon Pickups, Wingmen & Lightning Arcs -------

  private pickWeaponKind(): WeaponPickupKind {
    if (this.weaponBag.length === 0) {
      this.weaponBag.push(...WEAPON_PICKUP_KINDS)
      for (let i = this.weaponBag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this.random() * (i + 1))
        const tmp = this.weaponBag[i]
        this.weaponBag[i] = this.weaponBag[j]
        this.weaponBag[j] = tmp
      }
    }
    const last = this.weaponBag.length - 1
    if (this.weaponBag[last] === this.lastWeaponKind) {
      const other = this.weaponBag.findIndex((k) => k !== this.lastWeaponKind)
      if (other >= 0) [this.weaponBag[last], this.weaponBag[other]] = [this.weaponBag[other], this.weaponBag[last]]
    }
    const chosen = this.weaponBag.pop() as WeaponPickupKind
    this.lastWeaponKind = chosen
    return chosen
  }

  spawnWeaponPickup(x?: number, y?: number, kind?: WeaponPickupKind): WeaponPickup {
    let living = 0
    let oldestIndex = -1
    let oldestAge = -1
    for (let i = 0; i < this.weaponPickups.length; i += 1) {
      const p = this.weaponPickups[i]
      if (p.dead) continue
      living += 1
      if (p.age > oldestAge) {
        oldestAge = p.age
        oldestIndex = i
      }
    }
    const halfW = this.width * 0.5 - 48
    const halfH = this.height * 0.5 - 64
    const px = clamp(x ?? (this.random() - 0.5) * halfW * 1.6, -halfW, halfW)
    const py = clamp(y ?? (this.random() - 0.5) * halfH * 1.4, -halfH, halfH)
    const selected = kind ?? this.pickWeaponKind()
    const driftAngle = this.random() * Math.PI * 2
    const pickup = this.createWeaponPickup(selected, px, py)
    pickup.vx = Math.cos(driftAngle) * 55
    pickup.vy = Math.sin(driftAngle) * 55
    pickup.spawnTimer = 0.3
    if (living >= MAX_WEAPON_PICKUPS && oldestIndex >= 0) {
      this.weaponPickups[oldestIndex] = pickup
    } else {
      this.weaponPickups.push(pickup)
    }
    return pickup
  }

  createWeaponPickup(kind: WeaponPickupKind, x: number, y: number): WeaponPickup {
    return {
      x, y, kind,
      vx: 0,
      vy: 0,
      radius: WEAPON_PICKUP_RADIUS * this.unitsPerPixel,
      age: 0,
      life: WEAPON_PICKUP_LIFE,
      spawnTimer: 0,
      dead: false
    }
  }

  updateWeaponPickups(dt: number): void {
    const player = this.player
    const halfW = this.width * 0.5 - 28
    const halfH = this.height * 0.5 - 28
    const magnetRange = WEAPON_PICKUP_MAGNET_RANGE * this.unitsPerPixel
    for (const pickup of this.weaponPickups) {
      if (pickup.dead) continue
      pickup.age += dt
      pickup.spawnTimer = Math.max(0, pickup.spawnTimer - dt)
      pickup.life -= dt
      if (pickup.life <= 0) {
        pickup.dead = true
        continue
      }
      const drag = Math.exp(-3.2 * dt)
      pickup.vx *= drag
      pickup.vy *= drag
      if (player.alive && pickup.spawnTimer <= 0) {
        const dx = player.x - pickup.x
        const dy = player.y - pickup.y
        const dist = Math.max(1, length(dx, dy))
        if (dist < magnetRange) {
          const pull = 1200 * (1.35 - dist / magnetRange)
          pickup.vx += dx / dist * pull * dt
          pickup.vy += dy / dist * pull * dt
        }
        const collectR = player.radius + pickup.radius * 1.05
        if (dist <= collectR) {
          this.collectWeaponPickup(pickup)
          continue
        }
      }
      pickup.x = clamp(pickup.x + pickup.vx * dt, -halfW, halfW)
      pickup.y = clamp(pickup.y + pickup.vy * dt, -halfH, halfH)
    }
  }

  collectWeaponPickup(pickup: WeaponPickup): void {
    if (pickup.dead) return
    pickup.dead = true
    this.activateWeapon(pickup.kind)
  }

  activateWeapon(kind: WeaponPickupKind): boolean {
    if (!this.player.alive) return false
    if (kind === 'shield') {
      this.pickupShieldHits = PICKUP_SHIELD_HITS
      this.pushEvent('pickup', this.player.x, this.player.y, WEAPON_PICKUP_ART.shield, 1, WEAPON_PICKUP_LABELS.shield, 36)
      return true
    }
    const baseDuration = WEAPON_DURATIONS[kind]
    const extending = this.activeWeapon === kind && this.weaponTimer > 0
    if (!extending) {
      this.endTemporaryWeapon()
      this.activeWeapon = kind
    }
    this.weaponMaxTimer = baseDuration
    this.weaponTimer = extending ? Math.min(baseDuration * 1.5, this.weaponTimer + baseDuration * 0.65) : baseDuration

    if (kind === 'wingman') {
      if (this.wingmen.length === 0) {
        const sides: readonly (-1 | 1)[] = [-1, 1]
        for (const side of sides) {
          const perpX = -Math.sin(this.player.angle) * side * 38 * this.unitsPerPixel
          const perpY = Math.cos(this.player.angle) * side * 38 * this.unitsPerPixel
          this.wingmen.push({
            side,
            x: this.player.x + perpX,
            y: this.player.y + perpY,
            angle: this.player.angle,
            fireTimer: 0.08,
            life: this.weaponTimer,
            phase: side > 0 ? 0 : Math.PI
          })
        }
      } else {
        for (const wing of this.wingmen) wing.life = this.weaponTimer
      }
    } else if (kind === 'homing') {
      // Celebratory 10-missile burst on pickup!
      const enemyTarget = this.lockedEnemy()
      for (let i = 0; i < 10; i += 1) {
        if (this.bullets.length >= MAX_BULLETS) break
        const a = this.player.angle + (i - 4.5) * 0.24
        this.bullets.push({
          x: this.player.x + Math.cos(a) * 18 * this.unitsPerPixel,
          y: this.player.y + Math.sin(a) * 18 * this.unitsPerPixel,
          vx: Math.cos(a) * MISSILE_SPEED,
          vy: Math.sin(a) * MISSILE_SPEED,
          angle: a,
          life: 2.3,
          radius: 4.5 * this.unitsPerPixel,
          kind: 'missile',
          source: 'player',
          target: enemyTarget
        })
      }
    }

    this.pushEvent('pickup', this.player.x, this.player.y, WEAPON_PICKUP_ART[kind], 1, WEAPON_PICKUP_LABELS[kind], 36)
    return true
  }

  private endTemporaryWeapon(): void {
    this.activeWeapon = null
    this.weaponTimer = 0
    this.weaponMaxTimer = 0
    this.wingmen.length = 0
  }

  private updateWingmen(dt: number): void {
    if (this.wingmen.length === 0) return
    const player = this.player
    const cos = Math.cos(player.angle)
    const sin = Math.sin(player.angle)
    const rapidScale = (this.expedition ? 1 + 0.2 * this.expedition.upgrades.rapid : 1) *
      (this.build?.faultOverdrive ? FAULT_OVERDRIVE_FIRE_SCALE : 1)
    for (const wing of this.wingmen) {
      wing.life = this.weaponTimer
      if (wing.life <= 0) continue
      wing.phase += dt * 4.5
      const sideOffset = (36 + Math.sin(wing.phase) * 4) * this.unitsPerPixel * wing.side
      const backOffset = -14 * this.unitsPerPixel
      const tx = player.x + cos * backOffset - sin * sideOffset
      const ty = player.y + sin * backOffset + cos * sideOffset
      const follow = -Math.expm1(-14 * dt)
      wing.x += (tx - wing.x) * follow
      wing.y += (ty - wing.y) * follow
      const target = this.findHomingPoint(wing)
      if (target) {
        const desired = Math.atan2(target.y - wing.y, target.x - wing.x)
        wing.angle += angleDelta(wing.angle, desired) * -Math.expm1(-22 * dt)
      } else {
        wing.angle += angleDelta(wing.angle, player.angle) * -Math.expm1(-18 * dt)
      }
      wing.fireTimer -= dt
      if (player.alive && target && wing.fireTimer <= 0) {
        spawnAllyBullet(this as unknown as SupportContext, wing.x, wing.y, wing.angle, 0)
        wing.fireTimer = 0.145 / rapidScale
      }
    }
  }

  private updateLightningArcs(dt: number): void {
    let alive = 0
    for (const arc of this.lightningArcs) {
      arc.life -= dt
      if (arc.life > 0) {
        this.lightningArcs[alive++] = arc
      } else {
        for (const b of arc.branches) this.lightningBranchPool.push(b)
        arc.points.length = 0
        arc.branches.length = 0
        if (this.lightningArcPool.length < MAX_LIGHTNING_ARCS) this.lightningArcPool.push(arc)
      }
    }
    this.lightningArcs.length = alive
  }

  private applyBossPartHit(boss: BossFight, part: BossPart, damage: number, hitX: number, hitY: number, angle: number, critical = false): void {
    // Capture live boss bullets before an armor break clears them so we can convert them into multiplier crystals.
    const willBreakArmor = !part.dead && boss.phase !== 'arrival' && boss.health > 0 && part.health <= damage && boss.livingParts === 1
    let clearedShots: Array<{ x: number; y: number }> | null = null
    if (willBreakArmor && boss.bullets.length) {
      clearedShots = []
      for (let i = 0; i < boss.bullets.length && clearedShots.length < 8; i++) {
        const b = boss.bullets[i]
        if (!b.dead && !b.expires) clearedShots.push({ x: b.x, y: b.y })
      }
    }
    const result = boss.damagePart(part, damage)
    const mark = this.pushEvent('hit', hitX, hitY, COLORS.gold, 1, '', 0, angle)
    mark.surface = 'armor'
    mark.critical = critical
    if (result.destroyed) {
      const stage = this.expedition?.cleared ?? 0
      const reward = (stage + 1) * 1500 * this.multiplier
      this.addScore(reward)
      this.spawnGeoms(part.x, part.y, 5)
      this.pushEvent('boss_part', part.x, part.y, boss.color, reward, `击破部件 +${reward}`, 64)
      if (this.rallyTimer > 0) this.triggerRally(part.x, part.y, true)
      if (result.armorBreak) {
        if (clearedShots) {
          for (const shot of clearedShots) this.spawnBonusGeoms(shot.x, shot.y, 1, true)
        }
        const extra = (this.expedition?.upgrades.stun ?? 0) * 0.6
        if (extra && boss.phase === 'open') {
          boss.timer += extra
          boss.phaseDuration += extra
        }
        this.pushEvent('boss_phase', boss.x, boss.y, COLORS.cyan, 1, '装甲破裂 · 核心暴露！', 84)
      }
    }
  }

  private nearestEnemy(point: Vector): Enemy | null {
    this.prepareEnemyIndex()
    let nearest: Enemy | null = null
    let nearestDistance = Number.POSITIVE_INFINITY
    for (const enemy of this.activeEnemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      const dx = enemy.x - point.x
      const dy = enemy.y - point.y
      const distance = dx * dx + dy * dy
      if (distance >= nearestDistance) continue
      nearest = enemy
      nearestDistance = distance
    }
    return nearest
  }

  private prepareEnemyIndex(): void {
    if (!this.enemyIndexDirty) return
    this.activeEnemies.length = 0
    this.activeRepulsars.length = 0
    this.activeColliders.length = 0
    this.maximumColliderRadius = 0
    for (const enemy of this.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      this.activeEnemies.push(enemy)
      if (enemy.shieldHits > 0) this.activeRepulsars.push(enemy)
      this.addEnemyCollider(enemy, enemy, enemy.radius, true)
      for (let index = 0; index < enemy.segments.length; index += 1) {
        this.addEnemyCollider(enemy, enemy.segments[index], snakeSegmentRadius(enemy.segments.length, index), false)
      }
    }
    this.enemyIndex.rebuild(this.activeColliders, ENEMY_INDEX_CELL_SIZE * this.unitsPerPixel)
    this.enemyIndexDirty = false
  }

  private addEnemyCollider(enemy: Enemy, point: MovingPoint, radius: number, head: boolean): void {
    const index = this.activeColliders.length
    let collider = this.colliderPool[index]
    if (!collider) {
      collider = { enemy, x: point.x, y: point.y, radius, head }
      this.colliderPool.push(collider)
    } else {
      collider.enemy = enemy
      collider.x = point.x
      collider.y = point.y
      collider.radius = radius
      collider.head = head
    }
    collider.segment = head ? undefined : point
    collider.previousX = point.previousX
    collider.previousY = point.previousY
    this.activeColliders.push(collider)
    const travel = Math.max(Math.abs(point.x - (point.previousX ?? point.x)), Math.abs(point.y - (point.previousY ?? point.y)))
    this.maximumColliderRadius = Math.max(this.maximumColliderRadius, radius + travel)
  }

  updateEnemies(dt: number): void {
    this.enemyIndexDirty = true
    sampleDifficulty(this.difficultyClock(), this.difficulty)
    const player = this.player
    const halfW = this.width * 0.5 - 16
    const halfH = this.height * 0.5 - 16
    for (const enemy of this.enemies) {
      if (enemy.dead) continue
      enemy.previousX = enemy.x
      enemy.previousY = enemy.y
      enemy.speed *= this.difficulty.speed / enemy.speedScale
      enemy.speedScale = this.difficulty.speed
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt)
      if (enemy.selfDestruct > 0) {
        enemy.selfDestruct -= dt
        if (enemy.selfDestruct <= 0) {
          this.killEnemy(enemy, true, false, false)
          continue
        }
      }
      // A pouncer's charge must be visible, even after a delayed formation entry.
      if (enemy.kind !== 'pouncer' || enemy.spawnTimer <= 0) enemy.age += dt
      const wasMaterializing = enemy.spawnTimer > 0
      enemy.spawnTimer -= dt
      if (wasMaterializing && enemy.spawnTimer <= 0 && enemy.spawnGrace > 0.6 && enemy.spawnExtension < MATERIALIZE_EXTENSION_LIMIT && player.alive) {
        const shipX = player.x - enemy.x
        const shipY = player.y - enemy.y
        const clearance = player.radius + enemy.radius + MATERIALIZE_CLEARANCE * this.unitsPerPixel
        if (shipX * shipX + shipY * shipY < clearance * clearance) {
          enemy.spawnExtension += MATERIALIZE_EXTENSION
          enemy.spawnTimer = MATERIALIZE_EXTENSION
        }
      }
      enemy.spawnTimer = Math.max(0, enemy.spawnTimer)
      if (enemy.spawnTimer > 0) continue

      // Canonical GW2 Rocket: straight-line edge-to-edge streak with zero homing.
      if (enemy.kind === 'rocket') {
        const speed = enemy.speed
        enemy.vx = Math.cos(enemy.angle) * speed
        enemy.vy = Math.sin(enemy.angle) * speed
        enemy.x += enemy.vx * dt
        enemy.y += enemy.vy * dt
        const hitOpposite =
          (enemy.vx > 10 && enemy.x >= halfW) ||
          (enemy.vx < -10 && enemy.x <= -halfW) ||
          (enemy.vy > 10 && enemy.y >= halfH) ||
          (enemy.vy < -10 && enemy.y <= -halfH)
        if (hitOpposite) {
          enemy.dead = true
          this.pushEvent('wall', clamp(enemy.x, -halfW, halfW), clamp(enemy.y, -halfH, halfH), ENEMY_ART_COLOR.rocket, 1, '', 14, enemy.angle + Math.PI)
        }
        continue
      }

      // Canonical GW1/2 Pinwheel (wanderer): constant velocity drift & wall-bounce (unless mutated!).
      if (enemy.kind === 'wanderer' && !enemy.mutated) {
        enemy.angle += dt * 3.8
        const currentSpeed = length(enemy.vx, enemy.vy)
        if (currentSpeed < enemy.speed * 0.5) {
          const dirX = Math.cos(enemy.phase)
          const dirY = Math.sin(enemy.phase)
          enemy.vx = dirX * enemy.speed
          enemy.vy = dirY * enemy.speed
        } else {
          const scale = enemy.speed / currentSpeed
          enemy.vx *= scale
          enemy.vy *= scale
        }
        enemy.x += enemy.vx * dt
        enemy.y += enemy.vy * dt
        if (enemy.x < -halfW && enemy.vx < 0) {
          enemy.x = -halfW
          enemy.vx = -enemy.vx
          this.pushEvent('wall', enemy.x, enemy.y, ENEMY_ART_COLOR.wanderer, 1, '', 4, 0)
        } else if (enemy.x > halfW && enemy.vx > 0) {
          enemy.x = halfW
          enemy.vx = -enemy.vx
          this.pushEvent('wall', enemy.x, enemy.y, ENEMY_ART_COLOR.wanderer, 1, '', 4, Math.PI)
        }
        if (enemy.y < -halfH && enemy.vy < 0) {
          enemy.y = -halfH
          enemy.vy = -enemy.vy
          this.pushEvent('wall', enemy.x, enemy.y, ENEMY_ART_COLOR.wanderer, 1, '', 4, Math.PI * 0.5)
        } else if (enemy.y > halfH && enemy.vy > 0) {
          enemy.y = halfH
          enemy.vy = -enemy.vy
          this.pushEvent('wall', enemy.x, enemy.y, ENEMY_ART_COLOR.wanderer, 1, '', 4, -Math.PI * 0.5)
        }
        continue
      }

      const dx = player.x - enemy.x
      const dy = player.y - enemy.y
      const direction = normalizeInto(dx, dy, this.normalizationScratch)
      let targetX = direction.x
      let targetY = direction.y
      let speedFactor = enemy.mutated ? 1.15 : 1

      if (enemy.kind === 'flanker') {
        const side = (enemy.phase < Math.PI ? 1 : -1) * Math.min(1.6, Math.hypot(dx, dy) / 140)
        targetX -= direction.y * side
        targetY += direction.x * side
      } else if (enemy.kind === 'interceptor') {
        targetX = dx + player.vx * 0.48
        targetY = dy + player.vy * 0.48
      } else if (enemy.kind === 'pouncer') {
        const cycle = enemy.age % 2.4
        speedFactor *= cycle < 1.25 ? 0.68 : cycle < 1.95 ? 0.08 : 3.6
        if (cycle >= 1.95) {
          targetX = Math.cos(enemy.angle)
          targetY = Math.sin(enemy.angle)
          // Enemy crossfire (#087): a dashing pouncer can shatter another ship's frontal shield.
          for (const other of this.enemies) {
            if (other === enemy || other.dead || other.spawnTimer > 0 || other.shieldHits <= 0) continue
            const cdx = other.x - enemy.x, cdy = other.y - enemy.y
            const reach = enemy.radius + other.radius + 10 * this.unitsPerPixel
            if (cdx * cdx + cdy * cdy <= reach * reach) {
              this.shatterEnemyShield(other, Math.atan2(cdy, cdx))
            }
          }
        }
      } else if (enemy.kind === 'weaver') {
        const weave = Math.sin(enemy.age * 5.2 + enemy.phase) * 0.95
        targetX = direction.x - direction.y * weave
        targetY = direction.y + direction.x * weave
        if (enemy.dodgeTimer > 0) enemy.dodgeTimer -= dt
        else if (this.dodgeIncomingFire(enemy)) enemy.dodgeTimer = WEAVER_DODGE_COOLDOWN
      } else if (enemy.kind === 'spinner') {
        const orbit = enemy.splitGeneration > 0 ? 0 : Math.sin(enemy.age * 2.8 + enemy.phase)
        targetX = direction.x - direction.y * orbit * 0.65
        targetY = direction.y + direction.x * orbit * 0.65
        enemy.angle += dt * (enemy.splitGeneration > 0 ? 8.2 : 5.6)
      } else if (enemy.kind === 'snake') {
        // Sinusoidal slither toward the player.
        const slither = Math.sin(enemy.age * 7.2 + enemy.phase) * 0.72
        targetX = direction.x - direction.y * slither
        targetY = direction.y + direction.x * slither
      } else if (enemy.kind === 'repulsar') {
        // Pivots smoothly to face player with frontal shield, then accelerates to ram!
        const desired = Math.atan2(dy, dx)
        const diff = angleDelta(enemy.angle, desired)
        const maxTurn = 3.2 * dt
        enemy.angle += clamp(diff, -maxTurn, maxTurn)
        targetX = Math.cos(enemy.angle)
        targetY = Math.sin(enemy.angle)
        speedFactor = Math.abs(diff) < 0.45 ? 1.32 : 0.78
      } else if (enemy.kind === 'mutator') {
        // Hunts convertible Pinwheels/Grunts/Weavers and mutates them on contact!
        const victim = this.findMutatorTarget(enemy)
        if (victim) {
          const vdx = victim.x - enemy.x
          const vdy = victim.y - enemy.y
          const dist = Math.max(1, length(vdx, vdy))
          targetX = vdx / dist
          targetY = vdy / dist
          speedFactor = 1.25
          if (dist <= enemy.radius + victim.radius + 10 * this.unitsPerPixel) {
            this.mutateEnemy(victim)
          }
        } else {
          const jitter = Math.sin(enemy.age * 9.5 + enemy.phase) * 0.55
          targetX = direction.x - direction.y * jitter
          targetY = direction.y + direction.x * jitter
        }
        enemy.angle += dt * 7.5
      } else if (enemy.kind === 'proton') {
        // Fast jittering orange seeker spawned by black hole overload.
        const jitter = Math.sin(enemy.age * 11 + enemy.phase) * 0.4
        targetX = direction.x - direction.y * jitter
        targetY = direction.y + direction.x * jitter
      } else if (enemy.kind === 'blackhole') {
        enemy.angle += dt * (enemy.awake ? 2.6 : 0.9)
        targetX *= enemy.awake ? 0.22 : 0.08
        targetY *= enemy.awake ? 0.22 : 0.08
        if (this.applyBlackhole(enemy, dt)) continue
      }

      const steer = normalizeInto(targetX, targetY, this.normalizationScratch)
      const response =
        enemy.kind === 'grunt' || enemy.kind === 'proton' || enemy.splitGeneration > 0 || enemy.mutated ? 6.0 :
        enemy.kind === 'mutator' ? 5.2 : 3.2
      const effectiveSpeed = enemy.speed * speedFactor
      enemy.vx += (steer.x * effectiveSpeed - enemy.vx) * response * dt
      enemy.vy += (steer.y * effectiveSpeed - enemy.vy) * response * dt
      if (enemy.armored) {
        const velocity = length(enemy.vx, enemy.vy)
        if (velocity > enemy.speed) {
          enemy.vx *= enemy.speed / velocity
          enemy.vy *= enemy.speed / velocity
        }
      }
      enemy.x += enemy.vx * dt
      enemy.y += enemy.vy * dt
      if (enemy.kind !== 'spinner' && enemy.kind !== 'blackhole' && enemy.kind !== 'repulsar' && enemy.kind !== 'mutator') {
        enemy.angle = Math.atan2(enemy.vy, enemy.vx)
      }
      if (enemy.kind === 'snake') this.updateSnake(enemy, dt)
    }
  }

  private findMutatorTarget(mutator: Enemy): Enemy | null {
    let best: Enemy | null = null
    let bestDistSq = Number.POSITIVE_INFINITY
    for (const candidate of this.enemies) {
      if (candidate === mutator || candidate.dead || candidate.spawnTimer > 0 || candidate.mutated) continue
      if (candidate.kind !== 'wanderer' && candidate.kind !== 'grunt' && candidate.kind !== 'weaver') continue
      const dx = candidate.x - mutator.x
      const dy = candidate.y - mutator.y
      const distSq = dx * dx + dy * dy
      if (distSq < bestDistSq) {
        bestDistSq = distSq
        best = candidate
      }
    }
    return best
  }

  private mutateEnemy(target: Enemy): void {
    if (target.mutated || target.dead) return
    target.mutated = true
    target.speed *= 1.45
    target.value = Math.max(200, target.value * 2)
    target.health += 1
    target.maxHealth += 1
    target.hitFlash = 0.2
    this.pushEvent('mutate', target.x, target.y, MUTATED_ART.color, 1, '', 26)
  }

  dodgeIncomingFire(enemy: Enemy): boolean {
    const rangeSq = WEAVER_DODGE_RANGE * WEAVER_DODGE_RANGE
    for (const bullet of this.bullets) {
      if (bullet.life <= 0 || bullet.source !== 'player') continue
      const dx = enemy.x - bullet.x
      const dy = enemy.y - bullet.y
      const distSq = dx * dx + dy * dy
      if (distSq > rangeSq) continue
      const distance = Math.max(1, Math.sqrt(distSq))
      if ((bullet.vx * dx + bullet.vy * dy) / distance < 140) continue
      const bulletSpeed = Math.max(1, length(bullet.vx, bullet.vy))
      const cross = bullet.vx * dy - bullet.vy * dx
      const side = cross >= 0 ? 1 : -1
      const impulse = WEAVER_DODGE_IMPULSE * (enemy.armored ? ARMORED_SPEED_SCALE : 1)
      enemy.vx += -bullet.vy / bulletSpeed * side * impulse
      enemy.vy += bullet.vx / bulletSpeed * side * impulse
      return true
    }
    return false
  }

  applyBlackhole(enemy: Enemy, dt: number): boolean {
    const player = this.player
    const pullMult = enemy.awake ? 1.0 : 0.25
    if (player.alive) {
      const dx = enemy.x - player.x
      const dy = enemy.y - player.y
      const distance = Math.max(34, length(dx, dy))
      if (distance < 310) {
        const force = enemy.mass * 7800 * pullMult / (distance * distance)
        player.vx += dx / distance * force * dt
        player.vy += dy / distance * force * dt
      }
    }
    const swallowRadius = enemy.radius * 0.72
    const bulletReachSq = Math.max(270, swallowRadius) ** 2
    for (const bullet of this.bullets) {
      if (bullet.life <= 0) continue
      const dx = enemy.x - bullet.x
      const dy = enemy.y - bullet.y
      const distSq = dx * dx + dy * dy
      if (distSq >= bulletReachSq) continue
      const distance = Math.max(8, Math.sqrt(distSq))
      if (distance < 270 && enemy.awake) {
        const force = enemy.mass * 54000 / (distance * distance)
        bullet.vx += dx / distance * force * dt
        bullet.vy += dy / distance * force * dt
      }
      if (distance < swallowRadius) {
        bullet.life = 0
        enemy.awake = true
        enemy.mass += 0.024
        enemy.radius = ENEMY_LOGICAL_RADIUS.blackhole * this.unitsPerPixel * enemy.mass
        this.pushEvent('blackhole', enemy.x, enemy.y, COLORS.magenta, 1, '')
        if (enemy.mass >= BLACKHOLE_ERUPT_MASS) {
          this.eruptBlackhole(enemy)
          return true
        }
      }
    }
    if (!enemy.awake) return false
    const enemyReachSq = 320 * 320
    for (const other of this.enemies) {
      if (other === enemy || other.dead || other.spawnTimer > 0 || other.kind === 'blackhole') continue
      const dx = enemy.x - other.x
      const dy = enemy.y - other.y
      const distSq = dx * dx + dy * dy
      if (distSq >= enemyReachSq) continue
      const distance = Math.max(12, Math.sqrt(distSq))
      const force = enemy.mass * 29000 / (distance + 28)
      other.vx += dx / distance * force * dt
      other.vy += dy / distance * force * dt
      if (distance < enemy.radius * 0.92) {
        other.dead = true
        this.enemyIndexDirty = true
        enemy.devoured += 1
        enemy.mass += 0.048
        enemy.radius = ENEMY_LOGICAL_RADIUS.blackhole * this.unitsPerPixel * enemy.mass
        this.pushEvent('blackhole', enemy.x, enemy.y, ENEMY_ART_COLOR[other.kind], 1, '')
        if (enemy.mass >= BLACKHOLE_ERUPT_MASS) {
          this.eruptBlackhole(enemy)
          return true
        }
      }
    }
    return false
  }

  eruptBlackhole(enemy: Enemy): void {
    const x = enemy.x
    const y = enemy.y
    this.killEnemy(enemy, true, true, false)
    const living = this.enemies.reduce((count, other) => count + (other.dead ? 0 : 1), 0)
    const count = Math.min(BLACKHOLE_ERUPT_PROTONS, MAX_LIVE_ENEMIES - living)
    for (let index = 0; index < count; index += 1) {
      const angle = index / Math.max(1, count) * Math.PI * 2 + this.random() * 0.35
      const proton = this.spawnEnemy('proton', x + Math.cos(angle) * 44 * this.unitsPerPixel, y + Math.sin(angle) * 44 * this.unitsPerPixel, false)
      proton.spawnTimer = 0.25
      proton.spawnGrace = 0.25
      proton.vx = Math.cos(angle) * 290
      proton.vy = Math.sin(angle) * 290
    }
    const blastSq = (220 * this.unitsPerPixel) ** 2
    for (const other of this.enemies) {
      if (other.dead || other.spawnTimer > 0 || other.shieldHits <= 0) continue
      const dx = other.x - x, dy = other.y - y
      if (dx * dx + dy * dy <= blastSq) this.shatterEnemyShield(other, Math.atan2(dy, dx))
    }
    this.pushEvent('eruption', x, y, COLORS.orange, 2, '引力爆发！')
  }

  private shatterEnemyShield(enemy: Enemy, angle: number): void {
    enemy.shieldHits = 0
    enemy.hitFlash = 0.22
    this.enemyIndexDirty = true
    this.spawnBonusGeoms(enemy.x, enemy.y, 2, true)
    this.pushEvent('deflect', enemy.x, enemy.y, REPULSAR_SHIELD_ART.color, 1, '借势破盾', 16, angle)
  }

  // Destroying an awakened black hole before overload rewards a massive
  // Geometry Wars 2 Supernova shockwave + Geom fountain!
  private triggerBlackholeSupernova(enemy: Enemy): void {
    const x = enemy.x
    const y = enemy.y
    const radiusSq = (BLACKHOLE_SUPERNOVA_RADIUS * this.unitsPerPixel) ** 2
    for (const other of this.enemies) {
      if (other.dead || other === enemy) continue
      const dx = other.x - x
      const dy = other.y - y
      if (dx * dx + dy * dy <= radiusSq) this.killEnemy(other, true, true, false)
    }
    const extraGeoms = Math.min(20, enemy.devoured * 2 + (enemy.awake ? 4 : 0))
    if (extraGeoms > 0) this.spawnGeoms(x, y, extraGeoms)
    const bonus = (enemy.devoured * 250 + (enemy.awake ? 500 : 0)) * this.multiplier
    if (bonus > 0) {
      this.addScore(bonus)
    }
    this.pushEvent('supernova', x, y, COLORS.orange, bonus, enemy.devoured >= 3 ? `超新星 +${bonus}` : '引力清场！', 160)
  }

  updateSnake(enemy: Enemy, dt: number): void {
    let leaderX = enemy.x
    let leaderY = enemy.y
    for (const segment of enemy.segments) {
      segment.previousX = segment.x
      segment.previousY = segment.y
      const dx = leaderX - segment.x
      const dy = leaderY - segment.y
      const distance = Math.max(0.001, length(dx, dy))
      const desired = 19
      const correction = Math.max(0, distance - desired) * Math.min(1, dt * 18)
      segment.x += dx / distance * correction
      segment.y += dy / distance * correction
      segment.angle = Math.atan2(dy, dx)
      leaderX = segment.x
      leaderY = segment.y
    }
  }

  spawnSupply(x?: number, y?: number, effect?: SuperWeaponKind): Supply {
    return spawnSupplyBeacon(this as unknown as SupportContext, x, y, effect)
  }

  updateSupplies(dt: number): void {
    updateSupplyBeacons(this as unknown as SupportContext, dt)
  }

  collectSupply(supply: Supply): void {
    collectSupplyBeacon(this as unknown as SupportContext, supply)
  }

  activateSuperWeapon(effect: SuperWeaponKind): boolean {
    return activateSuperWeaponSupport(this as unknown as SupportContext, effect)
  }

  private endSuperWeapon(): void {
    endSuperWeaponSupport(this as unknown as SupportContext)
  }

  updateAllies(dt: number): void {
    updateAllyUnits(this as unknown as SupportContext, dt)
  }

  updateTurrets(dt: number): void {
    updateTurretUnits(this as unknown as SupportContext, dt)
  }

  updateMines(dt: number): void {
    updateMineUnits(this as unknown as SupportContext, dt)
  }

  updateSingularities(dt: number): void {
    updateSingularityUnits(this as unknown as SupportContext, dt)
  }

  spawnBonusGeoms(x: number, y: number, count: number, noHeal = true, tempered = false): void {
    count = Math.min(count, MAX_GEOMS)
    if (count <= 0) return
    if (this.geoms.length + count > MAX_GEOMS) {
      this.compactGeoms()
      const overflow = this.geoms.length + count - MAX_GEOMS
      if (overflow > 0) this.geoms.splice(0, overflow)
    }
    for (let index = 0; index < count; index += 1) {
      const seq = ++this.bonusGeomSeq
      const angle = seq * 2.399963229728653
      const speed = 68 + (seq % 5) * 18
      this.geoms.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: GEOM_LIFE,
        phase: (seq * 1.1) % (Math.PI * 2),
        dead: false,
        noHeal: noHeal || undefined,
        tempered: tempered || undefined
      })
    }
  }

  spawnGeoms(x: number, y: number, count: number): void {
    count = Math.min(count, MAX_GEOMS)
    if (this.geoms.length + count > MAX_GEOMS) {
      this.compactGeoms()
      const overflow = this.geoms.length + count - MAX_GEOMS
      if (overflow > 0) this.geoms.splice(0, overflow)
    }
    for (let index = 0; index < count; index += 1) {
      const angle = this.random() * Math.PI * 2
      const speed = 75 + this.random() * 145
      this.geoms.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: GEOM_LIFE,
        phase: this.random() * Math.PI * 2,
        dead: false
      })
    }
  }

  updateGeoms(dt: number): void {
    if (!this.geoms.length) return
    const drag = Math.exp(-2.2 * dt)
    const player = this.player
    const baseRange = this.build?.fault ? FIELD_REPAIR_RANGE : GEOM_MAGNET_RANGE + (this.geomStreak >= 6 ? GEOM_STREAK_MAGNET_BONUS : 0)
    // Help a pilot making short sweeps reach the first frame before the warning.
    const starterAssist = this.build && !this.build.frame && Math.hypot(player.vx, player.vy) > 25 * this.unitsPerPixel
      ? clamp((this.elapsed - 8) / 10, 0, 1) : 0
    const magnetRange = baseRange * (1 + (this.expedition?.upgrades.magnet ?? 0) * 0.25) * (this.build?.guardReady ? 4 / 3 : 1 + starterAssist) * this.unitsPerPixel
    const magnetRangeSq = magnetRange * magnetRange
    const collectRadius = GEOM_COLLECT_RADIUS * this.unitsPerPixel + player.radius * 0.5
    const collectRadiusSq = collectRadius * collectRadius
    const halfW = this.width * 0.5 - 16
    const halfH = this.height * 0.5 - 16
    const boss = this.expedition?.boss
    const strikeHazards = boss && boss.phase === 'strike' && boss.hazards.length ? boss.hazards : null
    const temperRadius = 10 * this.unitsPerPixel
    const holeTemperSq = 125 * 125
    let awakeHoles: Enemy[] | null = null
    if (!strikeHazards) {
      for (const e of this.enemies) {
        if (!e.dead && e.spawnTimer <= 0 && e.kind === 'blackhole' && e.awake) {
          (awakeHoles ??= []).push(e)
        }
      }
    }
    let temperedCount = 0
    let temperX = 0
    let temperY = 0
    for (const geom of this.geoms) {
      if (geom.dead) continue
      geom.life -= dt
      if (geom.life <= 0) {
        geom.dead = true
        continue
      }
      geom.phase += dt * 7.5
      if (!geom.tempered && (strikeHazards || awakeHoles)) {
        let hitHazard = false
        if (strikeHazards) {
          for (let i = 0; i < strikeHazards.length; i++) {
            if (hazardTouches(strikeHazards[i], geom, temperRadius)) { hitHazard = true; break }
          }
        } else if (awakeHoles) {
          for (let i = 0; i < awakeHoles.length; i++) {
            const h = awakeHoles[i]
            const hdx = geom.x - h.x, hdy = geom.y - h.y
            if (hdx * hdx + hdy * hdy <= holeTemperSq) { hitHazard = true; break }
          }
        }
        if (hitHazard) {
          geom.tempered = true
          geom.life = Math.max(geom.life, GEOM_LIFE)
          if (temperedCount === 0) { temperX = geom.x; temperY = geom.y }
          temperedCount++
        }
      }
      let distSq = Number.POSITIVE_INFINITY
      if (player.alive) {
        const dx = player.x - geom.x
        const dy = player.y - geom.y
        distSq = dx * dx + dy * dy
        if (distSq < magnetRangeSq) {
          const distance = Math.max(1, Math.sqrt(distSq))
          const pull = GEOM_MAGNET_PULL * (1.45 - distance / magnetRange)
          geom.vx += dx / distance * pull * dt
          geom.vy += dy / distance * pull * dt
        }
      }
      geom.vx *= drag
      geom.vy *= drag
      geom.x = clamp(geom.x + geom.vx * dt, -halfW, halfW)
      geom.y = clamp(geom.y + geom.vy * dt, -halfH, halfH)
      if (player.alive && distSq < collectRadiusSq) {
        this.collectGeom(geom, player.x, player.y)
      }
    }
    if (temperedCount > 0) {
      this.pushEvent('geom_temper', temperX, temperY, COLORS.gold, temperedCount, temperedCount >= 3 ? '淬炼金晶！' : '')
    }
  }

  private repairHull(): void {
    this.repairFragments = 0
    this.hull++
    this.pushEvent('hull_repair', this.player.x, this.player.y, COLORS.green, 1, '')
  }

  private triggerRally(x: number, y: number, bossBonus = false): void {
    if (this.rallyTimer <= 0 || this.rallyCooldown > 0 || !this.hullDamaged || !this.player.alive) return
    if (this.repairDelay > 0) {
      const cut = Math.min(2, this.repairDelay * 0.5)
      this.repairDelay = Math.max(0, this.repairDelay - Math.max(1.5, cut))
      this.rallyTimer = 0
      this.rallyCooldown = 8
      const ready = this.repairDelay <= 1e-9
      if (ready) this.repairDelay = 0
      this.pushEvent('rally', x, y, COLORS.green, 1, ready ? '反击夺回 · 立即修复' : '反击夺回 · 加速修复')
      if (ready && this.repairFragments >= HULL_REPAIR_COST) this.repairHull()
      return
    }
    if (bossBonus) {
      this.rallyTimer = 0
      this.rallyCooldown = 8
      this.repairFragments = Math.min(HULL_REPAIR_COST, this.repairFragments + 1)
      this.pushEvent('rally', x, y, COLORS.green, 1, '反击夺回 · 修复 +1')
      if (this.repairFragments >= HULL_REPAIR_COST) this.repairHull()
    }
  }

  private collectGeom(geom: Geom, collectorX: number, collectorY: number): void {
    if (geom.dead || !this.player.alive) return
    geom.dead = true
    const worth = geom.tempered ? 3 : 1
    if (!geom.noHeal) this.energize(this.drive.salvageCharge(worth))
    const fault = this.build?.fault
    if (fault && this.build) {
      for (let i = 0; i < worth; i++) {
        if (this.build.collectRepairFragment()) {
          this.pushEvent('shield', this.player.x, this.player.y, BUILD_TEAL, 0, fault.name + '已修复')
          if (this.build.lastRepairClutch) {
            this.pushEvent('fault_surge', this.player.x, this.player.y, COLORS.gold, 1, '压哨超频 · 火力过载')
          }
          break
        }
      }
    }
    const repairing = this.hullDamaged
    if (repairing) {
      if (!geom.noHeal) {
        if (this.repairFragments < HULL_REPAIR_COST) {
          this.repairFragments = Math.min(HULL_REPAIR_COST, this.repairFragments + 1)
        }
        if (this.repairFragments === HULL_REPAIR_COST && !this.repairDelay) this.repairHull()
      }
    } else if (this.build && !fault) {
      for (let i = 0; i < worth; i++) this.build.collectSalvage()
      if (!this.expedition?.celebrationTimer && !geom.noHeal) {
        if (this.build.collectCrystal()) this.armorRestored()
        if (this.build.collectGuardCrystal()) this.pushEvent('shield', collectorX, collectorY, BUILD_TEAL, 0, '护盾就绪')
      }
    }
    this.geomTotal += worth
    this.geomStreak += worth
    this.geomStreakTimer = 1.15
    const prevMultiplier = this.multiplier
    const early = Math.min(this.geomTotal, EARLY_MULTIPLIER - 1)
    this.multiplier = Math.min(MAX_MULTIPLIER, 1 + early + Math.floor((this.geomTotal - early) / GEOMS_PER_MULTIPLIER))
    const color = geom.tempered ? COLORS.gold :
      geom.noHeal && repairing ? COLORS.cyan :
      repairing || fault ? COLORS.green : this.hasRefitAhead ? BUILD_GOLD : GEOM_ART.core
    this.pushEvent('geom', geom.x, geom.y, color, this.geomStreak, '')
    while (this.nextMilestoneIndex < MULTIPLIER_MILESTONES.length && this.multiplier >= MULTIPLIER_MILESTONES[this.nextMilestoneIndex]) {
      const milestone = MULTIPLIER_MILESTONES[this.nextMilestoneIndex]
      this.nextMilestoneIndex += 1
      if (milestone > prevMultiplier) {
        this.pushEvent('milestone', collectorX, collectorY + 24, COLORS.hud, milestone, `倍率 ×${milestone}！`)
      }
    }
  }

  resolveCollisions(startPlayerX = this.player.x, startPlayerY = this.player.y): void {
    this.prepareEnemyIndex()
    const bulletCount = this.bullets.length
    for (let index = 0; index < bulletCount; index += 1) {
      const bullet = this.bullets[index]
      if (bullet.life <= 0 && !bullet.sweepPending) continue
      const startX = bullet.previousX ?? bullet.x
      const startY = bullet.previousY ?? bullet.y
      const travelX = bullet.x - startX
      const travelY = bullet.y - startY
      const from = bullet.sweepPending ? bullet.from ?? 0 : 1
      const until = bullet.sweepPending ? bullet.until ?? 1 : 1
      bullet.sweepPending = false
      bullet.previousX = bullet.x
      bullet.previousY = bullet.y
      let firstEntry = Number.POSITIVE_INFINITY
      let hitSupply: Supply | null = null
      let hitCollider: EnemyCollider | null = null
      let hitBossPart: BossPart | null = null
      let hitBossCore = false
      for (const supply of this.supplies) {
        if (supply.dead || supply.spawnTimer > 0) continue
        const entry = segmentCircleEntry(startX, startY, travelX, travelY, supply.x, supply.y, supply.radius + bullet.radius)
        if (entry >= firstEntry) continue
        firstEntry = entry
        hitSupply = supply
      }
      this.collisionQueryPoint.x = startX + travelX * 0.5
      this.collisionQueryPoint.y = startY + travelY * 0.5
      const queryRadius = Math.max(Math.abs(travelX), Math.abs(travelY)) * 0.5 + Math.max(
        COLLISION_QUERY_RADIUS * this.unitsPerPixel,
        this.maximumColliderRadius + bullet.radius + BULLET_HIT_FORGIVENESS * this.unitsPerPixel
      )
      this.enemyIndex.queryInto(this.collisionQueryPoint, queryRadius, this.collisionCandidates)
      for (const collider of this.collisionCandidates) {
        const enemy = collider.enemy
        if (enemy === bullet.pierced || enemy.dead || enemy.spawnTimer > 0) continue
        const hitRadius = collider.radius + bullet.radius + (collider.head ? BULLET_HIT_FORGIVENESS * this.unitsPerPixel : 0)
        const entry = movingCircleEntry(startX, startY, travelX, travelY, collider, hitRadius, from, until)
        if (entry >= firstEntry) continue
        firstEntry = entry
        hitCollider = collider
        hitSupply = null
      }
      const boss = this.expedition?.boss
      if (boss && boss.health > 0 && boss.phase !== 'arrival') {
        for (const part of boss.parts) {
          if (part.dead || part === bullet.pierced) continue
          const entry = movingCircleEntry(startX, startY, travelX, travelY, part, part.radius + bullet.radius, from, until)
          if (entry >= firstEntry) continue
          firstEntry = entry
          hitBossPart = part
          hitBossCore = false
          hitCollider = null
          hitSupply = null
        }
        const coreEntry = movingCircleEntry(startX, startY, travelX, travelY, boss, boss.radius + bullet.radius, from, until)
        if (!bullet.skipCore && coreEntry < firstEntry && !(!bullet.secondary && bullet.pierced && boss.parts.includes(bullet.pierced as BossPart))) {
          firstEntry = coreEntry
          hitBossCore = true
          hitBossPart = null
          hitCollider = null
          hitSupply = null
        }
      }
      if (firstEntry === Number.POSITIVE_INFINITY) {
        if (this.finishSegment(bullet)) index--
        continue
      }
      const remainingLife = bullet.life
      bullet.x = startX + travelX * firstEntry
      bullet.y = startY + travelY * firstEntry
      bullet.life = 0
      const impactAngle = bullet.bank?.angle ?? Math.atan2(bullet.vy, bullet.vx)
      const isCluster = bullet.kind === 'cluster'
      const mods = this.expedition?.upgrades
      const target = hitBossPart ?? hitCollider ?? (hitBossCore ? boss : null)
      const close = target && bullet.originX !== undefined && bullet.originY !== undefined &&
        (bullet.originX - target.x) ** 2 + (bullet.originY - target.y) ** 2 <= RUSH_RANGE ** 2
      const opposite = (hitBossPart || hitBossCore) && boss?.polarity && bullet.polarity && boss.polarity !== bullet.polarity
      // Both bonuses are evaluated per target. Never multiply them together
      // or carry a previous target's critical bonus into a pierce.
      const critical = !!(close || opposite)
      let scale = 1
      if (mods) {
        const distance = target ? Math.hypot(this.player.x - target.x, this.player.y - target.y) : 0
        scale += mods.power * 0.12 + mods.salvage * Math.min(10, this.geomStreak) * 0.025
        if (distance <= CLOSE_DISTANCE) scale += mods.close * 0.30
        if (distance >= FOCUS_DISTANCE) scale += mods.focus * 0.25
        if (this.hull * 2 <= this.maxHull) scale += mods.rage * 0.40
        if (hitBossCore && boss?.phase === 'open') scale += mods.breach * 0.35
      }
      if (this.build?.faultOverdrive) scale += FAULT_OVERDRIVE_DAMAGE_BONUS
      scale *= close ? 2.2 : opposite ? 2 : 1
      const damageScale = scale * (bullet.damage ?? (bullet.kind === 'shard' ? 0.72 : isCluster ? 1.35 : 1))
      const impactUpgrade = 1 + (this.expedition?.upgrades.impact ?? 0)
      if (boss && hitBossPart) {
        this.applyBossPartHit(boss, hitBossPart, damageScale * impactUpgrade, bullet.x, bullet.y, impactAngle, critical)
        if (bullet.kind === 'aux' && hitBossPart.dead && this.build) this.build.partKills++
      } else if (boss && hitBossCore) {
        const damage = boss.phase === 'open' ? damageScale : 0.25 * impactUpgrade * damageScale
        boss.damageCore(damage)
        if (boss.phase === 'open' && bullet.volley !== undefined) this.repairFromCore(boss, bullet.volley)
        const mark = this.pushEvent('hit', bullet.x, bullet.y, boss.color, 1, '', 0, impactAngle)
        mark.surface = boss.phase === 'open' ? 'core' : 'armor'
        mark.critical = critical
      } else if (hitSupply) {
        hitSupply.health -= 1
        this.pushEvent('hit', bullet.x, bullet.y, SUPER_WEAPON_ART.glow, 1, '', 0, impactAngle)
        if (hitSupply.health <= 0) this.collectSupply(hitSupply)
      } else if (hitCollider?.head) {
        const enemy = hitCollider.enemy
        // Each frontal contact consumes a charge, even within a single volley.
        if (enemy.shieldHits > 0) {
          const hx = bullet.x - enemy.x
          const hy = bullet.y - enemy.y
          const hDist = Math.max(1, length(hx, hy))
          const frontDot = (hx * Math.cos(enemy.angle) + hy * Math.sin(enemy.angle)) / hDist
          if (frontDot > REPULSAR_SHIELD_DOT) {
            enemy.shieldHits--
            this.pushEvent('deflect', bullet.x, bullet.y, REPULSAR_SHIELD_ART.color, 0, '', 8, Math.atan2(hy, hx))
            continue
          }
        }
        if (enemy.kind === 'blackhole') enemy.awake = true
        enemy.health -= scale * (bullet.damage ?? (isCluster ? 2 : 1))
        enemy.hitFlash = 0.095
        if (enemy.health <= 0) {
          const wasBlackhole = enemy.kind === 'blackhole'
          this.killEnemy(enemy, true, true, true, impactAngle, critical)
          if (wasBlackhole) this.triggerBlackholeSupernova(enemy)
        } else {
          const mark = this.pushEvent('hit', bullet.x, bullet.y, enemy.mutated ? MUTATED_ART.color : this.enemyColor(enemy.kind), 1, '', 0, impactAngle)
          mark.surface = enemy.armored ? 'armor' : 'hull'
          mark.critical = critical
        }
      } else if (hitCollider) {
        const snake = hitCollider.enemy
        const cut = snake.segments.findIndex(segment => segment === hitCollider.segment)
        if (cut >= 0) {
          const [broken, head, ...tail] = snake.segments.splice(cut)
          if (this.aimedSegment &&
            (this.aimedSegment === broken || this.aimedSegment === head || tail.includes(this.aimedSegment))) {
            this.aimTarget = this.aimedSegment = null
          }
          this.pushEvent('kill', broken.x, broken.y, this.enemyColor('snake'), 0, '', 28, impactAngle, 'snake')
          if (head && this.enemies.length < MAX_LIVE_ENEMIES) {
            this.enemies.push({ ...snake, ...head, segments: tail, phase: snake.phase + Math.PI,
              health: 1, maxHealth: 1, armored: false, mutated: false, value: 25, spawnTimer: 0.32, spawnGrace: 0.32 })
          }
          // Remove detached hitboxes before resolving another shot or player contact.
          this.enemyIndexDirty = true
          this.prepareEnemyIndex()
        }
      }
      if (this.build && !hitSupply && bullet.source === 'player' && !bullet.secondary) {
        const struck = hitBossPart ?? hitCollider?.enemy ?? null
        this.onBuildImpact(bullet, struck, !!struck?.dead)
      }
      if ((isCluster || bullet.fragmentsOnImpact) && !bullet.secondary && !hitSupply) {
        bullet.fragmentsOnImpact = false
        this.detonateClusterBullet(bullet, hitBossPart ?? hitCollider?.enemy ?? boss ?? undefined)
      }
      if (bullet.pierces && (hitCollider || hitBossPart)) {
        // A deflection or a stopped shot never reaches this branch. Keep
        // the entry point even if the rest of this sweep hits a second ship.
        this.pushEvent('pierce', bullet.x, bullet.y, COLORS.gold, 1, '', 0, impactAngle)
        bullet.pierces = false
        bullet.pierced = hitBossPart ?? hitCollider!.enemy
        bullet.damage = damageScale / scale * 0.65
        bullet.from = from + (until - from) * firstEntry
        bullet.previousX = bullet.x
        bullet.previousY = bullet.y
        bullet.x = startX + travelX
        bullet.y = startY + travelY
        bullet.life = remainingLife
        bullet.sweepPending = true
        index-- // Resolve the rest of this swept segment, including a second target on this frame.
      }
    }

    const player = this.player
    if (!player.alive || player.invulnerable > 0) return
    const travel = Math.max(Math.abs(player.x - startPlayerX), Math.abs(player.y - startPlayerY))
    this.enemyIndex.queryInto(player, this.maximumColliderRadius + player.radius + travel, this.collisionCandidates)
    for (const collider of this.collisionCandidates) {
      const enemy = collider.enemy
      if (enemy.dead || enemy.spawnTimer > 0) continue
      if (movingCircleEntry(startPlayerX, startPlayerY, player.x - startPlayerX, player.y - startPlayerY, collider,
        player.radius + collider.radius * CONTACT_RADIUS_SCALE, 0, 1) <= 1) {
        if (this.absorbPickupShieldHit()) return
        if (this.shieldCharges > 0) {
          this.endSuperWeapon()
          player.invulnerable = 1.2
          const clearSq = (145 * this.unitsPerPixel) ** 2
          for (const nearby of this.enemies) {
            if (nearby.dead) continue
            const ndx = nearby.x - player.x
            const ndy = nearby.y - player.y
            if (ndx * ndx + ndy * ndy <= clearSq) this.killEnemy(nearby, true, true, false)
          }
          this.emitShieldBreak(SUPER_EVENT_ART.shield, '护盾已破')
          return
        }
        this.takePlayerHit()
        return
      }
    }
  }

  killEnemy(enemy: Enemy, emitPresentation = true, dropGeoms = true, allowSplit = true, impactAngle?: number, critical = false): void {
    if (enemy.dead) return
    if (this.swarmShots.length && (enemy.kind === 'blackhole' || enemy.kind === 'mutator' && enemy.armored)) {
      this.cancelShots(this.swarmShots)
    }
    if (this.aimedSegment && enemy.segments.includes(this.aimedSegment)) this.aimTarget = this.aimedSegment = null
    enemy.dead = true
    this.enemyIndexDirty = true
    const gained = enemy.value * this.multiplier
    this.kills += 1
    this.killChain += 1
    this.killChainTimer = 0.85
    if (emitPresentation) {
      const event = this.pushEvent('kill', enemy.x, enemy.y, enemy.mutated ? MUTATED_ART.color : this.enemyColor(enemy.kind), gained, `+${gained}`, KILL_PARTICLE_WEIGHT[enemy.kind], impactAngle, enemy.kind)
      if (impactAngle !== undefined) event.surface = enemy.armored ? 'armor' : 'hull'
      event.critical = critical
    }
    if (dropGeoms) this.spawnGeoms(enemy.x, enemy.y, GEOM_DROPS[enemy.kind] + (enemy.mutated ? 1 : 0))
    if (allowSplit && enemy.kind === 'spinner' && enemy.splitGeneration < 1) this.splitSpinner(enemy)
    this.addScore(gained)
    // Counterattack healing (#210): deliberately diving into an armored/elite foe cuts the post-hit repair wait.
    if (this.rallyTimer > 0 && this.rallyCooldown === 0 && this.repairDelay > 0 && this.player.alive) {
      const mx = this.build?.motionX ?? this.player.vx
      const my = this.build?.motionY ?? this.player.vy
      const pilotSpeed = Math.hypot(mx, my)
      const dx = enemy.x - this.player.x, dy = enemy.y - this.player.y
      const dist = Math.hypot(dx, dy)
      const elite = enemy.armored || enemy.mutated || enemy.kind === 'repulsar' || enemy.kind === 'blackhole' ||
        enemy.kind === 'snake' || (enemy.kind === 'spinner' && enemy.splitGeneration === 0)
      if (elite && pilotSpeed > 60 * this.unitsPerPixel && dist > 0 && dist <= CLOSE_DISTANCE &&
        (mx * dx + my * dy) >= pilotSpeed * dist * 0.7) {
        this.triggerRally(enemy.x, enemy.y)
      }
    }
  }

  private addScore(points: number): void {
    this.score = Math.min(MAX_SCORE, this.score + points)
    this.highScore = Math.max(this.highScore, this.score)
  }

  private splitSpinner(enemy: Enemy): void {
    const living = this.enemies.reduce((count, other) => count + (other.dead ? 0 : 1), 0)
    const count = Math.min(SPINNER_CHILD_COUNT, MAX_LIVE_ENEMIES - living)
    for (let index = 0; index < count; index += 1) {
      const angle = enemy.angle + index / Math.max(1, count) * Math.PI * 2 + Math.PI * 0.25
      const child = this.spawnEnemy('spinner', enemy.x + Math.cos(angle) * 20 * this.unitsPerPixel, enemy.y + Math.sin(angle) * 20 * this.unitsPerPixel, false)
      child.childScale = enemy.childScale * SPINNER_CHILD_SCALE
      child.splitGeneration = enemy.splitGeneration + 1
      child.radius = ENEMY_LOGICAL_RADIUS.spinner * this.unitsPerPixel * child.childScale
      child.speed = enemy.speed / (enemy.armored ? ARMORED_SPEED_SCALE : 1) * 1.28
      child.value = 50
      child.spawnTimer = SPINNER_CHILD_GRACE
      child.spawnGrace = SPINNER_CHILD_GRACE
      child.vx = Math.cos(angle) * 220
      child.vy = Math.sin(angle) * 220
    }
  }

  // A broken shield and a successful armor block can have the same color and amount.
  private emitShieldBreak(color: string, text: string, amount = 1): void {
    this.events.push({ kind: 'shield', x: this.player.x, y: this.player.y, color, text, amount, weight: 0, shieldBroken: true })
  }

  private absorbPickupShieldHit(): boolean {
    if (this.pickupShieldHits <= 0) return false
    this.pickupShieldHits -= 1
    this.player.invulnerable = PICKUP_SHIELD_IMPACT_GRACE
    if (this.pickupShieldHits > 0) {
      this.pushEvent('shield', this.player.x, this.player.y, WEAPON_PICKUP_ART.shield, this.pickupShieldHits, '护盾格挡 · 剩余 1 次')
    } else {
      this.emitShieldBreak(WEAPON_PICKUP_ART.shield, '护盾碎裂', 0)
    }
    return true
  }

  takePlayerHit(damage = 1): void {
    if (!this.player.alive || this.player.invulnerable > 0 || this.drive.critical) return
    if (this.build?.spendGuard()) {
      this.player.invulnerable = 0.65
      const power = 7 + 4 * (this.expedition?.cleared ?? 0)
      const angle = this.aimTarget ? Math.atan2(this.aimTarget.y - this.player.y, this.aimTarget.x - this.player.x) : this.player.angle
      if (this.build.frame === 'lance') this.buildShot(LANCE_TIP, 0, angle, power * 1.25, 'pulse', true)
      if (this.build.frame === 'shear') {
        for (let i = 0; i < 8; i++) this.buildShot(0, 0, angle + i * Math.PI / 4, power * 0.25, 'pulse', true)
      }
      const text = this.build.mod === 'recoil' ? '碎盾反击' : '护盾已破'
      this.emitShieldBreak(BUILD_TEAL, text)
      return
    }
    if (this.build?.block()) {
      this.player.invulnerable = 0.65
      if (this.build.armor === 3 && this.build.fault?.kind !== 'armor' && !this.build.deflected) {
        this.build.deflected = true
        const p = this.player
        const heading = Math.hypot(p.vx, p.vy) > 1 ? Math.atan2(p.vy, p.vx) : p.angle
        let count = 0
        for (const bullet of this.incomingShots) {
          const dx = bullet.x - p.x, dy = bullet.y - p.y
          if (bullet.dead || bullet.expires || Math.hypot(dx, dy) > 60 * this.unitsPerPixel || Math.abs(angleDelta(heading, Math.atan2(dy, dx))) > Math.PI / 4) continue
          this.drive.convert(bullet, this.player, count)
          this.spawnBonusGeoms(bullet.x, bullet.y, 1, true)
          if (++count === 3) break
        }
      }
      const text = this.build.counter ? '反击已充能' : '装甲格挡'
      this.pushEvent('shield', this.player.x, this.player.y, BUILD_TEAL, 1, text)
      return
    }
    if (damage >= this.hull && this.drive.ready) {
      this.drive.grace = LAST_CHANCE
      this.pushEvent('critical', this.player.x, this.player.y, COLORS.red, 1, '')
      return
    }
    this.hull = Math.max(0, this.hull - damage)
    if (this.hull > 0) {
      if (this.build) this.build.slipStreak = 0
      this.player.invulnerable = HULL_HIT_GRACE
      if (this.rallyCooldown === 0) this.rallyTimer = 2.5
      // Store one repair while under fire. Escaping the swarm or rallying lets it complete.
      if (this.expedition && !this.expedition.boss) this.repairDelay = Math.min(6, this.expedition.cleared * 1.5)
      this.pushEvent('hull_hit', this.player.x, this.player.y, COLORS.red, damage, '')
      return
    }

    this.finishDeath()
  }

  private finishDeath(): void {
    this.drive.grace = this.drive.charge = 0
    this.hull = 0
    if (this.drive.coinCount) this.addScore(this.drive.collect(1, this.player))
    if (this.build) {
      this.clearFlightTarget()
      this.build.clearFlight()
      this.build.resetRepairProgress()
    }
    this.rallyTimer = this.rallyCooldown = 0
    this.player.alive = false
    this.aimTarget = null
    this.expedition?.boss?.interrupt()
    this.destructionTimer = DEATH_PAUSE_SECONDS
    this.highScore = Math.max(this.highScore, this.score)
    this.escapeBoostTimer = 0
    this.escapeBoostCooldown = 0
    this.pursuitTimer = 0
    this.killChain = 0
    this.killChainTimer = 0
    this.geomStreak = 0
    this.geomStreakTimer = 0
    this.endSuperWeapon()
    this.endTemporaryWeapon()
    this.pickupShieldHits = 0
    this.pushEvent('death', this.player.x, this.player.y, COLORS.white, 1, '战机损毁')
  }

  private difficultyClock(): number {
    if (!this.expedition) return this.elapsed
    if (this.expedition.waveElapsed <= 0) return this.elapsed
    // Give each cleared boss at most 12s of credit so a long duel cannot skip a tier.
    const time = this.expedition.waveElapsed + Math.min(this.expedition.bossElapsed, this.expedition.cleared * 12)
    return time + Math.max(0, time - 45) * 0.45
  }

  spawnWave(): void {
    spawnWaveBatch(this as unknown as WaveDirectorContext)
  }

  spawnRocketWallSweep(requested: number, sideOverride?: number): Enemy[] {
    return spawnRocketWallSweepFormation(this as unknown as WaveDirectorContext, requested, sideOverride)
  }

  spawnMutatorOutbreak(available = MAX_LIVE_ENEMIES): void {
    spawnMutatorOutbreakFormation(this as unknown as WaveDirectorContext, available)
  }

  pickEnemy(): EnemyKind {
    return pickEnemyKind(this as unknown as WaveDirectorContext)
  }

  spawnEnemyOnscreen(kind: EnemyKind): Enemy {
    return spawnEnemyOnscreenPos(this as unknown as WaveDirectorContext, kind)
  }

  spawnEnemy(kind: EnemyKind, x?: number, y?: number, allowArmor = true): Enemy {
    const halfWidth = this.width * 0.5
    const halfHeight = this.height * 0.5
    const padding = 34
    let spawnX = x ?? 0
    let spawnY = y ?? 0
    if (x === undefined || y === undefined) {
      let safe = false
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const side = Math.floor(this.random() * 4)
        if (side === 0) {
          spawnX = -halfWidth - padding
          spawnY = (this.random() - 0.5) * this.height
        } else if (side === 1) {
          spawnX = halfWidth + padding
          spawnY = (this.random() - 0.5) * this.height
        } else if (side === 2) {
          spawnX = (this.random() - 0.5) * this.width
          spawnY = halfHeight + padding
        } else {
          spawnX = (this.random() - 0.5) * this.width
          spawnY = -halfHeight - padding
        }
        const dx = spawnX - this.player.x
        const dy = spawnY - this.player.y
        if (dx * dx + dy * dy >= SPAWN_MIN_DISTANCE * SPAWN_MIN_DISTANCE) {
          safe = true
          break
        }
      }
      if (!safe) {
        spawnX = (this.player.x <= 0 ? 1 : -1) * (halfWidth + padding)
        spawnY = (this.player.y <= 0 ? 1 : -1) * (halfHeight + padding)
      }
    }
    sampleDifficulty(this.difficultyClock(), this.difficulty)
    const speedScale = this.difficulty.speed
    const baseSpeed =
      kind === 'wanderer' ? 96 :
      kind === 'grunt' ? 124 :
      kind === 'weaver' ? 114 :
      kind === 'spinner' ? 106 :
      kind === 'flanker' ? 172 : kind === 'interceptor' ? 147 : kind === 'pouncer' ? 134 :
      kind === 'snake' ? 116 :
      kind === 'rocket' ? 375 :
      kind === 'repulsar' ? 132 :
      kind === 'mutator' ? 148 :
      kind === 'proton' ? 198 : 24
    const baseHealth = kind === 'blackhole' ? 12 : kind === 'repulsar' ? 2 : kind === 'snake' ? 2 : 1
    const armored = allowArmor && kind !== 'repulsar' && kind !== 'blackhole' && kind !== 'proton' && kind !== 'rocket' && this.difficulty.armoredChance > 0
      && this.enemies.reduce((count, enemy) => count + Number(!enemy.dead && enemy.armored), 0) < MAX_ARMORED_ENEMIES
      && this.random() < this.difficulty.armoredChance
    const normalHealth = baseHealth + (kind === 'proton' || kind === 'rocket' ? 0 : this.difficulty.healthBonus)
    const health = armored ? Math.max(6, normalHealth * 3) : normalHealth
    const segments: SnakeSegment[] = []
    let spawnAngle = Math.atan2(this.player.y - spawnY, this.player.x - spawnX)
    if (kind === 'rocket') {
      // Face straight across the arena from whichever wall it sits nearest!
      if (Math.abs(spawnX) / Math.max(1, halfWidth) >= Math.abs(spawnY) / Math.max(1, halfHeight)) {
        spawnAngle = spawnX < 0 ? 0 : Math.PI
      } else {
        spawnAngle = spawnY < 0 ? Math.PI * 0.5 : -Math.PI * 0.5
      }
    }
    if (kind === 'snake') {
      for (let index = 0; index < 11; index += 1) {
        const distance = (index + 1) * 18
        segments.push({ x: spawnX - Math.cos(spawnAngle) * distance, y: spawnY - Math.sin(spawnAngle) * distance, angle: spawnAngle })
      }
    }
    const driftPhase = kind === 'wanderer'
      ? Math.atan2(-spawnY, -spawnX) + (this.random() - 0.5) * 1.35
      : this.random() * Math.PI * 2
    const speed = baseSpeed * speedScale * (armored ? ARMORED_SPEED_SCALE : 1)
    const enemy: Enemy = {
      kind,
      x: spawnX,
      y: spawnY,
      vx: kind === 'wanderer' ? Math.cos(driftPhase) * speed : 0,
      vy: kind === 'wanderer' ? Math.sin(driftPhase) * speed : 0,
      angle: spawnAngle,
      radius: ENEMY_LOGICAL_RADIUS[kind] * this.unitsPerPixel,
      speed,
      speedScale,
      health,
      maxHealth: health,
      shieldHits: kind === 'repulsar' ? REPULSAR_SHIELD_HITS : 0,
      armored,
      mutated: false,
      value: ENEMY_VALUE[kind] * (armored ? 2 : 1),
      hitFlash: 0,
      age: 0,
      phase: driftPhase,
      spawnTimer: 0.72,
      spawnGrace: 0.72,
      dead: false,
      mass: 1,
      awake: kind !== 'blackhole',
      devoured: 0,
      segments,
      selfDestruct: 0,
      dodgeTimer: 0,
      childScale: 1,
      splitGeneration: 0,
      spawnExtension: 0
    }
    this.enemies.push(enemy)
    this.enemyIndexDirty = true
    return enemy
  }

  enemyColor(kind: EnemyKind): string {
    return ENEMY_ART_COLOR[kind]
  }

  cleanup(): void {
    let live = 0
    for (const b of this.swarmShots) if (!b.expires && !b.dead) this.swarmShots[live++] = b
    this.swarmShots.length = live

    let bulletCount = 0
    for (const bullet of this.bullets) {
      if (bullet.life <= 0) continue
      this.bullets[bulletCount++] = bullet
    }
    this.bullets.length = bulletCount

    let enemyCount = 0
    for (const enemy of this.enemies) {
      if (enemy.dead || Math.abs(enemy.x) >= this.width * 0.72 || Math.abs(enemy.y) >= this.height * 0.78) continue
      this.enemies[enemyCount++] = enemy
    }
    this.enemies.length = enemyCount
    this.enemyIndexDirty = true

    let pickupCount = 0
    for (const pickup of this.weaponPickups) {
      if (pickup.dead) continue
      this.weaponPickups[pickupCount++] = pickup
    }
    this.weaponPickups.length = pickupCount

    let supplyCount = 0
    for (const supply of this.supplies) {
      if (supply.dead) continue
      this.supplies[supplyCount++] = supply
    }
    this.supplies.length = supplyCount

    let allyCount = 0
    for (const ally of this.allies) {
      if (ally.life <= 0) continue
      this.allies[allyCount++] = ally
    }
    this.allies.length = allyCount

    let turretCount = 0
    for (const turret of this.turrets) {
      if (turret.dead) continue
      this.turrets[turretCount++] = turret
    }
    this.turrets.length = turretCount

    let mineCount = 0
    for (const mine of this.mines) {
      if (mine.dead) continue
      this.mines[mineCount++] = mine
    }
    this.mines.length = mineCount

    let singularityCount = 0
    for (const hole of this.singularities) {
      if (hole.dead) continue
      this.singularities[singularityCount++] = hole
    }
    this.singularities.length = singularityCount

    this.compactGeoms()
  }

  private compactGeoms(): void {
    let geomCount = 0
    for (const geom of this.geoms) {
      if (geom.dead) continue
      this.geoms[geomCount++] = geom
    }
    this.geoms.length = geomCount
  }

  pushEvent(kind: WorldEventKind, x: number, y: number, color: string, amount: number, text: string, weight = 0, angle?: number, enemyKind?: EnemyKind): WorldEvent {
    const event = { kind, x, y, color, amount, text, weight, angle, enemyKind }
    this.events.push(event)
    return event
  }

  consumeEvents(): WorldEvent[] {
    const result = this.events
    this.events = []
    return result
  }
}
