// The pulse, polarity and graze meter share one expedition lifetime. All
// game-space distances ending in PX are CSS pixels, independent of draw DPR.
import type { Vector } from './core-types.ts'
import { clamp, expandingCircleTouches, segmentCircleEntry } from './simulation-math.ts'

export const CORE_PX = 4
export const GRAZE_PX = 18
export const FOCUS_SPEED = 0.45
export const FOCUS_CONE = 4 * Math.PI / 180
export const PULSE_TIME = 0.35
export const LAST_CHANCE = 0.12
export const CHANGE_TIME = 0.05
export const RUSH_RANGE = 96
export const AMBER_DROP = '#ffb72b'
export const AZURE_DROP = '#39daff'
export type Polarity = 'amber' | 'azure'
export const polarityColor = (v: Polarity): string => v === 'azure' ? AZURE_DROP : AMBER_DROP

// Fixed upper bounds: one incoming boss volley has at most 32 live shots.
// Coins cannot be picked up as repairs or used to charge another pulse.
const CAPACITY = 96
export interface ScoreCrystal extends Vector {
  startX: number; startY: number
  age: number; travel: number; points: number
}

interface IncomingRound extends Vector {
  previousX?: number
  previousY?: number
  until?: number
  radius: number
  dead: boolean
}

export function crossesCore(b: IncomingRound, p: Vector, startX: number, startY: number, radius: number): boolean {
  const x = b.previousX ?? b.x, y = b.previousY ?? b.y
  // A newborn round does not inherit a sweep from before it existed.
  if (b.previousX === undefined) return (b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= radius * radius
  const until = b.until ?? 1
  return segmentCircleEntry(x - startX, y - startY, b.x - x - (p.x - startX) * until,
    b.y - y - (p.y - startY) * until, 0, 0, radius) <= 1
}

export class CombatDrive {
  charge = 0
  focus = false
  polarity: Polarity = 'amber'
  change = 0
  grace = 0
  grazeCooldown = 0
  grazes = 0
  absorbed = 0
  converted = 0
  saved = 0
  pulses = 0
  private slow = 0
  private slowFactor = 1
  private clutchCooldown = 0
  scale = 1
  threat = 0
  pulseX = 0
  pulseY = 0
  pulseAge = Infinity
  pulseRadius = 0
  private previousRadius = 0
  private pulseEnd = 1
  private reach = 0
  private pulseCount = 0
  private lastPickup = 0
  private pendingPoints = 0
  private fragmentWait = 0
  chimeStep = 0
  coinCount = 0
  readonly coins: ScoreCrystal[] = Array.from({ length: CAPACITY }, () => ({
    x: 0, y: 0, startX: 0, startY: 0, age: 0, travel: 0, points: 0
  }))

  get ready(): boolean { return this.charge === 100 }
  get sweeping(): boolean { return this.pulseAge <= PULSE_TIME }
  get critical(): boolean { return this.grace > 0 }

  reset(): void {
    this.charge = this.grace = this.change = this.grazeCooldown = 0
    this.grazes = this.absorbed = this.converted = this.saved = this.pulses = 0
    this.slow = this.clutchCooldown = this.pulseRadius = this.pulseCount = 0
    this.scale = this.slowFactor = 1
    this.threat = 0
    this.focus = false
    this.polarity = 'amber'
    this.pulseAge = Infinity
    this.coinCount = this.chimeStep = this.lastPickup = this.pendingPoints = 0
    this.fragmentWait = 0
  }

  // Use unscaled time, including the easing tail. Menus never call this.
  tick(dt: number, focus: boolean, rounds = 0, beam = false): void {
    const target = Math.min(1, rounds / 12 + (beam ? 0.72 : 0))
    this.threat += (target - this.threat) * -Math.expm1(-dt * (target > this.threat ? 18 : 5))
    this.focus = focus
    const desired = focus ? 'azure' : 'amber'
    this.change = this.polarity === desired ? 0 : this.change + dt
    if (this.change + 1e-9 >= CHANGE_TIME) {
      this.polarity = desired
      this.change = 0
    }
    this.grazeCooldown = Math.max(0, this.grazeCooldown - dt)
    this.fragmentWait = Math.max(0, this.fragmentWait - dt)
    this.clutchCooldown = Math.max(0, this.clutchCooldown - dt)
    this.slow = Math.max(0, this.slow - dt)
    const u = Math.min(1, this.slow / 0.15)
    this.scale = 1 - (1 - this.slowFactor) * u * u * (3 - 2 * u)
    if (this.sweeping) {
      // Sample the outermost circle even if this step overshoots its end.
      this.previousRadius = this.pulseRadius
      this.pulseEnd = dt ? Math.min(1, (PULSE_TIME - this.pulseAge) / dt) : 1
      this.pulseAge = this.pulseAge >= PULSE_TIME ? Infinity :
        this.pulseAge + dt + 1e-9 >= PULSE_TIME ? PULSE_TIME : this.pulseAge + dt
      this.pulseRadius = this.reach * Math.min(1, this.pulseAge / PULSE_TIME)
    }
  }

  add(value: number): void {
    if (!this.sweeping) this.charge = Math.min(100, this.charge + value)
  }

  // A first stock is reachable before the first boss. Subsequent passive
  // charging is bounded even when a whole field of salvage returns at once.
  salvageCharge(worth: number): number {
    if (this.ready || this.sweeping) return 0
    if (!this.pulses) return 4 * worth
    if (this.fragmentWait > 1e-9) return 0
    this.fragmentWait = 0.32
    return worth
  }

  clutch(victory: boolean): boolean {
    if (!victory && this.clutchCooldown > 0) return false
    this.slow = 0.60
    this.scale = this.slowFactor = victory ? 0.15 : 0.25
    this.clutchCooldown = 3
    return true
  }

  launch(p: Vector, width: number, height: number): void {
    this.pulses++
    if (this.critical) this.saved++
    this.grace = this.charge = this.pulseAge = this.pulseRadius = this.previousRadius = this.pulseCount = 0
    this.pulseEnd = 1
    this.pulseX = p.x
    this.pulseY = p.y
    this.reach = Math.hypot(width / 2 + Math.abs(p.x) + 24, height / 2 + Math.abs(p.y) + 24)
  }

  sweep(b: IncomingRound, p: Vector): boolean {
    if (!this.sweeping || b.dead) return false
    // Intersect only the common live interval. A bullet emitted at the end
    // of the step does not inherit earlier movement or a finished pulse.
    if (b.previousX === undefined || b.previousY === undefined) {
      if (this.pulseEnd < 1 - 1e-9 || (b.x - this.pulseX) ** 2 + (b.y - this.pulseY) ** 2 > (this.pulseRadius + b.radius) ** 2) return false
    } else {
      const until = b.until ?? 1
      const end = Math.min(until, this.pulseEnd)
      const portion = until ? end / until : 0
      const growth = this.pulseEnd ? (this.pulseRadius - this.previousRadius) * end / this.pulseEnd : 0
      if (!expandingCircleTouches(b.previousX - this.pulseX, b.previousY - this.pulseY,
        (b.x - b.previousX) * portion, (b.y - b.previousY) * portion, this.previousRadius + b.radius, growth)) return false
    }
    this.convert(b, p, this.pulseCount++)
    return true
  }

  convert(b: IncomingRound, p: Vector, order: number): void {
    if (b.dead) return
    b.dead = true
    this.converted++
    const value = 10 + order
    if (!this.coinCount) this.chimeStep = 0
    if (this.coinCount === CAPACITY) {
      this.coins[this.coinCount - 1].points += value
      return
    }
    const gem = this.coins[this.coinCount++]
    gem.startX = gem.x = b.x
    gem.startY = gem.y = b.y
    gem.points = value
    gem.age = 0
    gem.travel = 0.16 + Math.min(0.22, Math.hypot(b.x - p.x, b.y - p.y) / 3000) + order * 0.003
  }

  collect(dt: number, p: Vector): number {
    let points = 0
    this.lastPickup = Math.max(0, this.lastPickup - dt)
    for (let i = this.coinCount - 1; i >= 0; i--) {
      const gem = this.coins[i]
      gem.age += dt
      if (gem.age < 0.18) {
        // A brief freeze confirms the cancellation before the crystal lifts.
        gem.y = gem.startY + Math.max(0, gem.age - 0.05) * 78
        continue
      }
      const t = clamp((gem.age - 0.18) / gem.travel, 0, 1)
      const advance = t * t
      gem.x = gem.startX + (p.x - gem.startX) * advance
      gem.y = gem.startY + 10 + (p.y - gem.startY - 10) * advance
      if (t < 1) continue
      points += gem.points
      this.coins[i] = this.coins[--this.coinCount]
      this.coins[this.coinCount] = gem
    }
    return points
  }

  // Score every pickup immediately, then group nearby increments into one
  // popup and chime. The quiet frame after a volley drains the last group.
  chime(points: number): number {
    this.pendingPoints += points
    if (!this.pendingPoints || this.lastPickup > 1e-9) return 0
    const amount = this.pendingPoints
    this.pendingPoints = 0
    this.lastPickup = 0.04
    this.chimeStep = Math.min(8, this.chimeStep + 1)
    return amount
  }
}
