// Combat-scene vector & fleet entity renderer extracted from GameApp.
// Draws exhaust, projectiles, lightning arcs, enemies, bosses, pickups,
// drones, turrets, mines, singularities, shields, and the player ship.

import type { AircraftLayer } from './aircraft.ts'
import { BUILD_GOLD, BUILD_TEAL, SLIP_BANK_TIME } from './airframe.ts'
import { drawAirframe, type AirframeTravelArt } from './airframe-art.ts'
import { drawBoss, drawBossBullets, drawBossOpaqueMasks } from './boss-art.ts'
import { CHRONO_RADIUS, CLOSE_DISTANCE, FOCUS_DISTANCE } from './boss-run.ts'
import { parseHexRgb } from './color.ts'
import type { Vector } from './core-types.ts'
import {
  ALLY_ART,
  COLORS,
  COMBAT_ART_SCALE,
  ENEMY_ARMOR_ART,
  ENEMY_ART_COLOR,
  ENEMY_ART_RADIUS,
  EXHAUST_ART,
  GEOM_ART,
  LIGHTNING_ART,
  MISSILE_ART,
  MUTATED_ART,
  PROJECTILE_ART,
  REPULSAR_SHIELD_ART,
  STROKES,
  SUPPORT_ART,
  SUPER_EVENT_ART,
  SUPER_WEAPON_ART,
  WEAPON_PICKUP_ART,
  WEAPON_PICKUP_STYLE
} from './design-tokens.ts'
import type { FireworkEffects } from './effects.ts'
import { drawEvolution } from './evolution-art.ts'
import type { ExhaustEmitter } from './exhaust.ts'
import {
  FIGHTER_GLOW_COLOR,
  FIGHTER_HULL_COLOR,
  FIGHTER_INNER_PATH,
  FIGHTER_INNER_STROKE,
  FIGHTER_OUTER_PATH,
  FIGHTER_OUTER_STROKE
} from './fighter-shape.ts'
import { CORES } from './flight-core.ts'
import { drawFlightEvent } from './flight-event-art.ts'
import type { FrameOptions } from './gl-surface.ts'
import type { VectorRenderer } from './renderer.ts'
import {
  BLACKHOLE_ERUPT_MASS,
  CONTACT_RADIUS_SCALE,
  clamp,
  snakeSegmentRadius,
  type GeometryWorld
} from './simulation.ts'
import type {
  Ally,
  Bullet,
  Enemy,
  FriendlySingularity,
  Geom,
  Mine,
  Supply,
  Turret,
  WeaponPickup,
  Wingman
} from './simulation-types.ts'
import {
  COAST,
  FACET,
  MONO,
  PAPER,
  PIXEL,
  STARDUST,
  drawBossMaterial,
  drawPilotFaces,
  drawPixelEnemy,
  drawPixelPilot,
  gemstone,
  type Era,
  type EraDeck
} from './visual-era.ts'

const OVERLOAD_ICON_FLAT: readonly number[] = [2, 11, -5, -1, 1, -1, -2, -11, 7, 3, 1, 3]
const LIGHTNING_ICON_FLAT: readonly number[] = [3, 10, -4, 1, 2, 1, -4, -10]
const RICOCHET_ICON_FLAT: readonly number[] = [-8, -6, 6, -1, -6, 4, 8, 8]
const SHIELD_ICON_FLAT: readonly number[] = [-9, 8, 9, 8, 8, -2, 0, -10, -8, -2]
const REPULSAR_SHELL_FLAT: readonly number[] = [0.78, 0.56, -0.35, 0.84, -0.95, 0.34, -0.52, 0, -0.95, -0.34, -0.35, -0.84, 0.78, -0.56, 0.36, 0]
const ROCKET_HULL_FLAT: readonly number[] = [1.28, 0, 0.25, 0.34, -0.55, 0.76, -0.92, 0.56, -0.58, 0.22, -0.86, 0, -0.58, -0.22, -0.92, -0.56, -0.55, -0.76, 0.25, -0.34]
const MISSILE_CONTRAIL_ALPHAS: readonly number[] = [0.42, 0.24, 0.14, 0.08]

function makeRegularPolygon(sides: number): readonly number[] {
  const points: number[] = []
  for (let index = 0; index < sides; index += 1) {
    const angle = index / sides * Math.PI * 2
    points.push(Math.cos(angle), Math.sin(angle))
  }
  return points
}

const POLY_3 = makeRegularPolygon(3)
const POLY_4 = makeRegularPolygon(4)
const POLY_6 = makeRegularPolygon(6)
const POLY_8 = makeRegularPolygon(8)

const PACKED_WHITE = parseHexRgb(COLORS.white)
const PACKED_CYAN = parseHexRgb(COLORS.cyan)
const PACKED_GOLD = parseHexRgb(COLORS.gold)
const PACKED_BULLET_GLOW = parseHexRgb(PROJECTILE_ART.bulletGlow)
const PACKED_EXHAUST_HOT = parseHexRgb(EXHAUST_ART.hot)
const PACKED_EXHAUST_GOLD = parseHexRgb(EXHAUST_ART.gold)
const PACKED_EXHAUST_EMBER = parseHexRgb(EXHAUST_ART.ember)
const PACKED_MUTATED = parseHexRgb(MUTATED_ART.color)
const PACKED_REPULSAR_SHIELD = parseHexRgb(REPULSAR_SHIELD_ART.color)
const PACKED_REPULSAR_CORE = parseHexRgb(REPULSAR_SHIELD_ART.core)
const PACKED_ENEMY_COLORS: Readonly<Record<keyof typeof ENEMY_ART_COLOR, number>> = {
  wanderer: parseHexRgb(ENEMY_ART_COLOR.wanderer),
  grunt: parseHexRgb(ENEMY_ART_COLOR.grunt),
  weaver: parseHexRgb(ENEMY_ART_COLOR.weaver),
  spinner: parseHexRgb(ENEMY_ART_COLOR.spinner),
  flanker: parseHexRgb(ENEMY_ART_COLOR.flanker),
  pouncer: parseHexRgb(ENEMY_ART_COLOR.pouncer),
  interceptor: parseHexRgb(ENEMY_ART_COLOR.interceptor),
  snake: parseHexRgb(ENEMY_ART_COLOR.snake),
  rocket: parseHexRgb(ENEMY_ART_COLOR.rocket),
  repulsar: parseHexRgb(ENEMY_ART_COLOR.repulsar),
  blackhole: parseHexRgb(ENEMY_ART_COLOR.blackhole),
  mutator: parseHexRgb(ENEMY_ART_COLOR.mutator),
  proton: parseHexRgb(ENEMY_ART_COLOR.proton)
}

const MUTATOR_UNIT_COS = new Float64Array(10)
const MUTATOR_UNIT_SIN = new Float64Array(10)
for (let i = 0; i < 10; i += 1) {
  const a = i * Math.PI * 0.2
  MUTATOR_UNIT_COS[i] = Math.cos(a)
  MUTATOR_UNIT_SIN[i] = Math.sin(a)
}
const MUTATOR_JITTER_COS_STEP = Math.cos(4.7)
const MUTATOR_JITTER_SIN_STEP = Math.sin(4.7)

function fighterFlat(points: readonly { forward: number; side: number }[]): number[] {
  const flat: number[] = []
  for (const point of points) flat.push(point.forward, point.side)
  return flat
}

const FIGHTER_OUTER_FLAT = fighterFlat(FIGHTER_OUTER_PATH)
const FIGHTER_INNER_FLAT = fighterFlat(FIGHTER_INNER_PATH)

const MISSILE_HULL_FLAT: readonly number[] = [
  MISSILE_ART.noseForward, 0,
  MISSILE_ART.noseShoulderForward, MISSILE_ART.noseShoulderSide,
  MISSILE_ART.bodyForward, MISSILE_ART.bodySide,
  MISSILE_ART.tailForward, MISSILE_ART.tailSide,
  MISSILE_ART.capForward, MISSILE_ART.capSide,
  MISSILE_ART.capForward, -MISSILE_ART.capSide,
  MISSILE_ART.tailForward, -MISSILE_ART.tailSide,
  MISSILE_ART.bodyForward, -MISSILE_ART.bodySide,
  MISSILE_ART.noseShoulderForward, -MISSILE_ART.noseShoulderSide
]

const MISSILE_FIN_PORT: readonly number[] = [
  MISSILE_ART.finRootForward, MISSILE_ART.finRootSide,
  MISSILE_ART.finTipForward, MISSILE_ART.finTipSide,
  MISSILE_ART.finTrailForward, MISSILE_ART.finTrailSide
]

const MISSILE_FIN_STARBOARD: readonly number[] = [
  MISSILE_ART.finRootForward, -MISSILE_ART.finRootSide,
  MISSILE_ART.finTipForward, -MISSILE_ART.finTipSide,
  MISSILE_ART.finTrailForward, -MISSILE_ART.finTrailSide
]

export interface CombatRenderContext {
  readonly world: GeometryWorld
  readonly effects: FireworkEffects
  readonly exhaust: ExhaustEmitter
  readonly fleet: AircraftLayer
  readonly frameOptions: FrameOptions
  readonly eras: EraDeck
  readonly era: Era
  readonly bossEra: Era
  readonly compactArt: boolean
  readonly qualityTier: number
  readonly unitsPerCssPixel: number
  readonly time: number
  readonly refitTimer: number
  readonly refitSystem: number
  readonly flightArt: AirframeTravelArt
  drawSpawnTelegraph?(renderer: VectorRenderer, enemy: Enemy): void
  drawWeaponPickup?(renderer: VectorRenderer, pickup: WeaponPickup): void
}

const pathScratch: number[] = []

function rotateFlat(flat: readonly number[], x: number, y: number, angle: number, scale: number): number[] {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  pathScratch.length = flat.length
  for (let index = 0; index < flat.length; index += 2) {
    const px = flat[index] * scale
    const py = flat[index + 1] * scale
    pathScratch[index] = x + px * cos - py * sin
    pathScratch[index + 1] = y + px * sin + py * cos
  }
  return pathScratch
}

export function renderCombatEffects(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  renderer.setBlendMode('additive')
  renderExhaust(ctx, renderer)
  ctx.effects.render(renderer, ctx.time, ctx.qualityTier)
  const dense = ctx.world.build && ctx.world.bullets.length > 72
  const fleet = ctx.frameOptions.aircraft
  if (fleet) {
    const busy = ctx.world.incomingShots.length > 0
    for (const bullet of ctx.world.bullets) {
      if (bullet.kind === 'bullet' && !bullet.drone) fleet.tracer(bullet, Boolean(dense), busy)
      else drawBullet(ctx, renderer, bullet)
    }
  } else {
    renderer.emitStandardBullets(
      ctx.world.bullets,
      PROJECTILE_ART.bulletTail * (ctx.era <= PIXEL ? 0.44 : dense ? 0.65 : 1),
      PROJECTILE_ART.coreWidth * (ctx.era <= PIXEL ? 1.8 : 1.35),
      PACKED_BULLET_GLOW,
      PACKED_CYAN,
      dense ? 142 : ctx.world.incomingShots.length ? 180 : 250,
      0.88,
      (bullet) => drawBullet(ctx, renderer, bullet)
    )
  }
  drawLightningArcs(ctx, renderer)
  if (ctx.world.build && ctx.world.player.alive) highlightContacts(ctx, renderer)
  // Keep incoming rounds legible over sparks, pickups and friendly fire.
  drawBossBullets(renderer, ctx.world.incomingShots, ctx.world.elapsed)
}

function highlightContacts(ctx: CombatRenderContext, r: VectorRenderer): void {
  const p = ctx.world.player
  if (p.invulnerable > 0) return
  // Match the collision circles, including detached serpent segments. Only
  // close threats need the contrasting edge, never a harmless boss turret.
  r.setWidth(1.2 * ctx.unitsPerCssPixel)
  r.setColor('#ff6659', 220)
  const rangeSq = (76 * ctx.unitsPerCssPixel) ** 2
  for (const e of ctx.world.enemies) {
    if (e.dead || e.spawnTimer > 0) continue
    if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < rangeSq) r.ring(e.x, e.y, e.radius * CONTACT_RADIUS_SCALE, 16)
    for (let i = 0; i < e.segments.length; i++) {
      const part = e.segments[i]
      if ((part.x - p.x) ** 2 + (part.y - p.y) ** 2 < rangeSq) {
        r.ring(part.x, part.y, snakeSegmentRadius(e.segments.length, i) * CONTACT_RADIUS_SCALE, 12)
      }
    }
  }
  const boss = ctx.world.expedition?.boss
  if (boss?.kind === 'lance' && boss.phase === 'strike') r.ring(boss.x, boss.y, boss.radius, 32)
}

function renderExhaust(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  const exhaust = ctx.exhaust
  const sparks = exhaust.sparks
  for (let index = 0; index < exhaust.count; index += 1) {
    const spark = sparks[index]
    const life = spark.life / spark.duration
    const tail = 0.032 + life * 0.024
    const packed = life > 0.74 ? PACKED_EXHAUST_HOT : life > 0.35 ? PACKED_EXHAUST_GOLD : PACKED_EXHAUST_EMBER
    if (ctx.era === PAPER && ctx.frameOptions.aircraft) {
      if (life > 0.45 && !(index & 1)) {
        renderer.setPackedColor(PACKED_WHITE, life * 86)
        renderer.setWidth(spark.width)
        renderer.segment(spark.x, spark.y, spark.x - spark.vx * 0.024, spark.y - spark.vy * 0.024)
      }
      continue
    }
    renderer.setPackedColor(packed, (life * 240) | 0)
    if (ctx.era <= PIXEL) {
      const size = spark.width * (1.7 + life * 1.5)
      renderer.rectFill(spark.x - size / 2, spark.y - size / 2, size, size)
    } else {
      renderer.spark(spark.x, spark.y, spark.x - spark.vx * tail, spark.y - spark.vy * tail, spark.width * (2.2 + life * 2.2), 0.72)
    }
  }
  if (exhaust.strength > 0 && (!ctx.frameOptions.aircraft || ctx.era < COAST)) {
    const jet = (16 + Math.sin(ctx.time * 54) * 3) * (1 + exhaust.boost * 1.15) * exhaust.strength * ctx.unitsPerCssPixel
    renderer.setPackedColor(PACKED_EXHAUST_GOLD, (exhaust.strength * 240) | 0)
    renderer.spark(
      exhaust.x, exhaust.y,
      exhaust.x - exhaust.directionX * jet, exhaust.y - exhaust.directionY * jet,
      (6.4 + exhaust.boost * 3.5) * ctx.unitsPerCssPixel, 0.92
    )
    renderer.setPackedColor(PACKED_EXHAUST_HOT, (exhaust.strength * 220) | 0)
    renderer.glowOrb(exhaust.x, exhaust.y, (8 + exhaust.boost * 5) * ctx.unitsPerCssPixel, 0.35, 0.95)
  }
}

function drawBullet(ctx: CombatRenderContext, renderer: VectorRenderer, bullet: Bullet): void {
  if (bullet.drone) {
    if (ctx.frameOptions.aircraft) {
      ctx.fleet.missile(bullet)
      renderer.setColor(CORES.hive.color, 190)
      renderer.spark(bullet.x, bullet.y, bullet.x - 22 * Math.cos(bullet.angle), bullet.y - 22 * Math.sin(bullet.angle), 4, 0.7)
      return
    }
    renderer.setColor(CORES.hive.color, 240)
    renderer.setWidth(2.2)
    renderer.neonPolygon(POLY_3, bullet.x, bullet.y, 9, bullet.angle, 0.84)
    renderer.spark(bullet.x, bullet.y, bullet.x - 22 * Math.cos(bullet.angle), bullet.y - 22 * Math.sin(bullet.angle), 4, 0.7)
    return
  }
  if (bullet.kind === 'aux' || bullet.kind === 'pulse' || bullet.kind === 'echo') {
    const aux = bullet.kind === 'aux'
    const dx = Math.cos(bullet.angle), dy = Math.sin(bullet.angle)
    const heavy = aux && ctx.world.build?.fire === 3
    const beam = bullet.kind === 'echo' && ctx.world.build?.frame === 'lance'
    const tail = aux ? (heavy ? 9 : 12) : beam ? Math.min(94, Math.max(12, (1.05 - bullet.life) * 1000)) : 26
    renderer.setColor(bullet.kind === 'pulse' ? BUILD_TEAL : BUILD_GOLD, ctx.world.bullets.length > 72 ? 150 : 231)
    renderer.spark(bullet.x, bullet.y, bullet.x - dx * tail, bullet.y - dy * tail, heavy ? 5.2 : aux ? 3.5 : 5, 0.84)
    return
  }
  if (bullet.kind === 'missile') {
    drawMissile(ctx, renderer, bullet)
    return
  }
  if (bullet.kind === 'bullet') {
    let fx: number
    let fy: number
    const speedSq = bullet.vx * bullet.vx + bullet.vy * bullet.vy
    if (speedSq > 1) {
      const inv = 1 / Math.sqrt(speedSq)
      fx = bullet.vx * inv
      fy = bullet.vy * inv
    } else {
      fx = Math.cos(bullet.angle)
      fy = Math.sin(bullet.angle)
    }
    const tail = PROJECTILE_ART.bulletTail
    renderer.setPackedColor(bullet.source === 'ally' ? PACKED_CYAN : PACKED_BULLET_GLOW, 250)
    renderer.spark(bullet.x + fx * 3, bullet.y + fy * 3, bullet.x - fx * tail, bullet.y - fy * tail, PROJECTILE_ART.coreWidth * 1.35, 0.88)
    return
  }
  const forwardX = Math.cos(bullet.angle)
  const forwardY = Math.sin(bullet.angle)
  if (ctx.world.incomingShots.length && (bullet.kind === 'shard' || bullet.kind === 'ricochet')) {
    renderer.setColor(COLORS.cyan, 150)
    renderer.spark(bullet.x, bullet.y, bullet.x - forwardX * 14, bullet.y - forwardY * 14, 3.6, 0.82)
    return
  }
  if (bullet.kind === 'cluster') {
    const r = bullet.radius * 1.45
    renderer.setColor(WEAPON_PICKUP_ART.split, 240)
    renderer.setWidth(2.8)
    renderer.neonPolygon(POLY_6, bullet.x, bullet.y, r, ctx.time * 7 + bullet.angle, 0.9)
    renderer.setPackedColor(PACKED_GOLD, 235)
    renderer.glowOrb(bullet.x, bullet.y, r * 1.35, 0.45, 0.95)
    renderer.spark(bullet.x - forwardX * 4, bullet.y - forwardY * 4, bullet.x - forwardX * 22, bullet.y - forwardY * 22, 6.2, 0.85)
    return
  }
  if (bullet.kind === 'shard') {
    const tailX = bullet.x - forwardX * 19
    const tailY = bullet.y - forwardY * 19
    renderer.setColor(WEAPON_PICKUP_ART.split, 250)
    renderer.spark(bullet.x + forwardX * 4, bullet.y + forwardY * 4, tailX, tailY, 6.8, 0.94)
    if (ctx.qualityTier >= 1) {
      renderer.setPackedColor(PACKED_GOLD, 235)
      renderer.glowOrb(bullet.x, bullet.y, 6.5, 0.3, 0.95)
    }
    return
  }
  if (bullet.kind === 'ricochet') {
    const tailX = bullet.x - forwardX * 30
    const tailY = bullet.y - forwardY * 30
    renderer.setColor(WEAPON_PICKUP_ART.ricochet, 250)
    renderer.spark(bullet.x + forwardX * 5, bullet.y + forwardY * 5, tailX, tailY, 8.2, 0.94)
    if (ctx.qualityTier >= 2) {
      renderer.setWidth(2.4)
      renderer.setPackedColor(PACKED_WHITE, 240)
      renderer.neonPolygon(POLY_4, bullet.x, bullet.y, 5.2, bullet.angle, 0.96)
    } else {
      renderer.setPackedColor(PACKED_WHITE, 235)
      renderer.glowOrb(bullet.x, bullet.y, 6.5, 0.25, 0.95)
    }
    return
  }
  const tailX = bullet.x - forwardX * PROJECTILE_ART.overloadTail
  const tailY = bullet.y - forwardY * PROJECTILE_ART.overloadTail
  renderer.setColor(PROJECTILE_ART.overloadGlow, 248)
  renderer.spark(bullet.x + forwardX * 4, bullet.y + forwardY * 4, tailX, tailY, 9.5, 0.92)
  renderer.setColor(PROJECTILE_ART.overloadAccent, 210)
  renderer.glowOrb(bullet.x, bullet.y, 11, 0.5, 0.85)
}

function drawMissile(ctx: CombatRenderContext, renderer: VectorRenderer, bullet: Bullet): void {
  const forwardX = Math.cos(bullet.angle)
  const forwardY = Math.sin(bullet.angle)
  const x = bullet.x
  const y = bullet.y
  if (ctx.frameOptions.aircraft) {
    ctx.fleet.missile(bullet)
    const tail = 14 + 3 * Math.sin(ctx.time * 46 + x * 0.37 + y * 0.73)
    renderer.setColor(ctx.era === PAPER ? COLORS.white : MISSILE_ART.flame, 235)
    renderer.spark(x - forwardX * 13, y - forwardY * 13, x - forwardX * (15 + tail), y - forwardY * (15 + tail), 6.8, 0.89)
    if (!ctx.compactArt) {
      renderer.setAlpha(94)
      renderer.spark(x - forwardX * 21, y - forwardY * 21, x - forwardX * (35 + tail), y - forwardY * (35 + tail), 4, 0.42)
    }
    return
  }
  const phase = (x * 0.37 + y * 0.73) % (Math.PI * 2)
  const flame = MISSILE_ART.flameLength + Math.sin(ctx.time * 46 + phase) * MISSILE_ART.flameFlicker
  const sideX = -forwardY
  const sideY = forwardX
  const sway = Math.sin(ctx.time * 31 + phase)
  renderer.setColor(MISSILE_ART.glow)
  const segments = MISSILE_ART.contrailSegments
  for (let index = 0; index < segments; index += 1) {
    const start = MISSILE_ART.contrailStart + MISSILE_ART.contrailSpan * index / segments
    const end = MISSILE_ART.contrailStart + MISSILE_ART.contrailSpan * (index + 1) / segments
    const swayStart = sway * MISSILE_ART.contrailSway * index / segments
    const swayEnd = sway * MISSILE_ART.contrailSway * (index + 1) / segments
    renderer.setAlpha(MISSILE_CONTRAIL_ALPHAS[index])
    renderer.spark(
      x - forwardX * start + sideX * swayStart, y - forwardY * start + sideY * swayStart,
      x - forwardX * end + sideX * swayEnd, y - forwardY * end + sideY * swayEnd,
      MISSILE_ART.contrailWidth * (1.8 - index * 0.35), 0.5
    )
  }
  renderer.setColor(MISSILE_ART.flame, 240)
  renderer.spark(
    x + forwardX * MISSILE_ART.flameBaseForward, y + forwardY * MISSILE_ART.flameBaseForward,
    x + forwardX * (MISSILE_ART.flameBaseForward - flame * 1.3), y + forwardY * (MISSILE_ART.flameBaseForward - flame * 1.3),
    6.8, 0.92
  )
  renderer.setColor(MISSILE_ART.hull, 250)
  renderer.setWidth(MISSILE_ART.hullStroke * 1.45)
  renderer.neonPolygon(MISSILE_HULL_FLAT, x, y, 1, bullet.angle, 0.85)
  renderer.setColor(MISSILE_ART.glow, 225)
  renderer.neonPolygon(MISSILE_FIN_PORT, x, y, 1, bullet.angle, 0.7)
  renderer.neonPolygon(MISSILE_FIN_STARBOARD, x, y, 1, bullet.angle, 0.7)
  renderer.setColor(MISSILE_ART.flameCore, 240)
  renderer.glowOrb(x + forwardX * (MISSILE_ART.noseForward - 1.6), y + forwardY * (MISSILE_ART.noseForward - 1.6), 5.5, 0.4, 0.95)
}

export function renderCombatEntities(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  if (ctx.world.state === 'title') return

  // 1. Opaque void cores for enemy Gravity Wells, Friendly Singularities & Boss Chassis (single alpha batch!).
  renderer.setBlendMode('alpha')
  const boss = ctx.world.expedition?.boss
  if (boss && ctx.frameOptions.aircraft) ctx.fleet.boss(boss, ctx.bossEra, ctx.world.elapsed)
  else if (boss) {
    drawBossOpaqueMasks(renderer, boss)
    drawBossMaterial(renderer, boss, ctx.bossEra, ctx.world.elapsed)
  }
  for (const enemy of ctx.world.enemies) {
    if (enemy.dead || enemy.kind !== 'blackhole') continue
    const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
    const radius = ENEMY_ART_RADIUS.blackhole * COMBAT_ART_SCALE * enemy.mass
    renderer.setColor(COLORS.background, Math.floor(spawnAlpha * 245))
    renderer.disc(enemy.x, enemy.y, radius * 0.74, 24)
  }
  for (const hole of ctx.world.singularities) {
    if (hole.dead) continue
    renderer.setColor('#070214', 245)
    renderer.disc(hole.x, hole.y, hole.radius * 0.9, 24)
  }
  for (const pickup of ctx.world.weaponPickups) {
    if (pickup.dead) continue
    drawWeaponPickupPlate(ctx, renderer, pickup)
  }

  // 2. All luminous vector geometry in additive mode -> crisp hot cores + full dual-level bloom!
  renderer.setBlendMode('additive')
  drawFlightEvent(renderer, ctx.world)
  if (boss) drawBoss(renderer, boss, ctx.world.elapsed, ctx.qualityTier, !!ctx.frameOptions.aircraft)
  for (const hole of ctx.world.singularities) if (!hole.dead) drawSingularity(ctx, renderer, hole)
  for (const mine of ctx.world.mines) if (!mine.dead) drawMine(ctx, renderer, mine)
  for (const turret of ctx.world.turrets) if (!turret.dead) drawTurret(ctx, renderer, turret)
  for (const enemy of ctx.world.enemies) {
    if (!enemy.dead && enemy.spawnTimer > 0) {
      if (ctx.drawSpawnTelegraph) ctx.drawSpawnTelegraph(renderer, enemy)
      else drawSpawnTelegraph(ctx, renderer, enemy)
    }
  }
  for (const enemy of ctx.world.enemies) {
    if (enemy.dead) continue
    const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
    drawEnemy(ctx, renderer, enemy, spawnAlpha)
  }
  if (ctx.world.geoms.length) {
    const repairing = ctx.world.hullDamaged || !!ctx.world.build?.fault
    const salvage = !repairing && ctx.world.hasRefitAhead
    const glow = repairing ? COLORS.green : salvage ? BUILD_GOLD : GEOM_ART.glow
    const core = repairing || salvage ? glow : GEOM_ART.core
    renderer.setWidth(GEOM_ART.coreWidth * 1.35)
    for (const geom of ctx.world.geoms) {
      if (geom.dead) continue
      const gGlow = geom.tempered ? COLORS.gold : geom.noHeal && repairing && !ctx.world.build?.fault ? COLORS.cyan : glow
      const gCore = geom.tempered ? COLORS.white : geom.noHeal && repairing && !ctx.world.build?.fault ? COLORS.cyan : core
      drawGeom(renderer, geom, gGlow, gCore)
    }
  }
  for (const pickup of ctx.world.weaponPickups) {
    if (!pickup.dead) {
      if (ctx.drawWeaponPickup) ctx.drawWeaponPickup(renderer, pickup)
      else drawWeaponPickup(ctx, renderer, pickup)
    }
  }
  for (const supply of ctx.world.supplies) if (!supply.dead) drawSupply(ctx, renderer, supply)
  for (const wing of ctx.world.wingmen) if (wing.life > 0) drawWingman(ctx, renderer, wing)
  for (const beacon of ctx.world.rescue) {
    drawAlly(ctx, renderer, beacon, true)
    renderer.setWidth(2.4)
    renderer.setColor(COLORS.gold, beacon.life < 3 ? 155 + 90 * Math.sin(ctx.time * 16) : 220)
    renderer.neonPolygon(POLY_6, beacon.x, beacon.y, 34, ctx.time, 0.9)
    renderer.shockRing(beacon.x, beacon.y, 48 + 8 * Math.sin(ctx.time * 5), 4, 0.65)
  }
  if (ctx.world.expedition?.boss && ctx.world.expedition.upgrades.chrono) {
    renderer.setColor('#77eaff', 85)
    renderer.shockRing(ctx.world.player.x, ctx.world.player.y, CHRONO_RADIUS, 2, 0.55)
  }
  for (const ally of ctx.world.allies) if (ally.life > 0) drawAlly(ctx, renderer, ally)
  drawSupport(ctx, renderer)
  if (ctx.world.player.alive) {
    drawPlayerShields(ctx, renderer)
    drawPlayer(ctx, renderer)
    if (ctx.world.aimTarget) drawAimReticle(ctx, renderer, ctx.world.aimTarget)
  }
}

function weaponPickupHoverY(ctx: CombatRenderContext, pickup: WeaponPickup): number {
  return pickup.y + Math.sin(ctx.time * 4.5 + pickup.age * 2.2) * 3.5 * ctx.unitsPerCssPixel
}

function drawWeaponPickupPlate(ctx: CombatRenderContext, renderer: VectorRenderer, pickup: WeaponPickup): void {
  const blink = pickup.life < 3 ? 0.35 + 0.65 * Math.abs(Math.sin(ctx.time * 18)) : 1
  const fade = (pickup.spawnTimer > 0 ? 1 - pickup.spawnTimer / 0.3 : 1) * blink
  const y = weaponPickupHoverY(ctx, pickup)
  const r = pickup.radius * 1.12
  renderer.setColor(WEAPON_PICKUP_STYLE.plateFill, Math.floor(fade * 238))
  renderer.disc(pickup.x, y, r, 16)
  renderer.setColor(WEAPON_PICKUP_STYLE.plateTint, Math.floor(fade * 215))
  renderer.disc(pickup.x, y, r * 0.82, 14)
}

export function drawWeaponPickup(ctx: CombatRenderContext, renderer: VectorRenderer, pickup: WeaponPickup): void {
  const scale = ctx.unitsPerCssPixel
  const blink = pickup.life < 3 ? 0.35 + 0.65 * Math.abs(Math.sin(ctx.time * 18)) : 1
  const fade = (pickup.spawnTimer > 0 ? 1 - pickup.spawnTimer / 0.3 : 1) * blink
  const color = WEAPON_PICKUP_ART[pickup.kind]
  const x = pickup.x
  const y = weaponPickupHoverY(ctx, pickup)
  const radius = pickup.radius
  const pulse = 1 + Math.sin(ctx.time * 6.5 + pickup.age * 2.5) * 0.08
  const alpha = Math.floor(fade * 250)

  renderer.setColor(WEAPON_PICKUP_STYLE.beaconLight, Math.floor(fade * 115))
  renderer.spark(x, y + radius * 0.55, x, y + radius * 2.55, radius * 0.72, 0.75)

  renderer.setColor(WEAPON_PICKUP_STYLE.frameGold, Math.floor(fade * 225))
  renderer.shockRing(x, y, radius * 1.12, 4.6 * scale, 0.88)
  renderer.setColor(color, Math.floor(fade * 165))
  renderer.glowOrb(x, y, radius * 1.02, 0.25, 0.78)
  renderer.setColor(color, Math.floor(fade * 220))
  renderer.shockRing(x, y, radius * 0.84, 3.0 * scale, 0.8)

  const box = radius * 1.32 * pulse
  const leg = radius * 0.42
  renderer.setWidth(2.4 * scale)
  renderer.setColor(WEAPON_PICKUP_STYLE.bracketColor, Math.floor(fade * 235))
  renderer.neonSegment(x - box, y + box, x - box + leg, y + box, 0.9)
  renderer.neonSegment(x - box, y + box, x - box, y + box - leg, 0.9)
  renderer.neonSegment(x + box, y + box, x + box - leg, y + box, 0.9)
  renderer.neonSegment(x + box, y + box, x + box, y + box - leg, 0.9)
  renderer.neonSegment(x - box, y - box, x - box + leg, y - box, 0.9)
  renderer.neonSegment(x - box, y - box, x - box, y - box + leg, 0.9)
  renderer.neonSegment(x + box, y - box, x + box - leg, y - box, 0.9)
  renderer.neonSegment(x + box, y - box, x + box, y - box + leg, 0.9)

  const caretY = y + radius * 1.56 + Math.sin(ctx.time * 8 + pickup.age) * 2.2 * scale
  const caretW = 5.4 * scale
  const caretH = 4.4 * scale
  renderer.setWidth(2.2 * scale)
  renderer.setColor(WEAPON_PICKUP_STYLE.frameGold, Math.floor(fade * 240))
  renderer.neonSegment(x - caretW, caretY, x, caretY + caretH, 0.95)
  renderer.neonSegment(x + caretW, caretY, x, caretY + caretH, 0.95)

  renderer.setColor(COLORS.white, alpha)
  renderer.setWidth(2.8 * scale)
  if (pickup.kind === 'wingman') {
    renderer.neonPolygon(POLY_3, x - 6.8 * scale, y - 1 * scale, 4.8 * scale, Math.PI * 0.5, 0.96)
    renderer.neonPolygon(POLY_3, x + 6.8 * scale, y - 1 * scale, 4.8 * scale, Math.PI * 0.5, 0.96)
    renderer.glowOrb(x, y + 3.2 * scale, 4.4 * scale, 0.25, 0.98)
  } else if (pickup.kind === 'lightning') {
    renderer.neonPolyline(rotateFlat(LIGHTNING_ICON_FLAT, x, y, 0, 1.08 * scale), false, 0.98)
  } else if (pickup.kind === 'homing') {
    renderer.neonPolyline(rotateFlat(MISSILE_HULL_FLAT, x, y, Math.PI * 0.5, 0.78 * scale), true, 0.96)
  } else if (pickup.kind === 'split') {
    for (let i = 0; i < 6; i += 1) {
      const a = i * Math.PI / 3 + ctx.time * 1.4
      renderer.neonSegment(
        x + Math.cos(a) * 3.6 * scale, y + Math.sin(a) * 3.6 * scale,
        x + Math.cos(a) * 10.2 * scale, y + Math.sin(a) * 10.2 * scale,
        0.96
      )
    }
    renderer.glowOrb(x, y, 4.8 * scale, 0.4, 0.98)
  } else if (pickup.kind === 'ricochet') {
    renderer.neonPolyline(rotateFlat(RICOCHET_ICON_FLAT, x, y, 0, 1.08 * scale), false, 0.98)
  } else if (pickup.kind === 'shield') {
    renderer.neonPolyline(rotateFlat(SHIELD_ICON_FLAT, x, y, 0, scale), true, 0.98)
  } else {
    renderer.neonPolyline(rotateFlat(OVERLOAD_ICON_FLAT, x, y, 0, 0.92 * scale), false, 0.98)
  }
}

function drawWingman(ctx: CombatRenderContext, renderer: VectorRenderer, wing: Wingman): void {
  const scale = ctx.unitsPerCssPixel
  const fx = Math.cos(wing.angle)
  const fy = Math.sin(wing.angle)
  const sx = -fy
  const sy = fx
  const blink = wing.life < 2 ? 0.45 + 0.55 * Math.abs(Math.sin(ctx.time * 16)) : 1
  const alpha = Math.floor(blink * 250)
  const fleet = ctx.frameOptions.aircraft
  if (ctx.world.player.alive) {
    renderer.setWidth(1.4 * scale)
    renderer.setColor(WEAPON_PICKUP_ART.wingman, Math.floor(blink * 68))
    renderer.neonSegment(ctx.world.player.x, ctx.world.player.y, wing.x, wing.y, 0.5)
  }
  if (fleet) {
    fleet.escort(wing.x, wing.y, wing.angle, ctx.eras.first, blink, 28 * scale)
    return
  }
  renderer.setColor(WEAPON_PICKUP_ART.wingman, Math.floor(blink * 170))
  renderer.glowOrb(wing.x - fx * 6 * scale, wing.y - fy * 6 * scale, 8 * scale, 0.35, 0.92)
  renderer.setWidth(3.2 * scale)
  renderer.setColor(COLORS.white, alpha)
  const noseX = wing.x + fx * 13 * scale
  const noseY = wing.y + fy * 13 * scale
  for (let side = -1; side <= 1; side += 2) {
    const wX = wing.x + fx * 2 * scale + sx * 8.5 * scale * side
    const wY = wing.y + fy * 2 * scale + sy * 8.5 * scale * side
    const tX = wing.x - fx * 8 * scale + sx * 4.5 * scale * side
    const tY = wing.y - fy * 8 * scale + sy * 4.5 * scale * side
    renderer.neonSegment(noseX, noseY, wX, wY, 0.92)
    renderer.neonSegment(wX, wY, tX, tY, 0.88)
  }
  renderer.setWidth(2.2 * scale)
  renderer.setColor(COLORS.gold, alpha)
  renderer.neonPolygon(POLY_4, wing.x, wing.y, 4.8 * scale, wing.angle, 0.92)
}

export function drawLightningArcs(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  const scale = ctx.unitsPerCssPixel
  for (const arc of ctx.world.lightningArcs) {
    const ratio = clamp(arc.life / arc.maxLife, 0, 1)
    const art = arc.primary ? LIGHTNING_ART.primary : LIGHTNING_ART.chain
    const fade = Math.min(1, ratio * 1.35)
    const widthScale = (0.76 + ratio * 0.24) * scale
    if (arc.primary && ctx.qualityTier >= 1) {
      renderer.setColor(LIGHTNING_ART.halo, Math.floor(fade * 110))
      renderer.setWidth(art.width * 1.8 * widthScale)
      renderer.neonPolyline(arc.points, false, 0.08)
    }
    renderer.setColor(art.color, Math.floor(fade * 230))
    renderer.setWidth(art.width * widthScale)
    renderer.neonPolyline(arc.points, false, 0.22)
    renderer.setColor(art.core, Math.floor(fade * fade * 248))
    renderer.setWidth(art.coreWidth * widthScale)
    renderer.neonPolyline(arc.points, false, 0.9)
    renderer.setColor(art.edge, Math.floor(ratio * 170))
    renderer.setWidth(art.width * 0.24 * scale)
    for (const branch of arc.branches) {
      renderer.neonPolyline(branch, false, 0.5)
    }
    if (arc.primary && ratio > 0.5) {
      const discharge = ratio * 2 - 1
      renderer.setColor(art.edge, Math.floor(discharge * 240))
      renderer.glowOrb(arc.points[0], arc.points[1], (10 + discharge * 8) * scale, discharge * 0.45, 0.98)
    }
  }
}

function drawAimReticle(ctx: CombatRenderContext, renderer: VectorRenderer, target: Vector): void {
  if (target === ctx.world.aimedSegment) {
    renderer.setWidth(2.2)
    renderer.setColor(COLORS.white, 245)
    renderer.neonPolygon(POLY_4, target.x, target.y, 13, 0, 0.88)
    return
  }
  const upgrades = ctx.world.expedition?.upgrades
  const distance = Math.hypot(target.x - ctx.world.player.x, target.y - ctx.world.player.y)
  const bonus = upgrades && ((upgrades.close && distance <= CLOSE_DISTANCE) || (upgrades.focus && distance >= FOCUS_DISTANCE))
  const r = (22 + Math.sin(ctx.time * 12) * 2.5) * ctx.unitsPerCssPixel
  const len = 7 * ctx.unitsPerCssPixel
  renderer.setWidth(2.6 * ctx.unitsPerCssPixel)
  renderer.setColor(bonus ? COLORS.gold : COLORS.cyan, bonus ? 225 : 135)
  for (let corner = 0; corner < 4; corner += 1) {
    const a = corner * Math.PI * 0.5 + ctx.time * 1.6
    const cx = target.x + Math.cos(a) * r
    const cy = target.y + Math.sin(a) * r
    const tx = -Math.sin(a) * len
    const ty = Math.cos(a) * len
    renderer.neonSegment(cx - tx * 0.5, cy - ty * 0.5, cx + tx * 0.5, cy + ty * 0.5, 0.65)
  }
}

function drawGeom(renderer: VectorRenderer, geom: Geom, glow: string, core: string): void {
  const blink = geom.life < 2 ? 0.35 + Math.abs(Math.sin(geom.phase * 2.2)) * 0.65 : 1
  const alpha = (blink * 245) | 0
  const radius = geom.tempered ? GEOM_ART.radius * 1.32 : GEOM_ART.radius
  renderer.setColor(glow, (blink * (geom.tempered ? 165 : 120)) | 0)
  renderer.glowOrb(geom.x, geom.y, radius * 2.4, 0.35, 0.8)
  renderer.setColor(core, alpha)
  renderer.neonSquare(geom.x, geom.y, radius, geom.phase * 0.65, 0.52)
  if (geom.tempered) {
    renderer.setColor(COLORS.gold, alpha)
    renderer.neonSquare(geom.x, geom.y, radius * 0.62, -geom.phase * 0.95 + Math.PI * 0.25, 0.72)
  }
}

function drawPlayerPath(renderer: VectorRenderer, flat: readonly number[], stroke: number, player: { x: number; y: number; angle: number }, coreMix: number): void {
  renderer.setWidth(stroke * COMBAT_ART_SCALE)
  renderer.neonPolyline(rotateFlat(flat, player.x, player.y, player.angle, COMBAT_ART_SCALE), false, coreMix)
}

function drawPlayer(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  const player = ctx.world.player
  const build = ctx.world.build
  ctx.frameOptions.aircraft?.engines(renderer, player, build?.frame, ctx.world.elapsed)
  if (build?.core || build?.pod || build?.echoes.length) drawEvolution(renderer, ctx.world, build, ctx.unitsPerCssPixel)
  if (build?.frame) {
    renderer.setBlendMode('alpha')
    const slide = ctx.world.awaitingPilot ? -8 * (ctx.refitTimer / 0.35) ** 2 : 0
    ctx.flightArt.gunOffset = ctx.refitSystem === 0 ? slide : 0
    ctx.flightArt.armorOffset = ctx.refitSystem === 1 ? slide : 0
    ctx.flightArt.modOffset = ctx.refitSystem === 2 ? slide : 0
    if (build.fault) {
      const shift = -4 + 3 * Math.cos(ctx.world.elapsed * 18) - 20 * Math.max(0, 1 - build.fault.remaining / 0.4) ** 2
      if (build.fault.kind === 'fire') ctx.flightArt.gunOffset = shift
      if (build.fault.kind === 'armor') ctx.flightArt.armorOffset = shift
      if (build.fault.kind === 'mod') ctx.flightArt.modOffset = shift
    }
    ctx.flightArt.guardReady = build.guardReady
    ctx.flightArt.bank = build.slipBankTime > 0 ? build.slipSide * Math.sin(Math.PI * build.slipBankTime / SLIP_BANK_TIME) : 0
    ctx.flightArt.podAway = Boolean(build.pod)
    ctx.flightArt.muzzleFlash = build.muzzleFlash > 0
    ctx.frameOptions.aircraft?.player(player, build.frame, ctx.flightArt.bank)
    drawAirframe(renderer, player.x, player.y, player.angle, COMBAT_ART_SCALE,
      build.frame, build.fire, build.armor, build.plates, ctx.flightArt, build.mod, ctx.era, !!ctx.frameOptions.aircraft)
    renderer.setBlendMode('additive')
    const nearbySq = (player.radius * 5) ** 2
    const shots = ctx.world.incomingShots
    let hasNearbyShot = false
    for (let i = 0; i < shots.length; i += 1) {
      const b = shots[i]
      if (!b.dead && (b.x - player.x) ** 2 + (b.y - player.y) ** 2 < nearbySq) {
        hasNearbyShot = true
        break
      }
    }
    if (build.faultOverdrive) {
      const pulse = 0.85 + 0.15 * Math.sin(ctx.time * 18)
      const color = build.fault ? COLORS.orange : COLORS.gold
      renderer.setColor(color, (165 * pulse) | 0)
      renderer.shockRing(player.x, player.y, (player.radius * 2.35 + 4 * pulse), 3.2, 0.72)
    }
    if (hasNearbyShot) {
      renderer.setColor('#e8fffb', 224)
      renderer.setWidth(1.1 * ctx.unitsPerCssPixel)
      renderer.ring(player.x, player.y, player.radius)
    }
    return
  }
  if (ctx.frameOptions.aircraft) {
    ctx.fleet.player(player, null, 0)
    return
  }
  if (ctx.era <= PIXEL) {
    drawPixelPilot(renderer, player.x, player.y, player.angle, COMBAT_ART_SCALE, ctx.era === MONO, false)
    return
  }
  if (ctx.era === FACET) {
    const hull = rotateFlat(FIGHTER_OUTER_FLAT, player.x, player.y, player.angle, COMBAT_ART_SCALE)
    drawPilotFaces(renderer, hull)
    renderer.setColor(FIGHTER_HULL_COLOR, 207)
    renderer.setWidth(COMBAT_ART_SCALE)
    renderer.polyline(hull)
  } else {
    renderer.setColor(ctx.era === STARDUST ? '#b16aff' : FIGHTER_GLOW_COLOR, 95)
    renderer.glowOrb(player.x, player.y, 28 * COMBAT_ART_SCALE, 0.2, 0.6)
    renderer.setColor(ctx.era === STARDUST ? '#e4caff' : FIGHTER_HULL_COLOR, 255)
    drawPlayerPath(renderer, FIGHTER_OUTER_FLAT, FIGHTER_OUTER_STROKE, player, 0.92)
  }
  renderer.setColor(ctx.era === STARDUST ? BUILD_GOLD : FIGHTER_GLOW_COLOR, 245)
  drawPlayerPath(renderer, FIGHTER_INNER_FLAT, FIGHTER_INNER_STROKE, player, 0.95)
}

export function drawAlly(ctx: CombatRenderContext, renderer: VectorRenderer, ally: Ally, atBeacon = false): void {
  const forwardX = Math.cos(ally.angle)
  const forwardY = Math.sin(ally.angle)
  const fleet = ctx.frameOptions.aircraft
  if (fleet) {
    const rescued = atBeacon || ally.life === Infinity
    const collecting = ally.role === 'collector'
    fleet.escort(ally.x, ally.y, ally.angle, rescued ? ctx.eras.first : ctx.era, 1, rescued ? 46 : 32,
      collecting ? 'relay' : 'starter')
    if (collecting) {
      const pulse = 1 + Math.sin(ctx.time * 10 + ally.phase) * 0.12
      renderer.setColor(ALLY_ART.collectorGlow, 195)
      renderer.shockRing(ally.x, ally.y, (rescued ? 23 : 16) * pulse, 4, 0.82)
    } else {
      const aft = rescued ? 16 : 11
      renderer.setColor(ALLY_ART.glow, 214)
      renderer.spark(ally.x - forwardX * aft, ally.y - forwardY * aft,
        ally.x - forwardX * (aft + 9), ally.y - forwardY * (aft + 9), 4, 0.78)
    }
    return
  }
  const sideX = -forwardY
  const sideY = forwardX
  if (ally.role === 'collector') {
    const pulse = 1 + Math.sin(ctx.time * 10 + ally.phase) * 0.14
    renderer.setColor(ALLY_ART.collectorGlow, 155)
    renderer.shockRing(ally.x, ally.y, 13 * pulse, 5, 0.78)
    renderer.setWidth(ALLY_ART.coreWidth * 1.35)
    renderer.setColor(ALLY_ART.collectorCore, 250)
    renderer.neonPolygon(POLY_4, ally.x, ally.y, 10.5, ally.angle, 0.9)
    renderer.setColor(ALLY_ART.collectorGlow, 225)
    renderer.glowOrb(ally.x, ally.y, 8, 0.45, 0.95)
    return
  }
  renderer.setColor(ALLY_ART.glow, 180)
  renderer.shockRing(ally.x, ally.y, ALLY_ART.coreRadius, 5, 0.85)
  renderer.setWidth(ALLY_ART.coreWidth * 1.45)
  renderer.setColor(ALLY_ART.core, 255)
  const noseX = ally.x + forwardX * ALLY_ART.nose
  const noseY = ally.y + forwardY * ALLY_ART.nose
  for (let side = -1; side <= 1; side += 2) {
    const wingX = ally.x + forwardX * ALLY_ART.wingForward + sideX * ALLY_ART.wingSide * side
    const wingY = ally.y + forwardY * ALLY_ART.wingForward + sideY * ALLY_ART.wingSide * side
    const tailX = ally.x + forwardX * ALLY_ART.tailForward + sideX * ALLY_ART.tailSide * side
    const tailY = ally.y + forwardY * ALLY_ART.tailForward + sideY * ALLY_ART.tailSide * side
    renderer.neonSegment(noseX, noseY, wingX, wingY, 0.88)
    renderer.neonSegment(wingX, wingY, tailX, tailY, 0.88)
  }
}

function drawTurret(ctx: CombatRenderContext, renderer: VectorRenderer, turret: Turret): void {
  const scale = ctx.unitsPerCssPixel
  const r = SUPPORT_ART.turretRadius * scale
  const fade = turret.life < 1.5 ? 0.45 + 0.55 * Math.abs(Math.sin(ctx.time * 16)) : 1
  const alpha = Math.floor(fade * 245)
  const fx = Math.cos(turret.angle)
  const fy = Math.sin(turret.angle)
  const sx = -fy
  const sy = fx
  const radar = ((ctx.time * 1.4) % 1)
  renderer.setColor(SUPER_EVENT_ART.turret, Math.floor((1 - radar) * 115 * fade))
  renderer.shockRing(turret.x, turret.y, r * (1.2 + radar * 2.1), 5 * scale, 0.55)
  renderer.setWidth(3.4 * scale)
  renderer.setColor(SUPER_EVENT_ART.turret, alpha)
  renderer.neonPolygon(POLY_6, turret.x, turret.y, r, ctx.time * 0.7, 0.82)
  renderer.setWidth(2.6 * scale)
  renderer.setColor(COLORS.white, Math.floor(fade * 215))
  renderer.neonArc(turret.x, turret.y, r * 1.24, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 2 * clamp(turret.life / turret.maxLife, 0, 1), 0.88)
  renderer.setWidth(4.2 * scale)
  renderer.setColor(COLORS.white, alpha)
  for (let side = -1; side <= 1; side += 2) {
    const ox = sx * 5.2 * scale * side
    const oy = sy * 5.2 * scale * side
    renderer.neonSegment(turret.x + ox, turret.y + oy, turret.x + ox + fx * r * 1.38, turret.y + oy + fy * r * 1.38, 0.96)
  }
  renderer.setColor(SUPER_EVENT_ART.turret, alpha)
  renderer.glowOrb(turret.x, turret.y, 9 * scale, 0.4, 0.95)
}

function drawMine(ctx: CombatRenderContext, renderer: VectorRenderer, mine: Mine): void {
  const scale = ctx.unitsPerCssPixel
  const armed = mine.armTimer <= 0
  const chaining = mine.chainDelay > 0
  const pulse = 0.75 + 0.25 * Math.sin(mine.phase * 2.2)
  const r = mine.radius * (chaining ? 1.3 : 1)
  const color = chaining ? COLORS.white : SUPER_EVENT_ART.mines
  if (armed) {
    renderer.setColor(SUPER_EVENT_ART.mines, Math.floor(34 + pulse * 36))
    renderer.shockRing(mine.x, mine.y, mine.triggerRadius, 3.8 * scale, 0.45)
  }
  renderer.setWidth(3.2 * scale)
  renderer.setColor(color, armed ? 245 : 140)
  renderer.neonPolygon(POLY_6, mine.x, mine.y, r * 0.72, mine.phase * 0.35, 0.88)
  for (let i = 0; i < 6; i += 1) {
    const a = mine.phase * 0.35 + i * Math.PI / 3
    renderer.neonSegment(
      mine.x + Math.cos(a) * r * 0.52, mine.y + Math.sin(a) * r * 0.52,
      mine.x + Math.cos(a) * r * 1.32, mine.y + Math.sin(a) * r * 1.32,
      0.92
    )
  }
  renderer.setColor(chaining ? COLORS.white : COLORS.cyan, Math.floor(175 + pulse * 80))
  renderer.glowOrb(mine.x, mine.y, r * 0.85, 0.45, 0.95)
}

function drawSingularity(ctx: CombatRenderContext, renderer: VectorRenderer, hole: FriendlySingularity): void {
  const scale = ctx.unitsPerCssPixel
  const fade = Math.min(1, hole.life / 0.45)
  const pulse = Math.sin(ctx.time * 11) * 3 * scale
  const r = hole.radius
  renderer.setColor(SUPER_EVENT_ART.singularity, Math.floor(fade * 245))
  renderer.shockRing(hole.x, hole.y, r + pulse, 11 * scale, 0.88)
  renderer.setColor(COLORS.cyan, Math.floor(fade * 195))
  renderer.shockRing(hole.x, hole.y, r * 1.38 - pulse * 0.6, 7 * scale, 0.72)
  renderer.setWidth(3.6 * scale)
  renderer.setColor(COLORS.white, Math.floor(fade * 235))
  renderer.neonArc(hole.x, hole.y, r * 0.62, hole.angle, hole.angle + Math.PI * 1.35, 0.92)
  renderer.setColor(COLORS.cyan, Math.floor(fade * 210))
  renderer.neonArc(hole.x, hole.y, r * 0.94, -hole.angle * 1.3, -hole.angle * 1.3 + Math.PI * 1.05, 0.84)
}

function drawSupply(ctx: CombatRenderContext, renderer: VectorRenderer, supply: Supply): void {
  const alpha = supply.spawnTimer > 0 ? 1 - supply.spawnTimer / 0.6 : 1
  const rotation = ctx.time * -1.1
  const scale = ctx.unitsPerCssPixel
  const radius = SUPER_WEAPON_ART.radius * scale
  const color = SUPER_EVENT_ART[supply.effect]
  renderer.setColor(color, Math.floor(alpha * 240))
  renderer.shockRing(supply.x, supply.y, radius + SUPER_WEAPON_ART.shellPadding * scale, 8 * scale, 0.82)
  renderer.setWidth(SUPER_WEAPON_ART.coreWidth * 1.45 * scale)
  renderer.neonPolygon(POLY_8, supply.x, supply.y, radius, rotation, 0.84)
  renderer.setWidth(SUPER_WEAPON_ART.coreWidth * 1.05 * scale)
  renderer.neonPolygon(POLY_4, supply.x, supply.y, radius * 0.78, -rotation * 1.35, 0.72)
  renderer.setColor(SUPER_WEAPON_ART.icon, Math.floor(alpha * 255))
  renderer.setWidth(2.8 * scale)
  if (supply.effect === 'turret') {
    renderer.neonPolygon(POLY_6, supply.x, supply.y, 7.5 * scale, 0, 0.9)
    renderer.neonSegment(supply.x - 2.5 * scale, supply.y, supply.x - 2.5 * scale, supply.y + 12 * scale, 0.95)
    renderer.neonSegment(supply.x + 2.5 * scale, supply.y, supply.x + 2.5 * scale, supply.y + 12 * scale, 0.95)
  } else if (supply.effect === 'homing') {
    renderer.neonPolyline(rotateFlat(MISSILE_HULL_FLAT, supply.x, supply.y, Math.PI / 2, 0.8 * scale), true, 0.9)
  } else if (supply.effect === 'mines') {
    for (let spoke = 0; spoke < 6; spoke += 1) {
      const spokeAngle = rotation + spoke * Math.PI / 3
      renderer.neonSegment(
        supply.x + Math.cos(spokeAngle) * 3 * scale, supply.y + Math.sin(spokeAngle) * 3 * scale,
        supply.x + Math.cos(spokeAngle) * 11 * scale, supply.y + Math.sin(spokeAngle) * 11 * scale,
        0.92
      )
    }
    renderer.glowOrb(supply.x, supply.y, 5 * scale, 0.4, 0.95)
  } else if (supply.effect === 'singularity') {
    renderer.shockRing(supply.x, supply.y, 8 * scale, 4.5 * scale, 0.92)
    renderer.neonArc(supply.x, supply.y, 11.5 * scale, rotation * 2, rotation * 2 + Math.PI * 1.2, 0.88)
  } else if (supply.effect === 'drone') {
    renderer.neonPolygon(POLY_3, supply.x - 5.5 * scale, supply.y, 5.2 * scale, Math.PI / 2, 0.9)
    renderer.neonPolygon(POLY_4, supply.x + 5.5 * scale, supply.y, 5.2 * scale, 0, 0.9)
  } else if (supply.effect === 'overload') {
    renderer.neonPolyline(rotateFlat(OVERLOAD_ICON_FLAT, supply.x, supply.y, 0, scale), false, 0.92)
  } else {
    renderer.neonPolygon(POLY_6, supply.x, supply.y, 10 * scale, Math.PI / 6, 0.9)
  }
  for (let index = 0; index < supply.maxHealth; index += 1) {
    const angle = index / supply.maxHealth * Math.PI * 2 - Math.PI * 0.5
    renderer.setColor(SUPER_WEAPON_ART.icon, index < supply.health ? 255 : 48)
    renderer.glowOrb(
      supply.x + Math.cos(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale),
      supply.y + Math.sin(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale),
      SUPER_WEAPON_ART.durabilityRadius * 2.2 * scale, 0, 0.95
    )
  }
}

export function drawSupport(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  const world = ctx.world
  if (world.shieldCharges <= 0 || !world.player.alive) return
  const scale = ctx.unitsPerCssPixel
  const alpha = world.superTimer < 2 ? 155 + Math.sin(ctx.time * 18) * 65 : 235
  const radius = SUPPORT_ART.shieldRadius * scale
  renderer.setColor(SUPER_EVENT_ART.shield, 130)
  renderer.shockRing(world.player.x, world.player.y, radius, 6 * scale, 0.6)
  for (let arc = 0; arc < 3; arc += 1) {
    const start = ctx.time * 2.1 + arc * Math.PI * 2 / 3
    pathScratch.length = 0
    for (let step = 0; step <= 12; step += 1) {
      const angle = start + step / 12 * 1.6
      const jitter = Math.sin(step * 2.7 + Math.floor(ctx.time * 24) * 1.9 + arc) * 1.5 * scale
      pathScratch.push(world.player.x + Math.cos(angle) * (radius + jitter), world.player.y + Math.sin(angle) * (radius + jitter))
    }
    renderer.setColor('#a8ffdc', Math.floor(alpha))
    renderer.setWidth(SUPPORT_ART.shieldStroke * 1.5 * scale)
    renderer.neonPolyline(pathScratch, false, 0.9)
  }
}

function drawPlayerShields(ctx: CombatRenderContext, renderer: VectorRenderer): void {
  const { player, pickupShieldHits } = ctx.world
  if (player.invulnerable > 0 && !ctx.world.awaitingPilot) {
    renderer.setColor(COLORS.cyan, 90 + 65 * Math.sin(ctx.world.elapsed * 12))
    renderer.setWidth(1.35 * ctx.unitsPerCssPixel)
    renderer.ring(player.x, player.y, player.radius * 2.4, 14)
  }
  if (pickupShieldHits === 0) return
  const scale = ctx.unitsPerCssPixel
  const radius = SUPPORT_ART.shieldRadius * scale
  renderer.setColor(WEAPON_PICKUP_ART.shield, 75)
  renderer.shockRing(player.x, player.y, radius, 4 * scale, 0.7)
  renderer.setColor(WEAPON_PICKUP_ART.shield, 235)
  renderer.setWidth(2.6 * scale)
  for (let index = 0; index < pickupShieldHits; index += 1) {
    const start = ctx.time * 1.4 + index * Math.PI
    renderer.neonArc(player.x, player.y, radius, start, start + Math.PI * 0.85, 0.94)
  }
}

export function drawSpawnTelegraph(ctx: CombatRenderContext, renderer: VectorRenderer, enemy: Enemy): void {
  const progress = clamp(1 - enemy.spawnTimer / Math.max(0.01, enemy.spawnGrace), 0, 1)
  const color = ctx.world.enemyColor(enemy.kind)
  renderer.setColor(color, Math.floor((1 - progress) * 180))
  renderer.shockRing(enemy.x, enemy.y, enemy.radius * (4.8 - progress * 3.5), 6.5, 0.68)
  if (enemy.kind === 'rocket') {
    const fx = Math.cos(enemy.angle)
    const fy = Math.sin(enemy.angle)
    const beamLen = Math.max(ctx.world.width, ctx.world.height) * 0.65
    renderer.setWidth(2.6 * ctx.unitsPerCssPixel)
    renderer.setColor(COLORS.orange, Math.floor((0.35 + 0.65 * Math.sin(ctx.time * 36)) * (1 - progress) * 185))
    renderer.neonSegment(enemy.x, enemy.y, enemy.x + fx * beamLen, enemy.y + fy * beamLen, 0.5)
  }
}

function drawEnemy(ctx: CombatRenderContext, renderer: VectorRenderer, enemy: Enemy, alpha: number): void {
  const flashing = enemy.hitFlash > 0.035
  const packedColor = flashing ? PACKED_WHITE : enemy.mutated ? PACKED_MUTATED : PACKED_ENEMY_COLORS[enemy.kind]
  const radius = ENEMY_ART_RADIUS[enemy.kind] * COMBAT_ART_SCALE * enemy.childScale * (enemy.kind === 'blackhole' ? enemy.mass : 1)
  const alphaValue = (alpha * 252) | 0
  const stroke = (STROKES.enemyMain + enemy.hitFlash * 8) * COMBAT_ART_SCALE
  const coreMix = flashing ? 0.98 : 0.82
  renderer.setWidth(stroke)
  renderer.setPackedColor(packedColor, alphaValue)

  const fleet = ctx.frameOptions.aircraft
  if (fleet) fleet.enemy(enemy, radius, alpha)
  if (fleet && enemy.kind !== 'snake' && enemy.kind !== 'blackhole' && enemy.kind !== 'proton' && enemy.kind !== 'rocket' && enemy.kind !== 'repulsar') {
    if (enemy.kind === 'pouncer' && enemy.age % 2.4 > 1.25) {
      renderer.neonPolygon(POLY_4, enemy.x, enemy.y, radius * (1.6 + 0.22 * Math.sin(enemy.age * 30)), enemy.angle, 0.84)
    }
  } else if (!fleet && ctx.era <= PIXEL && drawPixelEnemy(renderer, enemy, radius, packedColor, alphaValue, ctx.era === MONO, ctx.compactArt)) {
    // Keep the shared mutation and armor markings below.
  } else if (ctx.era === FACET && (enemy.kind === 'grunt' || enemy.kind === 'spinner' || enemy.kind === 'weaver')) {
    const angle = enemy.kind === 'grunt' ? 0 : enemy.kind === 'weaver' ? Math.PI / 4 : enemy.angle
    renderer.neonSquare(enemy.x, enemy.y, radius, angle, coreMix)
    gemstone(renderer, enemy.x, enemy.y, radius, angle, 4, packedColor, alphaValue)
    if (enemy.kind === 'spinner') {
      renderer.setPackedColor(packedColor, alphaValue)
      const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius
      renderer.setWidth(stroke * 0.65)
      renderer.segment(enemy.x - dx, enemy.y - dy, enemy.x + dx, enemy.y + dy)
      renderer.segment(enemy.x + dy, enemy.y - dx, enemy.x - dy, enemy.y + dx)
    }
  } else if (enemy.kind === 'flanker' || enemy.kind === 'interceptor' || enemy.kind === 'pouncer') {
    const charging = enemy.kind === 'pouncer' && enemy.age % 2.4 > 1.25
    const shape = enemy.kind === 'flanker' ? POLY_6 : enemy.kind === 'interceptor' ? POLY_3 : POLY_4
    renderer.neonPolygon(shape, enemy.x, enemy.y, radius, enemy.angle, 0.94)
    renderer.neonPolygon(POLY_3, enemy.x, enemy.y, radius * 0.55, enemy.angle, 0.92)
    if (charging) renderer.neonPolygon(POLY_4, enemy.x, enemy.y, radius * (1.6 + 0.22 * Math.sin(enemy.age * 30)), enemy.angle, 0.84)
  } else if (enemy.kind === 'wanderer') {
    let cx = Math.cos(enemy.angle)
    let cy = Math.sin(enemy.angle)
    pathScratch.length = 8
    for (let arm = 0; arm < 4; arm += 1) {
      const sx = cy
      const sy = -cx
      pathScratch[0] = enemy.x + cx * 2
      pathScratch[1] = enemy.y + cy * 2
      pathScratch[2] = enemy.x + (cx * 0.45 + sx * 0.36) * radius
      pathScratch[3] = enemy.y + (cy * 0.45 + sy * 0.36) * radius
      pathScratch[4] = enemy.x + (cx * 1.04 + sx * 0.12) * radius
      pathScratch[5] = enemy.y + (cy * 1.04 + sy * 0.12) * radius
      pathScratch[6] = enemy.x + (cx * 0.58 - sx * 0.22) * radius
      pathScratch[7] = enemy.y + (cy * 0.58 - sy * 0.22) * radius
      renderer.neonPolyline(pathScratch, false, coreMix)
      const nextCx = -cy
      cy = cx
      cx = nextCx
    }
    renderer.glowOrb(enemy.x, enemy.y, radius * 0.42, 0.35, 0.95)
  } else if (enemy.kind === 'grunt') {
    const squish = Math.sin(ctx.time * 7.5 + enemy.phase) * 0.14
    const rx = radius * (1 + squish)
    const ry = radius * (1 - squish)
    renderer.neonDiamond(enemy.x, enemy.y, rx, ry, coreMix)
    renderer.setPackedColor(packedColor, (alphaValue * 0.55) | 0)
    renderer.setWidth(stroke * 0.62)
    renderer.neonDiamond(enemy.x, enemy.y, rx * 0.5, ry * 0.5, 0.65)
  } else if (enemy.kind === 'weaver') {
    const rot = Math.PI * 0.25 + Math.sin(enemy.age * 2.4) * 0.14
    renderer.neonSquare(enemy.x, enemy.y, radius, rot, coreMix)
    renderer.setWidth(stroke * 0.68)
    renderer.neonSquare(enemy.x, enemy.y, radius * 0.58, rot + Math.PI * 0.25, 0.78)
    renderer.glowOrb(enemy.x, enemy.y, radius * 0.34, 0.3, 0.92)
  } else if (enemy.kind === 'spinner') {
    renderer.neonSquare(enemy.x, enemy.y, radius, enemy.angle, coreMix)
    const diagonalX = Math.cos(enemy.angle) * radius
    const diagonalY = Math.sin(enemy.angle) * radius
    renderer.setWidth(stroke * 0.76)
    renderer.neonSegment(enemy.x - diagonalX, enemy.y - diagonalY, enemy.x + diagonalX, enemy.y + diagonalY, 0.88)
    renderer.neonSegment(enemy.x + diagonalY, enemy.y - diagonalX, enemy.x - diagonalY, enemy.y + diagonalX, 0.88)
    renderer.glowOrb(enemy.x, enemy.y, radius * 0.36, 0.35, 0.95)
  } else if (enemy.kind === 'snake') {
    const segColor = PACKED_ENEMY_COLORS.snake
    const segLen = enemy.segments.length
    const segStroke = stroke * 0.82
    renderer.setWidth(segStroke)
    for (let index = segLen - 1; index >= 0; index -= 1) {
      const segment = enemy.segments[index]
      const segmentRadius = snakeSegmentRadius(segLen, index)
      renderer.setPackedColor(segColor, (alphaValue * (0.58 + (segLen - index) / segLen * 0.42)) | 0)
      renderer.neonSquare(segment.x, segment.y, segmentRadius, segment.angle + Math.PI * 0.25, 0.76)
    }
    renderer.setWidth(stroke * 1.15)
    renderer.setPackedColor(flashing ? PACKED_WHITE : PACKED_CYAN, alphaValue)
    if (!fleet) renderer.neonTriangle(enemy.x, enemy.y, radius, enemy.angle, 0.94)
  } else if (enemy.kind === 'rocket') {
    const fx = Math.cos(enemy.angle)
    const fy = Math.sin(enemy.angle)
    if (enemy.spawnTimer <= 0) {
      const jet = radius * (1.7 + Math.sin(ctx.time * 52 + enemy.phase) * 0.45)
      renderer.setPackedColor(PACKED_GOLD, alphaValue)
      renderer.spark(enemy.x - fx * radius * 0.65, enemy.y - fy * radius * 0.65, enemy.x - fx * (radius * 0.65 + jet), enemy.y - fy * (radius * 0.65 + jet), 7.5, 0.94)
    }
    renderer.setPackedColor(packedColor, alphaValue)
    if (!fleet) renderer.neonPolygon(ROCKET_HULL_FLAT, enemy.x, enemy.y, radius, enemy.angle, coreMix)
    renderer.setPackedColor(PACKED_WHITE, (alphaValue * 0.9) | 0)
    renderer.glowOrb(enemy.x + fx * radius * 0.7, enemy.y + fy * radius * 0.7, radius * 0.38, 0.35, 0.96)
  } else if (enemy.kind === 'mutator') {
    pathScratch.length = 20
    const cosA = Math.cos(enemy.angle)
    const sinA = Math.sin(enemy.angle)
    const jitterTick = (ctx.time * 18) | 0
    const jPhase = jitterTick * 2.3 + enemy.phase
    let jSin = Math.sin(jPhase)
    let jCos = Math.cos(jPhase)
    for (let i = 0; i < 10; i += 1) {
      const uc = MUTATOR_UNIT_COS[i]
      const us = MUTATOR_UNIT_SIN[i]
      const rx = uc * cosA - us * sinA
      const ry = uc * sinA + us * cosA
      const rr = radius * (((i & 1) === 0 ? 1.16 : 0.52) + jSin * 0.16)
      pathScratch[i * 2] = enemy.x + rx * rr
      pathScratch[i * 2 + 1] = enemy.y + ry * rr
      const nextSin = jSin * MUTATOR_JITTER_COS_STEP + jCos * MUTATOR_JITTER_SIN_STEP
      jCos = jCos * MUTATOR_JITTER_COS_STEP - jSin * MUTATOR_JITTER_SIN_STEP
      jSin = nextSin
    }
    renderer.neonPolyline(pathScratch, true, coreMix)
    renderer.setPackedColor(PACKED_CYAN, (alphaValue * 0.85) | 0)
    renderer.glowOrb(enemy.x, enemy.y, radius * 0.55, 0.6, 0.96)
  } else if (enemy.kind === 'proton') {
    const spin = ctx.time * 12 + enemy.phase
    renderer.setPackedColor(packedColor, alphaValue)
    renderer.glowOrb(enemy.x, enemy.y, radius * 1.75, 0.75, 0.94)
    renderer.neonSquare(enemy.x, enemy.y, radius, spin, 0.9)
  } else if (enemy.kind === 'repulsar') {
    if (!fleet) {
      renderer.neonPolygon(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, radius, enemy.angle, coreMix)
      renderer.setWidth(stroke * 0.68)
      renderer.neonPolygon(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, radius * 0.56, enemy.angle, 0.65)
    }
    if (enemy.shieldHits > 0) {
      const shieldRadius = radius * 1.18
      const halfArc = REPULSAR_SHIELD_ART.arcHalfAngle
      renderer.setWidth(stroke * 1.25)
      renderer.setPackedColor(PACKED_REPULSAR_SHIELD, alphaValue)
      renderer.neonArc(enemy.x, enemy.y, shieldRadius, enemy.angle - halfArc, enemy.angle + halfArc, 0.95)
      renderer.setWidth(stroke * 0.65)
      renderer.setPackedColor(PACKED_REPULSAR_CORE, (alphaValue * 0.85) | 0)
      renderer.neonArc(enemy.x, enemy.y, shieldRadius * 1.14, enemy.angle - halfArc * 0.78, enemy.angle + halfArc * 0.78, 0.9)
    }
  } else {
    const baseColor = enemy.mutated ? MUTATED_ART.color : ctx.world.enemyColor(enemy.kind)
    const colorHex = flashing ? COLORS.white : baseColor
    const danger = clamp((enemy.mass - 1) / (BLACKHOLE_ERUPT_MASS - 1), 0, 1)
    const pulse = Math.sin(ctx.time * (enemy.awake ? 7 + danger * 10 : 3) + enemy.phase) * (2.5 + danger * 4)
    const ringColor = danger > 0.65 ? COLORS.gold : enemy.awake ? colorHex : '#b03055'
    renderer.setColor(ringColor, Math.floor(alpha * (enemy.awake ? 245 : 155)))
    renderer.shockRing(enemy.x, enemy.y, radius + pulse, 10 + danger * 8, 0.72 + danger * 0.25)
    if (enemy.awake) {
      renderer.setColor(COLORS.orange, Math.floor(alpha * (145 + danger * 95)))
      renderer.shockRing(enemy.x, enemy.y, radius * 1.28 + pulse * 0.7, 7 + danger * 5, 0.65)
      renderer.setWidth(stroke * 0.9)
      renderer.setColor(danger > 0.5 ? COLORS.white : colorHex, Math.floor(alpha * 210))
      renderer.neonArc(enemy.x, enemy.y, radius * 0.56, -ctx.time * 3.4, -ctx.time * 3.4 + Math.PI * 1.35, 0.85)
      renderer.neonArc(enemy.x, enemy.y, radius * 0.88, ctx.time * 2.2, ctx.time * 2.2 + Math.PI * 0.85, 0.75)
    }
  }

  if (enemy.mutated) {
    const auraR = radius * MUTATED_ART.ringScale * (1 + Math.sin(ctx.time * 14 + enemy.phase) * 0.08)
    renderer.setColor(MUTATED_ART.accent, Math.floor(alpha * 220))
    renderer.shockRing(enemy.x, enemy.y, auraR, 5.5, 0.85)
    renderer.setWidth(stroke * 0.75)
    for (let tick = 0; tick < 3; tick += 1) {
      const a = ctx.time * 6 + tick * Math.PI * 2 / 3
      renderer.neonSegment(
        enemy.x + Math.cos(a) * auraR * 0.82, enemy.y + Math.sin(a) * auraR * 0.82,
        enemy.x + Math.cos(a) * auraR * 1.22, enemy.y + Math.sin(a) * auraR * 1.22,
        0.92
      )
    }
  }
  if (enemy.armored) drawEnemyArmor(renderer, enemy, radius, alpha)
}

function drawEnemyArmor(renderer: VectorRenderer, enemy: Enemy, radius: number, alpha: number): void {
  const art = ENEMY_ARMOR_ART
  const pulse = 1 + Math.sin(enemy.age * art.pulseSpeed + enemy.phase) * art.pulseDepth
  const shieldRadius = radius * art.radiusScale * pulse
  renderer.setColor(enemy.hitFlash > 0.035 ? COLORS.white : art.color, Math.floor(alpha * 195))
  renderer.shockRing(enemy.x, enemy.y, shieldRadius, 6, 0.72)
  renderer.setWidth(art.healthWidth * 1.4)
  const start = Math.PI * 0.5
  renderer.neonArc(enemy.x, enemy.y, shieldRadius + 4, start, start + Math.PI * 2 * clamp(enemy.health / enemy.maxHealth, 0, 1), 0.9)
}
