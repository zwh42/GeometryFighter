import { BACKGROUND_THEMES, LAYOUT } from './design-tokens.ts'
import type { BackgroundTheme } from './design-tokens.ts'

export const DESIGN_WIDTH = 720
export const DESIGN_HEIGHT = 1280
export const RENDER_PIXEL_RATIO = 1
export const GRID_SPACING = 64
export const MAX_PARTICLES = 2048
export const MAX_RIPPLES = 32
export const MAX_GRID_WARP_RIPPLES = 8
export const STAR_COUNT = 84

export function selectBackgroundTheme(random: () => number = Math.random): BackgroundTheme {
  return BACKGROUND_THEMES[Math.floor(random() * BACKGROUND_THEMES.length)]
}

export interface GridBounds {
  readonly minimumColumn: number
  readonly maximumColumn: number
  readonly minimumRow: number
  readonly maximumRow: number
  readonly columnCount: number
  readonly rowCount: number
}

export interface ViewportSize {
  readonly width: number
  readonly height: number
}

export interface SafeAreaBounds extends ViewportSize {
  readonly x: number
  readonly y: number
}

export interface HudLayoutInput {
  readonly viewport: ViewportSize
  readonly safeArea: SafeAreaBounds
  readonly labelHeight: number
  readonly obstructionTop: number
}

export interface HudLayout {
  readonly leftX: number
  readonly rightX: number
  readonly y: number
  readonly statusWidth: number
  readonly topInset: number
}

export function hudLayout(input: HudLayoutInput): HudLayout {
  const { viewport, safeArea, labelHeight, obstructionTop } = input
  const safeTop = Math.max(0, Math.min(viewport.height * 0.25, viewport.height - safeArea.y - safeArea.height))
  const safeLeft = Math.max(0, Math.min(viewport.width * 0.25, safeArea.x))
  const safeRight = Math.max(0, Math.min(viewport.width * 0.25, viewport.width - safeArea.x - safeArea.width))
  const leftInset = Math.max(LAYOUT.scoreEdge, safeLeft + LAYOUT.hudSafePadding)
  const rightInset = Math.max(LAYOUT.scoreEdge, safeRight + LAYOUT.hudSafePadding)
  const leftX = -viewport.width * 0.5 + leftInset
  const rightX = viewport.width * 0.5 - rightInset
  const topInset = Math.max(LAYOUT.hudMinimumTop, safeTop + LAYOUT.hudSafePadding, obstructionTop + LAYOUT.hudSafePadding)
  return {
    leftX,
    rightX,
    y: viewport.height * 0.5 - topInset - labelHeight * 0.5,
    statusWidth: rightX - leftX - LAYOUT.scoreWidth - LAYOUT.hudColumnGap,
    topInset
  }
}

export function gridBounds(width: number, height: number, spacing: number): GridBounds {
  const columns = Math.ceil(width / spacing) + 2
  const rows = Math.ceil(height / spacing) + 2
  const minimumColumn = -Math.floor(columns / 2)
  const maximumColumn = Math.ceil(columns / 2)
  const minimumRow = -Math.floor(rows / 2)
  const maximumRow = Math.ceil(rows / 2)
  return {
    minimumColumn,
    maximumColumn,
    minimumRow,
    maximumRow,
    columnCount: maximumColumn - minimumColumn + 1,
    rowCount: maximumRow - minimumRow + 1
  }
}

export function gridPointCount(bounds: GridBounds): number {
  return bounds.columnCount * bounds.rowCount
}

export function gridPointIndex(bounds: GridBounds, column: number, row: number): number {
  return (column - bounds.minimumColumn) * bounds.rowCount + row - bounds.minimumRow
}

export interface LatticePoint {
  x: number
  y: number
}

export type WarpTargetFn = (x: number, y: number, output: LatticePoint) => void

export class GridWellField {
  density = new Float64Array(0)
  pullX = new Float64Array(0)
  pullY = new Float64Array(0)

  build(layout: GridBounds, spacing: number, wells: readonly number[]): void {
    const count = gridPointCount(layout)
    if (this.density.length !== count) {
      this.density = new Float64Array(count)
      this.pullX = new Float64Array(count)
      this.pullY = new Float64Array(count)
    } else {
      this.density.fill(0)
      this.pullX.fill(0)
      this.pullY.fill(0)
    }
    for (let well = 0; well < wells.length; well += 4) {
      const x = wells[well]
      const y = wells[well + 1]
      const reach = wells[well + 2]
      const mass = wells[well + 3]
      const reachSquared = reach * reach
      const firstColumn = Math.max(layout.minimumColumn, Math.ceil((x - reach) / spacing))
      const lastColumn = Math.min(layout.maximumColumn, Math.floor((x + reach) / spacing))
      const firstRow = Math.max(layout.minimumRow, Math.ceil((y - reach) / spacing))
      const lastRow = Math.min(layout.maximumRow, Math.floor((y + reach) / spacing))
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const dx = x - column * spacing
        const dxSquared = dx * dx
        let index = gridPointIndex(layout, column, firstRow)
        for (let row = firstRow; row <= lastRow; row += 1, index += 1) {
          const dy = y - row * spacing
          const radiusSquared = dxSquared + dy * dy
          if (radiusSquared >= reachSquared) continue
          const falloff = 1 - radiusSquared / reachSquared
          const weight = falloff * falloff * falloff * mass
          this.density[index] += weight
          this.pullX[index] += dx * weight
          this.pullY[index] += dy * weight
        }
      }
    }
  }
}

// Coupled 2D elastic spring-mass lattice with per-node luminous energy heat.
// Each node is anchored to its rest position plus external warp targets AND
// coupled to its 4 orthogonal neighbors so explosions and bullet wakes
// propagate outward as genuine rubbery neon waves.
export class ReactiveGridLattice {
  readonly points: LatticePoint[] = []
  heat = new Float32Array(0)
  heatR = new Float32Array(0)
  heatG = new Float32Array(0)
  heatB = new Float32Array(0)
  private offsetX = new Float32Array(0)
  private offsetY = new Float32Array(0)
  private velocityX = new Float32Array(0)
  private velocityY = new Float32Array(0)
  private readonly scratch: LatticePoint = { x: 0, y: 0 }
  private readonly stiffness: number
  private readonly damping: number
  private readonly coupling: number
  private minimumColumn = 0
  private minimumRow = 0
  private rowCount = 0
  private columnCount = 0
  private spacing = 0

  constructor(stiffness: number, damping: number, coupling = 34) {
    this.stiffness = stiffness
    this.damping = damping
    this.coupling = coupling
  }

  private ensureSize(layout: GridBounds, spacing: number): void {
    if (
      this.minimumColumn === layout.minimumColumn &&
      this.minimumRow === layout.minimumRow &&
      this.rowCount === layout.rowCount &&
      this.columnCount === layout.columnCount &&
      this.spacing === spacing
    ) return
    const count = gridPointCount(layout)
    this.points.length = count
    this.offsetX = new Float32Array(count)
    this.offsetY = new Float32Array(count)
    this.velocityX = new Float32Array(count)
    this.velocityY = new Float32Array(count)
    this.heat = new Float32Array(count)
    this.heatR = new Float32Array(count)
    this.heatG = new Float32Array(count)
    this.heatB = new Float32Array(count)
    this.minimumColumn = layout.minimumColumn
    this.minimumRow = layout.minimumRow
    this.rowCount = layout.rowCount
    this.columnCount = layout.columnCount
    this.spacing = spacing
    for (let column = layout.minimumColumn; column <= layout.maximumColumn; column += 1) {
      for (let row = layout.minimumRow; row <= layout.maximumRow; row += 1) {
        const index = gridPointIndex(layout, column, row)
        this.points[index] = { x: column * spacing, y: row * spacing }
      }
    }
  }

  advance(layout: GridBounds, spacing: number, dt: number, target: WarpTargetFn): void {
    this.ensureSize(layout, spacing)
    const step = Math.min(Math.max(0, dt), 0.034)
    if (step === 0) return
    const rows = layout.rowCount
    const cols = layout.columnCount
    const heatDecay = Math.exp(-3.2 * step)
    const maxDisp = spacing * 0.44
    const maxDispSq = maxDisp * maxDisp
    const offX = this.offsetX
    const offY = this.offsetY
    const velX = this.velocityX
    const velY = this.velocityY
    const heat = this.heat

    // Pass 1: integrate spring velocities using anchor + 4-neighbor coupling.
    for (let c = 0; c < cols; c += 1) {
      const column = layout.minimumColumn + c
      const restX = column * spacing
      const base = c * rows
      const isEdgeCol = c === 0 || c === cols - 1
      for (let r = 0; r < rows; r += 1) {
        const index = base + r
        const row = layout.minimumRow + r
        const restY = row * spacing
        target(restX, restY, this.scratch)

        const ox = offX[index]
        const oy = offY[index]
        let ax = (this.scratch.x - ox) * this.stiffness
        let ay = (this.scratch.y - oy) * this.stiffness

        if (!isEdgeCol && r > 0 && r < rows - 1) {
          const avgNeighborX = (offX[index - 1] + offX[index + 1] + offX[index - rows] + offX[index + rows]) * 0.25
          const avgNeighborY = (offY[index - 1] + offY[index + 1] + offY[index - rows] + offY[index + rows]) * 0.25
          ax += (avgNeighborX - ox) * this.coupling
          ay += (avgNeighborY - oy) * this.coupling
        } else {
          // Softly anchor arena perimeter so boundaries stay taut.
          ax *= 1.8
          ay *= 1.8
        }

        let vx = velX[index] + (ax - velX[index] * this.damping) * step
        let vy = velY[index] + (ay - velY[index] * this.damping) * step
        // Clamp extreme velocities so multi-bomb bursts remain rock stable.
        const maxV = 1800
        if (vx > maxV) vx = maxV
        else if (vx < -maxV) vx = -maxV
        if (vy > maxV) vy = maxV
        else if (vy < -maxV) vy = -maxV
        velX[index] = vx
        velY[index] = vy
      }
    }

    // Pass 2: update positions, clamp strain, and decay luminous heat.
    for (let c = 0; c < cols; c += 1) {
      const restX = (layout.minimumColumn + c) * spacing
      const base = c * rows
      for (let r = 0; r < rows; r += 1) {
        const index = base + r
        const restY = (layout.minimumRow + r) * spacing
        let ox = offX[index] + velX[index] * step
        let oy = offY[index] + velY[index] * step
        const distSq = ox * ox + oy * oy
        if (distSq > maxDispSq) {
          const scale = maxDisp / Math.sqrt(distSq)
          ox *= scale
          oy *= scale
          velX[index] *= 0.65
          velY[index] *= 0.65
        }
        offX[index] = ox
        offY[index] = oy
        const point = this.points[index]
        point.x = restX + ox
        point.y = restY + oy
        // Strain itself keeps displaced lines subtly energized.
        const strain = Math.min(0.65, Math.sqrt(distSq) / 72)
        const nextHeat = heat[index] * heatDecay
        heat[index] = nextHeat > strain ? nextHeat : strain
      }
    }
  }

  kick(layout: GridBounds, spacing: number, x: number, y: number, radius: number, force: number, r = 66, g = 239, b = 255, heatGain = 0.25): void {
    this.ensureSize(layout, spacing)
    const span = Math.max(1, Math.ceil(radius / spacing))
    const column = Math.round(x / spacing)
    const row = Math.round(y / spacing)
    const radiusSquared = radius * radius
    const minC = Math.max(layout.minimumColumn, column - span)
    const maxC = Math.min(layout.maximumColumn, column + span)
    const minR = Math.max(layout.minimumRow, row - span)
    const maxR = Math.min(layout.maximumRow, row + span)
    for (let cellColumn = minC; cellColumn <= maxC; cellColumn += 1) {
      const dx = cellColumn * spacing - x
      const dxSq = dx * dx
      for (let cellRow = minR; cellRow <= maxR; cellRow += 1) {
        const dy = cellRow * spacing - y
        const distanceSquared = dxSq + dy * dy
        if (distanceSquared > radiusSquared) continue
        const distance = Math.max(1, Math.sqrt(distanceSquared))
        if (distance > radius) continue
        const falloff = 1 - distance / radius
        const push = falloff * force
        const index = gridPointIndex(layout, cellColumn, cellRow)
        this.velocityX[index] += dx / distance * push
        this.velocityY[index] += dy / distance * push
        if (heatGain > 0) {
          const added = falloff * heatGain
          const prev = this.heat[index]
          const next = Math.min(1, prev + added)
          const mix = next > 0.001 ? added / (prev + added) : 1
          this.heatR[index] = this.heatR[index] * (1 - mix) + r * mix
          this.heatG[index] = this.heatG[index] * (1 - mix) + g * mix
          this.heatB[index] = this.heatB[index] * (1 - mix) + b * mix
          this.heat[index] = next
        }
      }
    }
  }

  // Instantaneous explosive grid shock impulse + luminous color wave.
  applyExplosion(layout: GridBounds, spacing: number, x: number, y: number, radius: number, force: number, r: number, g: number, b: number, heatGain = 0.95): void {
    this.kick(layout, spacing, x, y, radius, force, r, g, b, heatGain)
  }

  // Continuous inward gravitational pull (used by black holes).
  applyImplosion(layout: GridBounds, spacing: number, x: number, y: number, radius: number, force: number, r: number, g: number, b: number, heatGain = 0.45): void {
    this.kick(layout, spacing, x, y, radius, -force, r, g, b, heatGain)
  }
}

export function titleGlowPulse(time: number): number {
  const breathe = 0.72 + 0.18 * Math.sin(time * 2.1) + 0.08 * Math.sin(time * 5.7 + 1.3)
  const stutter = (time * 0.31) % 1 < 0.045 ? 0.55 + 0.45 * Math.sin(time * 90) : 1
  return Math.min(1, Math.max(0.3, breathe * stutter))
}
