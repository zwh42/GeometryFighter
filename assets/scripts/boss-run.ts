import type { BossKind, CoreKind, FrameKind, Vector } from './core-types.ts'
import { FIELD_RADIUS, DILATION_RADIUS } from './flight-core.ts'
import { COLORS } from './design-tokens.ts'
import { CORE_PX, crossesCore, polarityColor } from './combat-drive.ts'
import type { Polarity } from './combat-drive.ts'
import { expandingCircleTouches, segmentCircleEntry } from './simulation-math.ts'
export type { BossKind } from './core-types.ts'

export const BOSS_NAMES = {
  scissors: '裂空双剪',
  rail: '天轨列车',
  fan: '暴风翼',
  avalanche: '冰凌阵',
  clock: '时钟塔',
  web: '高压雷网',
  mirror: '双面镜',
  tide: '潮汐环',
  scythe: '弦月镰',
  comet: '流星雨',
  siege: '重炮堡垒',
  gate: '激光闸门',
  trace: '追影',
  cage: '磁力牢笼',
  rift: '裂隙核心',
  orbit: '环轨炮',
  mine: '布雷熔炉',
  lance: '突袭光矛',
  prism: '折光棱镜',
  vortex: '引力旋涡',
  twin: '双子星',
  spiral: '万花塔',
  fission: '裂变母核',
  swarm: '蜂后'
} as const

export const FORMATIONS: Partial<Record<BossKind, number>> = {
  gate: 4, trace: 3, cage: 4, scissors: 2, rail: 2, fan: 3, avalanche: 5,
  clock: 3, web: 4, mirror: 2, tide: 5, scythe: 3, comet: 2, siege: 4
}

// Seconds per phase. Short feints, sustained sweeps and dismantling windows
// must give different reasons to move even when the player has high damage.
const CADENCE: Record<BossKind, { warning: number; strike: number; open: number }> = {
  trace:     { warning: 1.08, strike: 0.30, open: 1.38 },
  comet:     { warning: 1.12, strike: 0.36, open: 1.48 },
  lance:     { warning: 1.40, strike: 0.65, open: 1.85 },
  swarm:     { warning: 1.40, strike: 0.68, open: 1.85 },
  fission:   { warning: 1.40, strike: 0.44, open: 1.85 },
  prism:     { warning: 1.40, strike: 0.52, open: 1.85 },
  gate:      { warning: 1.34, strike: 0.76, open: 1.55 },
  clock:     { warning: 1.50, strike: 1.12, open: 1.62 },
  tide:      { warning: 1.47, strike: 0.82, open: 1.78 },
  scythe:    { warning: 1.24, strike: 0.48, open: 1.58 },
  spiral:    { warning: 1.34, strike: 0.92, open: 1.65 },
  siege:     { warning: 1.60, strike: 0.58, open: 2.10 },
  rail:      { warning: 1.52, strike: 0.72, open: 1.98 },
  web:       { warning: 1.48, strike: 0.54, open: 1.70 },
  avalanche: { warning: 1.38, strike: 0.38, open: 1.54 },
  scissors:  { warning: 1.22, strike: 0.42, open: 1.52 },
  fan:       { warning: 1.28, strike: 0.64, open: 1.64 },
  mirror:    { warning: 1.32, strike: 0.46, open: 1.76 },
  cage:      { warning: 1.46, strike: 0.62, open: 1.92 },
  rift:      { warning: 1.40, strike: 0.44, open: 1.85 },
  orbit:     { warning: 1.45, strike: 0.70, open: 1.74 },
  mine:      { warning: 1.30, strike: 0.55, open: 1.70 },
  vortex:    { warning: 1.48, strike: 0.68, open: 1.95 },
  twin:      { warning: 1.36, strike: 0.52, open: 1.80 }
}

export const CLOSE_DISTANCE = 160
export const FOCUS_DISTANCE = 320

export const UPGRADES = {
  chrono: ['减速力场', '近身敌弹减速 20%'],
  magnet: ['强力磁吸', '拾取范围 +25%'],
  rebound: ['跳弹涂层', '每 2 轮撞墙反弹'],
  cascade: ['碎星弹', '每 5 轮中路弹分裂'],
  stun: ['断路器', '破甲窗口 +0.6 秒'],
  drill: ['贯穿弹', '每 3 轮穿透一次'],
  salvage: ['连拾增幅', '连捡碎片最高 +25% 伤'],
  close: ['近距爆发', '贴身伤害 +30%'],
  focus: ['远程狙击', '远距伤害 +25%'],
  rage: ['背水一战', '半血以下伤害 +40%'],
  breach: ['弱点打击', '核心暴露伤害 +35%'],
  power: ['重型弹头', '子弹伤害 +12%'],
  rapid: ['速射线圈', '射速 +20%'],
  engine: ['矢量引擎', '移速 +18%'],
  impact: ['穿甲弹芯', '护甲伤害翻倍'],
  reserve: ['船体扩容', '血量上限 +1 · 立即回 1 血'],
  salvo: ['多管弹舱', '主炮升 1 级'],
  overclock: ['超频电容', '弹速 +20%']
} as const
export type Upgrade = keyof typeof UPGRADES

// Equipping the matching part adds a secondary action to each successful
// airframe maneuver. The action follows the installed core, not the card.
export const LINKS: Record<CoreKind, { part: Upgrade; effect: string }> = {
  hive: { part: 'rapid', effect: '追加两架追踪蜂机' },
  gravity: { part: 'magnet', effect: '引力井内清除敌弹' },
  fission: { part: 'cascade', effect: '向四周迸发环形弹幕' },
  prism: { part: 'drill', effect: '追加三束贯穿齐射' },
  clock: { part: 'chrono', effect: '近身敌弹减速 1.2 秒' },
  mirror: { part: 'focus', effect: '幻影侧翼夹击目标' },
  web: { part: 'salvage', effect: '电弧连锁四跳' }
}
export const RUSH_SECONDS = 22
export const RUSH_FAULT_AT = 8
const DECK_SIZE = Object.keys(BOSS_NAMES).length

export const FRAME_FITS: Record<FrameKind, readonly Upgrade[]> = {
  lance: ['impact', 'stun', 'breach'],
  shear: ['close', 'salvage', 'cascade'],
  relay: ['magnet', 'chrono', 'engine']
}

export type BossPartKind = 'pylon' | 'satellite' | 'forge' | 'thruster' | 'mirror' | 'anchor' | 'twin' | 'petal'
  | 'shell' | 'daughter' | 'drone'

export interface BossPart {
  previousX?: number
  previousY?: number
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
  previousX?: number
  previousY?: number
  skimmed?: boolean
  grazed?: boolean
  polarity?: Polarity
  expires?: boolean
  until?: number
  vx: number
  vy: number
  radius: number
  angle: number
  life: number
  shape: BossBulletShape
  color: string
  dead: boolean
}

export const CHRONO_RADIUS = 118
export const MAX_BOSS_BULLETS = 32
export const BOSS_BULLET_HIT_SCALE = 0.68
export const AIM_TRACK = 0.65
export const AIM_LOCK = 0.15
export const BEAM_RISE = 0.06
export const BOSS_WAVE_INTERVAL = 30
export const BOSS_WARNING_LEAD = 3
export const BOSS_CELEBRATION_DURATION = 2.2

const FISSION_DURATION = 0.6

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
export type Hazard = {
  ax: number; ay: number; bx: number; by: number; radius: number
  shape?: HazardShape; source?: BossPart
  previousBX?: number; previousBY?: number
}

export function hazardTouches(h: Hazard, point: Vector, radius: number): boolean {
  const dx = h.bx - h.ax
  const dy = h.by - h.ay
  const t = Math.max(0, Math.min(1, ((point.x - h.ax) * dx + (point.y - h.ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(point.x - h.ax - dx * t, point.y - h.ay - dy * t) <= radius + h.radius
}

// Project the complete ship movement into the beam's local frame. The
// previous direction matters for rotating prisms, particularly near the tip.
// Clip to the strip between the two caps and check both circular ends.
export function crossesHazard(h: Hazard, p: Vector, x: number, y: number, radius: number, startRadius = radius): boolean {
  const dx = h.bx - h.ax, dy = h.by - h.ay
  const size = Math.hypot(dx, dy)
  if (size < 1e-6) return expandingCircleTouches(x - h.ax, y - h.ay, p.x - x, p.y - y, startRadius, radius - startRadius)
  const ux = dx / size, uy = dy / size
  const oldX = ((h.previousBX ?? h.bx) - h.ax) / size, oldY = ((h.previousBY ?? h.by) - h.ay) / size
  const a = (x - h.ax) * oldX + (y - h.ay) * oldY, b = (y - h.ay) * oldX - (x - h.ax) * oldY
  const da = (p.x - h.ax) * ux + (p.y - h.ay) * uy - a, db = (p.y - h.ay) * ux - (p.x - h.ax) * uy - b
  const change = radius - startRadius
  if (expandingCircleTouches(a, b, da, db, startRadius, change) ||
      expandingCircleTouches(a - size, b, da, db, startRadius, change)) return true
  if (da === 0 && (a < 0 || a > size)) return false
  const first = da ? Math.max(0, (da > 0 ? -a : size - a) / da) : 0
  const last = da ? Math.min(1, (da > 0 ? size - a : -a) / da) : 1
  if (first > last) return false
  const from = b + db * first, to = b + db * last
  return from * to <= 0 || Math.abs(from) <= startRadius + change * first || Math.abs(to) <= startRadius + change * last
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
  private lastBeamScale = 0
  private readonly fadingHazards: Hazard[] = []
  private readonly strikeEnd = { x: 0, y: 0 }
  private strikeFraction = 0
  private spiralBase = 0
  private spiralWave = 0
  previousX = 0
  previousY = 0
  private unitsPerPixel = 1
  private sweepBaseAngle = 0
  private sweepReach = 600
  private sweepBandRadius = 18
  private sweepSpokes = 3
  hazards: Hazard[] = []
  parts: BossPart[] = []
  bullets: BossBullet[] = []
  readonly cancelled: BossBullet[] = []
  readonly kind: BossKind
  readonly color: string

  constructor(kind: BossKind, color: string, stage: number) {
    this.kind = kind
    this.color = color
    this.stage = stage
    this.health = this.maxHealth = 250 + stage * 135 + Math.max(0, stage - 4) ** 2 * 6
    this.initParts()
    this.syncParts()
  }

  get enraged(): boolean {
    return this.health <= this.maxHealth * 0.5
  }

  get livingParts(): number {
    let count = 0
    for (const part of this.parts) if (!part.dead) count += 1
    return count
  }

  // Optional gentle gravitational pull exerted on the player by the Singularity Vortex boss.
  gravityPullStrength(): number {
    if (this.kind !== 'vortex' || this.phase === 'arrival' || this.phase === 'open' || this.health <= 0) return 0
    const anchorFactor = 0.45 + this.livingParts * 0.275
    return (this.enraged ? 78 : 58) * anchorFactor * this.unitsPerPixel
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
    } else if (this.kind === 'lance') {
      const hp = 36 + s * 15
      for (let i = 0; i < 2; i += 1) {
        this.parts.push({
          id: i, kind: 'thruster', x: 0, y: 0,
          offsetAngle: i === 0 ? 2.15 : -2.15,
          orbitRadius: 1.72, radius: 11.5,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'prism') {
      const hp = 34 + s * 14
      for (let i = 0; i < 3; i += 1) {
        this.parts.push({
          id: i, kind: 'mirror', x: 0, y: 0,
          offsetAngle: -Math.PI * 0.5 + i * Math.PI * 2 / 3,
          orbitRadius: 1.92, radius: 12,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'vortex') {
      const hp = 40 + s * 16
      for (let i = 0; i < 2; i += 1) {
        this.parts.push({
          id: i, kind: 'anchor', x: 0, y: 0,
          offsetAngle: i * Math.PI,
          orbitRadius: 2.02, radius: 12.5,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'twin') {
      const hp = 44 + s * 17
      for (let i = 0; i < 2; i += 1) {
        this.parts.push({
          id: i, kind: 'twin', x: 0, y: 0,
          offsetAngle: i === 0 ? 0 : Math.PI,
          orbitRadius: 2.28, radius: 13.5,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else if (this.kind === 'fission' || this.kind === 'swarm') {
      const hive = this.kind === 'swarm'
      const hp = hive ? 36 + s * 14 : 30 + s * 12
      for (let i = 0; i < (hive ? 4 : 2); i++) {
        this.parts.push({
          id: i, kind: hive ? 'drone' : 'shell', x: 0, y: 0,
          offsetAngle: 0, orbitRadius: 0, radius: this.radius * 0.38,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    } else {
      const count = FORMATIONS[this.kind] ?? 4
      const hp = Math.round((28 + s * 12) * 4 / count)
      for (let i = 0; i < count; i += 1) {
        this.parts.push({
          id: i, kind: 'petal', x: 0, y: 0,
          offsetAngle: i * Math.PI * 2 / count + Math.PI * 0.25,
          orbitRadius: 1.84, radius: 11,
          health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
        })
      }
    }
  }

  get trackingBeam(): boolean { return this.kind === 'twin' || this.kind === 'rail' }
  get latched(): boolean { return this.phase === 'warning' && this.timer <= AIM_LOCK + 1e-9 }

  get polarity(): Polarity | undefined {
    if (this.phase !== 'strike' && this.phase !== 'warning') return
    if (this.kind !== 'spiral' && this.kind !== 'prism' && this.kind !== 'vortex' && this.kind !== 'twin') return
    return this.turn % 2 === 1 ? 'amber' : 'azure'
  }

  get beamScale(): number {
    return this.phase !== 'strike' ? 1 : Math.min(1, Math.max(0.06, (this.phaseDuration - this.timer) / BEAM_RISE))
  }

  beamRadius(h: Hazard): number {
    return h.shape === 'band' && this.kind !== 'lance' ? h.radius * this.beamScale : h.radius
  }

  // Rail has parallel emitters. The twins converge independently. Lock the
  // complete world-space rays, so swaying pods cannot move the line after lock.
  private track(player: Vector, width: number, height: number): void {
    const reach = Math.hypot(width, height) * (this.kind === 'twin' ? 0.92 : 1)
    for (const h of this.hazards) {
      if (h.shape !== 'band') continue
      const emitter = h.source ?? this
      const origin = this.kind === 'rail' ? this : emitter
      const angle = Math.atan2(player.y - origin.y, player.x - origin.x)
      h.ax = emitter.x
      h.ay = emitter.y
      h.bx = emitter.x + Math.cos(angle) * reach
      h.by = emitter.y + Math.sin(angle) * reach
    }
  }

  layout(width: number, height: number, scale: number): void {
    this.unitsPerPixel = scale
    this.radius = Math.min(30 * scale, width * 0.085, height * 0.105)
    this.x = Math.sin(this.turn * 1.7) * width * 0.19
    this.y = Math.min(height * 0.21, 220)
    for (const part of this.parts) {
      const factor = part.kind === 'pylon' || part.kind === 'twin' ? 0.43
        : part.kind === 'daughter' ? 0.52 : part.kind === 'petal' ? 0.35 : 0.38
      part.radius = this.radius * factor
    }
    this.interrupt()
    this.syncParts()
    this.previousX = this.x
    this.previousY = this.y
    for (const part of this.parts) part.previousX = part.previousY = undefined
  }

  interrupt(): void {
    this.strikeFraction = this.fadingHazards.length = 0
    this.hazards.length = 0
    this.bullets.length = 0
    this.dashChain = 0
    this.strikeBurstFired = false
    this.spiralWave = 0
    this.phase = 'arrival'
    this.timer = this.phaseDuration = 1.2
  }

  staggerOpen(duration = 2.4): void {
    this.strikeFraction = this.fadingHazards.length = 0
    this.hazards.length = 0
    this.cancelBullets()
    this.dashChain = 0
    this.strikeBurstFired = false
    this.phase = 'open'
    this.timer = this.phaseDuration = duration
    this.armorBroken = true
  }

  private cancelBullets(): void {
    for (const b of this.bullets) if (!b.dead) this.cancelled.push(b)
    this.bullets.length = 0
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
    // Destroying a marked attacker cancels just its own pending or active strike.
    if (part.kind === 'drone' || part.kind === 'daughter' || this.kind === 'siege' || this.trackingBeam) {
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        if (this.hazards[i].source === part) this.hazards.splice(i, 1)
      }
    }
    const armorBreak = this.livingParts === 0
    if (armorBreak) {
      if (this.phase !== 'open') this.staggerOpen(2.4)
      else this.cancelBullets()
    }
    return { destroyed: true, armorBreak }
  }

  private checkEnrage(): void {
    if (!this.enragedTriggered && this.health > 0 && this.enraged) {
      this.enragedTriggered = true
      this.phaseTwoJustTriggered = true
      this.cancelBullets()
      if (this.kind === 'fission') {
        // Split once, preserving shell damage and all existing projectile references.
        this.interrupt()
        this.timer = this.phaseDuration = FISSION_DURATION
        this.armorBroken = false
        const hp = 24 + this.stage * 10
        for (let i = 0; i < 2; i++) {
          this.parts.push({
            id: i + 2, kind: 'daughter', x: this.x, y: this.y,
            offsetAngle: 0, orbitRadius: 0, radius: this.radius * 0.52,
            health: hp, maxHealth: hp, hitFlash: 0, angle: 0, dead: false
          })
        }
      }
    }
  }

  private syncParts(): void {
    if (this.kind === 'swarm' || this.kind === 'fission') {
      this.syncFormation()
      return
    }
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
      } else if (this.kind === 'prism') {
        a = part.offsetAngle + this.age * (this.enraged ? 1.1 : 0.65)
        part.angle = a
      } else if (this.kind === 'vortex') {
        a = part.offsetAngle - this.age * (this.enraged ? 1.65 : 1.05)
        part.angle = a + Math.PI * 0.5
      } else if (this.kind === 'twin') {
        const wingSway = Math.sin(this.age * 1.9) * 0.24
        a = part.offsetAngle + (part.id === 0 ? wingSway : -wingSway)
        part.angle = this.age * (part.id === 0 ? 1.8 : -1.8)
      } else if (this.kind === 'spiral') {
        const dir = this.turn % 2 === 0 ? 1 : -1
        a = part.offsetAngle + this.age * dir * (this.enraged ? 1.35 : 0.82)
        part.angle = a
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

  private syncFormation(): void {
    const progress = Math.max(0, Math.min(1, 1 - this.timer / this.phaseDuration))
    for (const part of this.parts) {
      if (part.dead) continue
      const side = part.id % 2 ? 1 : -1
      if (part.kind === 'drone') {
        const outer = part.id >= 2
        part.x = this.x + side * this.radius * (outer ? 2.55 : 1.38)
        part.y = this.y + this.radius * ((outer ? -0.24 : -1.05) + Math.sin(this.age * 5 + part.id) * 0.12)
        part.angle = -Math.PI * 0.5 + side * 0.24
      } else if (part.kind === 'daughter') {
        const spread = this.phase === 'arrival' && this.phaseDuration === FISSION_DURATION ? 1 - (1 - progress) ** 3 : 1
        part.x = this.x + side * this.radius * spread * (2.54 + Math.sin(this.age * 2.6) * 0.22)
        part.y = this.y - this.radius * spread * (1.42 + Math.cos(this.age * 3.2 + part.id) * 0.45)
        part.angle = side * this.age * 1.2
      } else {
        part.x = this.x + side * this.radius * (this.phase === 'open' ? 1.8 : 1.45)
        part.y = this.y
        part.angle = side > 0 ? 0 : Math.PI
      }
    }
    // Freeze the launch points during the warning. The drones sweep out and
    // return along their marked lanes, so they never teleport back to the hive.
    if (this.kind !== 'swarm') return
    const distance = this.phase === 'strike' ? Math.sin(progress * Math.PI) : 0
    for (const h of this.hazards) {
      const drone = h.source
      if (!drone) continue
      drone.x = h.ax + (h.bx - h.ax) * distance
      drone.y = h.ay + (h.by - h.ay) * distance
      drone.angle = Math.atan2(h.by - h.ay, h.bx - h.ax)
    }
  }

  private spawnBullet(x: number, y: number, angle: number, speed: number, shape: BossBulletShape, color: string, life = 2.6): void {
    if (this.bullets.length >= MAX_BOSS_BULLETS) return
    speed *= 1 + Math.min(0.55, Math.max(0, this.stage - 2) * 0.045)
    const polarity = shape === 'dart' ? undefined : this.polarity
    this.bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 5.8 * this.unitsPerPixel,
      angle,
      life,
      shape: polarity ? polarity === 'azure' ? 'orb' : 'diamond' : shape,
      color: polarity ? polarityColor(polarity) : color,
      polarity,
      dead: false
    })
  }

  private fireStrikeVolley(player: Vector): void {
    const enraged = this.enraged
    if (this.kind === 'gate' || this.kind === 'trace' || this.kind === 'cage') {
      for (const part of this.parts) {
        if (part.dead) continue
        const aim = Math.atan2(player.y - part.y, player.x - part.x)
        if (this.kind === 'gate' && this.turn % 2 === 0) {
          const outward = part.x < 0 ? -1 : 1
          this.spawnBullet(part.x, part.y, -Math.PI / 2 + outward * 0.62, 164, 'dart', this.color)
          continue
        }
        const offset = this.kind === 'gate' ? 0.42 : this.kind === 'trace' ? 0 : Math.PI / 2
        this.spawnBullet(part.x, part.y, aim + (part.id % 2 ? offset : -offset), 175, 'dart', this.color)
        if (enraged) this.spawnBullet(part.x, part.y, aim + Math.PI, 135, 'orb', COLORS.gold)
      }
    } else if (FORMATIONS[this.kind]) {
      const radial = this.kind === 'clock' || this.kind === 'tide' || this.kind === 'web'
      for (const part of this.parts) {
        if (part.dead) continue
        const aim = Math.atan2(player.y - part.y, player.x - part.x)
        const base = radial ? part.offsetAngle + this.turn * 0.63 : aim
        const spread = this.kind === 'rail' || this.kind === 'comet' ? 0 : radial ? 0.52 : 0.22
        const count = enraged ? 2 : 1
        for (let j = -count; j <= count; j++) {
          this.spawnBullet(part.x, part.y, base + j * spread, 164 + j * 32, radial ? 'orb' : 'diamond', this.color, 3.6)
        }
      }
    } else if (this.kind === 'rift') {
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
    } else if (this.kind === 'lance') {
      // Lance: thruster pods fire flanking geometric darts perpendicular to the dash line.
      for (const part of this.parts) {
        if (part.dead) continue
        const side = part.id === 0 ? 1 : -1
        const dartAngle = this.heading + side * Math.PI * 0.46
        this.spawnBullet(part.x, part.y, dartAngle, 205, 'dart', COLORS.cyan, 1.8)
      }
    } else if (this.kind === 'prism') {
      // Prism: fires refractive crystal bolts from surviving mirrors toward safe-pocket edges, keeping wedge centers readable.
      const spokes = this.sweepSpokes
      for (let i = 0; i < spokes; i += 1) {
        const a = this.sweepBaseAngle + i * Math.PI * 2 / spokes
        this.spawnBullet(this.x + Math.cos(a) * this.radius, this.y + Math.sin(a) * this.radius, a, enraged ? 180 : 155, 'diamond', COLORS.cyan, 2.0)
      }
    } else if (this.kind === 'vortex') {
      this.spiralBase = this.age * 1.4 + this.turn * 0.55
      this.spiralWave = 0
      this.fireSpiral()
    } else if (this.kind === 'twin') {
      // Twin: asymmetric synergy — Alpha fires aimed darts, Beta fires spread orbs!
      for (const part of this.parts) {
        if (part.dead) continue
        const aim = Math.atan2(player.y - part.y, player.x - part.x)
        if (part.id === 0) {
          const offsets = enraged ? [-0.22, 0, 0.22] : [-0.14, 0.14]
          for (const off of offsets) this.spawnBullet(part.x, part.y, aim + off, 215, 'dart', COLORS.cyan, 2.0)
        } else {
          const offsets = enraged ? [-0.42, -0.14, 0.14, 0.42] : [-0.28, 0, 0.28]
          for (const off of offsets) this.spawnBullet(part.x, part.y, aim + off, 170, 'orb', COLORS.magenta, 2.2)
        }
      }
      if (this.livingParts === 0) {
        const aim = Math.atan2(player.y - this.y, player.x - this.x)
        this.spawnBullet(this.x, this.y, aim, 200, 'diamond', this.color, 2.0)
      }
    } else if (this.kind === 'fission') {
      const aim = Math.atan2(player.y - this.y, player.x - this.x)
      this.spawnBullet(this.x, this.y, aim - 0.32, 184, 'diamond', this.color)
      this.spawnBullet(this.x, this.y, aim + 0.32, 184, 'diamond', this.color)
      for (const part of this.parts) {
        if (part.dead || part.kind !== 'daughter') continue
        const bearing = Math.atan2(player.y - part.y, player.x - part.x)
        this.spawnBullet(part.x, part.y, bearing - 0.14, 212, 'diamond', this.color)
        this.spawnBullet(part.x, part.y, bearing + 0.14, 212, 'diamond', this.color)
      }
    } else if (this.kind === 'swarm') {
      const aim = Math.atan2(player.y - this.y, player.x - this.x)
      this.spawnBullet(this.x, this.y, aim, 202, 'dart', this.color)
      if (enraged && !this.livingParts) {
        this.spawnBullet(this.x, this.y, aim - 0.28, 180, 'dart', this.color)
        this.spawnBullet(this.x, this.y, aim + 0.28, 180, 'dart', this.color)
      }
      for (const drone of this.parts) {
        if (drone.dead) continue
        this.spawnBullet(drone.x, drone.y, -Math.PI * 0.5, enraged ? 224 : 180, 'dart', this.color)
      }
    } else if (this.kind === 'spiral') {
      this.firePetals(false)
    }
  }

  private fireSpiral(): void {
    const wave = this.spiralWave++
    const direction = this.turn % 2 ? 1 : -1
    const offset = this.spiralBase + direction * (wave < 4 ? wave * 14 : -14) * Math.PI / 180
    const speed = (this.enraged ? 172 : 148) * (0.82 + this.livingParts * 0.09)
    // At six arms the chord equals the radius. Leave a channel 2.5 hull
    // cores wide between neighboring bullet silhouettes even on narrow phones.
    const radius = Math.max(this.radius, (5.8 * 2 + 5 * CORE_PX) * this.unitsPerPixel)
    for (let i = 0; i < 6; i++) {
      const a = offset + i * Math.PI / 3
      this.spawnBullet(this.x + Math.cos(a) * radius, this.y + Math.sin(a) * radius, a,
        wave < 4 ? speed : speed * 0.8, wave < 4 ? 'orb' : 'dart', COLORS.red, 2.4)
    }
  }

  // A pair reads as one obstacle. The second bloom slides into the first gaps.
  private firePetals(second: boolean): void {
    const count = 4 + Math.ceil(this.livingParts / 2) + Number(this.enraged)
    const step = Math.PI * 2 / count
    const offset = this.turn * 0.48 + (second ? step * 0.45 : 0)
    for (let i = 0; i < count; i++) {
      for (const side of [-1, 1]) {
        const a = offset + i * step + side * 0.055
        this.spawnBullet(this.x + Math.cos(a) * this.radius, this.y + Math.sin(a) * this.radius,
          a, second ? 158 : 184, second ? 'orb' : 'hex', this.color, 3.2)
      }
    }
  }

  private updateBeamSweep(progress: number): void {
    const dir = this.turn % 2 === 0 ? 1 : -1
    const sweepSpan = this.kind === 'clock' ? (this.enraged ? 0.55 : 0.40) : this.enraged ? 0.34 : 0.24
    const currentBase = this.sweepBaseAngle + dir * sweepSpan * progress
    const spokes = this.sweepSpokes
    const h = this.hazards
    for (let i = 0; i < spokes && i < h.length; i += 1) {
      const a = currentBase + i * Math.PI * 2 / spokes
      h[i].previousBX = progress ? h[i].bx : undefined
      h[i].previousBY = progress ? h[i].by : undefined
      h[i].ax = this.x
      h[i].ay = this.y
      h[i].bx = this.x + Math.cos(a) * this.sweepReach
      h[i].by = this.y + Math.sin(a) * this.sweepReach
      h[i].radius = this.sweepBandRadius
    }
  }

  update(dt: number, player: Vector & { vx: number; vy: number }, width: number, height: number, chrono = 0, field?: Vector | null, dilation = false): void {
    this.age += dt
    this.strikeFraction = this.fadingHazards.length = 0
    this.lastBeamScale = this.beamScale
    this.hitFlash = Math.max(0, this.hitFlash - dt)
    for (const part of this.parts) {
      part.previousX = part.x
      part.previousY = part.y
      if (part.hitFlash > 0) part.hitFlash = Math.max(0, part.hitFlash - dt)
    }

    // Update active boss projectiles.
    const halfW = width * 0.5 + 24
    const halfH = height * 0.5 + 24
    let aliveBullets = 0
    for (const b of this.bullets) {
      if (b.dead || b.expires) continue
      if (this.kind === 'scythe' || this.kind === 'clock' || this.kind === 'tide') {
        const turnRate = this.kind === 'clock' ? 0.75 : this.kind === 'tide' ? Math.sin(b.life * 5) : -0.48
        const speed = Math.hypot(b.vx, b.vy)
        b.angle += turnRate * dt
        b.vx = Math.cos(b.angle) * speed
        b.vy = Math.sin(b.angle) * speed
      }
      b.previousX = b.x
      b.previousY = b.y
      const distanceSq = (player.x - b.x) ** 2 + (player.y - b.y) ** 2
      let slow = distanceSq < CHRONO_RADIUS ** 2 ? chrono * 0.2 : 0
      if (dilation && distanceSq < DILATION_RADIUS ** 2) slow += 0.5
      if (field && (field.x - b.x) ** 2 + (field.y - b.y) ** 2 < FIELD_RADIUS ** 2) slow += 0.35
      b.until = dt > 0 ? Math.min(1, b.life / dt) : 1
      const travel = Math.min(dt, b.life) * (1 - Math.min(0.75, slow))
      b.x += b.vx * travel
      b.y += b.vy * travel
      b.life -= dt
      // Keep the last partial segment through hit resolution.
      b.expires = b.life <= 0 || Math.abs(b.x) > halfW || Math.abs(b.y) > halfH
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
      const progress = Math.min(1, 1 - (this.timer - dt) / CADENCE.lance.strike)
      this.x = path.ax + (path.bx - path.ax) * progress
      this.y = path.ay + (path.by - path.ay) * progress
      if (!this.strikeBurstFired && progress >= 0.45) {
        this.strikeBurstFired = true
        this.fireStrikeVolley(player)
      }
    } else if (this.kind === 'vortex' && this.phase === 'strike' && this.spiralWave) {
      const elapsed = this.phaseDuration - this.timer + dt
      while (this.spiralWave < 5 && elapsed + 1e-9 >= this.spiralWave * 0.08) this.fireSpiral()
    } else if (this.kind === 'spiral' && this.phase === 'strike' && !this.strikeBurstFired) {
      if (this.timer - dt <= this.phaseDuration * 0.46) {
        this.firePetals(true)
        this.strikeBurstFired = true
      }
    } else if ((this.kind === 'prism' || this.kind === 'clock') && this.phase === 'strike' && this.hazards.length > 0) {
      const progress = Math.max(0, Math.min(1, 1 - (this.timer - dt) / Math.max(0.05, this.phaseDuration)))
      this.updateBeamSweep(progress)
    }
    const shouldTrack = this.phase === 'warning' && this.trackingBeam && !this.latched && this.timer - dt <= AIM_TRACK + AIM_LOCK
    this.timer -= dt
    this.syncParts()
    if (shouldTrack) this.track(player, width, height)
    if (this.timer > 0) return
    if (this.phase === 'warning') {
      this.phase = 'strike'
      this.strikeBurstFired = false
      this.timer = this.phaseDuration = CADENCE[this.kind].strike
      if (this.kind !== 'lance') {
        this.strikeBurstFired = this.kind !== 'spiral'
        this.fireStrikeVolley(player)
      }
    } else if (this.phase === 'strike') {
      // Retain only the live fraction of the last step. The next warning
      // must never inherit a collision from an already finished attack.
      this.strikeFraction = dt > 0 ? Math.max(0, 1 + this.timer / dt) : 0
      if (this.strikeFraction) for (const h of this.hazards) this.fadingHazards.push(h)
      this.hazards.length = 0
      if (this.kind === 'lance' && this.dashChain > 0) {
        this.dashChain -= 1
        this.phase = 'warning'
        this.timer = this.phaseDuration = 0.85
        this.pattern(player, width, height)
      } else {
        this.phase = 'open'
        this.timer = this.phaseDuration = CADENCE[this.kind].open + (this.livingParts === 0 ? 0.30 : 0) - Math.min(0.32, Math.max(0, this.stage - 4) * 0.025)
      }
    } else {
      this.turn += 1
      this.phase = 'warning'
      const enraged = this.enraged
      // Breaking wing thrusters gives the player slightly extra windup on lance.
      const thrusterPenalty = this.kind === 'lance' && this.livingParts === 0 ? 0.18 : 0
      this.timer = this.phaseDuration = Math.max(0.85, (enraged ? Math.min(1.15, CADENCE[this.kind].warning - 0.14) : CADENCE[this.kind].warning) - Math.max(0, this.stage - 2) * 0.035) + thrusterPenalty
      this.dashChain = this.kind === 'lance' && enraged ? 1 : 0
      this.pattern(player, width, height)
    }
    this.syncParts()
  }

  hitDamage(point: Vector, radius: number, startX = point.x, startY = point.y): 0 | 1 | 2 {
    if (this.phase === 'strike' || this.strikeFraction > 0) {
      const closing = this.strikeFraction > 0
      const newborn = !closing && this.timer === this.phaseDuration
      const to = closing ? this.strikeEnd : point
      if (closing) {
        to.x = startX + (point.x - startX) * this.strikeFraction
        to.y = startY + (point.y - startY) * this.strikeFraction
      }
      const x = newborn ? point.x : startX, y = newborn ? point.y : startY
      if (this.kind === 'lance') {
        if (segmentCircleEntry(x - this.previousX, y - this.previousY, to.x - x - (this.x - this.previousX),
          to.y - y - (this.y - this.previousY), 0, 0, this.radius + radius) <= 1) return 2
      } else {
        for (const h of closing ? this.fadingHazards : this.hazards) {
          if (h.source?.dead) continue
          const end = this.beamRadius(h)
          const start = newborn || h.shape !== 'band' ? end : h.radius * this.lastBeamScale
          if (crossesHazard(h, to, x, y, radius + end, radius + start)) return 2
        }
      }
    }
    for (const b of this.bullets) {
      if (b.dead) continue
      const hitR = radius + b.radius * BOSS_BULLET_HIT_SCALE
      if (crossesCore(b, point, startX, startY, hitR)) {
        b.dead = true
        return 1
      }
    }
    return 0
  }

  private pattern(p: Vector & { vx: number; vy: number }, width: number, height: number): void {
    const h = this.hazards
    h.length = 0
    const size = Math.min(width, height)
    const enraged = this.enraged
    if (this.kind === 'gate') {
      const vertical = this.turn % 2 === 0
      const lanes = Math.min(2, Math.max(1, this.livingParts))
      for (let i = -lanes; i <= lanes; i++) {
        // Every second gate leaves a fixed central corridor instead of tracking the ship.
        if (vertical && i === 0) continue
        const x = vertical ? Math.sign(i) * (Math.abs(i) - 0.5) * size * 0.26 : p.x
        const y = p.y + i * size * 0.23
        h.push(vertical
          ? { ax: x, bx: x, ay: -height / 2, by: height / 2, radius: size * 0.036, shape: 'band' }
          : { ax: -width / 2, bx: width / 2, ay: y, by: y, radius: size * 0.036, shape: 'band' })
      }
    } else if (this.kind === 'trace') {
      // Snapshot velocity at warning time. Reversing course escapes the projected trail.
      for (let i = 0; i <= this.livingParts + 1; i++) {
        const x = p.x + p.vx * i * 0.18
        const y = p.y + p.vy * i * 0.18
        h.push({ ax: x, bx: x, ay: y, by: y, radius: size * (enraged ? 0.09 : 0.07), shape: 'hex' })
      }
    } else if (this.kind === 'cage') {
      h.push({ ax: p.x, bx: p.x, ay: p.y, by: p.y, radius: size * 0.065, shape: 'hex' })
      for (let i = 0; i < this.livingParts * 2; i++) {
        const a = this.turn + i * Math.PI / 5
        const x = p.x + Math.cos(a) * size * 0.22
        const y = p.y + Math.sin(a) * size * 0.22
        h.push({ ax: x, bx: x, ay: y, by: y, radius: size * 0.059, shape: 'hex' })
      }
    } else if (FORMATIONS[this.kind]) {
      const reach = Math.hypot(width, height)
      const aim = Math.atan2(p.y - this.y, p.x - this.x)
      const sign = this.turn % 2 ? 1 : -1
      const spot = (x: number, y: number, r = 0.06) =>
        h.push({ ax: x, ay: y, bx: x, by: y, radius: size * r, shape: 'hex' })
      const beam = (x: number, y: number, a: number, back = reach, radius = 0.032) =>
        h.push({ ax: x - back * Math.cos(a), ay: y - back * Math.sin(a),
          bx: x + reach * Math.cos(a), by: y + reach * Math.sin(a), radius: size * radius, shape: 'band' })
      switch (this.kind) {
        case 'scissors':
          beam(p.x, p.y, sign * 0.56)
          if (this.livingParts) beam(p.x, p.y, -sign * 0.56)
          if (enraged) beam(p.x, p.y, Math.PI / 2)
          break
        case 'rail':
          beam(this.x, this.y, aim, 0, 0.062)
          for (const part of this.parts) if (!part.dead) {
            beam(part.x, part.y, aim, 0)
            h[h.length - 1].source = part
          }
          break
        case 'fan':
          for (let i = 0; i <= this.livingParts; i++) beam(this.x, this.y, aim + sign * i * 0.32, 0)
          break
        case 'avalanche':
          for (let i = -2; i <= 2; i++) {
            for (let j = -1; j <= 1; j++) spot(p.x + (i + j * sign * 0.5) * size * 0.22, p.y + j * size * 0.2, enraged ? 0.072 : 0.055)
          }
          break
        case 'clock': {
          this.sweepSpokes = 3 + this.livingParts
          this.sweepBaseAngle = aim
          this.sweepReach = reach
          this.sweepBandRadius = size * 0.024
          for (let i = 0; i < this.sweepSpokes; i++) beam(this.x, this.y, aim, 0)
          this.updateBeamSweep(0)
          break
        }
        case 'web':
          for (let i = -1; i <= 1; i++) {
            beam(p.x + i * size * 0.32, p.y, Math.PI / 2)
            if (this.livingParts || !i) beam(p.x, p.y + i * size * 0.32, 0)
          }
          break
        case 'mirror':
          spot(p.x, p.y, 0.11)
          spot(-p.x, -p.y, 0.11)
          beam(0, 0, sign * Math.PI / 4)
          if (enraged) spot(-p.x, p.y, 0.1)
          break
        case 'tide': {
          const d = Math.hypot(p.x - this.x, p.y - this.y)
          for (const r of [d, d + size * 0.29]) {
            for (let i = -4; i <= 4; i++) spot(this.x + r * Math.cos(aim + i * 0.24), this.y + r * Math.sin(aim + i * 0.24))
          }
          break
        }
        case 'scythe':
          for (let i = 0; i < 10; i++) {
            const a = sign * i * 0.32
            spot(p.x + size * 0.24 * (Math.cos(a) - 1), p.y + size * 0.24 * Math.sin(a))
          }
          break
        case 'comet':
          for (let i = -4; i <= 4; i++) spot(p.x + i * size * 0.105, p.y + sign * i * size * 0.14, 0.08 + i * 0.012)
          break
        case 'siege':
          spot(p.x, p.y)
          for (const part of this.parts) if (!part.dead) {
            beam(part.x, part.y, Math.atan2(p.y - part.y, p.x - part.x), 0, 0.021)
            h[h.length - 1].source = part
          }
          break
      }
    } else if (this.kind === 'rift') {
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
    } else if (this.kind === 'prism') {
      // Sweeping radial laser prism spokes; first spoke locks through player so dodging requires orbiting or stepping aside.
      this.sweepBaseAngle = Math.atan2(p.y - this.y, p.x - this.x)
      this.sweepReach = Math.hypot(width, height) * 0.92
      this.sweepBandRadius = size * (this.livingParts > 0 ? 0.026 : 0.021)
      this.sweepSpokes = Math.max(2, (enraged ? 4 : 3) - (this.livingParts === 0 ? 1 : 0))
      for (let i = 0; i < this.sweepSpokes; i += 1) {
        const a = this.sweepBaseAngle + i * Math.PI * 2 / this.sweepSpokes
        h.push({
          ax: this.x, ay: this.y,
          bx: this.x + Math.cos(a) * this.sweepReach,
          by: this.y + Math.sin(a) * this.sweepReach,
          radius: this.sweepBandRadius, shape: 'band'
        })
      }
    } else if (this.kind === 'vortex') {
      // Gravity collapse well locked at player's position + secondary flanking wells in Phase 2.
      const collapseRadius = size * (0.074 + this.livingParts * 0.008)
      h.push({ ax: p.x, bx: p.x, ay: p.y, by: p.y, radius: collapseRadius, shape: 'hex' })
      if (enraged) {
        const base = Math.atan2(p.y - this.y, p.x - this.x)
        const dist = Math.max(size * 0.2, Math.hypot(p.x - this.x, p.y - this.y))
        for (const side of [-0.62, 0.62]) {
          const ax = this.x + Math.cos(base + side) * dist
          const ay = this.y + Math.sin(base + side) * dist
          h.push({ ax, bx: ax, ay, by: ay, radius: collapseRadius * 0.78, shape: 'hex' })
        }
      }
    } else if (this.kind === 'twin') {
      // Pincer crossfire beams projected from each surviving twin core through the player!
      const reach = Math.hypot(width, height) * 0.92
      const bandRadius = size * 0.044
      let emitted = 0
      for (const part of this.parts) {
        if (part.dead) continue
        const aim = Math.atan2(p.y - part.y, p.x - part.x)
        h.push({
          ax: part.x, ay: part.y,
          bx: part.x + Math.cos(aim) * reach,
          by: part.y + Math.sin(aim) * reach,
          radius: bandRadius, shape: 'band', source: part
        })
        emitted += 1
      }
      if (emitted === 0) {
        const aim = Math.atan2(p.y - this.y, p.x - this.x)
        h.push({
          ax: this.x, ay: this.y,
          bx: this.x + Math.cos(aim) * reach,
          by: this.y + Math.sin(aim) * reach,
          radius: bandRadius * 0.9, shape: 'band'
        })
      } else if (enraged && emitted === 2) {
        // Phase 2 energizes the horizontal plasma tether linking the twin cores.
        h.push({
          ax: this.parts[0].x, ay: this.parts[0].y,
          bx: this.parts[1].x, by: this.parts[1].y,
          radius: bandRadius * 0.68, shape: 'band'
        })
      }
    } else if (this.kind === 'fission') {
      // After fission the daughters flank the original mark. Turn a blocked
      // flank inward along Y near a wall instead of stacking two blast zones.
      h.push({ ax: p.x, ay: p.y, bx: p.x, by: p.y, radius: size * 0.076, shape: 'hex' })
      for (const part of this.parts) {
        if (part.dead || part.kind !== 'daughter') continue
        const offset = size * 0.225
        let x = p.x + (part.id % 2 ? offset : -offset)
        let y = p.y
        if (Math.abs(x) > width * 0.5 - size * 0.055) {
          x = p.x
          y += p.y > 0 ? -offset : offset
        }
        h.push({ ax: x, ay: y, bx: x, by: y, radius: size * 0.055, shape: 'hex', source: part })
      }
    } else if (this.kind === 'swarm') {
      // Alternate inner and outer pairs. The lead locks the player's position,
      // the wing cuts off one exit, then a third drone joins below half HP.
      const first = this.turn % 2 ? 0 : 2
      const flank = p.x > 0 ? -size * 0.23 : size * 0.23
      for (let i = 0; i < 4 && h.length < (enraged ? 3 : 2); i++) {
        const drone = this.parts[(first + i) % 4]
        if (drone.dead) continue
        const x = p.x + (h.length === 0 ? 0 : h.length === 1 ? flank : -flank)
        if (h.length === 2 && Math.abs(x) > width / 2 - drone.radius) break
        h.push({ ax: drone.x, ay: drone.y, bx: x, by: p.y, radius: drone.radius, shape: 'lane', source: drone })
      }
      if (!h.length) h.push({ ax: p.x, ay: p.y, bx: p.x, by: p.y, radius: size * 0.052, shape: 'hex' })
    } else if (this.kind === 'spiral') {
      // Lotus Danmaku Spire: symmetrical lotus bloom danger petal on player + radial flanking petals.
      const petalRadius = size * 0.068
      h.push({ ax: p.x, bx: p.x, ay: p.y, by: p.y, radius: petalRadius, shape: 'hex' })
      const ringDist = Math.max(size * 0.18, Math.hypot(p.x - this.x, p.y - this.y))
      const baseAngle = Math.atan2(p.y - this.y, p.x - this.x)
      const petals = enraged ? 4 : 3
      for (let i = 1; i < petals; i += 1) {
        const a = baseAngle + i * Math.PI * 2 / petals
        const px = this.x + Math.cos(a) * ringDist
        const py = this.y + Math.sin(a) * ringDist
        h.push({ ax: px, bx: px, ay: py, by: py, radius: petalRadius * 0.85, shape: 'hex' })
      }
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
  readonly upgrades: Record<Upgrade, number> = {
    chrono: 0, magnet: 0, rebound: 0, cascade: 0, stun: 0, drill: 0, salvage: 0,
    close: 0, focus: 0, rage: 0, breach: 0, power: 0, rapid: 0,
    engine: 0, impact: 0, reserve: 0, salvo: 0, overclock: 0
  }
  cleared = 0
  approach = BOSS_WAVE_INTERVAL
  waveElapsed = 0
  bossElapsed = 0
  warningTriggered = false
  choosing = false
  celebrationTimer = 0
  celebrationBurstClock = 0
  celebrationBurstIndex = 0
  drafting = false
  rush = false
  bounties = 0
  rerolls = 0
  refitDelay = 0
  boss: BossFight | null = null
  private deck: BossKind[] = []
  private readonly random: () => number

  constructor(random: () => number) {
    this.random = random
    this.stages = []
    this.extend()
  }

  extend(): void {
    const colors = shuffled([COLORS.magenta, COLORS.violet, COLORS.orange, COLORS.red, COLORS.gridHot,
      '#99ff46', '#ff79ae', '#40ffd5', '#ffcb49', '#989aff'], this.random)
    for (const color of colors.slice(0, 3)) {
      if (!this.deck.length) {
        this.deck = shuffled(Object.keys(BOSS_NAMES) as BossKind[], this.random)
        const last = this.deck.length - 1
        if (this.deck[last] === this.stages[this.stages.length - 1]?.kind) {
          ;[this.deck[0], this.deck[last]] = [this.deck[last], this.deck[0]]
        }
      }
      this.stages.push({ kind: this.deck.pop()!, color, choices: this.options() })
    }
  }

  // Keep each 24-boss cycle intact. At the last stop both lanes converge.
  routeBoss(rush: boolean): BossKind {
    const alternate = rush && (this.cleared + 1) % DECK_SIZE !== 0 &&
      this.stages[this.cleared + 1]?.kind !== this.stages[this.cleared - 1]?.kind
    return this.stages[this.cleared + Number(alternate)]?.kind ?? this.stages[this.cleared].kind
  }

  pickRoute(rush: boolean): void {
    this.rush = rush
    const next = this.stages[this.cleared]
    const other = this.routeBoss(rush)
    if (other !== next.kind) {
      this.stages[this.cleared + 1].kind = next.kind
      next.kind = other
    }
  }

  draft(core: CoreKind | null, frame: FrameKind | null, fullHull: boolean, refitsComplete = false): void {
    const stage = this.stages[this.cleared - 1]
    if (this.cleared + 1 >= this.stages.length && (this.cleared + 1) % DECK_SIZE !== 0) this.extend()
    const previous = this.stages[this.cleared - 2]?.choices ?? []
    const link = core && LINKS[core].part
    const pair = this.options(!refitsComplete, fullHull, previous, this.cleared % 3 === 0 ? frame : null)
    if (link && !this.upgrades[link] && !previous.includes(link) && !pair.includes(link)) {
      const preserve = frame && this.cleared % 3 === 0 && FRAME_FITS[frame].includes(pair[0])
      pair[preserve ? 1 : 0] = link
    }
    if (this.random() < 0.5) pair.reverse()
    stage.choices = pair
  }

  options(maxTier = false, fullHull = false, previous: readonly Upgrade[] = [], frame?: FrameKind | null, redraw?: () => number): Upgrade[] {
    const limits: Partial<Record<Upgrade, number>> = {
      chrono: 2, magnet: 3, rebound: 1, cascade: 1, stun: 3, rapid: 5, engine: 2, impact: 3, overclock: 3, salvo: maxTier ? 0 : 1,
      reserve: fullHull ? 0 : 2, drill: 1
    }
    const pool = (Object.keys(UPGRADES) as Upgrade[]).filter(k => (!redraw || !previous.includes(k)) && this.upgrades[k] < (limits[k] ?? Infinity))
    // Conditional damage remains a viable long-run tradeoff. Keep at least one
    // card fresh even after every utility upgrade reaches its mechanical cap.
    const cards = shuffled(pool, redraw ?? this.random)
    if (previous.includes(cards[0]) && previous.includes(cards[1])) {
      cards[1] = cards.find(card => !previous.includes(card)) ?? cards[1]
    }
    if (frame) {
      const fits = FRAME_FITS[frame]
      if (!fits.includes(cards[0]) && !fits.includes(cards[1])) {
        const match = cards.find(card => fits.includes(card))
        if (match) cards[previous.includes(cards[0]) ? 0 : 1] = match
      }
    }
    return cards.slice(0, 2)
  }
}
