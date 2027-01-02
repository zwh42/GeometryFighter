// The last combat pass is opaque enough to survive a blast directly beneath
// a round. All shapes are snapped to the two-design-unit pixel grid.
import type { VectorRenderer } from './renderer.ts'
import type { GeometryWorld } from './simulation.ts'
import { polarityColor, PULSE_TIME } from './combat-drive.ts'

const WHITE = '#fffff6'
const INK = '#0b0a27'
const RED = '#ff442b'
const MARK_TIME = 0.12
const snap = (value: number): number => Math.round(value * 0.5) * 2

export class HitMarks {
  private readonly marks = Array.from({ length: 8 }, () => ({ x: 0, y: 0, age: 1, critical: false }))
  private next = 0

  clear(): void {
    for (const mark of this.marks) mark.age = 1
    this.next = 0
  }

  strike(x: number, y: number, critical: boolean): void {
    // Coalesce the pellets hitting a single plate on the same frame.
    for (const current of this.marks) {
      if (current.age < 0.04 && (current.x - x) ** 2 + (current.y - y) ** 2 < 24 ** 2) {
        current.critical ||= critical
        return
      }
    }
    const mark = this.marks[this.next]
    this.next = (this.next + 1) % this.marks.length
    mark.x = snap(x)
    mark.y = snap(y)
    mark.age = 0
    mark.critical = critical
  }

  tick(dt: number): void {
    for (const mark of this.marks) if (mark.age < MARK_TIME) mark.age += dt
  }

  render(r: VectorRenderer, scale: number): void {
    for (const m of this.marks) {
      if (m.age >= MARK_TIME) continue
      const t = m.age / MARK_TIME
      const size = scale * (m.critical ? 1.4 : 1)
      const inset = snap((2.6 + 5.66 * t) * size)
      const line = Math.max(4, snap(4 * size))
      for (let pass = 0; pass < 2; pass++) {
        r.setWidth(Math.max(2, snap(size * 1.6)) + (pass ? 0 : 4))
        r.setColor(pass ? m.critical ? RED : WHITE : INK, (pass ? 255 : 177) * (1 - t * t))
        for (let dx = -1; dx <= 1; dx += 2) for (let dy = -1; dy <= 1; dy += 2) {
          r.segment(m.x + dx * inset, m.y + dy * inset, m.x + dx * (inset + line), m.y + dy * (inset + line))
        }
      }
    }
  }
}

export function flightSignals(r: VectorRenderer, world: GeometryWorld, marks: HitMarks, unit: number): void {
  if (world.state !== 'playing' && world.state !== 'paused') return
  const drive = world.drive, p = world.player
  const shade = polarityColor(drive.polarity)
  if (drive.critical) {
    r.setColor(INK, 84)
    r.rectFill(-world.width / 2, -world.height / 2, world.width, world.height)
  }
  marks.render(r, unit)
  if (!p.alive || world.expedition?.celebrationTimer) return
  if (drive.sweeping) {
    const x = drive.pulseX, y = drive.pulseY, radius = drive.pulseRadius
    const fade = 1 - (drive.pulseAge / PULSE_TIME) ** 4
    r.setColor(shade, 208 * fade)
    r.shockRing(x, y, radius, 16 * unit, 0.84)
    r.setColor(WHITE, 220 * fade)
    r.shockRing(x, y, radius, 3 * unit, 0.86)
    r.setColor(shade, 130 * fade)
    r.shockRing(x, y, radius * 0.87, 3 * unit, 0.64)
  }
  // Keep the aim point equal to the forgiving collision core. Outer
  // indicators identify the active color without covering the wings.
  const x = snap(p.x), y = snap(p.y)
  const radius = Math.max(4, snap(world.coreRadius))
  if (drive.focus || drive.critical || world.incomingShots.length || world.expedition?.boss?.phase === 'strike') {
    const amber = drive.polarity === 'amber'
    for (let pass = 0; pass < 2; pass++) {
      const size = radius + (pass ? 0 : 2)
      r.setColor(pass ? drive.critical ? RED : shade : INK, 253)
      if (amber) r.disc(x, y, size, 4)
      else {
        r.rectFill(x - size, y - size + 2, size * 2, size * 2 - 4)
        r.rectFill(x - size + 2, y - size, size * 2 - 4, size * 2)
      }
    }
    r.setColor(WHITE)
    r.rectFill(x - 2, y - 2, 4, 4)
    if (drive.focus || drive.critical || drive.threat > 0.45) {
      const d = Math.max(14, snap(unit * (drive.critical ? 24 : drive.focus ? 13 : 17)))
      for (let pass = 0; pass < 2; pass++) {
        const pad = pass ? 0 : 2
        r.setColor(pass ? drive.critical ? RED : shade : INK, 235)
        for (let side = -1; side <= 1; side += 2) {
          const arm = (amber ? 4 : 6) + pad
          r.rectFill(x + side * (d - pad), y - arm, side * (4 + 2 * pad), arm * 2)
          r.rectFill(x - arm, y + side * (d - pad), arm * 2, side * (4 + 2 * pad))
        }
      }
    }
  }
  if (drive.critical) {
    r.setColor(RED, 215)
    r.shockRing(x, y, (20 + drive.grace * 128) * unit, 5 * unit, 0.88)
    r.setColor(RED, 123)
    r.setWidth(10)
    r.rectStroke(-world.width / 2 + 8, -world.height / 2 + 8, world.width - 16, world.height - 16)
  }
  for (const b of world.incomingShots) {
    if (b.dead || b.expires) continue
    const bx = snap(b.x), by = snap(b.y)
    const hot = Math.max(2, snap(b.radius * 0.28))
    r.setColor(b.polarity ? polarityColor(b.polarity) : RED, 253)
    r.rectFill(bx - hot - 2, by - hot - 2, hot * 2 + 4, hot * 2 + 4)
    r.setColor(WHITE)
    r.rectFill(bx - hot, by - hot, hot * 2, hot * 2)
  }
}
