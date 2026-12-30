import { EXHAUST_ART } from './design-tokens.ts'
import type { Player } from './simulation.ts'

export interface ExhaustSpark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  duration: number
  width: number
}

export class ExhaustEmitter {
  readonly sparks: ExhaustSpark[] = Array.from({ length: EXHAUST_ART.capacity }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, duration: 1, width: 1 }))
  count = 0
  strength = 0
  boost = 0
  x = 0
  y = 0
  directionX = 1
  directionY = 0
  private previousX = 0
  private previousY = 0
  private attached = false
  private emission = 0
  private port = 1
  private seed = 0x19781abc

  reset(): void {
    this.count = 0
    this.strength = 0
    this.boost = 0
    this.port = 1
    this.emission = 0
    this.attached = false
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 0x100000000
  }

  update(dt: number, player: Player, emitting: boolean, quality: number, pixelScale: number, boosting = false,
    nozzle = 0, separation = 0): void {
    const step = Math.max(0, Math.min(dt, 0.05))
    if (step === 0) return
    const sparkDrag = this.count > 0 ? Math.exp(-1.7 * step) : 1
    for (let index = 0; index < this.count;) {
      const spark = this.sparks[index]
      spark.life -= step
      if (spark.life <= 0) {
        this.count -= 1
        this.sparks[index] = this.sparks[this.count]
        this.sparks[this.count] = spark
        continue
      }
      spark.x += spark.vx * step
      spark.y += spark.vy * step
      spark.vx *= sparkDrag
      spark.vy *= sparkDrag
      index += 1
    }
    const speed = Math.hypot(player.vx, player.vy)
    this.strength = emitting && player.alive ? Math.min(1, Math.max(0, (speed - 12) / 130)) : 0
    const boostTarget = boosting && this.strength > 0 ? 1 : 0
    this.boost += (boostTarget - this.boost) * -Math.expm1(-step * 18)
    if (this.strength === 0) {
      this.boost = 0
      this.attached = false
      this.emission = 0
      return
    }
    // Aim and travel can oppose each other. On a modeled hull the engines
    // stay aft even while aiming sideways. Skip interpolation across a snap turn.
    const dx = nozzle ? Math.cos(player.angle) : player.vx / speed
    const dy = nozzle ? Math.sin(player.angle) : player.vy / speed
    if (nozzle && this.directionX * dx + this.directionY * dy < 0.4) this.attached = false
    this.directionX = dx
    this.directionY = dy
    this.x = player.x - dx * (nozzle || EXHAUST_ART.nozzleOffset)
    this.y = player.y - dy * (nozzle || EXHAUST_ART.nozzleOffset)
    if (!this.attached || Math.hypot(this.x - this.previousX, this.y - this.previousY) > 100 * pixelScale) {
      this.previousX = this.x
      this.previousY = this.y
    }
    const rate = EXHAUST_ART.rates[quality] * (0.4 + this.strength * 0.6) * (1 + this.boost * 0.15)
    this.emission += rate * step
    const born = Math.floor(this.emission)
    this.emission -= born
    for (let index = 0; index < born && this.count < this.sparks.length; index += 1) {
      const spark = this.sparks[this.count++]
      const fraction = (index + 1) / Math.max(1, born)
      const spread = (this.random() - 0.5) * 5 * pixelScale * (1 + this.boost * 0.4) + this.port * separation
      this.port = -this.port
      const side = (this.random() - 0.5) * 60 * pixelScale
      const backward = (40 + this.random() * 100) * pixelScale * (1 + this.boost * 0.65)
      spark.x = this.previousX + (this.x - this.previousX) * fraction - this.directionY * spread
      spark.y = this.previousY + (this.y - this.previousY) * fraction + this.directionX * spread
      spark.vx = -this.directionX * backward - this.directionY * side
      spark.vy = -this.directionY * backward + this.directionX * side
      spark.duration = (0.5 + this.random() * 0.42) * (1 + this.boost * 0.15)
      spark.life = spark.duration
      spark.width = (0.5 + this.random() * 0.75) * pixelScale * (1 + this.boost * 0.5)
    }
    this.previousX = this.x
    this.previousY = this.y
    this.attached = true
  }
}
