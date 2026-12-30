// Wave director and formation choreography extracted from GeometryWorld.
// Owns beat-synced wave scheduling, set-piece formations, rocket wall sweeps,
// mutator outbreaks, and onscreen spawn placement without coupling to combat physics.

import type { BeatState } from './core-types.ts'
import { sampleDifficulty, type Difficulty } from './progression.ts'
import { clamp } from './simulation-math.ts'
import type { Enemy, EnemyKind, Player } from './simulation-types.ts'

export const MAX_LIVE_ENEMIES = 115
export const SPAWN_MIN_DISTANCE = 240
export const ONSCREEN_SPAWN_GRACE = 0.95
export const SPAWN_MIN_DISTANCE_ONSCREEN = 340
export const ONSCREEN_SPAWN_MARGIN = 110
const ONSCREEN_SPAWN_ATTEMPTS = 8
const ENEMY_SPAWN_POOL: readonly EnemyKind[] = [
  'wanderer', 'grunt', 'grunt', 'weaver', 'spinner', 'snake', 'rocket', 'repulsar', 'mutator'
]

export interface WaveDirectorContext {
  readonly width: number
  readonly height: number
  readonly unitsPerPixel: number
  readonly elapsed: number
  readonly wave: number
  readonly beat: BeatState | null
  readonly player: Player
  readonly enemies: Enemy[]
  readonly difficulty: Difficulty
  readonly onEnemyBatch?: (first: number, sequence: number) => void
  beatSyncPending: boolean
  spawnSequence: number
  setPieceCursor: number
  formationIndex: number
  spawnClock: number
  random(): number
  difficultyClock(): number
  livingEnemyCount(): number
  spawnEnemy(kind: EnemyKind, x?: number, y?: number, allowArmor?: boolean): Enemy
  pickEnemy(): EnemyKind
  spawnRocketWallSweep(requested: number, sideOverride?: number): Enemy[]
  spawnMutatorOutbreak(available?: number): void
  spawnEnemyOnscreen(kind: EnemyKind): Enemy
}

export function spawnWaveBatch(ctx: WaveDirectorContext): void {
  const first = ctx.enemies.length
  const waveClock = ctx.difficultyClock()
  ctx.beatSyncPending = false
  sampleDifficulty(waveClock, ctx.difficulty)
  const living = ctx.livingEnemyCount()
  const available = Math.max(0, ctx.difficulty.cap - living)
  const interval = ctx.difficulty.interval
  const schedule = ctx.beat === null ? null : scheduleOnBeat(ctx.beat, interval)

  let batch = ctx.difficulty.batch
  if (schedule?.landingIsDownbeat) batch = Math.min(10, batch + 1)
  const manifestChance = clamp((waveClock - 34) / 140, 0, 0.32)
  ctx.spawnSequence += 1

  // Choreographed canonical Geometry Wars set-pieces every 5th wave after 18s!
  if (waveClock >= 18 && ctx.spawnSequence % 5 === 0 && available >= 4) {
    const piece = ctx.setPieceCursor++ % 6
    if (piece === 0) {
      spawnFourCornerRush(ctx, ctx.wave % 2 === 0 ? 'spinner' : 'grunt', Math.min(3, Math.max(2, Math.floor(batch / 2))), available)
    } else if (piece === 1 && waveClock >= 35) {
      ctx.spawnRocketWallSweep(Math.min(available, 11, Math.max(7, batch + 4)))
    } else if (piece === 2) {
      spawnPerimeterRing(ctx, ctx.wave % 2 === 0 ? 'weaver' : 'grunt', Math.min(available, 10, Math.max(6, batch + 2)))
    } else if (piece === 3 && waveClock >= 60) {
      spawnTwinBlackholes(ctx)
    } else if (piece === 4 && waveClock >= 65) {
      ctx.spawnMutatorOutbreak(available)
    } else if (piece === 5 && waveClock >= 65) {
      spawnFormation(ctx, 'repulsar', Math.min(4, Math.max(2, Math.floor(batch / 2))))
    } else if (waveClock >= 35) {
      const snakes = Math.min(3, Math.max(2, Math.floor(ctx.wave / 3) + 1))
      for (let s = 0; s < Math.min(snakes, available); s += 1) ctx.spawnEnemy('snake')
    } else {
      spawnFourCornerRush(ctx, 'grunt', 2, available)
    }
  } else if (waveClock >= 72 && ctx.spawnSequence % 8 === 0 && available >= 3 && ctx.difficulty.phase !== 'breather') {
    spawnCrossfire(ctx, Math.min(available, batch), waveClock)
  } else if (waveClock >= 28 && batch >= 2 && ctx.spawnSequence % 4 === 0) {
    const kind = ctx.wave % 3 === 0 ? 'spinner' : ctx.wave % 3 === 1 ? 'grunt' : 'weaver'
    const amount = Math.min(batch, available)
    const firstCount = waveClock >= 90 ? Math.ceil(amount / 2) : amount
    const anchor = spawnFormation(ctx, kind, firstCount)
    if (anchor && firstCount < amount) spawnFormation(ctx, kind, amount - firstCount, anchor)
  } else {
    let remaining = available
    for (let index = 0; index < batch && remaining > 0; index += 1) {
      const kind = ctx.pickEnemy()
      if (kind === 'rocket') {
        remaining -= ctx.spawnRocketWallSweep(Math.min(5, remaining)).length
      } else {
        if (kind !== 'blackhole' && ctx.random() < manifestChance) ctx.spawnEnemyOnscreen(kind)
        else ctx.spawnEnemy(kind)
        remaining -= 1
      }
    }
  }
  ctx.spawnClock = schedule ? schedule.nextSpawnIn : interval * (0.78 + ctx.random() * 0.44)
  if (first < ctx.enemies.length) ctx.onEnemyBatch?.(first, ctx.spawnSequence)
}

function spawnCrossfire(ctx: WaveDirectorContext, count: number, clock: number): void {
  const pattern = ctx.formationIndex++ % 4
  const delay = Math.max(0.24, 0.78 - (clock - 72) * 0.002)
  const first = Math.ceil(count / 2)
  let anchor: Enemy | null
  let support: EnemyKind
  let remaining: number
  if (pattern === 0) {
    anchor = ctx.spawnEnemy('snake')
    support = 'pouncer'
    remaining = Math.min(3, count - 1)
  } else if (pattern === 1) {
    const start = ctx.enemies.length
    anchor = spawnFormation(ctx, 'flanker', first)
    for (let i = start; i < ctx.enemies.length; i++) ctx.enemies[i].phase = (i - start) % 2 * Math.PI
    support = 'interceptor'
    remaining = count - first
  } else if (pattern === 2) {
    anchor = spawnFormation(ctx, 'repulsar', Math.min(3, first))
    support = 'grunt'
    remaining = count - Math.min(3, first)
  } else {
    anchor = ctx.enemies.find(enemy => enemy.kind === 'blackhole' && !enemy.dead) ?? spawnEnemyOnscreenPos(ctx, 'blackhole')
    support = 'weaver'
    remaining = count - 1
  }
  const start = ctx.enemies.length
  spawnFormation(ctx, support, remaining, pattern === 3 ? undefined : anchor ?? undefined)
  for (let i = start; i < ctx.enemies.length; i++) {
    const enemy = ctx.enemies[i]
    enemy.spawnGrace = enemy.spawnTimer = 0.7 + delay + (i - start) * 0.08
  }
}

export function spawnRocketWallSweepFormation(ctx: WaveDirectorContext, requested: number, sideOverride?: number): Enemy[] {
  const living = ctx.enemies.reduce((count, other) => count + Number(!other.dead), 0)
  const count = Math.min(requested, MAX_LIVE_ENEMIES - living)
  if (count <= 0) return []
  const side = sideOverride ?? Math.floor(ctx.random() * 4)
  const halfW = ctx.width * 0.5 - 24
  const halfH = ctx.height * 0.5 - 24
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
    if ((rx - ctx.player.x) ** 2 + (ry - ctx.player.y) ** 2 < (130 * ctx.unitsPerPixel) ** 2) continue
    const rocket = ctx.spawnEnemy('rocket', rx, ry, false)
    rocket.angle = angle
    rocket.spawnGrace = rocket.spawnTimer = 0.68
    spawned.push(rocket)
  }
  return spawned
}

export function spawnMutatorOutbreakFormation(ctx: WaveDirectorContext, available = MAX_LIVE_ENEMIES): void {
  const living = ctx.enemies.reduce((count, other) => count + Number(!other.dead), 0)
  const count = Math.min(8, available, MAX_LIVE_ENEMIES - living)
  if (count < 2) return
  spawnEnemyOnscreenPos(ctx, 'mutator')
  spawnEnemyOnscreenPos(ctx, 'mutator')
  for (let i = 0; i < count - 2; i += 1) {
    ctx.spawnEnemy(i % 2 === 0 ? 'wanderer' : 'grunt', undefined, undefined, false)
  }
}

function spawnFourCornerRush(ctx: WaveDirectorContext, kind: EnemyKind, perCorner: number, remaining: number): void {
  const hw = ctx.width * 0.5 - 32
  const hh = ctx.height * 0.5 - 32
  const corners: readonly (readonly [number, number])[] = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
  for (const [cx, cy] of corners) {
    if ((cx - ctx.player.x) ** 2 + (cy - ctx.player.y) ** 2 < SPAWN_MIN_DISTANCE ** 2) continue
    for (let i = 0; i < perCorner; i += 1) {
      if (remaining <= 0) return
      const jitterX = (ctx.random() - 0.5) * 48
      const jitterY = (ctx.random() - 0.5) * 48
      const enemy = ctx.spawnEnemy(kind, cx + jitterX, cy + jitterY, false)
      enemy.spawnGrace = enemy.spawnTimer = 0.72
      remaining -= 1
    }
  }
}

function spawnPerimeterRing(ctx: WaveDirectorContext, kind: EnemyKind, count: number): void {
  const ringRadius = Math.min(ctx.width, ctx.height) * 0.36
  const maxX = ctx.width * 0.5 - 36
  const maxY = ctx.height * 0.5 - 36
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + ctx.elapsed * 0.3
    const x = clamp(ctx.player.x + Math.cos(angle) * ringRadius, -maxX, maxX)
    const y = clamp(ctx.player.y + Math.sin(angle) * ringRadius, -maxY, maxY)
    if ((x - ctx.player.x) ** 2 + (y - ctx.player.y) ** 2 < (SPAWN_MIN_DISTANCE * 0.85) ** 2) continue
    const enemy = ctx.spawnEnemy(kind, x, y, false)
    enemy.spawnGrace = enemy.spawnTimer = ONSCREEN_SPAWN_GRACE
  }
}

function spawnTwinBlackholes(ctx: WaveDirectorContext): void {
  const existing = ctx.enemies.reduce((count, e) => count + Number(!e.dead && e.kind === 'blackhole'), 0)
  if (existing >= 2) return
  const offsetX = ctx.width * 0.28
  const offsetY = ctx.height * 0.24
  const spots: readonly (readonly [number, number])[] = [[-offsetX, offsetY], [offsetX, -offsetY]]
  for (const [sx, sy] of spots) {
    if ((sx - ctx.player.x) ** 2 + (sy - ctx.player.y) ** 2 < SPAWN_MIN_DISTANCE ** 2) continue
    const bh = ctx.spawnEnemy('blackhole', sx, sy, false)
    bh.spawnGrace = bh.spawnTimer = 0.9
  }
}

export function spawnFormation(ctx: WaveDirectorContext, kind: EnemyKind, requested: number, opposite?: Enemy): Enemy | null {
  const living = ctx.enemies.reduce((count, enemy) => count + (enemy.dead ? 0 : 1), 0)
  const count = Math.min(requested, MAX_LIVE_ENEMIES - living)
  if (count <= 0) return null
  const safeOpposite = opposite && (opposite.x + ctx.player.x) ** 2 + (opposite.y + ctx.player.y) ** 2 >= SPAWN_MIN_DISTANCE ** 2
  const anchor = safeOpposite ? ctx.spawnEnemy(kind, -opposite.x, -opposite.y) : ctx.spawnEnemy(kind)
  const verticalEdge = Math.abs(anchor.x) > ctx.width * 0.5
  const halfSpan = (verticalEdge ? ctx.height : ctx.width) * 0.5 - 40
  const spacing = Math.min(44 * ctx.unitsPerPixel, halfSpan * 2 / Math.max(1, count - 1))
  const center = clamp(verticalEdge ? anchor.y : anchor.x, -halfSpan + spacing * (count - 1) * 0.5, halfSpan - spacing * (count - 1) * 0.5)
  for (let index = 0; index < count; index += 1) {
    const along = center + (index - (count - 1) * 0.5) * spacing
    const x = verticalEdge ? anchor.x : along
    const y = verticalEdge ? along : anchor.y
    const safe = (x - ctx.player.x) ** 2 + (y - ctx.player.y) ** 2 >= SPAWN_MIN_DISTANCE ** 2
    const enemy = index === 0 ? anchor : safe ? ctx.spawnEnemy(kind, x, y) : ctx.spawnEnemy(kind)
    if (safe) {
      enemy.x = x
      enemy.y = y
    }
    enemy.spawnGrace = enemy.spawnTimer = 0.7
  }
  return anchor
}

function scheduleOnBeat(beat: BeatState, interval: number): { nextSpawnIn: number; landingIsDownbeat: boolean } {
  const halfBeat = beat.secondsPerBeat * 0.5
  const halfBeats = Math.min(16, Math.max(1, Math.round(interval / halfBeat)))
  const nextSpawnIn = beat.nextBeatIn + (halfBeats - 1) * halfBeat
  const landingIsDownbeat =
    halfBeats % 2 === 1 && (((beat.nextBeatIndex + (halfBeats - 1) / 2) % 4) + 4) % 4 === 0
  return { nextSpawnIn, landingIsDownbeat }
}

export function pickEnemyKind(ctx: WaveDirectorContext): EnemyKind {
  const waveClock = ctx.difficultyClock()
  const poolSize =
    waveClock >= 65 ? 9 :
    waveClock >= 50 ? 8 :
    waveClock >= 35 ? 7 :
    waveClock >= 24 ? 5 :
    waveClock >= 15 ? 4 : 3
  if (waveClock >= 55 && ctx.random() < 0.14 && ctx.enemies.reduce((count, enemy) => count + Number(!enemy.dead && enemy.kind === 'blackhole'), 0) < 3) return 'blackhole'
  if (waveClock > 72 && ctx.random() < 0.26) {
    return ctx.random() < 1 / 3 ? 'flanker' : ctx.random() < 0.5 ? 'interceptor' : 'pouncer'
  }
  return ENEMY_SPAWN_POOL[Math.floor(ctx.random() * poolSize)]
}

export function spawnEnemyOnscreenPos(ctx: WaveDirectorContext, kind: EnemyKind): Enemy {
  const halfWidth = ctx.width * 0.5 - ONSCREEN_SPAWN_MARGIN
  const halfHeight = ctx.height * 0.5 - ONSCREEN_SPAWN_MARGIN
  for (let attempt = 0; attempt < ONSCREEN_SPAWN_ATTEMPTS; attempt += 1) {
    const spawnX = (ctx.random() - 0.5) * halfWidth * 2
    const spawnY = (ctx.random() - 0.5) * halfHeight * 2
    const dx = spawnX - ctx.player.x
    const dy = spawnY - ctx.player.y
    if (dx * dx + dy * dy >= SPAWN_MIN_DISTANCE_ONSCREEN * SPAWN_MIN_DISTANCE_ONSCREEN) {
      const enemy = ctx.spawnEnemy(kind, spawnX, spawnY)
      enemy.spawnTimer = ONSCREEN_SPAWN_GRACE
      enemy.spawnGrace = ONSCREEN_SPAWN_GRACE
      return enemy
    }
  }
  return ctx.spawnEnemy(kind)
}
