import { FlightTarget, REWARD_SECONDS, SORTIES, sortieFor } from './flight-events.ts'
import type { Sortie } from './flight-events.ts'
import { CORES, CORE_FROM_BOSS, RECALL_RANGE, RECALL_TIME, FIELD_RADIUS, DILATION_RADIUS, WELL_RADIUS, availableLanes, mirrorPosition } from './flight-core.ts'
import type { CoreKind, Echo } from './flight-core.ts'
import { AirframeBuild, BUILD_GOLD, BUILD_TEAL, ECHO_DELAY, ECHO_PORT, FLIGHT_MODS, GUN_SIDE, LANCE_TIP, RELAY_PORT, SLIP_BANK_TIME, WING_PORT, gunForward } from './airframe.ts'
import { COMBAT_ART_SCALE } from './design-tokens.ts'
import { BossRun, BossFight, CLOSE_DISTANCE, FOCUS_DISTANCE, BOSS_BULLET_HIT_SCALE, BOSS_CELEBRATION_DURATION, BOSS_NAMES, BOSS_WAVE_INTERVAL, BOSS_WARNING_LEAD, LINKS, RUSH_FAULT_AT, RUSH_SECONDS, UPGRADES } from './boss-run.ts'
import type { BossBullet, BossKind, BossPart } from './boss-run.ts'
import { COLORS, ENEMY_ART_COLOR, GEOM_ART, LIGHTNING_ART, MUTATED_ART, REPULSAR_SHIELD_ART, SUPER_EVENT_ART, SUPER_WEAPON_ART, WEAPON_PICKUP_ART, WEAPON_PICKUP_LABELS } from './design-tokens.ts'
import { SpatialIndex } from './spatial-index.ts'
import { sampleDifficulty } from './progression.ts'
import type { Difficulty } from './progression.ts'
import type { BeatState } from './synth.ts'

export type EnemyKind = 'flanker' | 'pouncer' | 'interceptor' | 'wanderer' | 'grunt' | 'weaver' | 'spinner' | 'snake' | 'rocket' | 'repulsar' | 'blackhole' | 'mutator' | 'proton'
export type GameState = 'title' | 'playing' | 'paused' | 'gameover'
export type GameMode = 'expedition'
export const DEFAULT_MODE: GameMode = 'expedition'
export const GAME_MODES: readonly GameMode[] = ['expedition']
export type SuperWeaponKind = 'turret' | 'homing' | 'mines' | 'singularity' | 'drone' | 'overload' | 'shield'
type TemporaryWeaponKind = 'wingman' | 'lightning' | 'homing' | 'split' | 'ricochet' | 'overload'
export type WeaponPickupKind = TemporaryWeaponKind | 'shield'
export const WEAPON_PICKUP_KINDS: readonly WeaponPickupKind[] = ['wingman', 'lightning', 'homing', 'split', 'ricochet', 'overload', 'shield']

export const WEAPON_DURATIONS: Readonly<Record<TemporaryWeaponKind, number>> = {
  wingman: 12,
  lightning: 9.5,
  homing: 10,
  split: 11,
  ricochet: 10.5,
  overload: 9
}

export interface Vector {
  x: number
  y: number
}

export interface Player extends Vector {
  vx: number
  vy: number
  angle: number
  radius: number
  alive: boolean
  invulnerable: number
}

export type ShotKind = 'bullet' | 'missile' | 'overload' | 'cluster' | 'ricochet'

export interface Bullet extends Vector {
  secondary?: boolean
  fork?: boolean
  drone?: boolean
  fragmentsOnImpact?: boolean
  previousX?: number
  previousY?: number
  sweepPending?: boolean
  vx: number
  vy: number
  angle: number
  life: number
  radius: number
  kind: ShotKind | 'shard' | 'aux' | 'pulse' | 'echo'
  source: 'player' | 'ally'
  target: Enemy | null
  damage?: number
  volley?: number
  pierced?: Enemy | BossPart
  pierces?: boolean
  bounces?: number
}

export interface WeaponPickup extends Vector {
  kind: WeaponPickupKind
  vx: number
  vy: number
  radius: number
  age: number
  life: number
  spawnTimer: number
  dead: boolean
}

export interface Wingman extends Vector {
  side: -1 | 1
  angle: number
  fireTimer: number
  life: number
  phase: number
}

export interface LightningArc {
  points: number[]
  branches: number[][]
  primary: boolean
  life: number
  maxLife: number
}

export interface SnakeSegment extends Vector {
  angle: number
}

export interface Enemy extends Vector {
  kind: EnemyKind
  vx: number
  vy: number
  angle: number
  radius: number
  speed: number
  speedScale: number
  health: number
  maxHealth: number
  shieldHits: number
  armored: boolean
  mutated: boolean
  value: number
  hitFlash: number
  age: number
  phase: number
  spawnTimer: number
  spawnGrace: number
  dead: boolean
  mass: number
  awake: boolean
  devoured: number
  segments: SnakeSegment[]
  selfDestruct: number
  dodgeTimer: number
  childScale: number
  splitGeneration: number
  spawnExtension: number
}

interface EnemyCollider extends Vector {
  enemy: Enemy
  radius: number
  segment?: Vector
  head: boolean
}

export interface Supply extends Vector {
  radius: number
  health: number
  maxHealth: number
  effect: SuperWeaponKind
  spawnTimer: number
  age: number
  life: number
  dead: boolean
}

export type DroneRole = 'attack' | 'collector'

export interface Ally extends Vector {
  role: DroneRole
  angle: number
  phase: number
  life: number
  fireTimer: number
  target: Enemy | null
}

// Geometry Wars 3 deployable Auto-Turret: stationary twin-barrel plasma cannon.
export interface Turret extends Vector {
  angle: number
  life: number
  maxLife: number
  fireTimer: number
  target: Enemy | null
  dead: boolean
}

// Geometry Wars 3 Proximity Mine: arms briefly then blasts enemies and chains nearby mines.
export interface Mine extends Vector {
  vx: number
  vy: number
  radius: number
  triggerRadius: number
  blastRadius: number
  armTimer: number
  life: number
  maxLife: number
  phase: number
  chainDelay: number
  dead: boolean
}

// Geometry Wars 3 Friendly Singularity: pulls and crushes enemies for full score + Geoms.
export interface FriendlySingularity extends Vector {
  vx: number
  vy: number
  radius: number
  pullRadius: number
  life: number
  maxLife: number
  devoured: number
  angle: number
  dead: boolean
}

export interface Geom extends Vector {
  vx: number
  vy: number
  life: number
  phase: number
  dead: boolean
}

export type WorldEventKind =
  | 'shoot' | 'hit' | 'pierce' | 'kill' | 'hull_hit' | 'hull_repair' | 'death' | 'wave'
  | 'blackhole' | 'supply' | 'super' | 'eruption' | 'supernova'
  | 'geom' | 'shield' | 'wall' | 'milestone'
  | 'mine' | 'mutate' | 'deflect' | 'singularity'
  | 'pickup' | 'lightning' | 'split' | 'resonance' | 'build_refit' | 'build_shot' | 'build_fault' | 'build_lost' | 'slip_counter'
  | 'flight_target' | 'gate_pass' | 'flight_reward'
  | 'core_trigger' | 'boost' | 'boss_lock' | 'boss_strike'
  | 'boss_part' | 'boss_phase' | 'boss_warning' | 'boss_defeat' | 'boss_firework'

export interface WorldEvent {
  kind: WorldEventKind
  x: number
  y: number
  color: string
  amount: number
  text: string
  weight: number
  angle?: number
  enemyKind?: EnemyKind
  bossKind?: BossKind
  surface?: 'hull' | 'armor' | 'core'
  core?: CoreKind
  shotKind?: ShotKind
  shieldBroken?: boolean
}

export interface ControlState {
  move: Vector
  aim: Vector
  independentAim?: boolean
  engaged: boolean
  start: boolean
  pause: boolean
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

export const MAX_LIVE_ENEMIES = 115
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
const ENEMY_SPAWN_POOL: readonly EnemyKind[] = ['wanderer', 'grunt', 'grunt', 'weaver', 'spinner', 'snake', 'rocket', 'repulsar', 'mutator']
const MISSILE_SPEED = 700
const MISSILE_TURN_RATE = 6.8
export const HOMING_BURST_COUNT = 18
export const SUPPLY_HITS = 4
const SUPPLY_LIFE = 18
export const MAX_SUPPLIES = 1
export const MAX_WEAPON_PICKUPS = 2
const WEAPON_PICKUP_LIFE = 14
const WEAPON_PICKUP_MAGNET_RANGE = 115
const WEAPON_PICKUP_RADIUS = 18
const PICKUP_SHIELD_HITS = 2
const PICKUP_SHIELD_IMPACT_GRACE = 0.65
const DEATH_PAUSE_SECONDS = 1.15
export const REVIVE_GRACE = 3
const HULL_HIT_GRACE = 1.25
const CLUSTER_SHELL_SPEED = 620
const CLUSTER_SHELL_LIFE = 0.44
export const CLUSTER_SHARD_COUNT = 6
const CLUSTER_SHARD_SPEED = 780
const LIGHTNING_RANGE = 560
const LIGHTNING_CHAIN_RANGE = 235
const LIGHTNING_MAX_CHAINS = 3
export const MAX_LIGHTNING_ARCS = 24
const RICOCHET_BOUNCES = 3
const SUPPLY_EFFECTS: readonly SuperWeaponKind[] = ['turret', 'homing', 'mines', 'singularity', 'drone', 'overload', 'shield']
export const SUPPORT_GAP = 20
export const SUPER_DURATIONS: Readonly<Record<SuperWeaponKind, number>> = {
  turret: 10,
  homing: 4.5,
  mines: 12,
  singularity: 5.5,
  drone: 10,
  overload: 6.5,
  shield: 8
}
export const MINE_COUNT = 6
export const MINE_TRIGGER_RADIUS = 68
export const MINE_BLAST_RADIUS = 148
export const SINGULARITY_PULL_RADIUS = 290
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

export const SPAWN_MIN_DISTANCE = 240
export const ONSCREEN_SPAWN_GRACE = 0.95
export const SPAWN_MIN_DISTANCE_ONSCREEN = 340
export const ONSCREEN_SPAWN_MARGIN = 110
const ONSCREEN_SPAWN_ATTEMPTS = 8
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

export function snakeSegmentRadius(segmentCount: number, index: number): number {
  return 7 + (segmentCount - index) * 0.35
}

function segmentCircleEntry(startX: number, startY: number, travelX: number, travelY: number, centerX: number, centerY: number, radius: number): number {
  const offsetX = startX - centerX
  const offsetY = startY - centerY
  const outside = offsetX * offsetX + offsetY * offsetY - radius * radius
  if (outside <= 0) return 0
  const travelSquared = travelX * travelX + travelY * travelY
  if (travelSquared === 0) return Number.POSITIVE_INFINITY
  const projection = offsetX * travelX + offsetY * travelY
  if (projection >= 0) return Number.POSITIVE_INFINITY
  const discriminant = projection * projection - travelSquared * outside
  if (discriminant < 0) return Number.POSITIVE_INFINITY
  const entry = (-projection - Math.sqrt(discriminant)) / travelSquared
  return entry <= 1 ? entry : Number.POSITIVE_INFINITY
}

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

export function length(x: number, y: number): number {
  return Math.sqrt(x * x + y * y)
}

function angleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

export function normalized(x: number, y: number): Vector {
  return normalizeInto(x, y, { x: 0, y: 0 })
}

export function normalizeInto(x: number, y: number, output: Vector): Vector {
  const size = length(x, y)
  output.x = size < 0.0001 ? 0 : x / size
  output.y = size < 0.0001 ? 0 : y / size
  return output
}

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
  elapsed = 0
  score = 0
  highScore = 0
  hull = START_HULL
  maxHull = START_HULL
  repairFragments = 0
  repairDelay = 0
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
  private readonly lightningCandidates: { x: number; y: number; enemy: Enemy | null; part: BossPart | null; boss: BossFight | null }[] = []
  private readonly lightningVisited = new Set<number>()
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
    this.repairDelay = this.repairFragments = this.destructionTimer = 0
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
    this.spawnClock = 0.45
    this.openingTargetPending = true
    this.beatSyncPending = true
    this.spawnSequence = 0
    this.setPieceCursor = 0
    this.supportCooldown = 0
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
    this.hull = this.maxHull
    this.repairDelay = this.repairFragments = this.destructionTimer = 0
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

    const step = Math.min(dt, 0.034)
    if (this.openingTargetPending && !run.cleared && !run.boss && !this.enemies.length) {
      // Put one ordinary, vulnerable target in view for the opening volley.
      const distance = Math.min(this.height * 0.28, 160 * this.unitsPerPixel)
      this.spawnEnemy('grunt', 0, distance, false).spawnTimer = 0
    }
    this.openingTargetPending = false
    this.elapsed += step
    run.refitDelay = Math.max(0, run.refitDelay - step)
    this.repairDelay = this.repairDelay > step + 1e-9 ? this.repairDelay - step : 0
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
    const startX = this.player.x, startY = this.player.y
    const skimBoss = this.build?.frame && this.player.invulnerable === 0 &&
      length(controls.move.x, controls.move.y) > AIM_INPUT_THRESHOLD ? run.boss : null
    this.updatePlayer(step, controls)
    if (this.build?.core && !run.celebrationTimer) this.updateCore(step, this.build)
    if (run.boss && this.player.alive) {
      const boss = run.boss
      const previousPhase = boss.phase
      boss.update(step, this.player, this.width, this.height, run.upgrades.chrono,
        this.build?.guardReady ? this.build.pod : null, !!this.build?.dilation)
      if (boss.phase !== previousPhase && (boss.phase === 'warning' || boss.phase === 'strike')) {
        this.pushEvent(boss.phase === 'warning' ? 'boss_lock' : 'boss_strike', boss.x, boss.y, boss.color, 1, '')
      }
    }
    this.updateSupplies(step)
    this.updateWeaponPickups(step)
    this.updateEnemies(step)
    if (!run.boss && !run.celebrationTimer) {
      this.updateSwarmShots(step, run, startX, startY)
      if (!this.player.alive) return
    }
    this.updateBullets(step)
    this.updateWingmen(step)
    this.updateLightningArcs(step)
    this.updateAllies(step)
    this.updateTurrets(step)
    this.updateMines(step)
    this.updateSingularities(step)
    this.resolveCollisions()

    this.updateExpedition(run, step)
    if (this.state === 'playing' && this.player.alive) {
      if (run.boss) this.repairDelay = 0
      if (this.repairFragments === HULL_REPAIR_COST && !this.repairDelay) this.repairHull()
      this.updateGeoms(step)
    }
    if (skimBoss && run.boss === skimBoss && this.player.alive && this.player.invulnerable === 0) {
      this.trySlipCounter(skimBoss, startX, startY)
    }
    if (this.build && this.canOpenRefit(run)) run.choosing = true
    this.cleanup()
  }

  private trySlipCounter(boss: BossFight, startX: number, startY: number): void {
    const build = this.build!
    if (build.slipCooldown > 0 || build.counter) return
    const p = this.player
    const minLateralSpeed = 55 * this.unitsPerPixel
    const skimMargin = 13 * this.unitsPerPixel
    for (const shot of boss.bullets) {
      if (shot.dead || shot.skimmed || shot.previousX === undefined || shot.previousY === undefined) continue
      const lateral = build.motionX * shot.vy - build.motionY * shot.vx
      const speedSq = shot.vx * shot.vx + shot.vy * shot.vy
      if (speedSq === 0 || lateral * lateral < minLateralSpeed * minLateralSpeed * speedSq) continue

      // Award on the step that passes closest approach, including when both bodies move.
      const fromX = shot.previousX - startX, fromY = shot.previousY - startY
      const dx = (shot.x - p.x) - fromX, dy = (shot.y - p.y) - fromY
      const travelSq = dx * dx + dy * dy
      const approach = -(fromX * dx + fromY * dy)
      if (approach < 0 || approach >= travelSq) continue
      const t = approach / travelSq
      const nearX = fromX + t * dx, nearY = fromY + t * dy
      const distSq = nearX * nearX + nearY * nearY
      const hit = p.radius + shot.radius * BOSS_BULLET_HIT_SCALE
      if (distSq <= hit * hit || distSq > (hit + skimMargin) ** 2) continue

      shot.skimmed = true
      build.counter = true
      build.slipCooldown = build.slipInterval
      if (build.core === 'clock') {
        build.dilation = 2
        this.coreTriggered('clock', p)
      }
      if (build.rechargeOnSlip()) this.pushEvent('shield', p.x, p.y, BUILD_TEAL, 0, '擦弹复盾')
      build.slipBankTime = SLIP_BANK_TIME
      build.slipSide = nearY * Math.cos(p.angle) - nearX * Math.sin(p.angle) >= 0 ? 1 : -1
      this.pushEvent('slip_counter', p.x, p.y, BUILD_TEAL, 1, '')
      return
    }
  }

  private livingEnemyCount(): number {
    let count = 0
    for (const enemy of this.enemies) if (!enemy.dead) count += 1
    return count
  }

  private updateExpedition(run: BossRun, dt: number): void {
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
          this.player.x += dx / dist * pull * dt
          this.player.y += dy / dist * pull * dt
        }
      }
      if (boss.phaseTwoJustTriggered) {
        boss.phaseTwoJustTriggered = false
        const warning = boss.kind === 'fission' ? '母核裂变 · 击破子核' :
          boss.kind === 'swarm' && boss.livingParts ? '蜂群加速 · 击落蜂机' : '核心超载 · 第二阶段'
        this.pushEvent('boss_phase', boss.x, boss.y, COLORS.red, 2, warning, 90)
      }
      if (boss.health <= 0) {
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
      const damage = this.player.invulnerable <= 0 ? boss.hitDamage(this.player, this.player.radius) : 0
      if (damage && this.takeProjectileHit(damage)) boss.bullets.length = 0
      return
    }

    run.waveElapsed += dt
    const previous = run.approach
    run.approach -= dt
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
      this.swarmShots.length = 0
      run.warningTriggered = true
      const name = this.bossName(nextStage.kind)
      this.pushEvent('boss_warning', 0, 88, COLORS.red, run.cleared + 1, `警报 · ${name} 来袭`).bossKind = nextStage.kind
    }
    if (run.approach <= 0 && nextStage) {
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
      if (shot.dead) continue
      let travel = pod && (pod.x - shot.x) ** 2 + (pod.y - shot.y) ** 2 < FIELD_RADIUS ** 2 ? dt * 0.65 : dt
      if (this.build?.dilation && (p.x - shot.x) ** 2 + (p.y - shot.y) ** 2 <= DILATION_RADIUS ** 2) travel *= 0.5
      const dx = shot.vx * travel, dy = shot.vy * travel
      const radius = p.radius + shot.radius * BOSS_BULLET_HIT_SCALE
      if (p.invulnerable <= 0 && segmentCircleEntry(shot.x, shot.y, dx - (p.x - startX), dy - (p.y - startY), startX, startY, radius) <= 1) {
        if (this.takeProjectileHit(1)) {
          this.swarmShots.length = 0
          return
        }
        continue
      }
      shot.x += dx
      shot.y += dy
      shot.life -= dt
      if (shot.life > 0 && Math.abs(shot.x) <= this.width / 2 && Math.abs(shot.y) <= this.height / 2) {
        this.swarmShots[live++] = shot
      }
    }
    this.swarmShots.length = live
    this.swarmClock -= dt
    if (this.swarmClock > 0 || this.difficulty.phase === 'breather' || !p.alive) return
    this.fireSwarmVolley()
  }

  private fireSwarmVolley(): void {
    const p = this.player
    const clock = this.difficultyClock()
    const speed = Math.min(450, 300 + clock)
    // Assault patrols fire a wider fan from the second sector onward.
    const spread = Math.min(2, (clock < 65 ? 0 : clock < 115 ? 1 : 2) + Number(!!this.expedition?.rush))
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
    this.swarmClock = Math.max(1.55, 4.6 - clock * 0.022) * (this.expedition?.rush ? 0.7 : 1)
    const lead = Math.min(0.68, best / speed * 0.75)
    const aim = Math.atan2(p.y + p.vy * lead - source.y, p.x + p.vx * lead - source.x)
    for (let i = -spread; i <= spread; i++) {
      const angle = aim + i * 0.29
      this.swarmShots.push({ x: source.x, y: source.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        radius: 8 * this.unitsPerPixel, angle, life: 2.6, shape: 'orb', color: COLORS.red, dead: false })
    }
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
    const cruiseSpeed = PLAYER_CRUISE_SPEED * (1 + (this.expedition?.upgrades.engine ?? 0) * 0.18) * (this.escapeBoostTimer > 0 ? ESCAPE_BOOST_SPEED_SCALE : 1)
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

    if (firingAngle === null) {
      if (this.build) this.updateAirframe(dt, null)
      this.fireClock = clamp(this.fireClock, 0, 0.04)
      return
    }
    this.fireClock -= dt
    if (this.fireClock <= 1e-9) {
      const remainder = this.fireClock
      this.fire(firingAngle)
      this.fireClock += remainder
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
    const visited = new Set([struck])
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
        second = build.secondPod ?? undefined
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
        for (const shot of this.incomingShots) {
          if ((shot.x - target.x) ** 2 + (shot.y - target.y) ** 2 <= WELL_RADIUS ** 2) shot.dead = true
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
    const rapidScale = this.expedition ? 1 + 0.2 * this.expedition.upgrades.rapid : 1

    if (weapon === 'lightning') {
      this.fireLightning(angle)
      this.fireClock = 0.115 / rapidScale
      return
    }

    if (weapon === 'split') {
      const spread = tier >= 3 ? [-0.14, 0, 0.14] : [-0.075, 0.075]
      for (const offset of spread) {
        if (this.bullets.length >= MAX_BULLETS) break
        const shotAngle = angle + offset
        const dx = Math.cos(shotAngle)
        const dy = Math.sin(shotAngle)
        this.bullets.push({
          x: this.player.x + dx * 18 * this.unitsPerPixel,
          y: this.player.y + dy * 18 * this.unitsPerPixel,
          vx: dx * CLUSTER_SHELL_SPEED,
          vy: dy * CLUSTER_SHELL_SPEED,
          angle: shotAngle,
          life: CLUSTER_SHELL_LIFE,
          radius: 5.8 * this.unitsPerPixel,
          volley: this.volley,
          kind: 'cluster',
          source: 'player',
          target: null
        })
      }
      this.fireClock = 0.155 / rapidScale
      this.emitShot(angle, tier, 'cluster')
      return
    }

    if (weapon === 'ricochet') {
      const patterns = WEAPON_PATTERNS[Math.min(tier, 3) - 1]
      const speed = 940 + tier * 20
      for (const offset of patterns) {
        if (this.bullets.length >= MAX_BULLETS) break
        const shotAngle = angle + offset * 1.25
        const dx = Math.cos(shotAngle)
        const dy = Math.sin(shotAngle)
        this.bullets.push({
          x: this.player.x + dx * 18 * this.unitsPerPixel,
          y: this.player.y + dy * 18 * this.unitsPerPixel,
          vx: dx * speed,
          vy: dy * speed,
          angle: shotAngle,
          life: 1.85,
          radius: 4.1 * this.unitsPerPixel,
          volley: this.volley,
          kind: 'ricochet',
          source: 'player',
          target: null,
          bounces: RICOCHET_BOUNCES
        })
      }
      this.fireClock = 0.088 / rapidScale
      this.emitShot(angle, tier, 'ricochet')
      return
    }

    const overload = this.overloadTimer > 0 || weapon === 'overload'
    const missile = this.missileTimer > 0 || weapon === 'homing'
    const patterns = overload ? OVERLOAD_PATTERN : missile ? WEAPON_PATTERNS[Math.min(tier, 3) - 1] : WEAPON_PATTERNS[tier - 1]
    const mods = this.expedition?.upgrades
    const rebound = this.flightReward === 'charge' || (mods?.rebound && this.volley % 2 === 0)
    const shotKind = missile ? 'missile' : overload ? 'overload' : rebound ? 'ricochet' : 'bullet'
    const missileTarget = missile ? this.nearestEnemy(this.player) : null
    const overclock = 1 + (this.expedition?.upgrades.overclock ?? 0) * 0.2
    const bulletSpeed = missile ? MISSILE_SPEED : (860 + tier * 24) * overclock
    // Even-sized spreads otherwise straddle a thin segment at medium range.
    const lanes = this.build ? availableLanes(this.bullets.length, patterns.length, MAX_BULLETS) : patterns.length
    for (let i = 0; i < lanes; i++) {
      if (this.bullets.length >= MAX_BULLETS) break
      const center = i === Math.floor(lanes / 2)
      const offset = lanes === 1 ? 0 : patterns[Math.round(i * (patterns.length - 1) / (lanes - 1))]
      const shotAngle = angle + (this.aimedSegment && center ? 0 : offset)
      const dx = Math.cos(shotAngle)
      const dy = Math.sin(shotAngle)
      this.bullets.push({
        x: this.player.x + dx * 18 * this.unitsPerPixel,
        y: this.player.y + dy * 18 * this.unitsPerPixel,
        vx: dx * bulletSpeed,
        vy: dy * bulletSpeed,
        angle: shotAngle,
        life: missile ? 2.2 : 1.15,
        radius: (missile ? 4.4 : tier >= 4 ? 4 : 3.2) * this.unitsPerPixel,
        kind: shotKind,
        source: 'player',
        volley: this.volley,
        bounces: shotKind === 'ricochet' ? 1 : undefined,
        fragmentsOnImpact: !!mods?.cascade && this.volley % 5 === 0 && center,
        damage: lanes < patterns.length ? patterns.length / lanes : undefined,
        pierces: this.flightReward === 'comet' || (!!mods?.drill && this.volley % 3 === 0),
        target: missileTarget
      })
    }
    if (this.build?.core === 'mirror' && this.aimTarget && !this.expedition?.celebrationTimer && ++this.build.mirrorVolleys % 3 === 0) {
      const image = mirrorPosition(this.player, this.width, this.height)
      const heading = Math.atan2(this.aimTarget.y - image.y, this.aimTarget.x - image.x)
      this.coreSpread(image, heading, patterns.length, 0.085, 0.55, 'mirror')
    }
    this.fireClock = (overload ? 0.044 : missile ? 0.095 : STANDARD_INTERVAL[tier - 1]) / rapidScale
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
    const pushCandidate = (x: number, y: number, enemy: Enemy | null, part: BossPart | null, boss: BossFight | null): void => {
      let slot = candidates[candidateCount]
      if (!slot) {
        slot = { x, y, enemy, part, boss }
        candidates.push(slot)
      } else {
        slot.x = x
        slot.y = y
        slot.enemy = enemy
        slot.part = part
        slot.boss = boss
      }
      candidateCount += 1
    }

    this.prepareEnemyIndex()
    for (const enemy of this.activeEnemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      pushCandidate(enemy.x, enemy.y, enemy, null, null)
    }
    const boss = this.expedition?.boss ?? null
    if (boss && boss.health > 0 && boss.phase !== 'arrival') {
      for (const part of boss.parts) {
        if (!part.dead) pushCandidate(part.x, part.y, null, part, null)
      }
      pushCandidate(boss.x, boss.y, null, null, boss)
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
        if (c.enemy?.dead || c.part?.dead || (c.boss && c.boss.health <= 0)) continue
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
    }
  }

  private detonateClusterBullet(bullet: Bullet): void {
    const baseAngle = bullet.angle + Math.PI / CLUSTER_SHARD_COUNT
    const lanes = this.build ? availableLanes(this.bullets.length, CLUSTER_SHARD_COUNT, MAX_BULLETS) : CLUSTER_SHARD_COUNT
    for (let i = 0; i < lanes; i += 1) {
      if (this.bullets.length >= MAX_BULLETS) break
      const shardAngle = baseAngle + i * Math.PI * 2 / lanes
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
        damage: lanes < CLUSTER_SHARD_COUNT ? (this.expedition?.boss ? 0.72 : 1) * CLUSTER_SHARD_COUNT / lanes : undefined,
        source: 'player',
        target: null
      })
    }
    this.pushEvent('split', bullet.x, bullet.y, WEAPON_PICKUP_ART.split, CLUSTER_SHARD_COUNT, '', 18, bullet.angle)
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
    const halfW = this.width * 0.5 - 8
    const halfH = this.height * 0.5 - 8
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
        if (homingPoint) {
          const desiredAngle = Math.atan2(homingPoint.y - bullet.y, homingPoint.x - bullet.x)
          bullet.angle += angleDelta(bullet.angle, desiredAngle) * -Math.expm1(-MISSILE_TURN_RATE * dt)
          bullet.vx = Math.cos(bullet.angle) * MISSILE_SPEED
          bullet.vy = Math.sin(bullet.angle) * MISSILE_SPEED
        }
      }
      for (const enemy of this.activeRepulsars) {
        if (!enemy.shieldHits) continue
        const dx = bullet.x - enemy.x
        const dy = bullet.y - enemy.y
        const distance = Math.max(1, length(dx, dy))
        if (distance < 115 * this.unitsPerPixel) {
          const frontDot = (dx * Math.cos(enemy.angle) + dy * Math.sin(enemy.angle)) / distance
          if (frontDot > REPULSAR_SHIELD_DOT) {
            const force = (115 * this.unitsPerPixel - distance) * 11.5
            bullet.vx += dx / distance * force * dt
            bullet.vy += dy / distance * force * dt
          }
        }
      }
      const xExitTime = bullet.vx === 0 ? Number.POSITIVE_INFINITY : (Math.sign(bullet.vx) * halfW - bullet.x) / bullet.vx
      const yExitTime = bullet.vy === 0 ? Number.POSITIVE_INFINITY : (Math.sign(bullet.vy) * halfH - bullet.y) / bullet.vy
      const travelTime = Math.max(0, Math.min(dt, bullet.life, xExitTime, yExitTime))
      bullet.x += bullet.vx * travelTime
      bullet.y += bullet.vy * travelTime
      bullet.angle = Math.atan2(bullet.vy, bullet.vx)
      bullet.life -= dt

      const hitX = Math.abs(bullet.x) >= halfW - 0.5
      const hitY = Math.abs(bullet.y) >= halfH - 0.5
      const hitWall = hitX || hitY || travelTime < Math.min(dt, bullet.life + dt)
      if (hitWall && bullet.kind === 'ricochet' && (bullet.bounces ?? 0) > 0 && bullet.life > 0) {
        bullet.bounces = (bullet.bounces ?? 1) - 1
        if (hitX) {
          bullet.x = clamp(bullet.x, -halfW + 1, halfW - 1)
          bullet.vx = -bullet.vx * 1.06
        }
        if (hitY) {
          bullet.y = clamp(bullet.y, -halfH + 1, halfH - 1)
          bullet.vy = -bullet.vy * 1.06
        }
        bullet.angle = Math.atan2(bullet.vy, bullet.vx)
        const normalAngle = hitX ? (bullet.x > 0 ? Math.PI : 0) : (bullet.y > 0 ? -Math.PI * 0.5 : Math.PI * 0.5)
        this.pushEvent('wall', clamp(bullet.x, -halfW, halfW), clamp(bullet.y, -halfH, halfH), WEAPON_PICKUP_ART.ricochet, 1, '', 8, normalAngle)
        continue
      }

      if (bullet.kind === 'cluster' && (bullet.life <= 0 || hitWall)) {
        bullet.x = clamp(bullet.x, -halfW, halfW)
        bullet.y = clamp(bullet.y, -halfH, halfH)
        bullet.life = 0
        this.detonateClusterBullet(bullet)
        continue
      }

      if (hitWall || Math.abs(bullet.x) > this.width * 0.56 || Math.abs(bullet.y) > this.height * 0.6) {
        if (hitWall && this.wallEventCooldown <= 0 && (Math.abs(bullet.x) >= halfW - 1 || Math.abs(bullet.y) >= halfH - 1)) {
          this.wallEventCooldown = 0.032
          const normalAngle = Math.abs(bullet.x) >= halfW - 1 ? (bullet.x > 0 ? Math.PI : 0) : (bullet.y > 0 ? -Math.PI * 0.5 : Math.PI * 0.5)
          const wallColor = bullet.kind === 'overload' ? COLORS.cyan : bullet.kind === 'ricochet' ? WEAPON_PICKUP_ART.ricochet : COLORS.yellow
          this.pushEvent('wall', clamp(bullet.x, -halfW, halfW), clamp(bullet.y, -halfH, halfH), wallColor, 1, '', 5, normalAngle)
        }
        bullet.life = 0
      }
    }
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
      const target = this.findHomingPoint(this.player)
      const enemyTarget = this.nearestEnemy(this.player)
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
          target: enemyTarget ?? (target && 'kind' in target ? (target as Enemy) : null)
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
    const rapidScale = this.expedition ? 1 + 0.2 * this.expedition.upgrades.rapid : 1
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
        this.spawnAllyBullet(wing.x, wing.y, wing.angle, 0)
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

  private applyBossPartHit(boss: BossFight, part: BossPart, damage: number, hitX: number, hitY: number, angle: number): void {
    const result = boss.damagePart(part, damage)
    this.pushEvent('hit', hitX, hitY, COLORS.gold, 1, '', 0, angle).surface = 'armor'
    if (result.destroyed) {
      const stage = this.expedition?.cleared ?? 0
      const reward = (stage + 1) * 1500 * this.multiplier
      this.addScore(reward)
      this.spawnGeoms(part.x, part.y, 5)
      this.pushEvent('boss_part', part.x, part.y, boss.color, reward, `击破部件 +${reward}`, 64)
      if (result.armorBreak) {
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

  private addEnemyCollider(enemy: Enemy, point: Vector, radius: number, head: boolean): void {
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
    this.activeColliders.push(collider)
    this.maximumColliderRadius = Math.max(this.maximumColliderRadius, radius)
  }

  updateEnemies(dt: number): void {
    this.enemyIndexDirty = true
    sampleDifficulty(this.difficultyClock(), this.difficulty)
    const player = this.player
    const halfW = this.width * 0.5 - 16
    const halfH = this.height * 0.5 - 16
    for (const enemy of this.enemies) {
      if (enemy.dead) continue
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
    for (const bullet of this.bullets) {
      if (bullet.life <= 0 || bullet.source !== 'player') continue
      const dx = enemy.x - bullet.x
      const dy = enemy.y - bullet.y
      const distance = Math.max(1, length(dx, dy))
      if (distance > WEAVER_DODGE_RANGE) continue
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
    for (const bullet of this.bullets) {
      if (bullet.life <= 0) continue
      const dx = enemy.x - bullet.x
      const dy = enemy.y - bullet.y
      const distance = Math.max(8, length(dx, dy))
      if (distance < 270 && enemy.awake) {
        const force = enemy.mass * 54000 / (distance * distance)
        bullet.vx += dx / distance * force * dt
        bullet.vy += dy / distance * force * dt
      }
      if (distance < enemy.radius * 0.72) {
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
    for (const other of this.enemies) {
      if (other === enemy || other.dead || other.spawnTimer > 0 || other.kind === 'blackhole') continue
      const dx = enemy.x - other.x
      const dy = enemy.y - other.y
      const distance = Math.max(12, length(dx, dy))
      if (distance >= 320) continue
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
    this.pushEvent('eruption', x, y, COLORS.orange, 2, '引力爆发！')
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
    let living = 0
    let deadSlot = -1
    let oldest: Supply | null = null
    for (let index = 0; index < this.supplies.length; index += 1) {
      const supply = this.supplies[index]
      if (supply.dead) {
        if (deadSlot < 0) deadSlot = index
        continue
      }
      living += 1
      if (!oldest || supply.age > oldest.age) oldest = supply
    }
    if (living >= MAX_SUPPLIES && oldest) return oldest
    const spawnX = x ?? (this.random() - 0.5) * Math.max(120, this.width - 136)
    const spawnY = y ?? (this.random() - 0.5) * Math.max(220, this.height - 210)
    const selectedEffect = effect ?? this.pickSuperWeapon()
    const supply: Supply = {
      x: spawnX,
      y: spawnY,
      radius: 22 * this.unitsPerPixel,
      health: SUPPLY_HITS,
      maxHealth: SUPPLY_HITS,
      effect: selectedEffect,
      spawnTimer: 0.6,
      age: 0,
      life: SUPPLY_LIFE,
      dead: false
    }
    if (deadSlot >= 0) this.supplies[deadSlot] = supply
    else this.supplies.push(supply)
    this.pushEvent('supply', supply.x, supply.y, SUPER_EVENT_ART[selectedEffect], supply.maxHealth, '超级补给接近')
    return supply
  }

  private pickSuperWeapon(): SuperWeaponKind {
    if (this.supplyBag.length === 0) {
      this.supplyBag.push(...SUPPLY_EFFECTS)
      for (let index = this.supplyBag.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(this.random() * (index + 1))
        const effect = this.supplyBag[index]
        this.supplyBag[index] = this.supplyBag[swap]
        this.supplyBag[swap] = effect
      }
    }
    const last = this.supplyBag.length - 1
    if (this.supplyBag[last] === this.lastSupplyEffect) {
      const other = this.supplyBag.findIndex(effect => effect !== this.lastSupplyEffect)
      if (other >= 0) [this.supplyBag[last], this.supplyBag[other]] = [this.supplyBag[other], this.supplyBag[last]]
    }
    if (this.supplyBag.length === 3 && this.supplyBag[0] === this.supplyBag[1]) {
      [this.supplyBag[1], this.supplyBag[2]] = [this.supplyBag[2], this.supplyBag[1]]
    }
    const effect = this.supplyBag.pop() as SuperWeaponKind
    this.lastSupplyEffect = effect
    return effect
  }

  updateSupplies(dt: number): void {
    const player = this.player
    for (const supply of this.supplies) {
      if (supply.dead) continue
      supply.age += dt
      supply.spawnTimer = Math.max(0, supply.spawnTimer - dt)
      supply.life -= dt
      if (supply.life <= 0) {
        supply.dead = true
        this.supportCooldown = Math.max(this.supportCooldown, SUPPORT_GAP)
        continue
      }
      // Dual activation: either fly over the Prism Core OR shoot it 4 times!
      if (supply.spawnTimer <= 0 && player.alive) {
        const dx = player.x - supply.x
        const dy = player.y - supply.y
        const touchRadius = player.radius + supply.radius * 0.95
        if (dx * dx + dy * dy <= touchRadius * touchRadius) {
          this.collectSupply(supply)
        }
      }
    }
  }

  collectSupply(supply: Supply): void {
    if (supply.dead) return
    supply.dead = true
    this.activateSuperWeapon(supply.effect)
  }

  activateSuperWeapon(effect: SuperWeaponKind): boolean {
    if (!this.player.alive || this.supportCooldown > 0 || this.superTimer > 0) return false
    this.endSuperWeapon()
    this.activeSuper = effect
    this.superTimer = SUPER_DURATIONS[effect]
    this.supportCooldown = this.superTimer + SUPPORT_GAP
    for (const supply of this.supplies) supply.dead = true

    if (effect === 'turret') {
      this.turrets.push({
        x: this.player.x,
        y: this.player.y,
        angle: this.player.angle,
        life: SUPER_DURATIONS.turret,
        maxLife: SUPER_DURATIONS.turret,
        fireTimer: 0.08,
        target: null,
        dead: false
      })
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.turret, 1, '自动炮塔 · 10 秒')
      return true
    }

    if (effect === 'homing') {
      this.missileTimer = SUPER_DURATIONS.homing
      // Instant synchronized 360-degree Homing Swarm burst!
      const replaced = Math.max(0, HOMING_BURST_COUNT - Math.max(0, MAX_BULLETS - this.bullets.length))
      const firstReplacement = this.bullets.length - replaced
      const candidates = this.enemies.filter((e) => !e.dead && e.spawnTimer <= 0)
      for (let i = 0; i < HOMING_BURST_COUNT; i += 1) {
        const angle = i * Math.PI * 2 / HOMING_BURST_COUNT
        const dx = Math.cos(angle)
        const dy = Math.sin(angle)
        const target = candidates.length > 0 ? candidates[i % candidates.length] : null
        const shot: Bullet = {
          x: this.player.x + dx * 18 * this.unitsPerPixel,
          y: this.player.y + dy * 18 * this.unitsPerPixel,
          vx: dx * MISSILE_SPEED,
          vy: dy * MISSILE_SPEED,
          angle,
          life: 2.5,
          radius: 4.5 * this.unitsPerPixel,
          kind: 'missile',
          source: 'player',
          target
        }
        if (i < replaced) this.bullets[firstReplacement + i] = shot
        else this.bullets.push(shot)
      }
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.homing, 1, '追踪弹群')
      return true
    }

    if (effect === 'mines') {
      for (let i = 0; i < MINE_COUNT; i += 1) {
        const angle = i * Math.PI * 2 / MINE_COUNT + this.player.angle
        this.mines.push({
          x: this.player.x + Math.cos(angle) * 26 * this.unitsPerPixel,
          y: this.player.y + Math.sin(angle) * 26 * this.unitsPerPixel,
          vx: Math.cos(angle) * 180,
          vy: Math.sin(angle) * 180,
          radius: 12 * this.unitsPerPixel,
          triggerRadius: MINE_TRIGGER_RADIUS * this.unitsPerPixel,
          blastRadius: MINE_BLAST_RADIUS * this.unitsPerPixel,
          armTimer: 0.28,
          life: SUPER_DURATIONS.mines,
          maxLife: SUPER_DURATIONS.mines,
          phase: i * 1.1,
          chainDelay: 0,
          dead: false
        })
      }
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.mines, 1, '感应地雷')
      return true
    }

    if (effect === 'singularity') {
      const dirX = Math.cos(this.player.angle)
      const dirY = Math.sin(this.player.angle)
      this.singularities.push({
        x: clamp(this.player.x + dirX * 42 * this.unitsPerPixel, -this.width * 0.42, this.width * 0.42),
        y: clamp(this.player.y + dirY * 42 * this.unitsPerPixel, -this.height * 0.42, this.height * 0.42),
        vx: dirX * 260,
        vy: dirY * 260,
        radius: 24 * this.unitsPerPixel,
        pullRadius: SINGULARITY_PULL_RADIUS * this.unitsPerPixel,
        life: SUPER_DURATIONS.singularity,
        maxLife: SUPER_DURATIONS.singularity,
        devoured: 0,
        angle: 0,
        dead: false
      })
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.singularity, 1, '奇点部署')
      return true
    }

    if (effect === 'drone') {
      this.spawnDrones()
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.drone, 1, '双无人机支援')
      return true
    }

    if (effect === 'overload') {
      this.overloadTimer = SUPER_DURATIONS.overload
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.overload, 1, '武器超载')
      return true
    }

    // Energy Shield
    this.shieldCharges = 1
    this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.shield, 1, '电弧护盾 · 8 秒')
    return true
  }

  private endSuperWeapon(): void {
    this.activeSuper = null
    this.superTimer = 0
    this.missileTimer = this.overloadTimer = this.shieldCharges = 0
    this.allies.length = 0
    this.turrets.length = 0
    this.mines.length = 0
    this.singularities.length = 0
  }

  private spawnDrones(): void {
    this.allies.length = 0
    const roles: readonly DroneRole[] = ['attack', 'collector']
    for (let index = 0; index < roles.length; index += 1) {
      const phase = index * Math.PI
      this.allies.push({
        role: roles[index],
        x: this.player.x + Math.cos(phase) * 44 * this.unitsPerPixel,
        y: this.player.y + Math.sin(phase) * 44 * this.unitsPerPixel,
        angle: this.player.angle,
        phase,
        life: SUPER_DURATIONS.drone,
        fireTimer: 0.08,
        target: null
      })
    }
  }

  updateAllies(dt: number): void {
    const halfW = this.width * 0.5 - 20
    const halfH = this.height * 0.5 - 20
    for (let index = 0; index < this.allies.length; index += 1) {
      const ally = this.allies[index]
      ally.life -= dt
      if (ally.life <= 0) continue

      if (ally.role === 'collector') {
        // GW3 Collector Drone: autonomously zips across the arena to vacuum up Geoms!
        let nearestGeom: Geom | null = null
        let bestDistSq = Number.POSITIVE_INFINITY
        for (const geom of this.geoms) {
          if (geom.dead) continue
          const dx = geom.x - ally.x
          const dy = geom.y - ally.y
          const dSq = dx * dx + dy * dy
          if (dSq < bestDistSq) {
            bestDistSq = dSq
            nearestGeom = geom
          }
        }
        if (nearestGeom) {
          const dx = nearestGeom.x - ally.x
          const dy = nearestGeom.y - ally.y
          const dist = Math.max(1, length(dx, dy))
          const stepDist = Math.min(dist, 560 * dt)
          ally.x = clamp(ally.x + dx / dist * stepDist, -halfW, halfW)
          ally.y = clamp(ally.y + dy / dist * stepDist, -halfH, halfH)
          ally.angle = Math.atan2(dy, dx)
        } else {
          ally.phase += dt * 2.2
          const orbit = 52 * this.unitsPerPixel
          const tx = this.player.x + Math.cos(ally.phase) * orbit
          const ty = this.player.y + Math.sin(ally.phase) * orbit
          const follow = clamp(dt * 8, 0, 1)
          ally.x += (tx - ally.x) * follow
          ally.y += (ty - ally.y) * follow
          ally.angle = ally.phase + Math.PI * 0.5
        }
        // Vacuum all Geoms near Collector Drone!
        const vacuumSq = (32 * this.unitsPerPixel) ** 2
        for (const geom of this.geoms) {
          if (geom.dead) continue
          const dx = geom.x - ally.x
          const dy = geom.y - ally.y
          if (dx * dx + dy * dy <= vacuumSq) this.collectGeom(geom, ally.x, ally.y)
        }
        continue
      }

      // GW3 Attack Drone: tight combat escort firing rapid plasma streams.
      ally.phase += dt * 2.4
      const orbit = 42 * this.unitsPerPixel
      const targetX = this.player.x + Math.cos(ally.phase) * orbit
      const targetY = this.player.y + Math.sin(ally.phase) * orbit
      const follow = clamp(dt * 9, 0, 1)
      ally.x += (targetX - ally.x) * follow
      ally.y += (targetY - ally.y) * follow
      ally.fireTimer -= dt
      if (this.expedition?.boss) ally.target = null
      else if (!ally.target || ally.target.dead || ally.target.spawnTimer > 0) ally.target = this.nearestEnemy(ally)
      const target = ally.target ?? this.findBossTargetPoint(ally)
      ally.angle = target ? Math.atan2(target.y - ally.y, target.x - ally.x) : this.player.angle
      if (target && ally.fireTimer <= 0) {
        this.spawnAllyBullet(ally.x, ally.y, ally.angle, 0)
        ally.fireTimer = 0.16
      }
    }
  }

  private spawnAllyBullet(x: number, y: number, angle: number, lateralOffset: number): void {
    if (this.bullets.length >= MAX_BULLETS) return
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const sx = -dy * lateralOffset
    const sy = dx * lateralOffset
    this.bullets.push({
      x: x + dx * 14 * this.unitsPerPixel + sx,
      y: y + dy * 14 * this.unitsPerPixel + sy,
      vx: dx * 920,
      vy: dy * 920,
      angle,
      life: 1.25,
      radius: 3.1 * this.unitsPerPixel,
      kind: 'bullet',
      source: 'ally',
      target: null
    })
  }

  updateTurrets(dt: number): void {
    for (const turret of this.turrets) {
      if (turret.dead) continue
      turret.life -= dt
      if (turret.life <= 0) {
        turret.dead = true
        continue
      }
      if (!turret.target || turret.target.dead || turret.target.spawnTimer > 0) turret.target = this.nearestEnemy(turret)
      if (turret.target) {
        const desired = Math.atan2(turret.target.y - turret.y, turret.target.x - turret.x)
        turret.angle += angleDelta(turret.angle, desired) * -Math.expm1(-dt * 16)
        turret.fireTimer -= dt
        if (turret.fireTimer <= 0) {
          const offset = 5.5 * this.unitsPerPixel
          this.spawnAllyBullet(turret.x, turret.y, turret.angle, offset)
          this.spawnAllyBullet(turret.x, turret.y, turret.angle, -offset)
          turret.fireTimer = 0.115
        }
      } else {
        turret.angle += dt * 1.4
      }
    }
  }

  updateMines(dt: number): void {
    const halfW = this.width * 0.5 - 26
    const halfH = this.height * 0.5 - 26
    for (const mine of this.mines) {
      if (mine.dead) continue
      mine.phase += dt * 6
      mine.life -= dt
      if (mine.life <= 0) {
        this.detonateMine(mine)
        continue
      }
      const drag = Math.exp(-5.5 * dt)
      mine.vx *= drag
      mine.vy *= drag
      mine.x = clamp(mine.x + mine.vx * dt, -halfW, halfW)
      mine.y = clamp(mine.y + mine.vy * dt, -halfH, halfH)
      if (mine.chainDelay > 0) {
        mine.chainDelay -= dt
        if (mine.chainDelay <= 0) this.detonateMine(mine)
        continue
      }
      if (mine.armTimer > 0) {
        mine.armTimer = Math.max(0, mine.armTimer - dt)
        continue
      }
      const triggerSq = mine.triggerRadius * mine.triggerRadius
      for (const enemy of this.enemies) {
        if (enemy.dead || enemy.spawnTimer > 0) continue
        const dx = enemy.x - mine.x
        const dy = enemy.y - mine.y
        if (dx * dx + dy * dy <= triggerSq) {
          this.detonateMine(mine)
          break
        }
      }
    }
  }

  private detonateMine(mine: Mine): void {
    if (mine.dead) return
    mine.dead = true
    const blastSq = mine.blastRadius * mine.blastRadius
    let killed = 0
    for (const enemy of this.enemies) {
      if (enemy.dead) continue
      const dx = enemy.x - mine.x
      const dy = enemy.y - mine.y
      if (dx * dx + dy * dy <= blastSq) {
        const wasBlackhole = enemy.kind === 'blackhole'
        this.killEnemy(enemy, true, true, false)
        if (wasBlackhole) this.triggerBlackholeSupernova(enemy)
        killed += 1
      }
    }
    const chainSq = (mine.blastRadius * 1.15) ** 2
    for (const other of this.mines) {
      if (other.dead || other.chainDelay > 0) continue
      const dx = other.x - mine.x
      const dy = other.y - mine.y
      if (dx * dx + dy * dy <= chainSq) other.chainDelay = 0.08
    }
    this.pushEvent('mine', mine.x, mine.y, SUPER_EVENT_ART.mines, killed, killed >= 4 ? `地雷 ×${killed}！` : '', Math.min(120, 56 + killed * 6))
  }

  updateSingularities(dt: number): void {
    const halfW = this.width * 0.5 - 36
    const halfH = this.height * 0.5 - 36
    for (const hole of this.singularities) {
      if (hole.dead) continue
      hole.angle += dt * 4.2
      const drag = Math.exp(-3.4 * dt)
      hole.vx *= drag
      hole.vy *= drag
      hole.x = clamp(hole.x + hole.vx * dt, -halfW, halfW)
      hole.y = clamp(hole.y + hole.vy * dt, -halfH, halfH)
      hole.life -= dt
      const pullRange = hole.pullRadius
      const crushRadius = hole.radius * 1.15
      for (const enemy of this.enemies) {
        if (enemy.dead || enemy.spawnTimer > 0) continue
        const dx = hole.x - enemy.x
        const dy = hole.y - enemy.y
        const dist = Math.max(10, length(dx, dy))
        if (dist > pullRange) continue
        const force = 42000 / (dist + 22)
        enemy.vx += dx / dist * force * dt
        enemy.vy += dy / dist * force * dt
        if (dist <= crushRadius + enemy.radius * 0.5) {
          this.killEnemy(enemy, true, true, false)
          hole.devoured += 1
          hole.radius = Math.min(44 * this.unitsPerPixel, hole.radius + 0.85 * this.unitsPerPixel)
        }
      }
      if (hole.life <= 0) {
        hole.dead = true
        const collapseRadiusSq = (165 * this.unitsPerPixel) ** 2
        for (const enemy of this.enemies) {
          if (enemy.dead) continue
          const dx = enemy.x - hole.x
          const dy = enemy.y - hole.y
          if (dx * dx + dy * dy <= collapseRadiusSq) this.killEnemy(enemy, true, true, false)
        }
        this.pushEvent('singularity', hole.x, hole.y, SUPER_EVENT_ART.singularity, hole.devoured, hole.devoured >= 5 ? `奇点 ×${hole.devoured}！` : '', 110)
      }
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
    const halfW = this.width * 0.5 - 16
    const halfH = this.height * 0.5 - 16
    for (const geom of this.geoms) {
      if (geom.dead) continue
      geom.life -= dt
      if (geom.life <= 0) {
        geom.dead = true
        continue
      }
      geom.phase += dt * 7.5
      const dx = player.x - geom.x
      const dy = player.y - geom.y
      const distance = Math.max(1, length(dx, dy))
      if (player.alive && distance < magnetRange) {
        const pull = GEOM_MAGNET_PULL * (1.45 - distance / magnetRange)
        geom.vx += dx / distance * pull * dt
        geom.vy += dy / distance * pull * dt
      }
      geom.vx *= drag
      geom.vy *= drag
      geom.x = clamp(geom.x + geom.vx * dt, -halfW, halfW)
      geom.y = clamp(geom.y + geom.vy * dt, -halfH, halfH)
      if (player.alive && distance < GEOM_COLLECT_RADIUS * this.unitsPerPixel + player.radius * 0.5) {
        this.collectGeom(geom, player.x, player.y)
      }
    }
  }

  private repairHull(): void {
    this.repairFragments = 0
    this.hull++
    this.pushEvent('hull_repair', this.player.x, this.player.y, COLORS.green, 1, '')
  }

  private collectGeom(geom: Geom, collectorX: number, collectorY: number): void {
    if (geom.dead || !this.player.alive) return
    geom.dead = true
    const fault = this.build?.fault
    if (fault && this.build?.collectRepairFragment()) {
      this.pushEvent('shield', this.player.x, this.player.y, BUILD_TEAL, 0, fault.name + '已修复')
    }
    const repairing = this.hullDamaged
    if (repairing) {
      if (this.repairFragments < HULL_REPAIR_COST) this.repairFragments++
      if (this.repairFragments === HULL_REPAIR_COST && !this.repairDelay) this.repairHull()
    } else if (this.build && !fault) {
      this.build.collectSalvage()
      if (!this.expedition?.celebrationTimer) {
        if (this.build.collectCrystal()) this.armorRestored()
        if (this.build.collectGuardCrystal()) this.pushEvent('shield', collectorX, collectorY, BUILD_TEAL, 0, '护盾就绪')
      }
    }
    this.geomTotal += 1
    this.geomStreak += 1
    this.geomStreakTimer = 1.15
    const prevMultiplier = this.multiplier
    const early = Math.min(this.geomTotal, EARLY_MULTIPLIER - 1)
    this.multiplier = Math.min(MAX_MULTIPLIER, 1 + early + Math.floor((this.geomTotal - early) / GEOMS_PER_MULTIPLIER))
    const color = repairing || fault ? COLORS.green : this.hasRefitAhead ? BUILD_GOLD : GEOM_ART.core
    this.pushEvent('geom', geom.x, geom.y, color, this.geomStreak, '')
    while (this.nextMilestoneIndex < MULTIPLIER_MILESTONES.length && this.multiplier >= MULTIPLIER_MILESTONES[this.nextMilestoneIndex]) {
      const milestone = MULTIPLIER_MILESTONES[this.nextMilestoneIndex]
      this.nextMilestoneIndex += 1
      if (milestone > prevMultiplier) {
        this.pushEvent('milestone', collectorX, collectorY + 24, COLORS.hud, milestone, `倍率 ×${milestone}！`)
      }
    }
  }

  resolveCollisions(): void {
    this.prepareEnemyIndex()
    const bulletCount = this.bullets.length
    for (let index = 0; index < bulletCount; index += 1) {
      const bullet = this.bullets[index]
      if (bullet.life <= 0 && !bullet.sweepPending) continue
      const startX = bullet.previousX ?? bullet.x
      const startY = bullet.previousY ?? bullet.y
      const travelX = bullet.x - startX
      const travelY = bullet.y - startY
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
        const entry = segmentCircleEntry(startX, startY, travelX, travelY, collider.x, collider.y, hitRadius)
        if (entry >= firstEntry) continue
        firstEntry = entry
        hitCollider = collider
        hitSupply = null
      }
      const boss = this.expedition?.boss
      if (boss && boss.health > 0 && boss.phase !== 'arrival') {
        for (const part of boss.parts) {
          if (part.dead || part === bullet.pierced) continue
          const entry = segmentCircleEntry(startX, startY, travelX, travelY, part.x, part.y, part.radius + bullet.radius)
          if (entry >= firstEntry) continue
          firstEntry = entry
          hitBossPart = part
          hitBossCore = false
          hitCollider = null
          hitSupply = null
        }
        const coreEntry = segmentCircleEntry(startX, startY, travelX, travelY, boss.x, boss.y, boss.radius + bullet.radius)
        if (coreEntry < firstEntry && !(bullet.pierced && boss.parts.includes(bullet.pierced as BossPart))) {
          firstEntry = coreEntry
          hitBossCore = true
          hitBossPart = null
          hitCollider = null
          hitSupply = null
        }
      }
      if (firstEntry === Number.POSITIVE_INFINITY) continue
      const remainingLife = bullet.life
      bullet.x = startX + travelX * firstEntry
      bullet.y = startY + travelY * firstEntry
      bullet.life = 0
      const impactAngle = Math.atan2(bullet.vy, bullet.vx)
      const isCluster = bullet.kind === 'cluster'
      const mods = this.expedition?.upgrades
      let scale = 1
      if (mods) {
        const target = hitBossPart ?? hitCollider ?? (hitBossCore ? boss : null)
        const distance = target ? Math.hypot(this.player.x - target.x, this.player.y - target.y) : 0
        scale += mods.power * 0.12 + mods.salvage * Math.min(10, this.geomStreak) * 0.025
        if (distance <= CLOSE_DISTANCE) scale += mods.close * 0.30
        if (distance >= FOCUS_DISTANCE) scale += mods.focus * 0.25
        if (this.hull * 2 <= this.maxHull) scale += mods.rage * 0.40
        if (hitBossCore && boss?.phase === 'open') scale += mods.breach * 0.35
      }
      const damageScale = scale * (bullet.damage ?? (bullet.kind === 'shard' ? 0.72 : isCluster ? 1.35 : 1))
      const impactUpgrade = 1 + (this.expedition?.upgrades.impact ?? 0)
      if (boss && hitBossPart) {
        this.applyBossPartHit(boss, hitBossPart, damageScale * impactUpgrade, bullet.x, bullet.y, impactAngle)
        if (bullet.kind === 'aux' && hitBossPart.dead && this.build) this.build.partKills++
        if (isCluster) this.detonateClusterBullet(bullet)
      } else if (boss && hitBossCore) {
        const damage = boss.phase === 'open' ? damageScale : 0.25 * impactUpgrade * damageScale
        boss.damageCore(damage)
        if (boss.phase === 'open' && bullet.volley !== undefined) this.repairFromCore(boss, bullet.volley)
        this.pushEvent('hit', bullet.x, bullet.y, boss.color, 1, '', 0, impactAngle).surface = boss.phase === 'open' ? 'core' : 'armor'
        if (isCluster) this.detonateClusterBullet(bullet)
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
        if (isCluster) this.detonateClusterBullet(bullet)
        if (enemy.health <= 0) {
          const wasBlackhole = enemy.kind === 'blackhole'
          this.killEnemy(enemy, true, true, true, impactAngle)
          if (wasBlackhole) this.triggerBlackholeSupernova(enemy)
        } else {
          this.pushEvent('hit', bullet.x, bullet.y, enemy.mutated ? MUTATED_ART.color : this.enemyColor(enemy.kind), 1, '', 0, impactAngle).surface = enemy.armored ? 'armor' : 'hull'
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
        if (isCluster) this.detonateClusterBullet(bullet)
      }
      if (this.build && !hitSupply && bullet.source === 'player' && !bullet.secondary) {
        const struck = hitBossPart ?? hitCollider?.enemy ?? null
        this.onBuildImpact(bullet, struck, !!struck?.dead)
      }
      if (bullet.fragmentsOnImpact && !hitSupply) {
        bullet.fragmentsOnImpact = false
        this.detonateClusterBullet(bullet)
      }
      if (bullet.pierces && (hitCollider || hitBossPart)) {
        // A deflection or a stopped shot never reaches this branch. Keep
        // the entry point even if the rest of this sweep hits a second ship.
        this.pushEvent('pierce', bullet.x, bullet.y, COLORS.gold, 1, '', 0, impactAngle)
        bullet.pierces = false
        bullet.pierced = hitBossPart ?? hitCollider!.enemy
        bullet.damage = damageScale / scale * 0.65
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
    this.enemyIndex.queryInto(player, this.maximumColliderRadius + player.radius, this.collisionCandidates)
    for (const collider of this.collisionCandidates) {
      const enemy = collider.enemy
      if (enemy.dead || enemy.spawnTimer > 0) continue
      const dx = player.x - collider.x
      const dy = player.y - collider.y
      if (dx * dx + dy * dy < (player.radius + collider.radius * CONTACT_RADIUS_SCALE) ** 2) {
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

  killEnemy(enemy: Enemy, emitPresentation = true, dropGeoms = true, allowSplit = true, impactAngle?: number): void {
    if (enemy.dead) return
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
    }
    if (dropGeoms) this.spawnGeoms(enemy.x, enemy.y, GEOM_DROPS[enemy.kind] + (enemy.mutated ? 1 : 0))
    if (allowSplit && enemy.kind === 'spinner' && enemy.splitGeneration < 1) this.splitSpinner(enemy)
    this.addScore(gained)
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
    if (!this.player.alive || this.player.invulnerable > 0) return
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
          if (bullet.dead || Math.hypot(dx, dy) > 60 * this.unitsPerPixel || Math.abs(angleDelta(heading, Math.atan2(dy, dx))) > Math.PI / 4) continue
          bullet.dead = true
          if (++count === 3) break
        }
      }
      const text = this.build.counter ? '反击已充能' : '装甲格挡'
      this.pushEvent('shield', this.player.x, this.player.y, BUILD_TEAL, 1, text)
      return
    }
    this.hull = Math.max(0, this.hull - damage)
    if (this.hull > 0) {
      this.player.invulnerable = HULL_HIT_GRACE
      // Store one repair while under fire. Escaping the swarm lets it complete.
      if (this.expedition && !this.expedition.boss) this.repairDelay = Math.min(6, this.expedition.cleared * 1.5)
      this.pushEvent('hull_hit', this.player.x, this.player.y, COLORS.red, damage, '')
      return
    }

    if (this.build) {
      this.clearFlightTarget()
      this.build.clearFlight()
      this.build.resetRepairProgress()
    }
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
    const first = this.enemies.length
    const waveClock = this.difficultyClock()
    this.beatSyncPending = false
    sampleDifficulty(waveClock, this.difficulty)
    const living = this.livingEnemyCount()
    const available = Math.max(0, this.difficulty.cap - living)
    const interval = this.difficulty.interval
    const schedule = this.beat === null ? null : this.scheduleOnBeat(this.beat, interval)

    let batch = this.difficulty.batch
    if (schedule?.landingIsDownbeat) batch = Math.min(10, batch + 1)
    const manifestChance = clamp((waveClock - 34) / 140, 0, 0.32)
    this.spawnSequence += 1

    // Choreographed canonical Geometry Wars set-pieces every 5th wave after 18s!
    if (waveClock >= 18 && this.spawnSequence % 5 === 0 && available >= 4) {
      const piece = this.setPieceCursor++ % 6
      if (piece === 0) {
        this.spawnFourCornerRush(this.wave % 2 === 0 ? 'spinner' : 'grunt', Math.min(3, Math.max(2, Math.floor(batch / 2))), available)
      } else if (piece === 1 && waveClock >= 35) {
        this.spawnRocketWallSweep(Math.min(available, 11, Math.max(7, batch + 4)))
      } else if (piece === 2) {
        this.spawnPerimeterRing(this.wave % 2 === 0 ? 'weaver' : 'grunt', Math.min(available, 10, Math.max(6, batch + 2)))
      } else if (piece === 3 && waveClock >= 60) {
        this.spawnTwinBlackholes()
      } else if (piece === 4 && waveClock >= 65) {
        this.spawnMutatorOutbreak(available)
      } else if (piece === 5 && waveClock >= 65) {
        this.spawnFormation('repulsar', Math.min(4, Math.max(2, Math.floor(batch / 2))))
      } else if (waveClock >= 35) {
        const snakes = Math.min(3, Math.max(2, Math.floor(this.wave / 3) + 1))
        for (let s = 0; s < Math.min(snakes, available); s += 1) this.spawnEnemy('snake')
      } else {
        this.spawnFourCornerRush('grunt', 2, available)
      }
    } else if (waveClock >= 72 && this.spawnSequence % 8 === 0 && available >= 3 && this.difficulty.phase !== 'breather') {
      this.spawnCrossfire(Math.min(available, batch), waveClock)
    } else if (waveClock >= 28 && batch >= 2 && this.spawnSequence % 4 === 0) {
      const kind = this.wave % 3 === 0 ? 'spinner' : this.wave % 3 === 1 ? 'grunt' : 'weaver'
      const amount = Math.min(batch, available)
      const firstCount = waveClock >= 90 ? Math.ceil(amount / 2) : amount
      const anchor = this.spawnFormation(kind, firstCount)
      if (anchor && firstCount < amount) this.spawnFormation(kind, amount - firstCount, anchor)
    } else {
      let remaining = available
      for (let index = 0; index < batch && remaining > 0; index += 1) {
        const kind = this.pickEnemy()
        if (kind === 'rocket') {
          remaining -= this.spawnRocketWallSweep(Math.min(5, remaining)).length
        } else {
          if (kind !== 'blackhole' && this.random() < manifestChance) this.spawnEnemyOnscreen(kind)
          else this.spawnEnemy(kind)
          remaining -= 1
        }
      }
    }
    this.spawnClock = schedule ? schedule.nextSpawnIn : interval * (0.78 + this.random() * 0.44)
    if (first < this.enemies.length) this.onEnemyBatch?.(first, this.spawnSequence)
  }

  // One formation replaces a regular batch. The second group enters later so
  // its approach can be read before the two groups converge.
  private spawnCrossfire(count: number, clock: number): void {
    const pattern = this.formationIndex++ % 4
    const delay = Math.max(0.24, 0.78 - (clock - 72) * 0.002)
    const first = Math.ceil(count / 2)
    let anchor: Enemy | null
    let support: EnemyKind
    let remaining: number
    if (pattern === 0) {
      anchor = this.spawnEnemy('snake')
      support = 'pouncer'
      remaining = Math.min(3, count - 1)
    } else if (pattern === 1) {
      const start = this.enemies.length
      anchor = this.spawnFormation('flanker', first)
      for (let i = start; i < this.enemies.length; i++) this.enemies[i].phase = (i - start) % 2 * Math.PI
      support = 'interceptor'
      remaining = count - first
    } else if (pattern === 2) {
      anchor = this.spawnFormation('repulsar', Math.min(3, first))
      support = 'grunt'
      remaining = count - Math.min(3, first)
    } else {
      anchor = this.enemies.find(enemy => enemy.kind === 'blackhole' && !enemy.dead) ?? this.spawnEnemyOnscreen('blackhole')
      support = 'weaver'
      remaining = count - 1
    }
    const start = this.enemies.length
    this.spawnFormation(support, remaining, pattern === 3 ? undefined : anchor ?? undefined)
    for (let i = start; i < this.enemies.length; i++) {
      const enemy = this.enemies[i]
      enemy.spawnGrace = enemy.spawnTimer = 0.7 + delay + (i - start) * 0.08
    }
  }

  // Canonical GW2 Waves Rocket Wall Sweep: lines up Rockets along one arena wall
  // and streaks them straight across the grid!
  spawnRocketWallSweep(requested: number, sideOverride?: number): Enemy[] {
    const living = this.enemies.reduce((count, other) => count + Number(!other.dead), 0)
    const count = Math.min(requested, MAX_LIVE_ENEMIES - living)
    if (count <= 0) return []
    const side = sideOverride ?? Math.floor(this.random() * 4)
    const halfW = this.width * 0.5 - 24
    const halfH = this.height * 0.5 - 24
    const spawned: Enemy[] = []
    for (let i = 0; i < count; i += 1) {
      const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1
      let rx = 0
      let ry = 0
      let angle = 0
      if (side === 0) {
        rx = -halfW
        ry = t * (halfH - 42)
        angle = 0
      } else if (side === 1) {
        rx = halfW
        ry = t * (halfH - 42)
        angle = Math.PI
      } else if (side === 2) {
        rx = t * (halfW - 42)
        ry = halfH
        angle = -Math.PI * 0.5
      } else {
        rx = t * (halfW - 42)
        ry = -halfH
        angle = Math.PI * 0.5
      }
      if ((rx - this.player.x) ** 2 + (ry - this.player.y) ** 2 < (130 * this.unitsPerPixel) ** 2) continue
      const rocket = this.spawnEnemy('rocket', rx, ry, false)
      rocket.angle = angle
      rocket.spawnGrace = rocket.spawnTimer = 0.68
      spawned.push(rocket)
    }
    return spawned
  }

  // Canonical GW2/3 Mutator Outbreak: 2 Mutators accompanied by a Pinwheel/Grunt flock!
  spawnMutatorOutbreak(available = MAX_LIVE_ENEMIES): void {
    const living = this.enemies.reduce((count, other) => count + Number(!other.dead), 0)
    const count = Math.min(8, available, MAX_LIVE_ENEMIES - living)
    if (count < 2) return
    this.spawnEnemyOnscreen('mutator')
    this.spawnEnemyOnscreen('mutator')
    for (let i = 0; i < count - 2; i += 1) {
      this.spawnEnemy(i % 2 === 0 ? 'wanderer' : 'grunt', undefined, undefined, false)
    }
  }

  private spawnFourCornerRush(kind: EnemyKind, perCorner: number, remaining: number): void {
    const hw = this.width * 0.5 - 32
    const hh = this.height * 0.5 - 32
    const corners: readonly (readonly [number, number])[] = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
    for (const [cx, cy] of corners) {
      if ((cx - this.player.x) ** 2 + (cy - this.player.y) ** 2 < SPAWN_MIN_DISTANCE ** 2) continue
      for (let i = 0; i < perCorner; i += 1) {
        if (remaining <= 0) return
        const jitterX = (this.random() - 0.5) * 48
        const jitterY = (this.random() - 0.5) * 48
        const enemy = this.spawnEnemy(kind, cx + jitterX, cy + jitterY, false)
        enemy.spawnGrace = enemy.spawnTimer = 0.72
        remaining -= 1
      }
    }
  }

  private spawnPerimeterRing(kind: EnemyKind, count: number): void {
    const ringRadius = Math.min(this.width, this.height) * 0.36
    const maxX = this.width * 0.5 - 36
    const maxY = this.height * 0.5 - 36
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + this.elapsed * 0.3
      const x = clamp(this.player.x + Math.cos(angle) * ringRadius, -maxX, maxX)
      const y = clamp(this.player.y + Math.sin(angle) * ringRadius, -maxY, maxY)
      if ((x - this.player.x) ** 2 + (y - this.player.y) ** 2 < (SPAWN_MIN_DISTANCE * 0.85) ** 2) continue
      const enemy = this.spawnEnemy(kind, x, y, false)
      enemy.spawnGrace = enemy.spawnTimer = ONSCREEN_SPAWN_GRACE
    }
  }

  private spawnTwinBlackholes(): void {
    const existing = this.enemies.reduce((count, e) => count + Number(!e.dead && e.kind === 'blackhole'), 0)
    if (existing >= 2) return
    const offsetX = this.width * 0.28
    const offsetY = this.height * 0.24
    const spots: readonly (readonly [number, number])[] = [[-offsetX, offsetY], [offsetX, -offsetY]]
    for (const [sx, sy] of spots) {
      if ((sx - this.player.x) ** 2 + (sy - this.player.y) ** 2 < SPAWN_MIN_DISTANCE ** 2) continue
      const bh = this.spawnEnemy('blackhole', sx, sy, false)
      bh.spawnGrace = bh.spawnTimer = 0.9
    }
  }

  private spawnFormation(kind: EnemyKind, requested: number, opposite?: Enemy): Enemy | null {
    const living = this.enemies.reduce((count, enemy) => count + (enemy.dead ? 0 : 1), 0)
    const count = Math.min(requested, MAX_LIVE_ENEMIES - living)
    if (count <= 0) return null
    const safeOpposite = opposite && (opposite.x + this.player.x) ** 2 + (opposite.y + this.player.y) ** 2 >= SPAWN_MIN_DISTANCE ** 2
    const anchor = safeOpposite ? this.spawnEnemy(kind, -opposite.x, -opposite.y) : this.spawnEnemy(kind)
    const verticalEdge = Math.abs(anchor.x) > this.width * 0.5
    const halfSpan = (verticalEdge ? this.height : this.width) * 0.5 - 40
    const spacing = Math.min(44 * this.unitsPerPixel, halfSpan * 2 / Math.max(1, count - 1))
    const center = clamp(verticalEdge ? anchor.y : anchor.x, -halfSpan + spacing * (count - 1) * 0.5, halfSpan - spacing * (count - 1) * 0.5)
    for (let index = 0; index < count; index += 1) {
      const along = center + (index - (count - 1) * 0.5) * spacing
      const x = verticalEdge ? anchor.x : along
      const y = verticalEdge ? along : anchor.y
      const safe = (x - this.player.x) ** 2 + (y - this.player.y) ** 2 >= SPAWN_MIN_DISTANCE ** 2
      const enemy = index === 0 ? anchor : safe ? this.spawnEnemy(kind, x, y) : this.spawnEnemy(kind)
      if (safe) {
        enemy.x = x
        enemy.y = y
      }
      enemy.spawnGrace = enemy.spawnTimer = 0.7
    }
    return anchor
  }

  private scheduleOnBeat(beat: BeatState, interval: number): { nextSpawnIn: number; landingIsDownbeat: boolean } {
    const halfBeat = beat.secondsPerBeat * 0.5
    const halfBeats = Math.min(16, Math.max(1, Math.round(interval / halfBeat)))
    const nextSpawnIn = beat.nextBeatIn + (halfBeats - 1) * halfBeat
    const landingIsDownbeat =
      halfBeats % 2 === 1 && (((beat.nextBeatIndex + (halfBeats - 1) / 2) % 4) + 4) % 4 === 0
    return { nextSpawnIn, landingIsDownbeat }
  }

  pickEnemy(): EnemyKind {
    // 4-Phase Canonical Geometry Wars Roster Escalation:
    // 0-15s: Pinwheels + Grunts -> 15-35s: +Weavers/Spinners -> 35-65s: +Snakes/Rockets -> 65s+: +Repulsors/Mutators/Gravity Wells
    const waveClock = this.difficultyClock()
    const poolSize =
      waveClock >= 65 ? 9 :
      waveClock >= 50 ? 8 :
      waveClock >= 35 ? 7 :
      waveClock >= 24 ? 5 :
      waveClock >= 15 ? 4 : 3
    if (waveClock >= 55 && this.random() < 0.14 && this.enemies.reduce((count, enemy) => count + Number(!enemy.dead && enemy.kind === 'blackhole'), 0) < 3) return 'blackhole'
    if (waveClock > 72 && this.random() < 0.26) {
      return this.random() < 1 / 3 ? 'flanker' : this.random() < 0.5 ? 'interceptor' : 'pouncer'
    }
    return ENEMY_SPAWN_POOL[Math.floor(this.random() * poolSize)]
  }

  spawnEnemyOnscreen(kind: EnemyKind): Enemy {
    const halfWidth = this.width * 0.5 - ONSCREEN_SPAWN_MARGIN
    const halfHeight = this.height * 0.5 - ONSCREEN_SPAWN_MARGIN
    for (let attempt = 0; attempt < ONSCREEN_SPAWN_ATTEMPTS; attempt += 1) {
      const spawnX = (this.random() - 0.5) * halfWidth * 2
      const spawnY = (this.random() - 0.5) * halfHeight * 2
      const dx = spawnX - this.player.x
      const dy = spawnY - this.player.y
      if (dx * dx + dy * dy >= SPAWN_MIN_DISTANCE_ONSCREEN * SPAWN_MIN_DISTANCE_ONSCREEN) {
        const enemy = this.spawnEnemy(kind, spawnX, spawnY)
        enemy.spawnTimer = ONSCREEN_SPAWN_GRACE
        enemy.spawnGrace = ONSCREEN_SPAWN_GRACE
        return enemy
      }
    }
    return this.spawnEnemy(kind)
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
