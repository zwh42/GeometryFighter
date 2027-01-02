import { FORMATIONS } from './boss-run.ts'
import type { BossBullet, BossFight, BossPart } from './boss-run.ts'
import { COLORS } from './design-tokens.ts'
import { polarityColor } from './combat-drive.ts'
import type { VectorRenderer } from './renderer.ts'

function makeRegular(sides: number, offset = 0): readonly number[] {
  const out: number[] = []
  for (let i = 0; i < sides; i += 1) {
    const a = offset + i * Math.PI * 2 / sides
    out.push(Math.cos(a), Math.sin(a))
  }
  return out
}

const TRI_POLY = makeRegular(3)
const DIAMOND_POLY = makeRegular(4)
const HEX_POLY = makeRegular(6)
const OCT_POLY = makeRegular(8, Math.PI / 8)

const FORMATION_HULLS = {
  scissors: TRI_POLY, rail: DIAMOND_POLY, mirror: HEX_POLY, comet: OCT_POLY,
  trace: TRI_POLY, fan: DIAMOND_POLY, clock: OCT_POLY, scythe: HEX_POLY,
  gate: DIAMOND_POLY, cage: OCT_POLY, web: HEX_POLY, siege: TRI_POLY,
  tide: HEX_POLY, avalanche: TRI_POLY
}

const RIFT_RIGHT_HALF: readonly number[] = [0.06, 1.05, 0.96, 0.42, 0.56, 0, 0.96, -0.42, 0.06, -1.05, 0.3, -0.34, 0.14, 0, 0.3, 0.34]
const RIFT_LEFT_HALF: readonly number[] = [-0.06, 1.05, -0.96, 0.42, -0.56, 0, -0.96, -0.42, -0.06, -1.05, -0.3, -0.34, -0.14, 0, -0.3, 0.34]
const MINE_CHASSIS: readonly number[] = [
  0, 1.08, 0.36, 0.62, 0.94, 0.54, 0.72, 0, 0.94, -0.54, 0.36, -0.62,
  0, -1.08, -0.36, -0.62, -0.94, -0.54, -0.72, 0, -0.94, 0.54, -0.36, 0.62,
]
const LANCE_HULL: readonly number[] = [1.26, 0, 0.22, 0.46, -0.68, 0.88, -0.34, 0.22, -0.96, 0, -0.34, -0.22, -0.68, -0.88, 0.22, -0.46]
const LANCE_CHEVRON: readonly number[] = [0.42, 0, -0.36, 0.46, -0.1, 0, -0.36, -0.46]
const PYLON_HULL: readonly number[] = [0, 1.18, 0.68, 0.28, 0.42, -0.92, 0, -0.56, -0.42, -0.92, -0.68, 0.28]
const THRUSTER_HULL: readonly number[] = [1.05, 0, -0.45, 0.68, -0.85, 0.24, -0.62, 0, -0.85, -0.24, -0.45, -0.68]
const PRISM_CHASSIS: readonly number[] = [0, 1.18, 0.48, 0.32, 1.04, -0.6, 0, -0.48, -1.04, -0.6, -0.48, 0.32]
const MIRROR_HULL: readonly number[] = [1.12, 0, 0.28, 0.72, -0.72, 0.44, -0.38, 0, -0.72, -0.44, 0.28, -0.72]
const PETAL_HULL: readonly number[] = [1.22, 0, 0.44, 0.58, -0.48, 0.46, -0.86, 0, -0.48, -0.46, 0.44, -0.58]
const FISSION_SHELL: readonly number[] = [0, 1.02, 0.84, 0.46, 1, -0.28, 0.24, -1.08, 0.38, -0.22, 0.04, 0.14, 0.32, 0.48]
const QUEEN_HULL: readonly number[] = [0, -1.32, -0.72, -0.32, -0.82, 0.42, -0.48, 0.96, 0, 0.68, 0.48, 0.96, 0.82, 0.42, 0.72, -0.32]
const QUEEN_WING: readonly number[] = [0.58, 0.34, 1.54, 1.08, 1.4, 0.16, 0.76, -0.16]
const QUEEN_LEFT_WING = QUEEN_WING.map((value, i) => i % 2 ? value : -value)
const DRONE_HULL: readonly number[] = [1.28, 0, -0.74, 0.9, -0.38, 0, -0.74, -0.9]

const LOTUS_STAR: readonly number[] = [
  1.15, 0, 0.52, 0.24, 0.82, 0.82, 0.24, 0.52, 0, 1.15, -0.24, 0.52,
  -0.82, 0.82, -0.52, 0.24, -1.15, 0, -0.52, -0.24, -0.82, -0.82, -0.24, -0.52,
  0, -1.15, 0.24, -0.52, 0.82, -0.82, 0.52, -0.24
]

function daughterColor(part: BossPart): string {
  return part.id % 2 ? COLORS.magenta : COLORS.cyan
}

function drawHazards(r: VectorRenderer, boss: BossFight, elapsed: number): void {
  const active = boss.phase === 'strike' && boss.kind !== 'lance'
  const pulse = (1 + Math.sin(boss.timer * 18)) * 0.5
  const countdown = Math.max(0.08, Math.min(1, boss.timer / Math.max(0.1, boss.phaseDuration)))

  for (const h of boss.hazards) {
    const dx = h.bx - h.ax
    const dy = h.by - h.ay
    const length = Math.hypot(dx, dy)
    const shape = h.shape ?? (length === 0 ? 'hex' : 'band')

    if (length === 0 || shape === 'hex') {
      // Geometric Hexagonal Blast Zone
      r.setColor(active ? COLORS.red : boss.color, active ? 132 : Math.floor(24 + pulse * 26))
      r.disc(h.ax, h.ay, h.radius * 0.92, 6)
      r.setColor(active ? COLORS.white : boss.color, active ? 250 : 225)
      r.setWidth(active ? 4.2 : 2.4)
      r.neonPolygon(HEX_POLY, h.ax, h.ay, h.radius, elapsed * 0.4, active ? 0.95 : 0.78)
      if (!active) {
        r.setWidth(1.8)
        const daughter = h.source?.kind === 'daughter' ? h.source : null
        r.setColor(daughter ? daughterColor(daughter) : COLORS.white, Math.floor(135 + (1 - countdown) * 115))
        r.neonPolygon(daughter ? DIAMOND_POLY : HEX_POLY, h.ax, h.ay, h.radius * countdown, -elapsed * 0.7, 0.85)
        const tick = h.radius * 0.35
        r.neonSegment(h.ax - tick, h.ay, h.ax + tick, h.ay, 0.55)
        r.neonSegment(h.ax, h.ay - tick, h.ax, h.ay + tick, 0.55)
      } else {
        r.setColor(COLORS.gold, 220)
        r.shockRing(h.ax, h.ay, h.radius * 1.12, 8, 0.9)
      }
      continue
    }

    const laser = shape === 'band' && boss.kind !== 'lance'
    const radius = boss.beamRadius(h)
    const tint = laser ? '#ff362c' : boss.color
    const fixed = laser && boss.latched
    r.setColor(active ? COLORS.red : tint, active ? 148 : fixed ? 81 : Math.floor(22 + pulse * 20))
    r.setWidth(radius * 2)
    r.segment(h.ax, h.ay, h.bx, h.by)

    const ux = dx / length
    const uy = dy / length
    const nx = -uy * radius
    const ny = ux * radius
    r.setWidth(active ? Math.min(3.8, radius) : fixed ? 4.5 : 2.2)
    r.setColor(active ? COLORS.white : tint, active || fixed ? 250 : Math.floor(145 + pulse * 95))
    r.neonSegment(h.ax + nx, h.ay + ny, h.bx + nx, h.by + ny, active ? 0.95 : 0.72)
    r.neonSegment(h.ax - nx, h.ay - ny, h.bx - nx, h.by - ny, active ? 0.95 : 0.72)

    if (shape === 'lane' && h.source) {
      r.shockRing(h.bx, h.by, h.radius, 4, 0.8)
    }
    if (shape === 'lane' && !active) {
      const step = Math.max(46, h.radius * 1.5)
      const count = Math.min(h.source ? 5 : 8, Math.max(2, Math.floor(length / step)))
      const slide = (elapsed * 3.6) % 1
      const wing = h.radius * 0.55
      r.setWidth(2.4)
      r.setColor(COLORS.white, Math.floor(120 + pulse * 110))
      for (let i = 0; i < count; i += 1) {
        const t = (i + slide) / count
        if (t > 0.94) continue
        const cx = h.ax + dx * t
        const cy = h.ay + dy * t
        const tipX = cx + ux * wing * 0.65
        const tipY = cy + uy * wing * 0.65
        const backX = cx - ux * wing * 0.45
        const backY = cy - uy * wing * 0.45
        r.neonSegment(backX - uy * wing, backY + ux * wing, tipX, tipY, 0.85)
        r.neonSegment(backX + uy * wing, backY - ux * wing, tipX, tipY, 0.85)
      }
    } else if (shape === 'band') {
      r.setWidth(active ? Math.max(1, radius * 0.56) : fixed ? 4 : laser ? 2.4 : 1.6 + (1 - countdown) * 3.2)
      r.setColor(active || fixed ? COLORS.white : laser ? '#ff5b39' : COLORS.cyan, active || fixed ? 245 : Math.floor(128 + (1 - countdown) * 118))
      r.neonSegment(h.ax, h.ay, h.bx, h.by, active ? 0.98 : 0.78)
    }
  }
}

// Silhouette under the luminous shot, sharing its rotation. A round black
// disc behind a dart can look like an extra pickup over a bright landscape.
export function drawShotMasks(r: VectorRenderer, bullets: readonly BossBullet[], elapsed: number): void {
  r.setColor('#190d22', 196)
  for (const b of bullets) {
    if (b.dead) continue
    if (b.shape === 'dart') r.polygon(TRI_POLY, b.x, b.y, b.radius * 1.84, b.angle, true, false)
    else if (b.shape === 'diamond') r.polygon(DIAMOND_POLY, b.x, b.y, b.radius * 1.62, b.angle + elapsed * 4, true, false)
    else if (b.shape === 'hex') r.polygon(HEX_POLY, b.x, b.y, b.radius * 1.5, elapsed * 3, true, false)
    else r.disc(b.x, b.y, b.radius * 1.42, 10)
  }
}

export function drawBossBullets(r: VectorRenderer, bullets: readonly BossBullet[], elapsed: number): void {
  for (const b of bullets) {
    if (b.dead) continue
    // A saturated ember without the pickup's white star flare. The direct
    // renderer uses the same red as a solid disc, both paths retain one core.
    r.setColor(b.polarity ? polarityColor(b.polarity) : '#ff321e', 255)
    r.glowOrb(b.x, b.y, b.radius * 1.9, 0, 0.035)
    r.setWidth(2.8)
    r.setColor('#fff1db', 255)
    if (b.shape === 'diamond') {
      r.neonPolygon(DIAMOND_POLY, b.x, b.y, b.radius * 1.25, b.angle + elapsed * 4, 0.92)
    } else if (b.shape === 'hex') {
      r.neonPolygon(HEX_POLY, b.x, b.y, b.radius * 1.2, elapsed * 3, 0.9)
    } else if (b.shape === 'dart') {
      r.neonPolygon(TRI_POLY, b.x, b.y, b.radius * 1.4, b.angle, 0.95)
    } else {
      r.shockRing(b.x, b.y, b.radius * 1.05, 4.2, 0.92)
    }
  }
}

export function drawBossOpaqueMasks(r: VectorRenderer, boss: BossFight): void {
  r.setColor(COLORS.background, 240)
  for (const part of boss.parts) {
    if (part.dead) continue
    r.disc(part.x, part.y, part.radius * 0.82, 8)
  }
  const opening = boss.phase === 'open'
  r.setColor(boss.kind === 'vortex' ? '#070214' : COLORS.background, 248)
  r.disc(boss.x, boss.y, boss.radius * (opening ? 0.96 : 1.04), boss.kind === 'mine' || boss.kind === 'prism' ? 6 : 8)
}

function drawBossParts(r: VectorRenderer, boss: BossFight, elapsed: number, qualityTier: number, modeled: boolean): void {
  for (const part of boss.parts) {
    if (part.dead) continue
    const flashing = part.hitFlash > 0.02
    const partColor = part.kind === 'twin' ? (part.id === 0 ? COLORS.cyan : COLORS.magenta) : boss.color
    const accent = flashing ? COLORS.white : partColor
    // Free-flying attackers have no cable that could be mistaken for a beam.
    if (part.kind !== 'drone' && part.kind !== 'daughter') {
      r.setWidth(boss.phase === 'strike' ? 3.2 : 2)
      r.setColor(partColor, boss.phase === 'strike' ? 190 : 105)
      r.neonSegment(boss.x, boss.y, part.x, part.y, 0.6)
    }

    r.setWidth(flashing ? 4.4 : 3)
    r.setColor(accent, 250)
    if (modeled) {
      if (flashing || part.kind === 'twin' || part.kind === 'daughter') {
        r.setWidth(2.4)
        r.neonArc(part.x, part.y, part.radius * 1.17, part.angle - 1.2, part.angle + 1.2, 0.8)
      }
    } else if (part.kind === 'pylon') {
      r.neonPolygon(PYLON_HULL, part.x, part.y, part.radius * 1.08, part.angle, 0.88)
      if (qualityTier >= 1) {
        r.setWidth(1.8)
        r.setColor(COLORS.cyan, 215)
        r.neonPolygon(DIAMOND_POLY, part.x, part.y, part.radius * 0.5, -part.angle, 0.92)
      }
    } else if (part.kind === 'satellite') {
      r.neonPolygon(TRI_POLY, part.x, part.y, part.radius * 1.18, part.angle, 0.88)
      r.setWidth(2.2)
      r.setColor(COLORS.cyan, 220)
      r.neonArc(part.x, part.y, part.radius * 1.28, part.angle - 1.1, part.angle + 1.1, 0.9)
    } else if (part.kind === 'forge') {
      r.neonPolygon(HEX_POLY, part.x, part.y, part.radius * 1.08, part.angle, 0.88)
      if (qualityTier >= 1) {
        r.setWidth(2)
        r.setColor(COLORS.orange, 230)
        r.neonPolygon(TRI_POLY, part.x, part.y, part.radius * 0.62, elapsed * 2.8, 0.92)
      }
    } else if (part.kind === 'thruster') {
      r.neonPolygon(THRUSTER_HULL, part.x, part.y, part.radius * 1.15, part.angle, 0.88)
      if (qualityTier >= 1) {
        r.setColor(COLORS.cyan, 230)
        r.glowOrb(part.x - Math.cos(part.angle) * part.radius * 0.7, part.y - Math.sin(part.angle) * part.radius * 0.7, part.radius * 0.55, 0.3, 0.95)
      }
    } else if (part.kind === 'mirror') {
      r.neonPolygon(MIRROR_HULL, part.x, part.y, part.radius * 1.15, part.angle, 0.92)
      if (qualityTier >= 1) {
        r.setWidth(2.0)
        r.setColor(COLORS.cyan, 235)
        r.neonPolygon(TRI_POLY, part.x, part.y, part.radius * 0.54, -part.angle, 0.96)
      }
    } else if (part.kind === 'anchor') {
      r.shockRing(part.x, part.y, part.radius * 1.05, 5.2, 0.88)
      r.setWidth(2.4)
      r.setColor(COLORS.violet, 235)
      r.neonPolygon(DIAMOND_POLY, part.x, part.y, part.radius * 0.68, elapsed * 3.2, 0.94)
    } else if (part.kind === 'twin') {
      r.neonPolygon(OCT_POLY, part.x, part.y, part.radius * 1.08, part.angle, 0.92)
      r.setWidth(2.4)
      r.setColor(COLORS.white, 235)
      r.neonPolygon(DIAMOND_POLY, part.x, part.y, part.radius * 0.62, -part.angle * 1.4, 0.94)
      r.setColor(partColor, 220)
      r.glowOrb(part.x, part.y, part.radius * 0.65, 0.35, 0.92)
    } else if (part.kind === 'shell') {
      r.neonPolygon(FISSION_SHELL, part.x, part.y, part.radius, part.angle, 0.86)
    } else if (part.kind === 'daughter') {
      r.neonPolygon(DIAMOND_POLY, part.x, part.y, part.radius * 1.06, part.angle, 0.92)
      r.setColor(daughterColor(part), 240)
      r.neonPolygon(DIAMOND_POLY, part.x, part.y, part.radius * 0.57, -part.angle, 0.86)
    } else if (part.kind === 'drone') {
      r.neonPolygon(DRONE_HULL, part.x, part.y, part.radius, part.angle, 0.94)
      r.setColor(COLORS.gold, 235)
      r.glowOrb(part.x, part.y, part.radius * 0.72, 0, 0.52)
    } else {
      // petal
      r.neonPolygon(PETAL_HULL, part.x, part.y, part.radius * 1.12, part.angle, 0.9)
      if (qualityTier >= 1) {
        r.setColor(COLORS.gold, 220)
        r.glowOrb(part.x, part.y, part.radius * 0.45, 0.25, 0.94)
      }
    }

    // Mini curved HP arc around each destructible geometric sub-part.
    const ratio = Math.max(0, Math.min(1, part.health / part.maxHealth))
    r.setWidth(2.2)
    r.setColor(COLORS.gold, 210)
    r.neonArc(part.x, part.y, part.radius * 1.38, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 2 * ratio, 0.85)
  }
}

export function drawBoss(r: VectorRenderer, boss: BossFight, elapsed: number, qualityTier = 2, modeled = false): void {
  drawHazards(r, boss, elapsed)

  const { x, y, radius, color } = boss
  const opening = boss.phase === 'open'
  const enraged = boss.enraged
  const flashing = boss.hitFlash > 0.02
  const hullColor = flashing ? COLORS.white : color
  const spin = elapsed * (enraged ? 0.95 : 0.48)

  // Draw sub-parts and structural tethers first so main chassis layers cleanly on top (zero blend switches!).
  if (boss.kind === 'orbit' && boss.livingParts > 0 && qualityTier >= 1) {
    r.setWidth(1.6)
    r.setColor(color, 72)
    r.shockRing(x, y, radius * (opening ? 2.38 : 1.9) * (enraged ? 1.08 : 1), 3.6, 0.5)
  } else if (boss.kind === 'mine' && boss.livingParts >= 2) {
    r.setWidth(1.8)
    r.setColor(COLORS.orange, 90)
    let first: BossPart | null = null
    let prev: BossPart | null = null
    for (const part of boss.parts) {
      if (part.dead) continue
      if (!first) first = part
      if (prev) r.neonSegment(prev.x, prev.y, part.x, part.y, 0.55)
      prev = part
    }
    if (first && prev && first !== prev) r.neonSegment(prev.x, prev.y, first.x, first.y, 0.55)
  } else if (boss.kind === 'twin' && boss.parts.length === 2 && !boss.parts[0].dead && !boss.parts[1].dead) {
    // Live twin-core plasma bridge connecting Alpha & Beta cores.
    r.setWidth(boss.phase === 'strike' ? 4.0 : 2.2)
    r.setColor(COLORS.white, boss.phase === 'strike' ? 220 : 120)
    r.neonSegment(boss.parts[0].x, boss.parts[0].y, boss.parts[1].x, boss.parts[1].y, 0.8)
  }
  drawBossParts(r, boss, elapsed, qualityTier, modeled)

  // Phase 2 overdrive geometric aura.
  if (enraged && qualityTier >= 1) {
    const aura = radius * (1.36 + Math.sin(elapsed * 9) * 0.08)
    r.setColor(COLORS.red, 130)
    r.shockRing(x, y, aura, 6, 0.72)
  }

  // Distinct multi-layered geometric chassis per BossKind!
  const arms = FORMATIONS[boss.kind]
  if (modeled) {
    // The attack state belongs to the fight, regardless of which hull arrives.
    if (boss.kind === 'lance' && (boss.phase === 'warning' || boss.phase === 'strike')) {
      r.setColor(COLORS.red, 218)
      r.setWidth(3.8)
      r.neonPolygon(LANCE_CHEVRON, x - Math.cos(boss.heading) * radius * 1.26,
        y - Math.sin(boss.heading) * radius * 1.26, radius * 0.56, boss.heading, 0.9)
    }
  } else if (arms) {
    const frame = FORMATION_HULLS[boss.kind as keyof typeof FORMATION_HULLS]
    r.setWidth(3.6)
    r.setColor(hullColor, 250)
    const rotation = spin * (enraged ? 0.8 : 0.36)
    r.neonPolygon(frame, x, y, radius, rotation, 0.94)
    for (let i = 0; i < arms; i++) {
      const a = rotation + i * Math.PI * 2 / arms
      const d = radius * (opening ? 1.12 : 0.79)
      r.neonPolygon(TRI_POLY, x + Math.cos(a) * d, y + Math.sin(a) * d, radius * 0.39, a, 0.86)
    }
    r.setColor(opening ? COLORS.white : COLORS.gold, 235)
    r.neonPolygon(DIAMOND_POLY, x, y, radius * 0.48, -spin, 0.92)
  } else if (boss.kind === 'rift') {
    const splitGap = (opening ? 0.34 : enraged ? 0.14 : 0.04) * radius
    const c = Math.cos(spin * 0.4)
    const s = Math.sin(spin * 0.4)
    r.setWidth(4.4)
    r.setColor(hullColor, 255)
    r.neonPolygon(RIFT_RIGHT_HALF, x + c * splitGap, y + s * splitGap, radius, spin * 0.4, 0.9)
    r.neonPolygon(RIFT_LEFT_HALF, x - c * splitGap, y - s * splitGap, radius, spin * 0.4, 0.9)
    r.setWidth(2.6)
    r.setColor(opening ? COLORS.white : COLORS.cyan, 230)
    r.neonPolygon(DIAMOND_POLY, x, y, radius * (opening ? 0.62 : 0.48), -spin * 1.4, 0.92)
    r.setWidth(1.8)
    r.setColor(color, 180)
    r.neonPolygon(OCT_POLY, x, y, radius * 1.24, spin * 0.25, 0.68)
  } else if (boss.kind === 'orbit') {
    r.setWidth(4.2)
    r.setColor(hullColor, 255)
    r.neonPolygon(OCT_POLY, x, y, radius * (opening ? 1.14 : 1.04), spin, 0.88)
    r.setWidth(3.0)
    r.setColor(opening ? COLORS.white : COLORS.cyan, 235)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.76, -spin * 1.65, 0.88)
    r.setWidth(2.4)
    r.setColor(enraged ? COLORS.gold : color, 235)
    r.neonPolygon(TRI_POLY, x, y, radius * 0.48, spin * 2.4, 0.92)
    r.setWidth(1.6)
    r.setColor(color, 155)
    for (let i = 0; i < 4; i += 1) {
      const a = spin + i * Math.PI * 0.5
      r.neonSegment(x + Math.cos(a) * radius * 0.5, y + Math.sin(a) * radius * 0.5, x + Math.cos(a) * radius * 1.05, y + Math.sin(a) * radius * 1.05, 0.7)
    }
  } else if (boss.kind === 'mine') {
    const piston = boss.phase === 'strike' ? 1.38 : boss.phase === 'warning' ? 1.18 : 0.94
    r.setWidth(4.4)
    r.setColor(hullColor, 255)
    r.neonPolygon(MINE_CHASSIS, x, y, radius, spin * 0.55, 0.88)
    r.setWidth(2.8)
    r.setColor(COLORS.orange, 235)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.62, -spin * 1.2, 0.9)
    r.setWidth(3.2)
    r.setColor(opening ? COLORS.white : COLORS.gold, 225)
    for (let i = 0; i < 6; i += 1) {
      const a = spin * 0.55 + i * Math.PI / 3
      r.neonSegment(
        x + Math.cos(a) * radius * 0.68, y + Math.sin(a) * radius * 0.68,
        x + Math.cos(a) * radius * piston, y + Math.sin(a) * radius * piston,
        0.88
      )
    }
  } else if (boss.kind === 'lance') {
    const heading = boss.hazards.length > 0
      ? Math.atan2(boss.hazards[0].by - boss.hazards[0].ay, boss.hazards[0].bx - boss.hazards[0].ax)
      : boss.heading
    const bx = -Math.cos(heading)
    const by = -Math.sin(heading)
    r.setWidth(2.8)
    for (let seg = 1; seg <= 3; seg += 1) {
      const sway = Math.sin(elapsed * 8 - seg * 1.1) * radius * 0.12
      const tx = x + bx * radius * (0.68 + seg * 0.42) - by * sway
      const ty = y + by * radius * (0.68 + seg * 0.42) + bx * sway
      r.setColor(color, Math.floor(220 - seg * 38))
      r.neonPolygon(LANCE_CHEVRON, tx, ty, radius * (0.78 - seg * 0.14), heading, 0.85)
    }
    r.setWidth(4.4)
    r.setColor(hullColor, 255)
    r.neonPolygon(LANCE_HULL, x, y, radius, heading, 0.92)
    const flare = boss.phase === 'warning' ? 0.24 : boss.phase === 'strike' ? 0.08 : 0.16
    r.setWidth(2.6)
    r.setColor(COLORS.cyan, 235)
    for (const side of [-1, 1]) {
      const a = heading + side * flare
      r.neonSegment(
        x + Math.cos(heading + side * 0.9) * radius * 0.45,
        y + Math.sin(heading + side * 0.9) * radius * 0.45,
        x + Math.cos(a) * radius * 1.48,
        y + Math.sin(a) * radius * 1.48,
        0.92
      )
    }
  } else if (boss.kind === 'prism') {
    // Crystalline Laser-Refraction Monolith with counter-rotating triangular prism facets!
    r.setWidth(4.4)
    r.setColor(hullColor, 255)
    r.neonPolygon(PRISM_CHASSIS, x, y, radius * 1.06, spin * 0.5, 0.94)
    r.setWidth(3.0)
    r.setColor(opening ? COLORS.white : COLORS.cyan, 240)
    r.neonPolygon(TRI_POLY, x, y, radius * 0.82, -spin * 1.15, 0.94)
    r.setWidth(2.2)
    r.setColor(COLORS.gold, 225)
    r.neonPolygon(TRI_POLY, x, y, radius * 0.56, spin * 1.85 + Math.PI, 0.96)
  } else if (boss.kind === 'vortex') {
    // Singularity Accretion Vortex: blazing double event-horizon rings + inward spiral blades.
    const pulse = Math.sin(elapsed * 8) * radius * 0.08
    r.setColor(hullColor, 245)
    r.shockRing(x, y, radius * 1.08 + pulse, 8.5, 0.88)
    r.setColor(COLORS.violet, 215)
    r.shockRing(x, y, radius * 1.36 - pulse * 0.6, 5.5, 0.72)
    r.setWidth(3.2)
    r.setColor(opening ? COLORS.white : COLORS.cyan, 240)
    for (let arm = 0; arm < 4; arm += 1) {
      const a = -spin * 1.8 + arm * Math.PI * 0.5
      r.neonArc(x, y, radius * 0.72, a, a + 1.05, 0.92)
    }
    r.setWidth(2.2)
    r.setColor(COLORS.magenta, 210)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.52, spin * 2.2, 0.88)
  } else if (boss.kind === 'twin') {
    // Gemini Nexus Chassis: dual interlocked diamond prism linking Alpha Cyan & Beta Magenta.
    r.setWidth(4.2)
    r.setColor(hullColor, 255)
    r.neonPolygon(DIAMOND_POLY, x, y, radius * 1.06, spin * 0.75, 0.92)
    r.setWidth(3.0)
    r.setColor(COLORS.cyan, 235)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.78, -spin * 1.1, 0.9)
    r.setWidth(2.4)
    r.setColor(COLORS.magenta, 235)
    r.neonPolygon(DIAMOND_POLY, x, y, radius * 0.52, spin * 2.1 + Math.PI * 0.25, 0.94)
  } else if (boss.kind === 'fission') {
    const gap = radius * (opening ? 0.32 : boss.enragedTriggered ? 0.18 : 0.03)
    r.setColor(hullColor, 255)
    r.setWidth(4.2)
    r.neonPolygon(FISSION_SHELL, x + gap, y, radius, 0, 0.92)
    r.neonPolygon(FISSION_SHELL, x - gap, y, radius, Math.PI, 0.92)
    r.setColor(opening ? COLORS.white : COLORS.cyan, 235)
    r.setWidth(2.6)
    r.neonPolygon(DIAMOND_POLY, x, y, radius * 0.62, spin, 0.9)
  } else if (boss.kind === 'swarm') {
    // Short, angled wings around a vertical stinger. The bees echo its point.
    const flap = 0.09 * Math.sin(elapsed * 14)
    r.setColor(hullColor, 255)
    r.setWidth(4.2)
    r.neonPolygon(QUEEN_HULL, x, y, radius, 0, 0.91)
    r.setColor(COLORS.gold, 238)
    r.setWidth(2.8)
    r.neonPolygon(QUEEN_WING, x, y, radius, flap, 0.82)
    r.neonPolygon(QUEEN_LEFT_WING, x, y, radius, -flap, 0.82)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.54, Math.PI / 6, 0.92)
  } else {
    // Lotus Danmaku Spire: ornate 8-pointed blooming geometric mandala!
    const bloomScale = boss.phase === 'strike' ? 1.16 : opening ? 1.12 : 1.0
    r.setWidth(4.2)
    r.setColor(hullColor, 255)
    r.neonPolygon(LOTUS_STAR, x, y, radius * bloomScale, spin * 0.45, 0.92)
    r.setWidth(2.8)
    r.setColor(opening ? COLORS.white : COLORS.gold, 235)
    r.neonPolygon(OCT_POLY, x, y, radius * 0.74, -spin * 1.25, 0.9)
    r.setWidth(2.2)
    r.setColor(COLORS.cyan, 225)
    r.neonPolygon(HEX_POLY, x, y, radius * 0.48, spin * 1.9, 0.94)
  }

  // Rotating containment arcs & vulnerable glowing core!
  r.setWidth(2.4)
  r.setColor(opening ? COLORS.white : color, opening ? 245 : 195)
  for (let i = 0; i < 3; i += 1) {
    const a = elapsed * -0.85 + i * Math.PI * 2 / 3
    r.neonArc(x, y, radius * (opening ? 1.24 : 0.78), a, a + 1.15, opening ? 0.95 : 0.72)
  }
  if (opening) {
    r.setColor(COLORS.white, 208)
    r.glowOrb(x, y, radius * 0.59, 0.32, 0.95)
    r.setColor(COLORS.cyan, 230)
    r.shockRing(x, y, radius * (0.55 + 0.1 * Math.sin(elapsed * 16)), 5.5, 0.92)
  } else {
    r.setColor(color, 235)
    r.glowOrb(x, y, radius * 0.36, 0.2, 0.9)
  }

  // Segmented Boss HP Bar with Phase-2 50% divider & Sub-Part pips!
  const barW = radius * 2.6
  const barX = x - barW * 0.5
  const barY = y + radius * 1.62
  r.setColor(color, 60)
  r.rectFill(barX, barY, barW, 5)
  const hpRatio = Math.max(0, Math.min(1, boss.health / boss.maxHealth))
  r.setColor(opening ? COLORS.white : enraged ? COLORS.red : color, 255)
  r.rectFill(barX, barY, barW * hpRatio, 5)
  // 50% Phase-2 notch tick
  r.setColor(COLORS.white, 220)
  r.rectFill(x - 1, barY - 2, 2, 9)
  // Sub-part status diamonds above the HP bar
  const partCount = boss.parts.length
  for (let i = 0; i < partCount; i += 1) {
    const px = x + (i - (partCount - 1) * 0.5) * 14
    const py = barY + 12
    const alive = !boss.parts[i].dead
    r.setWidth(alive ? 2.2 : 1.2)
    r.setColor(alive ? COLORS.gold : color, alive ? 245 : 65)
    r.neonPolygon(DIAMOND_POLY, px, py, alive ? 4.4 : 3.2, 0, alive ? 0.9 : 0.4)
  }
}
