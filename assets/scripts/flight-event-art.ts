import { coreEmblem } from './evolution-art.ts'
import { REWARD_SECONDS, SORTIES } from './flight-events.ts'
import type { FlightTarget } from './flight-events.ts'
import type { VectorRenderer } from './renderer.ts'
import type { GeometryWorld, Vector } from './simulation.ts'

const TAU = Math.PI * 2

// Arrows stay close to the hull so they never draw a targeting line through enemy fire.
function bearing(r: VectorRenderer, ship: Vector, goal: Vector, color: string, minDistance: number): void {
  const x = goal.x - ship.x, y = goal.y - ship.y
  const d = Math.hypot(x, y)
  if (d < minDistance) return
  const c = x / d, s = y / d
  r.setColor(color, 213)
  r.setWidth(5)
  const px = ship.x + c * 65, py = ship.y + s * 65
  r.neonSegment(px, py, px - c * 13 + s * 10, py - s * 13 - c * 10)
  r.neonSegment(px, py, px - c * 13 - s * 10, py - s * 13 + c * 10)
}

function objective(r: VectorRenderer, t: FlightTarget): void {
  const { x, y, age, radius, color } = t
  const phase = age * 2.5
  r.setWidth(3)
  r.setColor(color, 134)
  r.ring(x, y, radius, 44)
  r.setWidth(5)
  r.setColor(color, 242)
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + age * 0.65
    r.neonArc(x, y, radius, a, a + 0.74)
    r.glowOrb(x + radius * Math.cos(a), y + radius * Math.sin(a), 4.6, 0.5)
  }
  if (t.kind === 'gates' && !t.progress) {
    // The next ring is a dotted outline, not yet an active target.
    r.setColor(color, 105)
    r.setWidth(3)
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12 - age * 0.3
      r.arc(-x, -y, radius, a, a + 0.26)
    }
    for (let i = 0; i < 5; i++) {
      const fraction = ((age * 0.7 + i / 5) % 1 - 0.5) * 1.46
      r.disc(x * fraction, y * fraction, 3, 6)
    }
  }
  if (t.core) {
    coreEmblem(r, t.core, x, y, 35, age)
  } else if (t.kind === 'comet') {
    const c = Math.cos(t.heading), s = Math.sin(t.heading)
    for (const offset of [-15,0,15]) {
      const length = offset ? 71 : 104
      r.spark(x - s * offset, y + c * offset, x - s * offset - c * length, y + c * offset - s * length, 5)
    }
    r.glowOrb(x, y, 17 + 2 * Math.sin(phase * 4), 1)
    r.neonDiamond(x, y, 18, 29)
  } else if (t.kind === 'gates') {
    // Point towards the next gate. The second gate has just one chevron.
    const sign = Math.sign(-x)
    r.setColor(color, 245)
    r.setWidth(5)
    for (let i = 0; i < (t.progress ? 1 : 2); i++) {
      const dx = x + sign * ((t.progress ? 10 : 0) + i * 19 + 4 * Math.sin(phase * 2))
      r.neonSegment(dx - sign * 16, y + 22, dx, y)
      r.neonSegment(dx - sign * 16, y - 22, dx, y)
    }
  } else {
    r.setWidth(3)
    for (let i = 0; i < 3; i++) {
      const a = -phase + i * TAU / 3
      r.neonArc(x, y, 40, a, a + 1.33)
    }
    r.neonDiamond(x, y, 10, 19)
  }
  if (t.progress > 0 && t.kind !== 'gates') {
    r.setColor('#ffffff', 242)
    r.setWidth(6)
    r.neonArc(x, y, radius - 8, Math.PI / 2, Math.PI / 2 + TAU * t.progress)
  }
}

export function drawFlightEvent(r: VectorRenderer, world: GeometryWorld): void {
  const p = world.player
  if (!p.alive) return
  const target = world.flightTarget
  if (target) {
    objective(r, target)
    bearing(r, p, target, target.color, target.radius + 56)
  }
  if (world.flightReward) {
    r.setWidth(3)
    r.setColor(SORTIES[world.flightReward].color, 225)
    r.neonArc(p.x, p.y, 51, Math.PI / 2, Math.PI / 2 + TAU * world.rewardTime / REWARD_SECONDS)
  }
  if (world.build?.fault) {
    let nearest: Vector | null = null, distance = Infinity
    for (const item of world.geoms) {
      if (item.dead) continue
      const d = (p.x - item.x) ** 2 + (p.y - item.y) ** 2
      if (d < distance) { nearest = item; distance = d }
    }
    if (nearest) bearing(r, p, nearest, '#70ff9a', 72)
  }
}
