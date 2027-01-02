// Volley bloom, formation history and steering use simulation seconds. They
// consume no gameplay randomness, so a visual preference cannot alter a route.
import type { Vector } from './core-types.ts'
import type { Bullet } from './simulation-types.ts'
import { FOCUS_CONE } from './combat-drive.ts'
import { angleDelta, clamp } from './simulation-math.ts'

const RAD = Math.PI / 180
export const MISSILE_SPEED = 700
export const LAUNCH_TIME = 0.12
export const MAX_TURN = 420 * RAD
export const FRAGMENT_CONE = 35 * RAD
export const BANK_SINE = Math.sin(25 * RAD)
const LAG = 0.09
const HISTORY = 32
const RAMP = 0.055
const TRAIL_HZ = 40

// Integral of a linear turn-rate ramp, including steps crossing its end.
const turnTime = (s: number): number => s < RAMP ? s * s / (2 * RAMP) : s - RAMP / 2

interface Satellite extends Vector {
  angle: number
  flash: number
}

export class Gunnery {
  readonly pods: Satellite[] = Array.from({ length: 4 }, () => ({ x: 0, y: 0, angle: 0, flash: 0 }))
  podCount = 0
  tier = 1
  bloom = 0.2
  private idle = 1
  private target: Vector | null = null
  private at = 0
  private clock = 0
  private samples = 0
  private readonly history = Array.from({ length: HISTORY }, () => ({ x: 0, y: 0, time: 0 }))

  reset(): void {
    this.podCount = this.at = this.clock = this.samples = 0
    this.tier = this.idle = 1
    this.bloom = 0.2
    this.target = null
    for (const pod of this.pods) pod.flash = 0
  }

  follow(dt: number, p: Vector, angle: number, level: number, pixel: number, focus: boolean, width: number, height: number): void {
    this.idle += dt
    if (this.idle >= 0.3 - 1e-9) this.bloom = 0.2
    this.clock += dt
    const sample = this.history[this.at]
    sample.x = p.x
    sample.y = p.y
    sample.time = this.clock
    this.at = (this.at + 1) % HISTORY
    this.samples = Math.min(HISTORY, this.samples + 1)
    this.tier = Math.min(level, 4)
    this.podCount = level === 1 ? 0 : level < 4 ? 2 : 4
    if (!this.podCount) return
    const delayed = this.clock - LAG
    let newer = sample, older = sample
    for (let i = 2; i <= this.samples; i++) {
      older = this.history[(this.at - i + HISTORY) % HISTORY]
      if (older.time <= delayed) break
      newer = older
    }
    const t = clamp((delayed - older.time) / (newer.time - older.time || 1), 0, 1)
    const x = older.x + (newer.x - older.x) * t
    const y = older.y + (newer.y - older.y) * t
    const c = Math.cos(angle), s = Math.sin(angle)
    for (let i = 0; i < this.podCount; i++) {
      const pod = this.pods[i]
      const back = (focus ? (i < 2 ? 19 : 33) : (i < 2 ? 8 : 16)) * pixel
      const side = (focus ? (i < 2 ? 10 : 15) : (i < 2 ? (level === 3 ? 25 : 21) : 35)) * pixel * (i % 2 ? 1 : -1)
      pod.x = clamp(x - c * back - s * side, 16 - width / 2, width / 2 - 16)
      pod.y = clamp(y - s * back + c * side, 16 - height / 2, height / 2 - 16)
      pod.flash = Math.max(0, pod.flash - dt)
      if (!pod.flash) pod.angle = angle
    }
  }

  begin(target: Vector | null): void {
    this.bloom = target !== this.target || this.idle >= 0.3 - 1e-9 ? 0.2 : Math.min(5, this.bloom + 0.8)
    this.idle = 0
    this.target = target
  }

  // Side ports replace the outer barrels. Upgrading must not spend double
  // the projectile budget or silently double the damage of each fire lane.
  port(i: number, lanes: number): Satellite | null {
    const edge = Math.min(i, lanes - 1 - i)
    if (edge * 2 + 1 >= lanes || edge * 2 >= this.podCount) return null
    const pair = Math.min(this.podCount / 2, Math.floor(lanes / 2)) - 1 - edge
    const pod = this.pods[pair * 2 + Number(i >= lanes / 2)]
    pod.flash = 0.052
    return pod
  }

  offset(raw: number, max: number, focus: boolean, guided: boolean): number {
    const normalized = max ? raw / max : 0
    // Multi-port formations keep their intrinsic fan, with symmetrical
    // bloom at the edges. Twin guns begin almost exactly on the reticle.
    const half = guided ? 15 * RAD : Math.max(0, max - 0.032) + this.bloom * RAD
    // Precision fire should never widen a cold pair of barrels.
    return normalized * (focus ? Math.min(half, FOCUS_CONE * 0.5) : half)
  }
}

export function steerMissile(shot: Bullet, target: Vector | null, dt: number): void {
  const previous = shot.flightAge ?? 0
  const age = shot.flightAge = previous + dt
  const thrust = Math.max(0, age - LAUNCH_TIME)
  const steering = Math.min(thrust, dt)
  let alignment = 1
  if (steering > 0 && target) {
    const desired = Math.atan2(target.y - shot.y, target.x - shot.x)
    const turn = MAX_TURN * (turnTime(thrust) - turnTime(thrust - steering))
    shot.angle += clamp(angleDelta(shot.angle, desired), -turn, turn)
    // Brake in a tight turn. At full terminal velocity a nearby target
    // could otherwise remain inside the turning circle until expiry.
    alignment = clamp(Math.cos(angleDelta(shot.angle, desired)) ** 3, 0.18, 1)
  }
  const speed = MISSILE_SPEED * (1 + 0.8 * Math.min(1, thrust / 0.38)) * alignment
  shot.vx = Math.cos(shot.angle) * speed
  shot.vy = Math.sin(shot.angle) * speed
  // A short history sampled at 40 Hz records the actual curve for the
  // exhaust. A long frame inserts interpolated samples instead of gaps.
  const trail = shot.exhaust ??= []
  for (let i = Math.floor(previous * TRAIL_HZ + 1e-9) + 1; i <= age * TRAIL_HZ + 1e-9; i++) {
    trail.length = Math.min(16, trail.length + 2)
    trail.copyWithin(2, 0, trail.length - 2)
    const time = Math.min(dt, i / TRAIL_HZ - previous)
    trail[0] = shot.x + shot.vx * time
    trail[1] = shot.y + shot.vy * time
  }
}
