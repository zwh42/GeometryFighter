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

export interface GridRippleLike {
  readonly x: number
  readonly y: number
  readonly radius: number
  readonly life: number
  readonly maxLife: number
  readonly strength: number
}

export type WarpTargetFn = (x: number, y: number, output: LatticePoint) => void

export class GridWellField {
  density = new Float64Array(0)
  pullX = new Float64Array(0)
  pullY = new Float64Array(0)
  hasWells = false

  build(layout: GridBounds, spacing: number, wells: readonly number[]): void {
    const count = gridPointCount(layout)
    if (this.density.length !== count) {
      this.density = new Float64Array(count)
      this.pullX = new Float64Array(count)
      this.pullY = new Float64Array(count)
      this.hasWells = false
    } else if (this.hasWells) {
      this.density.fill(0)
      this.pullX.fill(0)
      this.pullY.fill(0)
      this.hasWells = false
    }
    const len = wells.length
    if (len === 0) return
    const density = this.density
    const pullX = this.pullX
    const pullY = this.pullY
    const invSpacing = 1 / spacing
    const minCol = layout.minimumColumn
    const maxCol = layout.maximumColumn
    const minRow = layout.minimumRow
    const maxRow = layout.maximumRow
    const rowCount = layout.rowCount
    let touched = false
    for (let well = 0; well < len; well += 4) {
      const x = wells[well]
      const y = wells[well + 1]
      const reach = wells[well + 2]
      const mass = wells[well + 3]
      const reachSquared = reach * reach
      const firstColumn = Math.max(minCol, Math.ceil((x - reach) * invSpacing))
      const lastColumn = Math.min(maxCol, Math.floor((x + reach) * invSpacing))
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const dx = x - column * spacing
        const dxSquared = dx * dx
        const remSq = reachSquared - dxSquared
        if (remSq <= 0) continue
        const spanY = Math.sqrt(remSq)
        const firstRow = Math.max(minRow, Math.ceil((y - spanY) * invSpacing))
        const lastRow = Math.min(maxRow, Math.floor((y + spanY) * invSpacing))
        if (firstRow > lastRow) continue
        let index = (column - minCol) * rowCount + firstRow - minRow
        for (let row = firstRow; row <= lastRow; row += 1, index += 1) {
          const dy = y - row * spacing
          const radiusSquared = dxSquared + dy * dy
          if (radiusSquared >= reachSquared) continue
          const falloff = 1 - radiusSquared / reachSquared
          const weight = falloff * falloff * falloff * mass
          density[index] += weight
          pullX[index] += dx * weight
          pullY[index] += dy * weight
          touched = true
        }
      }
    }
    this.hasWells = touched
  }
}

// Coupled 2D elastic spring-mass lattice with per-node luminous energy heat.
// Flat Float32Arrays power zero-pointer-chase rendering while keeping `points`
// strictly synchronized for callers and tests.
export class ReactiveGridLattice {
  private readonly _points: LatticePoint[] = []
  private pointsAccessed = false
  private dormant = false
  posX = new Float32Array(0)
  posY = new Float32Array(0)
  offsetX = new Float32Array(0)
  offsetY = new Float32Array(0)
  heat = new Float32Array(0)
  heatR = new Float32Array(0)
  heatG = new Float32Array(0)
  heatB = new Float32Array(0)
  hasHeat = false
  hasDisplacement = false
  private restX = new Float32Array(0)
  private restY = new Float32Array(0)
  private rippleX = new Float32Array(0)
  private rippleY = new Float32Array(0)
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

  // Faceted walls and star ribbons have no elastic surface. Discard impulses
  // while hidden so a later grid cannot echo an earlier arena or expedition.
  setDormant(dormant: boolean): void {
    if (this.dormant === dormant) return
    this.dormant = dormant
    if (!dormant) return
    this.velocityX.fill(0)
    this.velocityY.fill(0)
    this.offsetX.fill(0)
    this.offsetY.fill(0)
    this.heat.fill(0)
    this.heatR.fill(0)
    this.heatG.fill(0)
    this.heatB.fill(0)
    this.posX.set(this.restX)
    this.posY.set(this.restY)
    this.pointsAccessed = this.hasHeat = this.hasDisplacement = false
  }

  get points(): LatticePoint[] {
    if (!this.pointsAccessed) {
      const pts = this._points
      const px = this.posX
      const py = this.posY
      for (let i = 0; i < px.length; i += 1) {
        pts[i].x = px[i]
        pts[i].y = py[i]
      }
      this.pointsAccessed = true
    }
    return this._points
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
    this._points.length = count
    this.pointsAccessed = false
    this.posX = new Float32Array(count)
    this.posY = new Float32Array(count)
    this.restX = new Float32Array(count)
    this.restY = new Float32Array(count)
    this.rippleX = new Float32Array(count)
    this.rippleY = new Float32Array(count)
    this.offsetX = new Float32Array(count)
    this.offsetY = new Float32Array(count)
    this.velocityX = new Float32Array(count)
    this.velocityY = new Float32Array(count)
    this.heat = new Float32Array(count)
    this.heatR = new Float32Array(count)
    this.heatG = new Float32Array(count)
    this.heatB = new Float32Array(count)
    this.hasHeat = false
    this.hasDisplacement = false
    this.minimumColumn = layout.minimumColumn
    this.minimumRow = layout.minimumRow
    this.rowCount = layout.rowCount
    this.columnCount = layout.columnCount
    this.spacing = spacing
    for (let column = layout.minimumColumn; column <= layout.maximumColumn; column += 1) {
      const rx = column * spacing
      for (let row = layout.minimumRow; row <= layout.maximumRow; row += 1) {
        const ry = row * spacing
        const index = gridPointIndex(layout, column, row)
        this.restX[index] = rx
        this.restY[index] = ry
        this.posX[index] = rx
        this.posY[index] = ry
        this._points[index] = { x: rx, y: ry }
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
    const posX = this.posX
    const posY = this.posY
    const restXArr = this.restX
    const restYArr = this.restY
    const heat = this.heat
    const stiffness = this.stiffness
    const damping = this.damping
    const coupling = this.coupling
    const scratch = this.scratch

    // Pass 1: integrate spring velocities using anchor + 4-neighbor coupling.
    for (let c = 0; c < cols; c += 1) {
      const base = c * rows
      const isEdgeCol = c === 0 || c === cols - 1
      for (let r = 0; r < rows; r += 1) {
        const index = base + r
        target(restXArr[index], restYArr[index], scratch)

        const ox = offX[index]
        const oy = offY[index]
        let ax = (scratch.x - ox) * stiffness
        let ay = (scratch.y - oy) * stiffness

        if (!isEdgeCol && r > 0 && r < rows - 1) {
          const avgNeighborX = (offX[index - 1] + offX[index + 1] + offX[index - rows] + offX[index + rows]) * 0.25
          const avgNeighborY = (offY[index - 1] + offY[index + 1] + offY[index - rows] + offY[index + rows]) * 0.25
          ax += (avgNeighborX - ox) * coupling
          ay += (avgNeighborY - oy) * coupling
        } else {
          ax *= 1.8
          ay *= 1.8
        }

        let vx = velX[index] + (ax - velX[index] * damping) * step
        let vy = velY[index] + (ay - velY[index] * damping) * step
        if (vx > 1800) vx = 1800
        else if (vx < -1800) vx = -1800
        if (vy > 1800) vy = 1800
        else if (vy < -1800) vy = -1800
        velX[index] = vx
        velY[index] = vy
      }
    }

    // Pass 2: update positions, clamp strain, and decay luminous heat.
    let anyHeat = false
    let anyDisp = false
    const total = cols * rows
    const syncPoints = this.pointsAccessed
    const pts = this._points
    for (let index = 0; index < total; index += 1) {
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
      const px = restXArr[index] + ox
      const py = restYArr[index] + oy
      posX[index] = px
      posY[index] = py
      if (syncPoints) {
        const pt = pts[index]
        pt.x = px
        pt.y = py
      }
      if (distSq > 1e-4) anyDisp = true
      const strain = distSq > 1e-6 ? Math.min(0.65, Math.sqrt(distSq) * (1 / 72)) : 0
      const nextHeat = heat[index] * heatDecay
      const finalHeat = nextHeat > strain ? nextHeat : strain
      heat[index] = finalHeat
      if (finalHeat >= 0.08) anyHeat = true
    }
    this.hasHeat = anyHeat
    this.hasDisplacement = anyDisp
  }

  // Zero-callback, locality-accelerated spring integration for the live frame loop.
  // Mathematically identical to `advance()` with `warpTarget()`, but avoids per-node
  // callback dispatch, per-node ripple scans, and quiescent node work.
  advanceWithField(
    layout: GridBounds,
    spacing: number,
    dt: number,
    field: GridWellField,
    ripples: readonly GridRippleLike[],
    wellContraction: number,
    wellDepth: number,
    warpClamp: number
  ): void {
    this.ensureSize(layout, spacing)
    const step = dt < 0 ? 0 : dt > 0.034 ? 0.034 : dt
    if (step === 0) return

    const hasRipples = ripples.length > 0
    if (!field.hasWells && !hasRipples && !this.hasDisplacement && !this.hasHeat) return

    const rows = layout.rowCount
    const cols = layout.columnCount
    const total = cols * rows
    const rippleX = this.rippleX
    const rippleY = this.rippleY

    if (hasRipples) {
      rippleX.fill(0)
      rippleY.fill(0)
      const invSpacing = 1 / spacing
      const minCol = layout.minimumColumn
      const maxCol = layout.maximumColumn
      const minRow = layout.minimumRow
      const maxRow = layout.maximumRow
      for (let i = 0; i < ripples.length; i += 1) {
        const ripple = ripples[i]
        const reach = ripple.radius + 95
        const fadeStrength = (ripple.life / ripple.maxLife) * ripple.strength
        const firstCol = Math.max(minCol, Math.ceil((ripple.x - reach) * invSpacing))
        const lastCol = Math.min(maxCol, Math.floor((ripple.x + reach) * invSpacing))
        const firstRow = Math.max(minRow, Math.ceil((ripple.y - reach) * invSpacing))
        const lastRow = Math.min(maxRow, Math.floor((ripple.y + reach) * invSpacing))
        const innerR = Math.max(0, ripple.radius - 95)
        const innerSq = innerR * innerR
        const outerSq = reach * reach
        for (let col = firstCol; col <= lastCol; col += 1) {
          const dx = col * spacing - ripple.x
          const dxSq = dx * dx
          let idx = (col - minCol) * rows + firstRow - minRow
          for (let row = firstRow; row <= lastRow; row += 1, idx += 1) {
            const dy = row * spacing - ripple.y
            const distSq = dxSq + dy * dy
            if (distSq >= outerSq || distSq <= innerSq) continue
            const distance = distSq > 1 ? Math.sqrt(distSq) : 1
            const band = Math.abs(distance - ripple.radius)
            if (band < 95) {
              const force = Math.sin((1 - band * (1 / 95)) * Math.PI) * fadeStrength / distance
              rippleX[idx] += dx * force
              rippleY[idx] += dy * force
            }
          }
        }
      }
    }

    const densityArr = field.density
    const pullXArr = field.pullX
    const pullYArr = field.pullY
    const hasWells = field.hasWells
    const offX = this.offsetX
    const offY = this.offsetY
    const velX = this.velocityX
    const velY = this.velocityY
    const posX = this.posX
    const posY = this.posY
    const restXArr = this.restX
    const restYArr = this.restY
    const heat = this.heat
    const stiffness = this.stiffness
    const damping = this.damping
    const coupling = this.coupling
    const warpClampSq = warpClamp * warpClamp
    const heatDecay = Math.exp(-3.2 * step)
    const maxDisp = spacing * 0.44
    const maxDispSq = maxDisp * maxDisp

    // Pass 1: spring integration
    for (let c = 0; c < cols; c += 1) {
      const base = c * rows
      const isEdgeCol = c === 0 || c === cols - 1
      for (let r = 0; r < rows; r += 1) {
        const index = base + r
        let tx = hasRipples ? rippleX[index] : 0
        let ty = hasRipples ? rippleY[index] : 0
        if (hasWells) {
          const density = densityArr[index]
          if (density !== 0) {
            const compression = 1 / (1 + density)
            tx += pullXArr[index] * wellContraction * compression
            ty += pullYArr[index] * wellContraction * compression - wellDepth * density * compression
          }
        }
        const magSq = tx * tx + ty * ty
        if (magSq > warpClampSq) {
          const s = warpClamp / Math.sqrt(magSq)
          tx *= s
          ty *= s
        }

        const ox = offX[index]
        const oy = offY[index]
        let ax = (tx - ox) * stiffness
        let ay = (ty - oy) * stiffness

        if (!isEdgeCol && r > 0 && r < rows - 1) {
          const avgNeighborX = (offX[index - 1] + offX[index + 1] + offX[index - rows] + offX[index + rows]) * 0.25
          const avgNeighborY = (offY[index - 1] + offY[index + 1] + offY[index - rows] + offY[index + rows]) * 0.25
          ax += (avgNeighborX - ox) * coupling
          ay += (avgNeighborY - oy) * coupling
        } else {
          ax *= 1.8
          ay *= 1.8
        }

        let vx = velX[index] + (ax - velX[index] * damping) * step
        let vy = velY[index] + (ay - velY[index] * damping) * step
        if (vx > 1800) vx = 1800
        else if (vx < -1800) vx = -1800
        if (vy > 1800) vy = 1800
        else if (vy < -1800) vy = -1800
        velX[index] = vx
        velY[index] = vy
      }
    }

    // Pass 2: position integration + heat decay
    let anyHeat = false
    let anyDisp = false
    const syncPoints = this.pointsAccessed
    const pts = this._points
    for (let index = 0; index < total; index += 1) {
      const vx = velX[index]
      const vy = velY[index]
      let ox = offX[index] + vx * step
      let oy = offY[index] + vy * step
      const distSq = ox * ox + oy * oy
      if (distSq > maxDispSq) {
        const scale = maxDisp / Math.sqrt(distSq)
        ox *= scale
        oy *= scale
        velX[index] = vx * 0.65
        velY[index] = vy * 0.65
      }
      if (distSq > 1e-8 || ox !== offX[index] || oy !== offY[index]) {
        offX[index] = ox
        offY[index] = oy
        const px = restXArr[index] + ox
        const py = restYArr[index] + oy
        posX[index] = px
        posY[index] = py
        if (syncPoints) {
          const pt = pts[index]
          pt.x = px
          pt.y = py
        }
      }
      if (distSq > 1e-4 || vx * vx + vy * vy > 1e-4) anyDisp = true
      const strain = distSq > 1e-6 ? Math.min(0.65, Math.sqrt(distSq) * (1 / 72)) : 0
      const prevH = heat[index]
      const nextHeat = prevH > 1e-4 ? prevH * heatDecay : 0
      const finalHeat = nextHeat > strain ? nextHeat : strain
      heat[index] = finalHeat
      if (finalHeat >= 0.08) anyHeat = true
    }
    this.hasHeat = anyHeat
    this.hasDisplacement = anyDisp
  }

  kick(layout: GridBounds, spacing: number, x: number, y: number, radius: number, force: number, r = 66, g = 239, b = 255, heatGain = 0.25): void {
    if (this.dormant) return
    this.ensureSize(layout, spacing)
    const span = Math.max(1, Math.ceil(radius / spacing))
    const column = Math.round(x / spacing)
    const row = Math.round(y / spacing)
    const radiusSquared = radius * radius
    const invRadius = 1 / radius
    const minC = Math.max(layout.minimumColumn, column - span)
    const maxC = Math.min(layout.maximumColumn, column + span)
    const minR = Math.max(layout.minimumRow, row - span)
    const maxR = Math.min(layout.maximumRow, row + span)
    const velX = this.velocityX
    const velY = this.velocityY
    const heat = this.heat
    const heatR = this.heatR
    const heatG = this.heatG
    const heatB = this.heatB
    const rows = layout.rowCount
    const minCol = layout.minimumColumn
    const minRow = layout.minimumRow
    for (let cellColumn = minC; cellColumn <= maxC; cellColumn += 1) {
      const dx = cellColumn * spacing - x
      const dxSq = dx * dx
      let index = (cellColumn - minCol) * rows + minR - minRow
      for (let cellRow = minR; cellRow <= maxR; cellRow += 1, index += 1) {
        const dy = cellRow * spacing - y
        const distanceSquared = dxSq + dy * dy
        if (distanceSquared > radiusSquared) continue
        const distance = distanceSquared > 1 ? Math.sqrt(distanceSquared) : 1
        if (distance > radius) continue
        const falloff = 1 - distance * invRadius
        const push = falloff * force / distance
        velX[index] += dx * push
        velY[index] += dy * push
        this.hasDisplacement = true
        if (heatGain > 0) {
          const added = falloff * heatGain
          const prev = heat[index]
          const next = prev + added > 1 ? 1 : prev + added
          const mix = next > 0.001 ? added / (prev + added) : 1
          const invMix = 1 - mix
          heatR[index] = heatR[index] * invMix + r * mix
          heatG[index] = heatG[index] * invMix + g * mix
          heatB[index] = heatB[index] * invMix + b * mix
          heat[index] = next
          if (next >= 0.08) this.hasHeat = true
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
