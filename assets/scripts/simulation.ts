import { COLORS, ENEMY_ART_COLOR, GEOM_ART, SUPER_EVENT_ART, SUPER_WEAPON_ART } from './design-tokens.ts'
import { SpatialIndex } from './spatial-index.ts'
import { sampleDifficulty } from './progression.ts'
import type { Difficulty } from './progression.ts'
import type { BeatState } from './synth.ts'

export type EnemyKind = 'wanderer' | 'grunt' | 'weaver' | 'spinner' | 'snake' | 'repulsar' | 'blackhole'
export type GameState = 'title' | 'playing' | 'paused' | 'gameover'
export type GameMode = 'survival' | 'deadline'
export type SuperWeaponKind = 'detonation' | 'overload' | 'allies' | 'missiles' | 'mothership' | 'shield'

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
  respawnTimer: number
}

export interface Bullet extends Vector {
  previousX?: number
  previousY?: number
  sweepPending?: boolean
  vx: number
  vy: number
  angle: number
  life: number
  radius: number
  kind: 'bullet' | 'missile' | 'overload'
  source: 'player' | 'ally'
  target: Enemy | null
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
  value: number
  hitFlash: number
  age: number
  phase: number
  spawnTimer: number
  spawnGrace: number
  dead: boolean
  mass: number
  segments: SnakeSegment[]
  selfDestruct: number
  dodgeTimer: number
  childScale: number
  splitGeneration: number
}

interface EnemyCollider extends Vector {
  enemy: Enemy
  radius: number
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

export interface Ally extends Vector {
  angle: number
  phase: number
  life: number
  fireTimer: number
  target: Enemy | null
}

export interface CarrierBeam {
  x: number
  y: number
  targetX: number
  targetY: number
  life: number
}

export interface Mothership extends Vector {
  width: number
  height: number
  fireTimer: number
  beamCursor: number
  beams: CarrierBeam[]
}

export interface Geom extends Vector {
  vx: number
  vy: number
  life: number
  phase: number
  dead: boolean
}

export type WorldEventKind = 'shoot' | 'hit' | 'kill' | 'death' | 'reward' | 'wave' | 'blackhole' | 'supply' | 'super' | 'geom' | 'shield'

export interface WorldEvent {
  kind: WorldEventKind
  x: number
  y: number
  color: string
  amount: number
  text: string
  weight: number
  angle?: number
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
  grunt: 100,
  weaver: 150,
  spinner: 200,
  snake: 350,
  repulsar: 500,
  blackhole: 1000
}

const KILL_PARTICLE_WEIGHT: Record<EnemyKind, number> = {
  wanderer: 22,
  grunt: 28,
  weaver: 32,
  spinner: 36,
  snake: 46,
  repulsar: 50,
  blackhole: 84
}

const GEOM_DROPS: Record<EnemyKind, number> = {
  wanderer: 1,
  grunt: 1,
  weaver: 1,
  spinner: 1,
  snake: 2,
  repulsar: 2,
  blackhole: 4
}

const PLAYER_LOGICAL_RADIUS = 10
const PLAYER_DRAG = -Math.log(0.0008)
// Preserve the former 60 Hz cruising speed while integrating motion continuously.
const PLAYER_CRUISE_SPEED = (1420 / 60) / Math.expm1(PLAYER_DRAG / 60)
const ENEMY_LOGICAL_RADIUS: Record<EnemyKind, number> = {
  wanderer: 11,
  grunt: 12,
  weaver: 12,
  spinner: 13,
  snake: 10,
  repulsar: 15,
  blackhole: 18
}

const MAX_LIVE_ENEMIES = 100
export const MAX_BULLETS = 180
const WEAPON_PATTERNS: readonly (readonly number[])[] = [[0], [-0.055, 0.055], [-0.105, 0, 0.105], [-0.17, -0.08, 0, 0.08, 0.17]]
const OVERLOAD_PATTERN: readonly number[] = [-0.28, -0.21, -0.14, -0.07, 0, 0.07, 0.14, 0.21, 0.28]
const ENEMY_SPAWN_POOL: readonly EnemyKind[] = ['wanderer', 'grunt', 'grunt', 'weaver', 'spinner', 'snake', 'repulsar']
const MISSILE_SPEED = 650
const MISSILE_TURN_RATE = 5.4
const SUPPLY_HITS = 8
const SUPPLY_LIFE = 18
export const MAX_SUPPLIES = 1
export const DEADLINE_SECONDS = 180
const SUPPLY_EFFECTS: readonly SuperWeaponKind[] = ['shield', 'overload', 'allies', 'detonation', 'shield', 'mothership', 'overload', 'missiles']
export const SUPPORT_CHARGE_REQUIRED = 48
export const MAX_CARRIER_BEAMS = 20
export const SUPPORT_GAP = 24
export const SUPER_DURATIONS: Readonly<Record<SuperWeaponKind, number>> = { missiles: 4, overload: 6, allies: 8, mothership: 3, shield: 8, detonation: 7 }
const ENEMY_INDEX_CELL_SIZE = 96
const COLLISION_QUERY_RADIUS = 64
const AIM_ASSIST_RANGE_SQUARED = 900 * 900
export const AIM_INPUT_THRESHOLD = 0.18
export const AIM_HEADING_RESPONSE = 14
export const AIM_ASSIST_HALF_ANGLE = Math.PI * 26 / 180
const AIM_ASSIST_CONE_TANGENT = Math.tan(AIM_ASSIST_HALF_ANGLE)
const BULLET_HIT_FORGIVENESS = 4
export const MAX_GEOMS = 90
const GEOM_LIFE = 8
const GEOM_MAGNET_RANGE = 160
const GEOM_COLLECT_RADIUS = 26
const GEOMS_PER_MULTIPLIER = 6
export const MAX_MULTIPLIER = 25
export const SPAWN_MIN_DISTANCE = 250
// On-screen "manifest" spawns: enemies fade in anywhere inside the arena to
// build pressure. They telegraph longer than edge spawns and must keep a much
// wider berth from the player to stay fair.
export const ONSCREEN_SPAWN_GRACE = 1.0
export const SPAWN_MIN_DISTANCE_ONSCREEN = 380
export const ONSCREEN_SPAWN_MARGIN = 120
const ONSCREEN_SPAWN_ATTEMPTS = 8
export const BLACKHOLE_ERUPT_MASS = 2.3
export const BLACKHOLE_ERUPT_GRUNTS = 6
const WEAVER_DODGE_RANGE = 120
const WEAVER_DODGE_COOLDOWN = 0.7
const WEAVER_DODGE_IMPULSE = 260
const SPINNER_CHILD_COUNT = 3
const SPINNER_CHILD_SCALE = 0.58
const SPINNER_CHILD_GRACE = 0.35

export function snakeSegmentRadius(segmentCount: number, index: number): number {
  return 7 + (segmentCount - index) * 0.35
}

function segmentCircleEntry(startX: number, startY: number, travelX: number, travelY: number, target: Vector, radius: number): number {
  const offsetX = startX - target.x
  const offsetY = startY - target.y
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
  if (score >= 60000) return 4
  if (score >= 30000) return 3
  if (score >= 10000) return 2
  return 1
}

// allow: SIZE_OK — deterministic world state stays contiguous so frame-step ordering remains auditable.
export class GeometryWorld {
  width = 720
  height = 1280
  state: GameState = 'title'
  mode: GameMode = 'survival'
  roundElapsed = 0
  elapsed = 0
  score = 0
  highScore = 0
  lives = 3
  multiplier = 1
  kills = 0
  wave = 1
  readonly difficulty: Difficulty = { cap: 18, batch: 1, interval: 1.1, speed: 1, phase: 'steady' }
  nextLife = 75000
  spawnClock = 0
  supplyClock = 40
  supportCooldown = 0
  supportCharge = 0
  superTimer = 0
  activeSuper: SuperWeaponKind | null = null
  shieldCharges = 0
  mothership: Mothership | null = null
  private supplyBag: SuperWeaponKind[] = []
  private lastSupplyEffect: SuperWeaponKind | null = null
  beat: BeatState | null = null
  private beatSyncPending = false
  private spawnSequence = 0
  fireClock = 0
  fireHeading = 0
  hasFireHeading = false
  missileTimer = 0
  overloadTimer = 0
  seed = 0x7219af13
  private unitsPerPixel = 1
  player: Player = this.makePlayer()
  bullets: Bullet[] = []
  enemies: Enemy[] = []
  supplies: Supply[] = []
  allies: Ally[] = []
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
  private readonly directionalTargets: Array<Enemy | Supply> = []
  private readonly normalizationScratch: Vector = { x: 0, y: 0 }
  private enemyIndexDirty = true

  get remainingTime(): number {
    return Math.max(0, DEADLINE_SECONDS - this.roundElapsed)
  }

  resize(width: number, height: number, unitsPerPixel = 1): void {
    const nextUnitsPerPixel = Math.max(0.01, unitsPerPixel)
    const radiusScale = nextUnitsPerPixel / this.unitsPerPixel
    this.unitsPerPixel = nextUnitsPerPixel
    this.player.radius *= radiusScale
    for (const bullet of this.bullets) bullet.radius *= radiusScale
    for (const enemy of this.enemies) enemy.radius *= radiusScale
    for (const supply of this.supplies) supply.radius *= radiusScale
    this.width = Math.max(640, width)
    this.height = Math.max(360, height)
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
      angle: 0,
      radius: PLAYER_LOGICAL_RADIUS * this.unitsPerPixel,
      alive: true,
      invulnerable: 1.8,
      respawnTimer: 0
    }
  }

  random(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0
    return this.seed / 0x100000000
  }

  reset(mode: GameMode = this.mode): void {
    this.mode = mode
    this.state = 'playing'
    this.roundElapsed = 0
    this.elapsed = 0
    this.score = 0
    this.lives = 3
    this.multiplier = 1
    this.kills = 0
    this.wave = 1
    sampleDifficulty(0, this.difficulty)
    this.nextLife = 75000
    this.spawnClock = 0.7
    this.beatSyncPending = true
    this.spawnSequence = 0
    this.supplyClock = 36 + this.random() * 8
    this.supportCooldown = 0
    this.supportCharge = 0
    this.endSuperWeapon()
    this.supplyBag.length = 0
    this.lastSupplyEffect = null
    this.fireClock = 0
    this.fireHeading = 0
    this.hasFireHeading = false
    this.missileTimer = 0
    this.overloadTimer = 0
    this.player = this.makePlayer()
    this.bullets.length = 0
    this.enemies.length = 0
    this.supplies.length = 0
    this.allies.length = 0
    this.geoms.length = 0
    this.geomTotal = 0
    this.events.length = 0
    this.enemyIndexDirty = true
    this.pushEvent('wave', 0, 0, COLORS.gridHot, 1, 'GRID LEVEL 1')
  }

  update(dt: number, controls: ControlState, beat?: BeatState | null, activeDt = dt): void {
    this.beat = beat ?? null
    if (controls.start && (this.state === 'title' || this.state === 'gameover')) this.reset()
    if (controls.pause && (this.state === 'playing' || this.state === 'paused')) {
      this.state = this.state === 'playing' ? 'paused' : 'playing'
    }
    if (this.state !== 'playing') return
    if (this.mode === 'deadline') {
      const activeStep = Math.max(0, activeDt)
      if (activeStep + 1e-9 >= this.remainingTime) {
        this.roundElapsed = DEADLINE_SECONDS
        this.state = 'gameover'
        this.highScore = Math.max(this.highScore, this.score)
        return
      }
      this.roundElapsed += activeStep
    }

    const step = Math.min(dt, 0.034)
    this.elapsed += step
    this.missileTimer = Math.max(0, this.missileTimer - step)
    this.overloadTimer = Math.max(0, this.overloadTimer - step)
    this.supportCooldown = Math.max(0, this.supportCooldown - step)
    if (this.superTimer > 0) {
      this.superTimer = Math.max(0, this.superTimer - step)
      if (this.superTimer === 0) {
        if (this.mothership && this.player.alive) {
          this.fireCarrierVolley(true)
          this.spawnClock = Math.max(this.spawnClock, 0.45)
        }
        this.endSuperWeapon()
      }
    }
    this.updatePlayer(step, controls)
    this.updateSupplies(step)
    this.updateEnemies(step)
    this.updateBullets(step)
    this.updateAllies(step)
    this.updateMothership(step)
    this.updateGeoms(step)
    this.resolveCollisions()
    // Land the opening wave of a run on the next beat so the groove is
    // audible from the first spawn instead of from the second wave on.
    if (this.beatSyncPending && this.beat && this.spawnClock > this.beat.nextBeatIn) this.spawnClock = this.beat.nextBeatIn
    this.spawnClock -= step
    if (this.spawnClock <= 0) this.spawnWave()
    if (this.state === 'playing' && this.player.alive && this.supportCharge >= SUPPORT_CHARGE_REQUIRED && this.supportCooldown <= 0 && this.superTimer <= 0) {
      if (this.activateSuperWeapon(this.pickSuperWeapon())) this.supportCharge = 0
    }
    this.supplyClock = Math.max(0, this.supplyClock - step)
    if (this.supplyClock <= 0 && this.supportCooldown <= 0 && this.superTimer <= 0 && this.player.alive && !this.supplies.some((supply) => !supply.dead)) {
      this.spawnSupply()
    }
    this.cleanup()
  }

  updatePlayer(dt: number, controls: ControlState): void {
    const player = this.player
    player.invulnerable = Math.max(0, player.invulnerable - dt)
    if (!player.alive) {
      player.respawnTimer -= dt
      if (player.respawnTimer <= 0) {
        if (this.mode === 'survival' && this.lives <= 0) {
          this.state = 'gameover'
          this.highScore = Math.max(this.highScore, this.score)
        } else {
          player.alive = true
          player.invulnerable = 2.2
          player.x = 0
          player.y = 0
          player.vx = 0
          player.vy = 0
        }
      }
      return
    }

    const velocity = length(player.vx, player.vy)
    if (velocity > 320) {
      player.vx = player.vx / velocity * 320
      player.vy = player.vy / velocity * 320
    }
    const targetVelocityX = controls.move.x * PLAYER_CRUISE_SPEED
    const targetVelocityY = controls.move.y * PLAYER_CRUISE_SPEED
    const residualX = player.vx - targetVelocityX
    const residualY = player.vy - targetVelocityY
    const response = -Math.expm1(-PLAYER_DRAG * dt)
    player.x += targetVelocityX * dt + residualX * response / PLAYER_DRAG
    player.y += targetVelocityY * dt + residualY * response / PLAYER_DRAG
    player.vx += (targetVelocityX - player.vx) * response
    player.vy += (targetVelocityY - player.vy) * response
    const inset = 28
    player.x = clamp(player.x, -this.width * 0.5 + inset, this.width * 0.5 - inset)
    player.y = clamp(player.y, -this.height * 0.5 + inset, this.height * 0.5 - inset)

    const movementAiming = controls.independentAim === undefined ? this.height >= this.width : !controls.independentAim
    const moveStrength = length(controls.move.x, controls.move.y)
    let firingAngle: number | null = null
    if (movementAiming) {
      if (moveStrength > AIM_INPUT_THRESHOLD) {
        const desiredHeading = Math.atan2(controls.move.y, controls.move.x)
        if (this.hasFireHeading) {
          this.fireHeading += angleDelta(this.fireHeading, desiredHeading) * -Math.expm1(-dt * AIM_HEADING_RESPONSE)
        } else {
          this.fireHeading = desiredHeading
          this.hasFireHeading = true
        }
      }
      if (this.hasFireHeading && (controls.engaged || moveStrength > AIM_INPUT_THRESHOLD)) {
        player.angle += angleDelta(player.angle, this.fireHeading) * -Math.expm1(-dt * AIM_HEADING_RESPONSE)
        firingAngle = this.fireHeading
      }
      if (!controls.engaged && moveStrength <= AIM_INPUT_THRESHOLD) this.hasFireHeading = false
    } else {
      this.hasFireHeading = false
      if (length(controls.aim.x, controls.aim.y) > 0.22) {
        player.angle = Math.atan2(controls.aim.y, controls.aim.x)
        firingAngle = player.angle
      }
    }
    if (firingAngle === null) {
      this.fireClock = clamp(this.fireClock, 0, 0.04)
      return
    }
    this.fireClock -= dt
    if (this.fireClock <= 1e-9) {
      const remainder = this.fireClock
      this.fire(firingAngle)
      this.fireClock += remainder
    }
  }

  fire(angle: number): void {
    const tier = weaponTier(this.score)
    const overload = this.overloadTimer > 0
    const patterns = overload ? OVERLOAD_PATTERN : WEAPON_PATTERNS[tier - 1]
    const aimX = Math.cos(angle)
    const aimY = Math.sin(angle)
    let firingAngle = angle
    let bestAlignment = -1
    let bestDistanceSquared = Number.POSITIVE_INFINITY
    this.directionalTargets.length = 0
    for (const enemy of this.enemies) if (!enemy.dead && enemy.spawnTimer <= 0) this.directionalTargets.push(enemy)
    for (const supply of this.supplies) if (!supply.dead && supply.spawnTimer <= 0) this.directionalTargets.push(supply)
    for (const target of this.directionalTargets) {
      const dx = target.x - this.player.x
      const dy = target.y - this.player.y
      const distanceSquared = dx * dx + dy * dy
      if (distanceSquared > AIM_ASSIST_RANGE_SQUARED) continue
      const forwardDistance = dx * aimX + dy * aimY
      if (forwardDistance <= 0) continue
      const sideDistance = Math.abs(dx * aimY - dy * aimX)
      if (sideDistance > forwardDistance * AIM_ASSIST_CONE_TANGENT) continue
      const alignment = forwardDistance * forwardDistance / distanceSquared
      if (alignment < bestAlignment || (alignment === bestAlignment && distanceSquared >= bestDistanceSquared)) continue
      firingAngle = Math.atan2(dy, dx)
      bestAlignment = alignment
      bestDistanceSquared = distanceSquared
    }
    const missile = this.missileTimer > 0
    const missileTarget = missile ? this.nearestEnemy(this.player) : null
    for (const offset of patterns) {
      if (this.bullets.length >= MAX_BULLETS) break
      const shotAngle = firingAngle + offset
      const dx = Math.cos(shotAngle)
      const dy = Math.sin(shotAngle)
      this.bullets.push({
        x: this.player.x + dx * 19 * this.unitsPerPixel,
        y: this.player.y + dy * 19 * this.unitsPerPixel,
        vx: dx * (missile ? MISSILE_SPEED : 790),
        vy: dy * (missile ? MISSILE_SPEED : 790),
        angle: shotAngle,
        life: missile ? 2.2 : 1.2,
        radius: (missile ? 4.2 : tier >= 4 ? 4 : 3) * this.unitsPerPixel,
        kind: missile ? 'missile' : overload ? 'overload' : 'bullet',
        source: 'player',
        target: missileTarget
      })
    }
    this.fireClock = overload ? 0.042 : tier >= 3 ? 0.075 : 0.09
    this.pushEvent('shoot', this.player.x, this.player.y, COLORS.yellow, tier, '', 0, firingAngle)
  }

  updateBullets(dt: number): void {
    this.prepareEnemyIndex()
    for (const bullet of this.bullets) {
      if (bullet.life <= 0) continue
      bullet.previousX = bullet.x
      bullet.previousY = bullet.y
      bullet.sweepPending = true
      if (bullet.kind === 'missile') {
        if (!bullet.target || bullet.target.dead || bullet.target.spawnTimer > 0) bullet.target = this.nearestEnemy(bullet)
        if (bullet.target) {
          const desiredAngle = Math.atan2(bullet.target.y - bullet.y, bullet.target.x - bullet.x)
          bullet.angle += angleDelta(bullet.angle, desiredAngle) * -Math.expm1(-MISSILE_TURN_RATE * dt)
          bullet.vx = Math.cos(bullet.angle) * MISSILE_SPEED
          bullet.vy = Math.sin(bullet.angle) * MISSILE_SPEED
        }
      }
      for (const enemy of this.activeRepulsars) {
        const dx = bullet.x - enemy.x
        const dy = bullet.y - enemy.y
        const distance = Math.max(1, length(dx, dy))
        if (distance < 155) {
          const force = (155 - distance) * 9.5
          bullet.vx += dx / distance * force * dt
          bullet.vy += dy / distance * force * dt
        }
      }
      const xExitTime = bullet.vx === 0 ? Number.POSITIVE_INFINITY : (Math.sign(bullet.vx) * this.width * 0.56 - bullet.x) / bullet.vx
      const yExitTime = bullet.vy === 0 ? Number.POSITIVE_INFINITY : (Math.sign(bullet.vy) * this.height * 0.6 - bullet.y) / bullet.vy
      const travelTime = Math.max(0, Math.min(dt, bullet.life, xExitTime, yExitTime))
      bullet.x += bullet.vx * travelTime
      bullet.y += bullet.vy * travelTime
      bullet.angle = Math.atan2(bullet.vy, bullet.vx)
      bullet.life -= dt
      if (travelTime < dt || Math.abs(bullet.x) > this.width * 0.56 || Math.abs(bullet.y) > this.height * 0.6) bullet.life = 0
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
      if (enemy.kind === 'repulsar') this.activeRepulsars.push(enemy)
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
    this.activeColliders.push(collider)
    this.maximumColliderRadius = Math.max(this.maximumColliderRadius, radius)
  }

  updateEnemies(dt: number): void {
    this.enemyIndexDirty = true
    sampleDifficulty(this.elapsed, this.difficulty)
    const player = this.player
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
      enemy.age += dt
      enemy.spawnTimer = Math.max(0, enemy.spawnTimer - dt)
      if (enemy.spawnTimer > 0) continue

      const dx = player.x - enemy.x
      const dy = player.y - enemy.y
      const direction = normalizeInto(dx, dy, this.normalizationScratch)
      let targetX = direction.x
      let targetY = direction.y

      if (enemy.kind === 'wanderer') {
        targetX = Math.cos(enemy.phase + enemy.age * 0.72) * 0.7 + direction.x * 0.35
        targetY = Math.sin(enemy.phase + enemy.age * 0.64) * 0.7 + direction.y * 0.35
      } else if (enemy.kind === 'weaver') {
        const weave = Math.sin(enemy.age * 5.2 + enemy.phase) * 0.95
        targetX = direction.x - direction.y * weave
        targetY = direction.y + direction.x * weave
        if (enemy.dodgeTimer > 0) enemy.dodgeTimer -= dt
        else if (this.dodgeIncomingFire(enemy)) enemy.dodgeTimer = WEAVER_DODGE_COOLDOWN
      } else if (enemy.kind === 'spinner') {
        const orbit = enemy.splitGeneration > 0 ? 0 : Math.sin(enemy.age * 2.8 + enemy.phase)
        targetX = direction.x - direction.y * orbit * 0.7
        targetY = direction.y + direction.x * orbit * 0.7
        enemy.angle += dt * 4.8
      } else if (enemy.kind === 'repulsar') {
        const distance = length(dx, dy)
        const sign = distance < 230 ? -1 : 1
        targetX = direction.x * sign - direction.y * 0.45
        targetY = direction.y * sign + direction.x * 0.45
        enemy.angle += dt * 2.2
      } else if (enemy.kind === 'blackhole') {
        enemy.angle += dt * 1.5
        targetX *= 0.18
        targetY *= 0.18
        if (this.applyBlackhole(enemy, dt)) continue
      }

      const steer = normalizeInto(targetX, targetY, this.normalizationScratch)
      const response = enemy.kind === 'grunt' || enemy.splitGeneration > 0 ? 5.2 : 2.8
      enemy.vx += (steer.x * enemy.speed - enemy.vx) * response * dt
      enemy.vy += (steer.y * enemy.speed - enemy.vy) * response * dt
      enemy.x += enemy.vx * dt
      enemy.y += enemy.vy * dt
      if (enemy.kind !== 'spinner' && enemy.kind !== 'blackhole') enemy.angle = Math.atan2(enemy.vy, enemy.vx)
      if (enemy.kind === 'snake') this.updateSnake(enemy, dt)
    }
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
      enemy.vx += -bullet.vy / bulletSpeed * side * WEAVER_DODGE_IMPULSE
      enemy.vy += bullet.vx / bulletSpeed * side * WEAVER_DODGE_IMPULSE
      return true
    }
    return false
  }

  applyBlackhole(enemy: Enemy, dt: number): boolean {
    const player = this.player
    if (player.alive) {
      const dx = enemy.x - player.x
      const dy = enemy.y - player.y
      const distance = Math.max(34, length(dx, dy))
      if (distance < 300) {
        const force = enemy.mass * 7200 / (distance * distance)
        player.vx += dx / distance * force * dt
        player.vy += dy / distance * force * dt
      }
    }
    for (const bullet of this.bullets) {
      if (bullet.life <= 0) continue
      const dx = enemy.x - bullet.x
      const dy = enemy.y - bullet.y
      const distance = Math.max(8, length(dx, dy))
      if (distance < 260) {
        const force = enemy.mass * 52000 / (distance * distance)
        bullet.vx += dx / distance * force * dt
        bullet.vy += dy / distance * force * dt
      }
      if (distance < enemy.radius * 0.72) {
        bullet.life = 0
        enemy.mass += 0.025
        enemy.radius = ENEMY_LOGICAL_RADIUS.blackhole * this.unitsPerPixel * enemy.mass
        this.pushEvent('blackhole', enemy.x, enemy.y, COLORS.magenta, 1, '')
        if (enemy.mass >= BLACKHOLE_ERUPT_MASS) {
          this.eruptBlackhole(enemy)
          return true
        }
      }
    }
    for (const other of this.enemies) {
      if (other === enemy || other.dead || other.spawnTimer > 0 || other.kind === 'blackhole') continue
      const dx = enemy.x - other.x
      const dy = enemy.y - other.y
      const distance = Math.max(12, length(dx, dy))
      if (distance >= 300) continue
      const force = enemy.mass * 26000 / (distance + 30)
      other.vx += dx / distance * force * dt
      other.vy += dy / distance * force * dt
      if (distance < enemy.radius * 0.9) {
        other.dead = true
        this.enemyIndexDirty = true
        enemy.mass += 0.012
        enemy.radius = ENEMY_LOGICAL_RADIUS.blackhole * this.unitsPerPixel * enemy.mass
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
    this.killEnemy(enemy, true, true)
    const living = this.enemies.reduce((count, other) => count + (other.dead ? 0 : 1), 0)
    const count = Math.min(BLACKHOLE_ERUPT_GRUNTS, MAX_LIVE_ENEMIES - living)
    for (let index = 0; index < count; index += 1) {
      const angle = index / BLACKHOLE_ERUPT_GRUNTS * Math.PI * 2 + this.random() * 0.4
      const grunt = this.spawnEnemy('grunt', x + Math.cos(angle) * 52 * this.unitsPerPixel, y + Math.sin(angle) * 52 * this.unitsPerPixel)
      grunt.spawnTimer = 0.35
      grunt.spawnGrace = 0.35
      grunt.vx = Math.cos(angle) * 220
      grunt.vy = Math.sin(angle) * 220
    }
    this.pushEvent('super', x, y, COLORS.orange, 2, 'BLACK HOLE ERUPTED')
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
    if (living >= MAX_SUPPLIES && oldest) {
      return oldest
    }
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
    this.pushEvent('supply', supply.x, supply.y, SUPER_EVENT_ART[selectedEffect], supply.maxHealth, 'SUPER SUPPLY INBOUND')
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
    for (const supply of this.supplies) {
      if (supply.dead) continue
      supply.age += dt
      supply.spawnTimer = Math.max(0, supply.spawnTimer - dt)
      supply.life -= dt
      if (supply.life <= 0) {
        supply.dead = true
        this.supplyClock = 30 + this.random() * 12
        this.supportCooldown = Math.max(this.supportCooldown, SUPPORT_GAP)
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
    this.supplyClock = this.superTimer + 30 + this.random() * 12
    for (const supply of this.supplies) supply.dead = true
    if (effect === 'detonation') {
      let delay = 0.1
      for (const enemy of this.enemies) {
        if (enemy.dead) continue
        enemy.selfDestruct = delay
        delay += 0.065
      }
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.detonation, 1, 'CHAIN DETONATION')
      return true
    }
    if (effect === 'overload') {
      this.overloadTimer = SUPER_DURATIONS.overload
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.overload, 1, 'WEAPON OVERDRIVE 6S')
      return true
    }
    if (effect === 'allies') {
      this.spawnAllies(2)
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.allies, 1, 'ALLY WING 8S')
    } else if (effect === 'missiles') {
      this.missileTimer = SUPER_DURATIONS.missiles
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.missiles, 1, 'MISSILE LOCK 4S')
    } else if (effect === 'shield') {
      this.shieldCharges = 1
      this.pushEvent('super', this.player.x, this.player.y, SUPER_EVENT_ART.shield, 1, 'SHIELD · 1 HIT / 8S')
    } else {
      this.mothership = {
        x: 0, y: this.height * 0.2,
        width: this.width * 0.9, height: this.height * 0.48,
        fireTimer: 0.12, beamCursor: 0,
        beams: Array.from({ length: MAX_CARRIER_BEAMS }, () => ({ x: 0, y: 0, targetX: 0, targetY: 0, life: 0 }))
      }
      this.pushEvent('super', 0, this.mothership.y, SUPER_EVENT_ART.mothership, 1, 'CARRIER · ALL BATTERIES 3S')
    }
    return true
  }

  private endSuperWeapon(): void {
    if (this.activeSuper === 'detonation') for (const enemy of this.enemies) enemy.selfDestruct = 0
    this.activeSuper = null
    this.superTimer = 0
    this.missileTimer = this.overloadTimer = this.shieldCharges = 0
    this.allies.length = 0
    this.mothership = null
  }

  private spawnAllies(count: number): void {
    this.allies.length = 0
    const amount = Math.min(5, count)
    for (let index = 0; index < amount; index += 1) {
      const phase = index / amount * Math.PI * 2
      this.allies.push({
        x: this.player.x + Math.cos(phase) * 46 * this.unitsPerPixel,
        y: this.player.y + Math.sin(phase) * 46 * this.unitsPerPixel,
        angle: phase,
        phase,
        life: SUPER_DURATIONS.allies,
        fireTimer: index * 0.07,
        target: null
      })
    }
  }

  updateAllies(dt: number): void {
    for (let index = 0; index < this.allies.length; index += 1) {
      const ally = this.allies[index]
      ally.life -= dt
      if (ally.life <= 0) continue
      ally.phase += dt * (0.72 + index * 0.035)
      const orbit = (48 + index * 13) * this.unitsPerPixel
      const targetX = this.player.x + Math.cos(ally.phase) * orbit
      const targetY = this.player.y + Math.sin(ally.phase) * orbit
      const follow = clamp(dt * 5, 0, 1)
      ally.x += (targetX - ally.x) * follow
      ally.y += (targetY - ally.y) * follow
      ally.fireTimer -= dt
      if (!ally.target || ally.target.dead || ally.target.spawnTimer > 0) ally.target = this.nearestEnemy(ally)
      if (ally.target) ally.angle = Math.atan2(ally.target.y - ally.y, ally.target.x - ally.x)
      if (ally.target && ally.fireTimer <= 0) {
        this.spawnAllyBullet(ally)
        ally.fireTimer = 0.48 + index * 0.04
      }
    }
  }

  private spawnAllyBullet(ally: Ally): void {
    if (this.bullets.length >= MAX_BULLETS) return
    const dx = Math.cos(ally.angle)
    const dy = Math.sin(ally.angle)
    this.bullets.push({
      x: ally.x + dx * 11 * this.unitsPerPixel,
      y: ally.y + dy * 11 * this.unitsPerPixel,
      vx: dx * 820,
      vy: dy * 820,
      angle: ally.angle,
      life: 1.15,
      radius: 2.4 * this.unitsPerPixel,
      kind: 'bullet',
      source: 'ally',
      target: null
    })
  }

  updateMothership(dt: number): void {
    const ship = this.mothership
    if (!ship || !this.player.alive) return
    ship.x = 0
    ship.y = this.height * 0.2
    ship.width = this.width * 0.9
    ship.height = this.height * 0.48
    for (const beam of ship.beams) beam.life = Math.max(0, beam.life - dt)
    ship.fireTimer -= dt
    if (ship.fireTimer > 0) return
    ship.fireTimer += 0.12
    this.fireCarrierVolley(false)
  }

  private fireCarrierVolley(final: boolean): void {
    const ship = this.mothership
    if (!ship) return
    let hits = 0
    for (const enemy of this.enemies) {
      if (enemy.dead) continue
      if (!final && hits >= 10) break
      const lane = hits % 10
      const originX = ship.x + (lane / 9 - 0.5) * ship.width * 0.82
      const originY = ship.y - ship.height * 0.26
      const angle = Math.atan2(enemy.y - originY, enemy.x - originX)
      const gained = enemy.value * this.multiplier
      this.killEnemy(enemy, false, false, false)
      if (hits < MAX_CARRIER_BEAMS) {
        const beam = ship.beams[ship.beamCursor++ % MAX_CARRIER_BEAMS]
        beam.x = originX
        beam.y = originY
        beam.targetX = enemy.x
        beam.targetY = enemy.y
        beam.life = 0.17
        this.pushEvent('kill', enemy.x, enemy.y, this.enemyColor(enemy.kind), gained, `+${gained}`, 12, angle)
      }
      hits += 1
    }
    if (!final) {
      for (let lane = hits; lane < 10; lane += 1) {
        const beam = ship.beams[ship.beamCursor++ % MAX_CARRIER_BEAMS]
        beam.x = ship.x + (lane / 9 - 0.5) * ship.width * 0.82
        beam.y = ship.y - ship.height * 0.26
        beam.targetX = (lane / 9 - 0.5) * this.width * 0.96
        beam.targetY = -this.height * 0.48
        beam.life = 0.17
      }
    }
  }

  spawnGeoms(x: number, y: number, count: number): void {
    for (let index = 0; index < count; index += 1) {
      if (this.geoms.length >= MAX_GEOMS) {
        const oldest = this.geoms.find((geom) => !geom.dead)
        if (!oldest) break
        oldest.dead = true
      }
      const angle = this.random() * Math.PI * 2
      const speed = 55 + this.random() * 95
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
    const player = this.player
    for (const geom of this.geoms) {
      if (geom.dead) continue
      geom.life -= dt
      if (geom.life <= 0) {
        geom.dead = true
        continue
      }
      geom.phase += dt * 7
      const dx = player.x - geom.x
      const dy = player.y - geom.y
      const distance = Math.max(1, length(dx, dy))
      if (player.alive && distance < GEOM_MAGNET_RANGE) {
        const pull = 240 + (1 - distance / GEOM_MAGNET_RANGE) * 2100
        geom.vx += dx / distance * pull * dt
        geom.vy += dy / distance * pull * dt
      }
      const drag = Math.exp(-2.4 * dt)
      geom.vx *= drag
      geom.vy *= drag
      geom.x += geom.vx * dt
      geom.y += geom.vy * dt
      if (player.alive && distance < GEOM_COLLECT_RADIUS + player.radius * 0.4) {
        geom.dead = true
        this.geomTotal += 1
        this.supportCharge = Math.min(SUPPORT_CHARGE_REQUIRED, this.supportCharge + 1)
        this.multiplier = Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.geomTotal / GEOMS_PER_MULTIPLIER))
        this.pushEvent('geom', geom.x, geom.y, GEOM_ART.core, this.multiplier, '')
      }
    }
  }

  resolveCollisions(): void {
    this.prepareEnemyIndex()
    for (const bullet of this.bullets) {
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
      for (const supply of this.supplies) {
        if (supply.dead || supply.spawnTimer > 0) continue
        const entry = segmentCircleEntry(startX, startY, travelX, travelY, supply, supply.radius + bullet.radius)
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
        if (enemy.dead || enemy.spawnTimer > 0) continue
        const hitRadius = collider.radius + bullet.radius + (collider.head ? BULLET_HIT_FORGIVENESS * this.unitsPerPixel : 0)
        const entry = segmentCircleEntry(startX, startY, travelX, travelY, collider, hitRadius)
        if (entry >= firstEntry) continue
        firstEntry = entry
        hitCollider = collider
        hitSupply = null
      }
      if (firstEntry === Number.POSITIVE_INFINITY) continue
      bullet.x = startX + travelX * firstEntry
      bullet.y = startY + travelY * firstEntry
      bullet.life = 0
      const impactAngle = Math.atan2(bullet.vy, bullet.vx)
      if (hitSupply) {
        hitSupply.health -= 1
        this.pushEvent('hit', bullet.x, bullet.y, SUPER_WEAPON_ART.glow, 1, '', 0, impactAngle)
        if (hitSupply.health <= 0) this.collectSupply(hitSupply)
      } else if (hitCollider?.head) {
        const enemy = hitCollider.enemy
        enemy.health -= 1
        enemy.hitFlash = 0.09
        if (enemy.health <= 0) this.killEnemy(enemy, true, true, true, impactAngle)
        else this.pushEvent('hit', bullet.x, bullet.y, this.enemyColor(enemy.kind), 1, '', 0, impactAngle)
      } else if (hitCollider) {
        this.pushEvent('hit', bullet.x, bullet.y, this.enemyColor(hitCollider.enemy.kind), 0, '', 0, impactAngle)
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
      if (dx * dx + dy * dy < (player.radius + collider.radius * 0.78) ** 2) {
        if (this.shieldCharges > 0) {
          this.endSuperWeapon()
          player.invulnerable = 1
          this.pushEvent('shield', player.x, player.y, SUPER_EVENT_ART.shield, 1, 'SHIELD BROKEN')
          return
        }
        this.loseLife()
        return
      }
    }
  }

  killEnemy(enemy: Enemy, emitPresentation = true, dropGeoms = true, allowSplit = true, impactAngle?: number): void {
    if (enemy.dead) return
    enemy.dead = true
    this.enemyIndexDirty = true
    const gained = enemy.value * this.multiplier
    this.score += gained
    this.highScore = Math.max(this.highScore, this.score)
    this.kills += 1
    if (emitPresentation) {
      this.pushEvent('kill', enemy.x, enemy.y, this.enemyColor(enemy.kind), gained, `+${gained}`, KILL_PARTICLE_WEIGHT[enemy.kind], impactAngle)
    }
    if (dropGeoms) this.spawnGeoms(enemy.x, enemy.y, GEOM_DROPS[enemy.kind])
    if (allowSplit && enemy.kind === 'spinner' && enemy.splitGeneration === 0) this.splitSpinner(enemy)
    while (this.mode === 'survival' && this.score >= this.nextLife) {
      this.lives += 1
      this.nextLife += 75000
      this.pushEvent('reward', 0, 64, COLORS.green, 1, 'EXTRA LIFE')
    }
  }

  private splitSpinner(enemy: Enemy): void {
    const living = this.enemies.reduce((count, other) => count + (other.dead ? 0 : 1), 0)
    const count = Math.min(SPINNER_CHILD_COUNT, MAX_LIVE_ENEMIES - living)
    for (let index = 0; index < count; index += 1) {
      const angle = enemy.angle + index / SPINNER_CHILD_COUNT * Math.PI * 2
      const child = this.spawnEnemy('spinner', enemy.x + Math.cos(angle) * 20 * this.unitsPerPixel, enemy.y + Math.sin(angle) * 20 * this.unitsPerPixel)
      child.childScale = SPINNER_CHILD_SCALE
      child.splitGeneration = 1
      child.radius *= SPINNER_CHILD_SCALE
      child.speed = enemy.speed * 1.2
      child.value = 50
      child.spawnTimer = SPINNER_CHILD_GRACE
      child.spawnGrace = SPINNER_CHILD_GRACE
      child.vx = Math.cos(angle) * 160
      child.vy = Math.sin(angle) * 160
    }
  }

  loseLife(): void {
    if (!this.player.alive || this.player.invulnerable > 0) return
    if (this.mode === 'survival') this.lives -= 1
    this.multiplier = 1
    this.geomTotal = 0
    this.kills = 0
    this.player.alive = false
    this.player.respawnTimer = 1.15
    this.endSuperWeapon()
    this.pushEvent('death', this.player.x, this.player.y, COLORS.white, 1, this.mode === 'deadline' || this.lives > 0 ? 'GRID BREACH' : 'GRID COLLAPSED')
  }

  spawnWave(): void {
    const nextWave = 1 + Math.floor(this.elapsed / 20)
    if (nextWave !== this.wave) {
      this.wave = nextWave
      this.pushEvent('wave', 0, 88, COLORS.gridHot, this.wave, `GRID LEVEL ${this.wave}`)
    }
    this.beatSyncPending = false
    sampleDifficulty(this.elapsed, this.difficulty)
    const cap = this.difficulty.cap
    const living = this.enemies.reduce((count, enemy) => count + (enemy.dead ? 0 : 1), 0)
    const interval = this.difficulty.interval
    const schedule = this.beat === null ? null : this.scheduleOnBeat(this.beat, interval)
    let batch = this.difficulty.batch
    // Downbeat landings open with a slightly bigger rush so each bar pulses.
    if (schedule?.landingIsDownbeat) batch = Math.min(8, batch + 1)
    // Later waves let part of the batch manifest inside the arena instead of
    // streaming in from the edges; blackholes stay edge-bound so their gravity
    // can never blindside the player.
    const manifestChance = clamp((this.elapsed - 40) / 160, 0, 0.3)
    this.spawnSequence += 1
    if (this.elapsed >= 32 && batch >= 2 && this.spawnSequence % 4 === 0) {
      const kind = this.wave % 3 === 0 ? 'spinner' : this.wave % 3 === 1 ? 'grunt' : 'weaver'
      const amount = Math.max(0, Math.min(batch, cap - living))
      const firstCount = this.elapsed >= 90 ? Math.ceil(amount / 2) : amount
      const anchor = this.spawnFormation(kind, firstCount)
      if (anchor && firstCount < amount) this.spawnFormation(kind, amount - firstCount, anchor)
    } else {
      for (let index = 0; index < batch && living + index < cap; index += 1) {
        const kind = this.pickEnemy()
        if (kind !== 'blackhole' && this.random() < manifestChance) this.spawnEnemyOnscreen(kind)
        else this.spawnEnemy(kind)
      }
    }
    this.spawnClock = schedule ? schedule.nextSpawnIn : interval * (0.78 + this.random() * 0.46)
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

  // Quantizes the pacing interval onto the music's eighth-note grid: the next
  // wave fires on the first grid point roughly `interval` seconds away, so the
  // legacy difficulty curve is preserved while spawns lock onto the beat.
  private scheduleOnBeat(beat: BeatState, interval: number): { nextSpawnIn: number; landingIsDownbeat: boolean } {
    const halfBeat = beat.secondsPerBeat * 0.5
    const halfBeats = Math.min(16, Math.max(1, Math.round(interval / halfBeat)))
    const nextSpawnIn = beat.nextBeatIn + (halfBeats - 1) * halfBeat
    // The wave lands (halfBeats - 1) half-beats past the upcoming boundary, so
    // only an odd count still hits a whole beat — and only every fourth of
    // those is a downbeat.
    const landingIsDownbeat =
      halfBeats % 2 === 1 && (((beat.nextBeatIndex + (halfBeats - 1) / 2) % 4) + 4) % 4 === 0
    return { nextSpawnIn, landingIsDownbeat }
  }

  pickEnemy(): EnemyKind {
    const poolSize = this.elapsed > 52 ? 7 : this.elapsed > 36 ? 6 : this.elapsed > 22 ? 5 : this.elapsed > 10 ? 4 : 3
    if (this.elapsed > 72 && this.random() < 0.15 && this.enemies.reduce((count, enemy) => count + Number(!enemy.dead && enemy.kind === 'blackhole'), 0) < 3) return 'blackhole'
    return ENEMY_SPAWN_POOL[Math.floor(this.random() * poolSize)]
  }

  // Slowly materializes an enemy somewhere inside the arena. The long grace
  // keeps it inert and harmless while its telegraph plays out; the generous
  // player berth keeps the reveal fair.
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

  spawnEnemy(kind: EnemyKind, x?: number, y?: number): Enemy {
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
    sampleDifficulty(this.elapsed, this.difficulty)
    const speedScale = this.difficulty.speed
    const baseSpeed = kind === 'wanderer' ? 84 : kind === 'grunt' ? 116 : kind === 'snake' ? 105 : kind === 'blackhole' ? 22 : 96
    const health = kind === 'blackhole' ? 14 : kind === 'repulsar' ? 3 : kind === 'snake' ? 2 : 1
    const segments: SnakeSegment[] = []
    const spawnAngle = kind === 'snake' ? Math.atan2(this.player.y - spawnY, this.player.x - spawnX) : 0
    if (kind === 'snake') {
      for (let index = 0; index < 9; index += 1) {
        const distance = (index + 1) * 19
        segments.push({ x: spawnX - Math.cos(spawnAngle) * distance, y: spawnY - Math.sin(spawnAngle) * distance, angle: spawnAngle })
      }
    }
    const enemy: Enemy = {
      kind,
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      angle: spawnAngle,
      radius: ENEMY_LOGICAL_RADIUS[kind] * this.unitsPerPixel,
      speed: baseSpeed * speedScale,
      speedScale,
      health,
      value: ENEMY_VALUE[kind],
      hitFlash: 0,
      age: 0,
      phase: this.random() * Math.PI * 2,
      spawnTimer: 0.45,
      spawnGrace: 0.45,
      dead: false,
      mass: 1,
      segments,
      selfDestruct: 0,
      dodgeTimer: 0,
      childScale: 1,
      splitGeneration: 0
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
      this.bullets[bulletCount] = bullet
      bulletCount += 1
    }
    this.bullets.length = bulletCount

    let enemyCount = 0
    for (const enemy of this.enemies) {
      if (enemy.dead || Math.abs(enemy.x) >= this.width * 0.72 || Math.abs(enemy.y) >= this.height * 0.78) continue
      this.enemies[enemyCount] = enemy
      enemyCount += 1
    }
    this.enemies.length = enemyCount
    this.enemyIndexDirty = true

    let supplyCount = 0
    for (const supply of this.supplies) {
      if (supply.dead) continue
      this.supplies[supplyCount] = supply
      supplyCount += 1
    }
    this.supplies.length = supplyCount

    let allyCount = 0
    for (const ally of this.allies) {
      if (ally.life <= 0) continue
      this.allies[allyCount] = ally
      allyCount += 1
    }
    this.allies.length = allyCount

    let geomCount = 0
    for (const geom of this.geoms) {
      if (geom.dead) continue
      this.geoms[geomCount] = geom
      geomCount += 1
    }
    this.geoms.length = geomCount
  }

  pushEvent(kind: WorldEventKind, x: number, y: number, color: string, amount: number, text: string, weight = 0, angle?: number): void {
    this.events.push({ kind, x, y, color, amount, text, weight, angle })
  }

  consumeEvents(): WorldEvent[] {
    const result = this.events
    this.events = []
    return result
  }
}
