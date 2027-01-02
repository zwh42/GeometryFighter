// Domain entity schemas, game state/mode enums, and world event taxonomy for
// the core gameplay simulation. Separating these types lets UI, rendering,
// leaderboard, and audio layers depend on narrow contracts instead of the full
// GeometryWorld implementation.

import type { BossKind, CoreKind, ShotKind, Vector } from './core-types.ts'
import type { BossPart } from './boss-run.ts'
import type { Polarity } from './combat-drive.ts'

export type { ShotKind, Vector } from './core-types.ts'

export type EnemyKind =
  | 'flanker' | 'pouncer' | 'interceptor' | 'wanderer' | 'grunt' | 'weaver'
  | 'spinner' | 'snake' | 'rocket' | 'repulsar' | 'blackhole' | 'mutator' | 'proton'
export type GameState = 'title' | 'playing' | 'paused' | 'gameover'
export type GameMode = 'expedition'
export const DEFAULT_MODE: GameMode = 'expedition'
export const GAME_MODES: readonly GameMode[] = ['expedition']
export type SuperWeaponKind = 'turret' | 'homing' | 'mines' | 'singularity' | 'drone' | 'overload' | 'shield'
export type TemporaryWeaponKind = 'wingman' | 'lightning' | 'homing' | 'split' | 'ricochet' | 'overload'
export type WeaponPickupKind = TemporaryWeaponKind | 'shield'
export const WEAPON_PICKUP_KINDS: readonly WeaponPickupKind[] = [
  'wingman', 'lightning', 'homing', 'split', 'ricochet', 'overload', 'shield'
]

export const WEAPON_DURATIONS: Readonly<Record<TemporaryWeaponKind, number>> = {
  wingman: 12,
  lightning: 9.5,
  homing: 10,
  split: 11,
  ricochet: 10.5,
  overload: 9
}

export interface Player extends Vector {
  vx: number
  vy: number
  angle: number
  radius: number
  alive: boolean
  invulnerable: number
}

export interface Bullet extends Vector {
  originX?: number
  originY?: number
  polarity?: Polarity
  flightAge?: number
  // Fraction of the frame occupied by this segment, for moving colliders.
  from?: number
  until?: number
  bank?: { duration: number; remaining: number; angle: number; normal: number }
  exhaust?: number[]
  skipCore?: boolean
  terminal?: boolean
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
  previousX?: number
  previousY?: number
  angle: number
}

export interface Enemy extends Vector {
  previousX?: number
  previousY?: number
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
  tempered?: boolean
  noHeal?: boolean
}

export type WorldEventKind =
  | 'pulse' | 'critical' | 'gem' | 'absorb' | 'graze' | 'boss_latch' | 'polarity' | 'pulse_ready'
  | 'shoot' | 'hit' | 'pierce' | 'kill' | 'hull_hit' | 'hull_repair' | 'death' | 'wave'
  | 'blackhole' | 'supply' | 'super' | 'eruption' | 'supernova'
  | 'geom' | 'geom_temper' | 'shield' | 'wall' | 'milestone'
  | 'mine' | 'mutate' | 'deflect' | 'singularity'
  | 'pickup' | 'lightning' | 'split' | 'resonance' | 'build_refit' | 'build_shot' | 'build_fault' | 'build_lost' | 'fault_surge' | 'slip_counter' | 'rally'
  | 'flight_target' | 'gate_pass' | 'flight_reward'
  | 'core_trigger' | 'boost' | 'enemy_volley' | 'boss_lock' | 'boss_strike'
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
  critical?: boolean
}

export interface ControlState {
  focus?: boolean
  bomb?: boolean
  move: Vector
  aim: Vector
  independentAim?: boolean
  engaged: boolean
  start: boolean
  pause: boolean
}
