import { CORES } from './flight-core.ts'
import type { CoreKind } from './flight-core.ts'
import type { Vector } from './simulation.ts'

export const SORTIES = {
  gates: { goal: '穿过两道星门', reward: '主炮速射', color: '#57ffdf' },
  comet: { goal: '追上流星', reward: '全弹贯穿', color: '#ffda75' },
  charge: { goal: '留在星环内充能', reward: '弹墙折射', color: '#b7a5ff' }
} as const
export type Sortie = keyof typeof SORTIES
const TYPES: Sortie[] = ['gates', 'comet', 'charge']
export const REWARD_SECONDS = 5

// Rotate all three objectives before repeating. Independent of combat RNG.
export function sortieFor(seed: number, cycle: number): Sortie {
  const hash = Math.imul(seed ^ (seed >>> 16), 0x27d4eb2d) >>> 0
  return TYPES[(hash % 3 + cycle * (1 + ((hash >>> 15) & 1))) % 3]
}

export class FlightTarget {
  readonly kind: Sortie | 'swap'
  readonly core: CoreKind | null
  readonly color: string
  readonly radius: number
  readonly duration: number
  readonly side: number
  private readonly vertical: number
  age = 0
  progress = 0
  heading = 0
  x = 0
  y = 0

  constructor(player: Vector, type: Sortie | CoreKind) {
    if (type === 'gates' || type === 'charge' || type === 'comet') {
      this.kind = type
      this.core = null
      this.color = SORTIES[type].color
    } else {
      this.kind = 'swap'
      this.core = type
      this.color = CORES[type].color
    }
    this.duration = this.core ? 6 : 8
    this.radius = this.core ? 86 : type === 'charge' ? 104 : 62
    this.side = player.x > 0 ? -1 : 1
    this.vertical = player.y > 0 ? -1 : 1
  }

  get remaining(): number { return Math.max(0, this.duration - this.age) }

  place(width: number, height: number): void {
    const halfX = Math.min(width * 0.31, 265)
    const halfY = Math.min(height * 0.2, 295)
    if (this.kind === 'comet') {
      this.x = this.side * halfX * Math.cos(this.age * 1.25)
      this.y = this.vertical * halfY * Math.cos(this.age * 0.79)
      this.heading = Math.atan2(-this.vertical * halfY * Math.sin(this.age * 0.79) * 0.79,
        -this.side * halfX * Math.sin(this.age * 1.25) * 1.25)
    } else {
      const direction = this.progress && this.kind === 'gates' ? -1 : 1
      this.x = this.side * direction * halfX * (this.core ? 0.62 : 0.82)
      this.y = this.vertical * direction * halfY * (this.core ? 0.46 : 0.76)
    }
  }

  update(dt: number, player: Vector, width: number, height: number): 'step' | 'success' | 'expired' | null {
    this.age += dt
    if (this.remaining <= 1e-9) return 'expired'
    this.place(width, height)
    const inside = (player.x - this.x) ** 2 + (player.y - this.y) ** 2 <= this.radius ** 2
    if (!inside) {
      // A fly-through must not replace a core. Charging, however, can be
      // completed in more than one pass if the pilot has to dodge.
      if (this.core) this.progress = 0
      return null
    }
    if (this.kind === 'gates' && !this.progress) {
      this.progress = 0.5
      return 'step'
    }
    this.progress += this.core ? dt / 0.8 : this.kind === 'charge' ? dt / 1.35 : 1
    return this.progress >= 1 - 1e-9 ? 'success' : null
  }
}
