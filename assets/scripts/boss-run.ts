import { COLORS } from './design-tokens.ts'
import type { Vector } from './simulation.ts'

export const BOSS_NAMES = { rift: '裂相核心', orbit: '轨道织机', mine: '星簇熔炉', lance: '折线猎手' } as const
export type BossKind = keyof typeof BOSS_NAMES

export const BOSS_TITLES: Readonly<Record<BossKind, string>> = {
  rift: 'OCTA-RIFT CORE',
  orbit: 'GYRO-LOOM MATRIX',
  mine: 'HEX-STAR FORGE',
  lance: 'VECTOR LANCE'
}

export const UPGRADES = {
  rapid: ['脉冲线圈', '射速 +20%'],
  engine: ['矢量引擎', '移速 +18%'],
  impact: ['破甲弹芯', '闭壳与部件伤害 +100%'],
  reserve: ['应急机库', '生命与炸弹各 +1'],
  salvo: ['多联弹舱', '主炮弹道 +1 档'],
  overclock: ['超频电容', '武器道具续航 +40%']
} as const
export type Upgrade = keyof typeof UPGRADES

export type BossPartKind = 'pylon' | 'satellite' | 'forge' | 'thruster'

export interface BossPart {
  readonly id: number
  readonly kind: BossPartKind
  x: number
  y: number
  offsetAngle: number
  orbitRadius: number
  radius: number
  health: number
  maxHealth: number
  hitFlash: number
  angle: number
  dead: boolean
}

export type BossBulletShape = 'diamond' | 'orb' | 'hex' | 'dart'

export interface BossBullet {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  angle: number
  life: number
  shape: BossBulletShape
  color: string
  dead: boolean
}

export const MAX_BOSS_BULLETS = 28
export const BOSS_WAVE_INTERVAL = 30
export const BOSS_WARNING_LEAD = 3

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const previous = result[i]
    result[i] = result[j]
    result[j] = previous
  }
  return result
}

export type HazardShape = 'band' | 'hex' | 'arc' | 'lane'
export type Hazard = { ax: number; ay: number; bx: number; by: number; radius: number; shape?: HazardShape }

export function hazardTouches(h: Hazard, point: Vector, radius: number): boolean {
  const dx = h.bx - h.ax
  const dy = h.by - h.ay
  const t = Math.max(0, Math.min(1, ((point.x - h.ax) * dx + (point.y - h.ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(point.x - h.ax - dx * t, point.y - h.ay - dy * t) <= radius + h.radius
}

export class BossFight {
  x = 0
  y = 0
  radius = 32
  health: number
  readonly maxHealth: number
  readonly stage: number
  phase: 'arrival' | 'warning' | 'strike' | 'open' = 'arrival'
  timer = 1.2
  phaseDuration = 1.2
  turn = 0
  age = 0
  heading = -Math.PI * 0.5
  hitFlash = 0
  enragedTriggered = false
  phaseTwoJustTriggered = false
  armorBroken = false
  private dashChain = 0
  private strikeBurstFired = false
  private previousX = 0
  private previousY = 0
  private unitsPerPixel = 1
  hazards: Hazard[] = []
  parts: BossPart[] = []
  bullets: BossBullet[] = []
  readonly kind: BossKind
  readonly color: string

  constructor(kind: BossKind, color: string, stage: number) {
    this.kind = kind
    this.color = color
    this.stage = stage
    this.health = this.maxHealth = 250 + stage * 135
    this.initParts()
    this.syncParts()
  }

  get enraged(): boolean {
    return this.health < this.maxHealth * 0.5
  }

  get livingParts(): number {
    let count = 0
    for (const part of this.parts) if (!part.dead) count += 1
    return count
  }

  private initParts(): void {
    this.parts.length = 0
    const s = this.stage
    if (this.kind === 'rift') {
      const hp = 38 + s * 16
      for (let i = 0; i < 2; i += 1) {
        this.parts.push({
          id: i, kind: 'pylon', x: 0, y: 0,
          offsetAngle: i === 0 ? 0 : Math.PI,
          orbitRadius: 1.98, radius: 13,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'orbit') {
      const hp = 32 + s * 14
      for (let i = 0; i < 3; i += 1) {
        this.parts.push({
          id: i, kind: 'satellite', x: 0, y: 0,
          offsetAngle: i * Math.PI * 2 / 3,
          orbitRadius: 1.9, radius: 11.5,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'mine') {
      const hp = 34 + s * 15
      for (let i = 0; i < 3; i += 1) {
        this.parts.push({
          id: i, kind: 'forge', x: 0, y: 0,
          offsetAngle: Math.PI * 0.5 + i * Math.PI * 2 / 3,
          orbitRadius: 1.88, radius: 12,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else {
      const hp = 36 + s * 15
      for (let i = 0; i < 2; i += 1) {
        this.parts.push({
          id: i, kind: 'thruster', x: 0, y: 0,
          offsetAngle: i === 0 ? 2.15 : -2.15,
          orbitRadius: 1.72, radius: 11.5,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    }
  }

  layout(width: number, height: number, scale: number): void {
    this.unitsPerPixel = scale
    this.radius = Math.min(30 * scale, width * 0.085, height * 0.105)
    this.x = Math.sin(this.turn * 1.7) * width * 0.19
    this.y = Math.min(height * 0.21, 220)
    for (const part of this.parts) {
      part.radius = this.radius * (part.kind === 'pylon' ? 0.42 : 0.37)
    }
    this.syncParts()
    this.interrupt()
  }

  interrupt(): void {
    this.hazards.length = 0
    this.bullets.length = 0
    this.dashChain = 0
    this.strikeBurstFired = false
    this.phase = 'arrival'
    this.timer = this.phaseDuration = 1.2
  }

  staggerOpen(duration = 2.4): void {
    this.hazards.length = 0
    this.bullets.length = 0
    this.dashChain = 0
    this.strikeBurstFired = false
    this.phase = 'open'
    this.timer = this.phaseDuration = duration
    this.armorBroken = true
  }

  damageCore(amount: number): number {
    if (this.phase === 'arrival' || this.health <= 0) return 0
    const before = this.health
    this.health = Math.max(0, this.health - amount)
    this.hitFlash = 0.11
    this.checkEnrage()
    return before - this.health
  }

  damagePart(part: BossPart, amount: number): { destroyed: boolean; armorBreak: boolean } {
    if (part.dead || this.phase === 'arrival' || this.health <= 0) return { destroyed: false, armorBreak: false }
    part.health = Math.max(0, part.health - amount)
    part.hitFlash = 0.12
    // Splash part damage into core HP so dismantling geometric modules visibly chunks the Boss.
    this.health = Math.max(1, this.health - amount * 0.45)
    this.checkEnrage()
    if (part.health > 0) return { destroyed: false, armorBreak: false }
    part.dead = true
    const armorBreak = this.livingParts === 0
    if (armorBreak && this.phase !== 'open') this.staggerOpen(2.4)
    return { destroyed: true, armorBreak }
  }

  private checkEnrage(): void {
    if (!this.enragedTriggered && this.health > 0 && this.health <= this.maxHealth * 0.5) {
      this.enragedTriggered = true
      this.phaseTwoJustTriggered = true
    }
  }

  private syncParts(): void {
    const openSpread = this.phase === 'open' ? 1.26 : this.phase === 'strike' ? 1.08 : 1
    const enrageSpread = this.enraged ? 1.08 : 1
    for (const part of this.parts) {
      if (part.dead) continue
      const orbitDist = this.radius * part.orbitRadius * openSpread * enrageSpread
      let a = part.offsetAngle
      if (this.kind === 'orbit') {
        a = part.offsetAngle + this.age * (this.enraged ? 1.45 : 0.88)
        part.angle = a + Math.PI * 0.5
      } else if (this.kind === 'mine') {
        a = part.offsetAngle + this.age * (this.enraged ? -0.92 : -0.52)
        part.angle = a
      } else if (this.kind === 'lance') {
        a = this.heading + part.offsetAngle
        part.angle = this.heading
      } else {
        // Rift pylons hover laterally with subtle harmonic oscillation.
        const sway = Math.sin(this.age * 2.4 + part.id * Math.PI) * 0.18
        a = part.offsetAngle + sway
        part.angle = this.age * (part.id === 0 ? 1.3 : -1.3)
      }
      part.x = this.x + Math.cos(a) * orbitDist
      part.y = this.y + Math.sin(a) * orbitDist
    }
  }

  private spawnBullet(x: number, y: number, angle: number, speed: number, shape: BossBulletShape, color: string, life = 2.6): void {
    if (this.bullets.length >= MAX_BOSS_BULLETS) return
    this.bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 5.8 * this.unitsPerPixel,
      angle,
      life,
      shape,
      color,
      dead: false
    })
  }

  private fireStrikeVolley(player: Vector): void {
    const enraged = this.enraged
    if (this.kind === 'rift') {
      for (const part of this.parts) {
        if (part.dead) continue
        const aim = Math.atan2(player.y - part.y, player.x - part.x)
        const offsets = enraged ? [-0.26, 0.26] : [0]
        for (const off of offsets) {
          this.spawnBullet(part.x, part.y, aim + off, 205, 'diamond', this.color, 2.0)
        }
      }
      if (enraged) {
        for (let i = 0; i < 4; i += 1) {
          const a = Math.PI * 0.25 + i * Math.PI * 0.5
          this.spawnBullet(this.x, this.y, a, 185, 'diamond', COLORS.white, 1.9)
        }
      }
    } else if (this.kind === 'orbit') {
      const spokes = 4 + this.livingParts + (enraged ? 1 : 0)
      const baseAngle = this.turn * 0.65 + this.age * 0.35
      for (let i = 0; i < spokes; i += 1) {
        const a = baseAngle + i * Math.PI * 2 / spokes
        this.spawnBullet(this.x + Math.cos(a) * this.radius * 0.9, this.y + Math.sin(a) * this.radius * 0.9, a, enraged ? 185 : 165, 'orb', this.color, 2.1)
      }
    } else if (this.kind === 'mine') {
      for (const part of this.parts) {
        if (part.dead) continue
        const count = enraged ? 3 : 2
        for (let i = 0; i < count; i += 1) {
          const a = part.angle + i * Math.PI * 2 / count
          this.spawnBullet(part.x, part.y, a, 160, 'hex', COLORS.orange, 2.0)
        }
      }
    } else {
      // Lance: thruster pods fire flanking geometric darts perpendicular to the dash line.
      for (const part of this.parts) {
        if (part.dead) continue
        const side = part.id === 0 ? 1 : -1
        const dartAngle = this.heading + side * Math.PI * 0.46
        this.spawnBullet(part.x, part.y, dartAngle, 205, 'dart', COLORS.cyan, 1.8)
      }
    }
  }

  update(dt: number, player: Vector & { vx: number; vy: number }, width: number, height: number): void {
    this.age += dt
    this.hitFlash = Math.max(0, this.hitFlash - dt)
    for (const part of this.parts) {
      if (part.hitFlash > 0) part.hitFlash = Math.max(0, part.hitFlash - dt)
    }

    // Update active boss projectiles.
    const halfW = width * 0.5 + 24
    const halfH = height * 0.5 + 24
    let aliveBullets = 0
    for (const b of this.bullets) {
      if (b.dead) continue
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.life -= dt
      if (b.life <= 0 || Math.abs(b.x) > halfW || Math.abs(b.y) > halfH) {
        b.dead = true
        continue
      }
      this.bullets[aliveBullets++] = b
    }
    this.bullets.length = aliveBullets

    this.previousX = this.x
    this.previousY = this.y
    if (this.phase === 'arrival' || this.phase === 'open') {
      const response = -Math.expm1(-2.2 * dt)
      this.x += (Math.sin((this.turn + 1) * 1.7) * width * 0.19 - this.x) * response
      this.y += (Math.min(height * 0.21, 220) - this.y) * response
      if (this.kind === 'lance') {
        this.heading = Math.atan2(player.y - this.y, player.x - this.x)
      }
    }
    if (this.kind === 'lance' && this.phase === 'strike' && this.hazards.length > 0) {
      const path = this.hazards[0]
      const progress = Math.min(1, 1 - (this.timer - dt) / 0.65)
      this.x = path.ax + (path.bx - path.ax) * progress
      this.y = path.ay + (path.by - path.ay) * progress
      if (!this.strikeBurstFired && progress >= 0.45) {
        this.strikeBurstFired = true
        this.fireStrikeVolley(player)
      }
    }
    this.syncParts()

    this.timer -= dt
    if (this.timer > 0) return
    if (this.phase === 'warning') {
      this.phase = 'strike'
      this.strikeBurstFired = false
      this.timer = this.phaseDuration = this.kind === 'lance' ? 0.65 : 0.44
      if (this.kind !== 'lance') {
        this.strikeBurstFired = true
        this.fireStrikeVolley(player)
      }
    } else if (this.phase === 'strike') {
      this.hazards.length = 0
      if (this.kind === 'lance' && this.dashChain > 0) {
        this.dashChain -= 1
        this.phase = 'warning'
        this.timer = this.phaseDuration = 0.85
        this.pattern(player, width, height)
      } else {
        this.phase = 'open'
        this.timer = this.phaseDuration = this.livingParts === 0 ? 2.15 : 1.85
      }
    } else {
      this.turn += 1
      this.phase = 'warning'
      const enraged = this.enraged
      // Breaking wing thrusters gives the player slightly extra windup on lance.
      const thrusterPenalty = this.kind === 'lance' && this.livingParts === 0 ? 0.18 : 0
      this.timer = this.phaseDuration = (enraged ? 1.15 : 1.4) + thrusterPenalty
      this.dashChain = this.kind === 'lance' && enraged ? 1 : 0
      this.pattern(player, width, height)
    }
    this.syncParts()
  }

  strikes(point: Vector, radius: number): boolean {
    if (this.phase === 'strike') {
      if (this.kind === 'lance') {
        if (hazardTouches({ ax: this.previousX, ay: this.previousY, bx: this.x, by: this.y, radius: this.radius }, point, radius)) {
          return true
        }
      } else if (this.hazards.some((h) => hazardTouches(h, point, radius))) {
        return true
      }
    }
    for (const b of this.bullets) {
      if (b.dead) continue
      const dx = point.x - b.x
      const dy = point.y - b.y
      const hitR = radius + b.radius * 0.68
      if (dx * dx + dy * dy <= hitR * hitR) {
        b.dead = true
        return true
      }
    }
    return false
  }

  private pattern(p: Vector & { vx: number; vy: number }, width: number, height: number): void {
    const h = this.hazards
    h.length = 0
    const size = Math.min(width, height)
    const enraged = this.enraged
    if (this.kind === 'rift') {
      const bandRadius = size * (this.livingParts > 0 ? 0.064 : 0.052)
      if (enraged && this.turn % 3 === 0) {
        // Phase 2 diagonal X-rift centered on the player for geometric variety!
        const reach = Math.hypot(width, height) * 0.6
        const d1 = Math.PI * 0.25
        const d2 = -Math.PI * 0.25
        h.push({ ax: p.x - Math.cos(d1) * reach, ay: p.y - Math.sin(d1) * reach, bx: p.x + Math.cos(d1) * reach, by: p.y + Math.sin(d1) * reach, radius: bandRadius * 0.92, shape: 'band' })
        h.push({ ax: p.x - Math.cos(d2) * reach, ay: p.y - Math.sin(d2) * reach, bx: p.x + Math.cos(d2) * reach, by: p.y + Math.sin(d2) * reach, radius: bandRadius * 0.92, shape: 'band' })
      } else {
        if (this.turn % 2 || enraged) h.push({ ax: p.x, bx: p.x, ay: -height / 2, by: height / 2, radius: bandRadius, shape: 'band' })
        if (!(this.turn % 2) || enraged) h.push({ ax: -width / 2, bx: width / 2, ay: p.y, by: p.y, radius: bandRadius, shape: 'band' })
      }
    } else if (this.kind === 'mine') {
      const angle = Math.hypot(p.vx, p.vy) > 20 ? Math.atan2(p.vy, p.vx) : this.turn * 1.9
      const hexRadius = size * (0.062 + this.livingParts * 0.006)
      for (const offset of enraged ? [0, 1, 2] : [0, 1]) {
        const x = p.x + Math.cos(angle) * offset * size * 0.19
        const y = p.y + Math.sin(angle) * offset * size * 0.19
        h.push({ ax: x, bx: x, ay: y, by: y, radius: hexRadius, shape: 'hex' })
      }
    } else if (this.kind === 'lance') {
      const angle = Math.atan2(p.y - this.y, p.x - this.x)
      this.heading = angle
      const ux = Math.cos(angle)
      const uy = Math.sin(angle)
      const roomX = Math.abs(ux) < 1e-6 ? Infinity : (Math.sign(ux) * (width / 2 - this.radius) - this.x) / ux
      const roomY = Math.abs(uy) < 1e-6 ? Infinity : (Math.sign(uy) * (height / 2 - this.radius) - this.y) / uy
      const reach = Math.min(roomX, roomY, Math.hypot(p.x - this.x, p.y - this.y) + size * 0.22)
      h.push({ ax: this.x, ay: this.y, bx: this.x + ux * reach, by: this.y + uy * reach, radius: this.radius, shape: 'lane' })
    } else {
      const radius = Math.max(size * 0.16, Math.hypot(p.x - this.x, p.y - this.y))
      const facing = Math.atan2(p.y - this.y, p.x - this.x)
      // The gap alternates sides. Moving inward or outward also clears the arc.
      const start = facing + (this.turn % 2 ? -0.4 : -3.8)
      const steps = enraged ? 27 : 23
      for (let i = 0; i < steps; i++) {
        const a = start + i * 0.20
        h.push({
          ax: this.x + Math.cos(a) * radius, ay: this.y + Math.sin(a) * radius,
          bx: this.x + Math.cos(a + 0.20) * radius, by: this.y + Math.sin(a + 0.20) * radius,
          radius: size * 0.018, shape: 'arc'
        })
      }
    }
  }
}

export class BossRun {
  readonly stages: { kind: BossKind; color: string; choices: Upgrade[] }[]
  readonly upgrades: Record<Upgrade, number> = { rapid: 0, engine: 0, impact: 0, reserve: 0, salvo: 0, overclock: 0 }
  cleared = 0
  approach = BOSS_WAVE_INTERVAL
  waveElapsed = 0
  bossElapsed = 0
  warningTriggered = false
  choosing = false
  boss: BossFight | null = null
  constructor(random: () => number) {
    const colors = shuffled([COLORS.magenta, COLORS.violet, COLORS.orange, COLORS.red, COLORS.gridHot], random)
    const kinds = shuffled(Object.keys(BOSS_NAMES) as BossKind[], random)
    this.stages = kinds.slice(0, 3).map((kind, i) => ({
      kind,
      color: colors[i],
      choices: shuffled(Object.keys(UPGRADES) as Upgrade[], random).slice(0, 2)
    }))
  }
}
