// Reactive elastic grid & era backdrop renderer extracted from GameApp.
// Owns gravity-well collection, shockwave ripple sampling, elastic lattice
// stepping, and stadium border rendering.

import type { ArenaDepth } from './arena-depth.ts'
import { ACID_LIME, drawAcidSignal } from './acid-art.ts'
import { paintingFor } from './scenery.ts'
import { drawScenery } from './scenery-art.ts'
import type { BeatState, Vector } from './core-types.ts'
import { COLORS, ENEMY_ART_RADIUS, GRID_LINES, LAYOUT, STROKES } from './design-tokens.ts'
import type { FireworkEffects, RgbTuple, Shockwave } from './effects.ts'
import type { FrameOptions } from './gl-surface.ts'
import {
  GRID_SPACING,
  GridWellField,
  MAX_GRID_WARP_RIPPLES,
  ReactiveGridLattice,
  gridPointIndex,
  type GridBounds
} from './presentation.ts'
import { parseHexRgb, type VectorRenderer } from './renderer.ts'
import { clamp, length, type GeometryWorld } from './simulation.ts'
import type { Synth } from './synth.ts'
import {
  ACID,
  FACET,
  MONO,
  NEON,
  PAPER,
  PIXEL,
  STARDUST,
  bossMaterialSlots,
  drawDotField,
  drawHangarFaces,
  drawStardust,
  unfold,
  visualSector,
  type Era
} from './visual-era.ts'

const GRID_WAKE_RADIUS = 88
const GRID_WAKE_FORCE_SCALE = 0.16
const GRID_WELL_REACH_BASE = 220
const GRID_WELL_REACH_SCALE = 4.2
const GRID_WELL_RADIUS_REFERENCE = 13
const GRID_WELL_DEPTH = 26
const GRID_WELL_CONTRACTION = 0.22
const GRID_WARP_CLAMP = GRID_SPACING * 0.42

export interface GridStar {
  x: number
  y: number
  depth: number
  size: number
  phase: number
}

export interface GridRenderContext {
  readonly world: GeometryWorld
  readonly effects: FireworkEffects
  readonly arenaDepth: ArenaDepth
  readonly synth: Synth
  readonly gridLattice: ReactiveGridLattice
  readonly gridWellField: GridWellField
  readonly gridLayout: GridBounds
  readonly gridWells: number[]
  readonly activeGridRipples: Shockwave[]
  readonly stars: readonly GridStar[]
  readonly combatStars: readonly GridStar[]
  readonly era: Era
  readonly bossEra: Era
  readonly compactArt: boolean
  readonly qualityTier: number
  readonly unitsPerCssPixel: number
  readonly frameDt: number
  readonly hullPulse: number
  readonly borderPulse: number
  readonly themeGridPacked: number
  readonly themeStarsPacked: number
  readonly themeGridRgb: RgbTuple
  readonly themeEdgeRgb: RgbTuple
  readonly hasAircraftLayer: boolean
  readonly frameOptions: Pick<FrameOptions, 'acid' | 'scenery'>
  dustBeat: BeatState | null
}

export function renderGridLayer(ctx: GridRenderContext, renderer: VectorRenderer): void {
  const width = ctx.world.width
  const height = ctx.world.height
  const elastic = ctx.era <= PIXEL || ctx.era === NEON
  ctx.gridLattice.setDormant(!elastic)
  if (elastic) prepareWarpedGridState(ctx, GRID_SPACING)

  const { eyeX, eyeY, time } = ctx.arenaDepth
  const run = ctx.world.expedition
  const scene = paintingFor(ctx.era)
  const elapsed = ctx.world.elapsed
  const quality = ctx.compactArt ? Math.min(1, ctx.qualityTier) : ctx.qualityTier
  renderer.setBlendMode('alpha')
  if (ctx.era <= PIXEL) {
    drawDotField(renderer, ctx.gridLattice, width, height, elapsed, ctx.themeStarsPacked,
      ctx.era === MONO, unfold(run), ctx.compactArt)
  } else if (ctx.era === FACET) {
    drawHangarFaces(renderer, width, height, eyeX, eyeY, ctx.themeStarsPacked, unfold(run))
  } else if (ctx.era === NEON) {
    drawGridLatticeLayer(ctx, renderer, false)
    if (ctx.qualityTier >= 1 && ctx.world.state === 'title') drawFineGridLayer(ctx, renderer)
  } else if (ctx.era === ACID) {
    const acid = ctx.frameOptions.acid
    drawAcidSignal(renderer, width, height, elapsed, acid ? quality : 0, acid?.fade ?? unfold(run))
  } else if (scene) {
    drawScenery(renderer, scene, width, height, elapsed, quality, unfold(run), !!ctx.frameOptions.scenery)
  } else if (run && (ctx.era === STARDUST || !ctx.hasAircraftLayer)) {
    // Route colours already belong to this seed. No random rolls or particle allocations.
    const tint = run.stages[Math.max(0, visualSector(run) - 1)]?.color
    if (ctx.world.state === 'playing' && !ctx.world.inDeathPause) ctx.dustBeat = ctx.synth.beatSnapshot()
    drawStardust(renderer, width, height, elapsed, ctx.dustBeat,
      tint ? parseHexRgb(tint) : ctx.themeStarsPacked, quality, unfold(run))
  }

  renderer.setBlendMode('additive')
  if (ctx.era === NEON || ctx.era === FACET) {
    const stars = ctx.world.state === 'title' ? ctx.stars : ctx.combatStars
    // Relocate stars to the boss chassis within the existing budget.
    const reserved = ctx.era === NEON && run?.boss ? bossMaterialSlots(ctx.bossEra, run.boss) : 0
    renderer.emitStars(stars, width, height, eyeX, eyeY, time, ctx.themeStarsPacked, stars.length - reserved)
  }
  if (ctx.era === NEON) drawGridLatticeLayer(ctx, renderer, true)

  // 3D extruded stadium neon walls: recessed inner frame + corner depth rails + bright top rim.
  const warning = ctx.hullPulse
  const edgeR = ctx.themeEdgeRgb.r + (255 - ctx.themeEdgeRgb.r) * Math.max(ctx.borderPulse, warning)
  const edgeG = (ctx.themeEdgeRgb.g + (255 - ctx.themeEdgeRgb.g) * ctx.borderPulse) * (1 - warning) + 52 * warning
  const edgeB = (ctx.themeEdgeRgb.b + (255 - ctx.themeEdgeRgb.b) * ctx.borderPulse) * (1 - warning) + 66 * warning
  const outerLeft = -width * 0.5 + LAYOUT.arenaInset
  const outerBottom = -height * 0.5 + LAYOUT.arenaInset
  const outerW = width - LAYOUT.arenaInset * 2
  const outerH = height - LAYOUT.arenaInset * 2
  if (ctx.era !== NEON && ctx.era !== STARDUST) {
    if (scene && !warning && !ctx.borderPulse) renderer.setColor(scene.leading, 116)
    else if (ctx.era === PAPER && !warning && !ctx.borderPulse) renderer.setColor(COLORS.white, 135)
    else if (ctx.era === MONO && !warning && !ctx.borderPulse) renderer.setColor('#acced6', 144)
    else if (ctx.era === ACID && !warning && !ctx.borderPulse) renderer.setColor(ACID_LIME, 172)
    else renderer.setRgb(edgeR, edgeG, edgeB, 224)
    renderer.setWidth(STROKES.gridBoundary + Math.max(ctx.borderPulse, warning) * 4)
    renderer.rectStroke(outerLeft, outerBottom, outerW, outerH)
    for (let side = -1; side <= 1; side += 2) {
      for (let end = -1; end <= 1; end += 2) {
        const x = side * outerLeft, y = end * outerBottom
        renderer.rectFill(x, y, side * 30, end * 7)
        renderer.rectFill(x, y, side * 7, end * 30)
      }
    }
    return
  }
  // At low quality the recessed frame carries the perspective without a full-screen pass.
  const depth = ctx.qualityTier === 0 ? 0.34 : 0.045
  const innerX = outerLeft + (eyeX - outerLeft) * depth
  const innerY = outerBottom + (eyeY - outerBottom) * depth
  const innerW = outerW * (1 - depth)
  const innerH = outerH * (1 - depth)
  renderer.setWidth(2.2)
  renderer.setRgb(edgeR, edgeG, edgeB, ctx.qualityTier === 0 ? 45 : 52)
  renderer.neonRectStroke(innerX, innerY, innerW, innerH, 0.25)
  renderer.neonSegment(outerLeft, outerBottom, innerX, innerY, 0.3)
  renderer.neonSegment(outerLeft + outerW, outerBottom, innerX + innerW, innerY, 0.3)
  renderer.neonSegment(outerLeft + outerW, outerBottom + outerH, innerX + innerW, innerY + innerH, 0.3)
  renderer.neonSegment(outerLeft, outerBottom + outerH, innerX, innerY + innerH, 0.3)
  if (ctx.qualityTier === 0) {
    renderer.setRgb(edgeR, edgeG, edgeB, 31)
    for (let i = 1; i < 8; i++) {
      const t = i / 8
      renderer.segment(outerLeft, outerBottom + outerH * t, innerX, innerY + innerH * t)
      renderer.segment(outerLeft + outerW, outerBottom + outerH * t, innerX + innerW, innerY + innerH * t)
      if (i % 2 === 0) {
        renderer.segment(outerLeft + outerW * t, outerBottom, innerX + innerW * t, innerY)
        renderer.segment(outerLeft + outerW * t, outerBottom + outerH, innerX + innerW * t, innerY + innerH)
      }
    }
  }
  renderer.setWidth(STROKES.gridBoundary + Math.max(ctx.borderPulse, warning) * 4)
  renderer.setRgb(edgeR, edgeG, edgeB, 240)
  renderer.neonRectStroke(outerLeft, outerBottom, outerW, outerH, 0.85)
}

export function prepareWarpedGridState(ctx: GridRenderContext, spacing: number): void {
  const layout = ctx.gridLayout
  ctx.gridWells.length = 0
  const enemies = ctx.world.enemies
  const enemyCount = enemies.length
  for (let i = 0; i < enemyCount; i += 1) {
    const enemy = enemies[i]
    if (enemy.dead) continue
    const grace = enemy.spawnGrace > 0 ? enemy.spawnGrace : 0.45
    const materializing = clamp(enemy.spawnTimer / grace, 0, 1)
    if (materializing >= 1) continue
    const artRadius = ENEMY_ART_RADIUS[enemy.kind] * enemy.childScale
    const bulk = artRadius / GRID_WELL_RADIUS_REFERENCE
    ctx.gridWells.push(
      enemy.x,
      enemy.y,
      GRID_WELL_REACH_BASE + artRadius * GRID_WELL_REACH_SCALE * Math.sqrt(enemy.mass),
      enemy.mass * bulk * bulk * (1 - materializing) * (enemy.kind === 'blackhole' && enemy.awake ? 2.6 : 1)
    )
  }
  const player = ctx.world.player
  if (player.alive && ctx.world.state !== 'title') ctx.gridWells.push(player.x, player.y, 240, 1.0)
  const boss = ctx.world.expedition?.boss
  if (boss && boss.health > 0) {
    const bossMass = boss.kind === 'vortex' ? (boss.enraged ? 5.6 : 4.6) : (boss.enraged ? 4.4 : 3.4)
    ctx.gridWells.push(boss.x, boss.y, boss.kind === 'vortex' ? 380 : 320, bossMass)
    for (const part of boss.parts) {
      if (!part.dead) ctx.gridWells.push(part.x, part.y, 170, 1.1)
    }
  }
  for (const wing of ctx.world.wingmen) ctx.gridWells.push(wing.x, wing.y, 180, 0.55)
  for (const ally of ctx.world.allies) ctx.gridWells.push(ally.x, ally.y, 200, 0.6)
  for (const turret of ctx.world.turrets) if (!turret.dead) ctx.gridWells.push(turret.x, turret.y, 240, 1.3)
  for (const hole of ctx.world.singularities) if (!hole.dead) ctx.gridWells.push(hole.x, hole.y, 300, 3.4)

  ctx.activeGridRipples.length = 0
  const waves = ctx.effects.shockwaves
  const firstRipple = Math.max(0, waves.length - MAX_GRID_WARP_RIPPLES)
  for (let index = firstRipple; index < waves.length; index += 1) {
    ctx.activeGridRipples.push(waves[index])
  }

  const dt = ctx.world.state === 'paused' || ctx.world.inDeathPause ? 0 : ctx.frameDt
  ctx.gridWellField.build(layout, spacing, ctx.gridWells)
  ctx.gridLattice.advanceWithField(
    layout, spacing, dt,
    ctx.gridWellField, ctx.activeGridRipples,
    GRID_WELL_CONTRACTION, GRID_WELL_DEPTH, GRID_WARP_CLAMP
  )
  if (dt === 0) return

  // Active black holes & friendly singularities continuously tug & heat the grid rim.
  for (const enemy of ctx.world.enemies) {
    if (!enemy.dead && enemy.kind === 'blackhole' && enemy.awake && enemy.spawnTimer <= 0) {
      ctx.gridLattice.applyImplosion(layout, spacing, enemy.x, enemy.y, 220 * enemy.mass, 420 * enemy.mass * dt, 255, 80, 110, 0.8 * dt)
    }
  }
  for (const hole of ctx.world.singularities) {
    if (!hole.dead) {
      ctx.gridLattice.applyImplosion(layout, spacing, hole.x, hole.y, 270, 560 * dt, 168, 92, 255, 0.9 * dt)
    }
  }
  // Bullets plough glowing golden furrows across the elastic grid (bounded O(1) wake ceiling!).
  if (ctx.qualityTier >= 1) {
    const bullets = ctx.world.bullets
    const maxWakes = ctx.qualityTier === 2 ? 48 : 24
    const stride = bullets.length > maxWakes ? Math.ceil(bullets.length / maxWakes) : 1
    for (let i = 0; i < bullets.length; i += stride) {
      const bullet = bullets[i]
      if (bullet.life <= 0) continue
      const speedSq = bullet.vx * bullet.vx + bullet.vy * bullet.vy
      if (speedSq < 1) continue
      const speed = Math.sqrt(speedSq)
      const isOverload = bullet.kind === 'overload'
      const isSplit = bullet.kind === 'cluster' || bullet.kind === 'shard'
      const isRicochet = bullet.kind === 'ricochet'
      ctx.gridLattice.kick(
        layout, spacing, bullet.x, bullet.y, GRID_WAKE_RADIUS, speed * GRID_WAKE_FORCE_SCALE * dt,
        isOverload ? 66 : isRicochet ? 77 : isSplit ? 255 : 255,
        isOverload ? 239 : isRicochet ? 255 : isSplit ? 72 : 210,
        isOverload ? 255 : isRicochet ? 103 : isSplit ? 237 : 90,
        0.13
      )
    }
  }
}

export function computeWarpTarget(ctx: GridRenderContext, x: number, y: number, output: Vector): void {
  output.x = 0
  output.y = 0
  for (const ripple of ctx.activeGridRipples) {
    const dx = x - ripple.x
    const dy = y - ripple.y
    const reach = ripple.radius + 95
    if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue
    const distance = Math.max(1, length(dx, dy))
    const band = Math.abs(distance - ripple.radius)
    if (band < 95) {
      const fade = ripple.life / ripple.maxLife
      const force = Math.sin((1 - band / 95) * Math.PI) * ripple.strength * fade
      output.x += dx / distance * force
      output.y += dy / distance * force
    }
  }
  const index = gridPointIndex(ctx.gridLayout, x / GRID_SPACING, y / GRID_SPACING)
  const density = ctx.gridWellField.density[index]
  const pullX = ctx.gridWellField.pullX[index]
  const pullY = ctx.gridWellField.pullY[index]
  const compression = 1 / (1 + density)
  output.x += pullX * GRID_WELL_CONTRACTION * compression
  output.y += pullY * GRID_WELL_CONTRACTION * compression - GRID_WELL_DEPTH * density * compression
  const magnitude = length(output.x, output.y)
  if (magnitude > GRID_WARP_CLAMP) {
    const scale = GRID_WARP_CLAMP / magnitude
    output.x *= scale
    output.y *= scale
  }
}

function drawGridLatticeLayer(ctx: GridRenderContext, renderer: VectorRenderer, heatedPass: boolean): void {
  const layout = ctx.gridLayout
  const lattice = ctx.gridLattice
  if (lattice.posX.length === 0) return
  if (!heatedPass) {
    renderer.emitGridBase(
      lattice.posX, lattice.posY, lattice.offsetX, lattice.offsetY, lattice.heat,
      layout.columnCount, layout.rowCount,
      lattice.hasDisplacement, lattice.hasHeat,
      ctx.world.state === 'title' ? 0.6 : Math.max(0.6, 0.52 * ctx.unitsPerCssPixel),
      ctx.themeGridPacked, ctx.world.state === 'title' ? GRID_LINES.main.alpha : 60 * unfold(ctx.world.expedition)
    )
    return
  }
  if (!lattice.hasHeat) return
  renderer.emitGridHeated(
    lattice.posX, lattice.posY, lattice.heat, lattice.heatR, lattice.heatG, lattice.heatB,
    layout.columnCount, layout.rowCount,
    ctx.themeGridRgb.r, ctx.themeGridRgb.g, ctx.themeGridRgb.b,
    ctx.themeEdgeRgb.r, ctx.themeEdgeRgb.g, ctx.themeEdgeRgb.b
  )
}

function drawFineGridLayer(ctx: GridRenderContext, renderer: VectorRenderer): void {
  const layout = ctx.gridLayout
  const lattice = ctx.gridLattice
  if (lattice.posX.length === 0) return
  renderer.emitGridFine(
    lattice.posX, lattice.posY,
    layout.columnCount, layout.rowCount,
    lattice.hasDisplacement,
    0.425, ctx.themeGridPacked, GRID_LINES.fine.alpha
  )
}
