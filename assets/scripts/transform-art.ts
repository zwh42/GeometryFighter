// A single pose sampled from the boss celebration, including on paused frames.
// All points are relative to the live cockpit, never the site of the explosion.
import type { VectorRenderer } from './renderer.ts'
import type { Player } from './simulation-types.ts'
import { BASALT, BELFRY, CARNIVAL, DUNES, GROVE, HARVEST, HIGHLAND, PRESS, SILHOUETTE, WASH, paintingFor } from './scenery.ts'
import { ACID, COAST, FACET, MONO, NEON, PAPER, PIXEL, STARDUST, type Era } from './visual-era.ts'

const colors: Partial<Record<Era, readonly [string, string]>> = {
  [MONO]: ['#f5ffff', '#aec8df'],
  [PIXEL]: ['#ffcc38', '#21ebff'],
  [FACET]: ['#ff9d4e', '#bb88ff'],
  [NEON]: ['#14ffee', '#ff42c5'],
  [STARDUST]: ['#ff8deb', '#a883ff'],
  [COAST]: ['#ff5637', '#ffda79'],
  [PAPER]: ['#faffff', '#63baff'],
  [ACID]: ['#c2ff08', '#00f6ee']
}

function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

// The tips briefly travel past their resting position as the latches open.
export function wingFold(phase: number): number {
  if (phase < 0) return ease(1 + phase)
  if (phase < 0.32) return 1 - ease(phase / 0.32)
  if (phase >= 0.64) return 0
  return -0.23 * Math.sin(Math.PI * (phase - 0.32) / 0.32) ** 2
}

// Runs of square cells: forward row, inner and outer column. Drawing one
// strip per run keeps the steps intact even when the pilot banks or turns.
const pixels = [
  [6, 11, 14], [5, 9, 13], [4, 6, 12], [3, 4, 11], [2, 2, 9], [1, 0, 7],
  [0, 0, 12], [-1, 0, 11], [-2, 0, 9], [-3, 1, 5], [-4, 2, 8], [-5, 4, 9], [-6, 7, 9]
]

function blockWing(r: VectorRenderer, x: number, y: number, fx: number, fy: number, side: number,
  open: number, light: number, drift: number, era: Era): void {
  const step = 2 + 6.4 * open
  const sx = fy * side * step - fx * 4 * (1 - open)
  const sy = -fx * side * step - fy * 4 * (1 - open)
  const root = 10 + 12 * open + drift * 44
  const offset = -6 - drift * 48
  r.setWidth(step)
  for (const [row, start, end] of pixels) {
    const dx = x + fy * side * root + fx * (offset + row * step)
    const dy = y - fx * side * root + fy * (offset + row * step)
    const trim = row === 1 || row === -2
    const painting = paintingFor(era)
    const color = painting ? (trim ? '#fffcdf' : row > 0 ? painting.leading : painting.trailing) : era === MONO ? (trim ? '#97b6d4' : '#f5ffff') :
      trim ? '#ff5f55' : row > 3 ? '#fff29a' : row > 0 ? '#ffb31e' : '#37edff'
    r.setColor(color, light * (trim ? 114 : 212))
    r.segment(dx + sx * start, dy + sy * start, dx + sx * end, dy + sy * end)
  }
}

export function drawTransformation(r: VectorRenderer, player: Player, phase: number, era: Era, compact: boolean): void {
  const { x, y, angle } = player
  const fx = Math.cos(angle), fy = Math.sin(angle)
  const painting = paintingFor(era)
  const leading = painting?.leading ?? colors[era]![0]
  const trailing = painting?.trailing ?? colors[era]![1]
  const closing = phase < 0
  const open = closing ? ease(-phase) : 1 - (1 - Math.min(1, phase / 0.38)) ** 3
  const light = closing ? ease((1 + phase) * 2.2) * 0.8 : 1 - ease((phase - 0.29) / 0.71)
  const flare = 1 - ease(Math.abs(phase) / (closing ? 0.32 : 0.26))
  const drift = closing ? 0 : phase * phase
  r.setBlendMode('additive')
  for (let side = -1; side <= 1; side += 2) {
    const sx = fy * side, sy = -fx * side
    // Fan out from the same two roots as the mechanical wings. The tips
    // close behind the fuselage and launch outwards on the new material.
    const steps = era <= PIXEL || era === BASALT || era === HARVEST
    if (steps) blockWing(r, x, y, fx, fy, side, open, light, drift, era)
    const blades = steps ? 0 : compact ? 2 : 3
    for (let j = 0; j < blades; j++) {
      const root = 11 + 10 * open + drift * 44
      const offset = 6 - j * 11 - 10 * (1 - open) - drift * 48
      const reach = root + (18 + open * (closing ? 64 : 95)) * (1 - 0.18 * j)
      const sweep = (45 - j * 50) * open - 54 * (1 - open) - drift * 72
      const ax = x + sx * root + fx * offset, ay = y + sy * root + fy * offset
      const bx = x + sx * reach + fx * sweep, by = y + sy * reach + fy * sweep
      const cx = ax + (bx - ax) * 0.51 - fx * (10 + open * 10)
      const cy = ay + (by - ay) * 0.51 - fy * (10 + open * 10)
      r.setColor(j === 1 ? trailing : leading, light * (205 - 42 * j))
      if (era !== NEON) r.triangle(ax, ay, bx, by, cx, cy)
      r.setWidth(era === NEON ? 8 : 3.4)
      r.neonSegment(ax, ay, bx, by, 0.78)
      if (era === NEON || era === PAPER) {
        r.neonSegment(ax, ay, cx, cy)
        r.neonSegment(cx, cy, bx, by)
        if (era === NEON) r.glowOrb(bx, by, 8)
        else {
          r.setWidth(1.7)
          for (let k = 1; k <= 3; k++) {
            const t = 0.1 * k
            r.segment(cx + t * (ax - cx), cy + t * (ay - cy), cx + t * (bx - cx), cy + t * (by - cy))
          }
        }
      } else if (era === FACET) {
        r.setColor(trailing, light * 118)
        r.triangle(ax, ay, cx, cy, ax + 0.44 * (bx - ax), ay + 0.44 * (by - ay))
      } else if (era === ACID) {
        r.setColor('#ff218e', light * 228)
        r.segment(cx - 7, cy, bx - 7, by)
        r.rectFill(bx - 8, by - 3, 22, 4)
      } else if (era === COAST) {
        r.setColor('#fff2af', light * 200)
        r.spark(cx, cy, bx, by, 5)
        r.setWidth(6)
        r.segment(bx * 0.72 + ax * 0.28, by * 0.72 + ay * 0.28, (cx + bx) / 2, (cy + by) / 2)
      } else if (era === CARNIVAL) {
        r.setColor(trailing, light * 204)
        r.setWidth(9)
        r.segment(cx, cy, bx, by)
        r.disc(bx, by, 7, 6)
      } else if (era === BELFRY || era === GROVE) {
        r.segment(ax, ay, cx, cy)
        r.segment(cx, cy, bx, by)
        r.setColor(trailing, light * 178)
        if (era === GROVE) r.glowOrb(cx, cy, 17)
        else r.neonDiamond(cx, cy, 5, 10)
      } else if (era === WASH || era === DUNES) {
        r.setColor(trailing, light * 205)
        r.spark(cx, cy, bx - fx*35, by - fy*35, 9, 0.88)
        if (era === WASH) r.disc(cx, cy, 5, 6)
      } else if (era === HIGHLAND || era === SILHOUETTE || era === PRESS) {
        r.setColor(trailing, light * 173)
        r.triangle(cx, cy, bx, by, bx - fx*26 - sx*11, by - fy*26 - sy*11)
        if (era === PRESS) r.segment(ax - fx*9, ay - fy*9, bx - fx*18, by - fy*18)
      } else if (era === STARDUST) {
        r.glowOrb(bx, by, 18, 0.85)
      }
    }
    // Converging fragments reverse at the swap. They never enter the
    // simulation's particle pool or consume any of its random numbers.
    for (let i = 0; i < (compact ? 3 : 7); i++) {
      const a = (i * 2.4 + 0.7) % 2.9 + 0.12
      const c = Math.cos(a), s = Math.sin(a)
      const dx = sx * s + fx * c, dy = sy * s + fy * c
      const travel = (closing ? -phase : phase) * (90 + 12 * (i % 4))
      const start = 31 + travel, end = start + (i % 3 + 1) * 7
      const px = x + dx * start, py = y + dy * start
      r.setColor(i % 2 ? leading : trailing, light * 216)
      if (steps) r.rectFill(px - 3, py - 3, 6, 6)
      else if (era === STARDUST) r.neonDiamond(px, py, 4, 7)
      else r.spark(px, py, x + dx * end, y + dy * end, 4.8, 0.7)
    }
  }
  if (flare > 0) {
    // A single local glint, with no full-screen flash or camera kick.
    r.setColor(leading, (era === PAPER ? 65 : 124) * flare)
    r.glowOrb(x, y, 76, 0.92, 0.74)
    r.setColor('#ffffff', 250 * flare)
    for (let side = -1; side <= 1; side += 2) {
      r.spark(x, y, x + side * flare * 115, y, 8, 0.95)
      r.spark(x, y, x, y + side * flare * 58, 6, 0.95)
    }
  }
}
