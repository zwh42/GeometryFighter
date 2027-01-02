import { SPRITES } from './aircraft-data.ts'
import type { AircraftLayer } from './aircraft.ts'
import { AMBER, ION } from './pixel-light.ts'

type Clip = 'blast' | 'muzzle' | 'contact'
const CAPACITY = 36
const NORTH = Math.PI / 2

// Short, non-looping effects. An impact stays at the point of contact even
// if a ship turns away. The pool ages only in the normal effects update.
export class Pyrotechnics {
  private readonly cells = Array.from({ length: CAPACITY }, () => ({
    clip: 'blast' as Clip, x: 0, y: 0, pitch: 0, angle: NORTH, age: 0, life: 0
  }))
  private cursor = 0

  clear(): void {
    for (const cell of this.cells) cell.life = 0
    this.cursor = 0
  }

  update(dt: number): void {
    for (const cell of this.cells) {
      if (cell.life <= 0) continue
      cell.age += dt
      if (cell.age >= cell.life) cell.life = 0
    }
  }

  private emit(clip: Clip, x: number, y: number, pitch: number, angle: number, delay = 0): void {
    // Reuse expired hits before interrupting a longer explosion.
    let index = this.cursor
    for (let i = 0; i < CAPACITY; i++) {
      if (this.cells[index].life <= 0) break
      index = (index + 1) % CAPACITY
    }
    const cell = this.cells[index], strip = SPRITES[clip]
    this.cursor = (index + 1) % CAPACITY
    cell.clip = clip
    cell.x = x
    cell.y = y
    cell.pitch = pitch
    cell.angle = angle
    cell.age = -delay
    cell.life = strip.count * strip.ms * 0.001
  }

  muzzle(x: number, y: number, angle: number): void { this.emit('muzzle', x, y, 2, angle) }
  contact(x: number, y: number, angle = NORTH): void { this.emit('contact', x, y, 1.8, angle) }

  explode(x: number, y: number, diameter: number, chain = false): void {
    const scale = diameter / 41
    const turn = (Math.round(x + y) & 3) * NORTH
    this.emit('blast', x, y, scale, turn)
    if (!chain) return
    // The hull ruptures outwards. All four afterbursts finish before the
    // next sector appears, with no changes to the simulation's random stream.
    this.emit('blast', x - diameter * 0.28, y + diameter * 0.11, scale * 0.57, NORTH, 0.058)
    this.emit('blast', x + diameter * 0.23, y - diameter * 0.18, scale * 0.62, -NORTH, 0.092)
    this.emit('blast', x + diameter * 0.18, y + diameter * 0.21, scale * 0.54, Math.PI, 0.128)
    this.emit('blast', x - diameter * 0.16, y - diameter * 0.23, scale * 0.46, 0, 0.164)
  }

  // Ground illumination precedes opaque hulls. The same sources also feed
  // the wing lighting. No simulation state changes during repeated draws.
  illuminate(layer: AircraftLayer, compact: boolean, water: boolean): void {
    for (const cell of this.cells) {
      if (cell.life <= 0 || cell.age < 0) continue
      const { x, y, age, pitch, clip } = cell
      const remaining = 1 - age / cell.life
      if (clip === 'blast') {
        const power = (pitch > 4 ? 0.61 : 0.77) * remaining * remaining
        const radius = pitch * (56 + 22 * (1 - remaining))
        layer.lamp(x, y, radius, age < 0.08 ? 0xffbe54 : AMBER, power, 1.45)
        if (compact) continue
        if (age < 0.16) layer.lamp(x, y, 7 * pitch, 0xffe793, 0.78 * (1 - age / 0.16), 0, 9, 0)
        if (water) {
          // Thin, broken highlights on successive wave crests.
          for (let i = 0; i < 3; i++) {
            const ripple = Math.sin(24 * age + i * 2) * pitch * 4
            layer.lamp(x + ripple, y - pitch * (17 + i * 4), pitch * 2.7,
              0xffb64f, power * (0.72 - i * 0.12), 0, 10 - i * 2, 0)
          }
        }
      } else if (clip === 'muzzle') {
        layer.lamp(x, y, 91, 0xffb13d, 0.5 * remaining, 1.5)
      } else if (!compact) layer.lamp(x, y, 72, ION, 0.45 * remaining, 1.4)
    }
  }

  render(layer: AircraftLayer, compact: boolean, explosions: boolean): void {
    for (const cell of this.cells) {
      if (cell.life <= 0 || cell.age < 0 || (cell.clip === 'blast') !== explosions) continue
      const { clip, x, y, pitch, age, life, angle } = cell
      if (compact && clip === 'contact' && age > 0.06) continue
      const opacity = clip === 'blast' ? Math.min(1, (1 - age / life) * 2.25) : 0.94
      layer.sprite(clip, x, y, pitch, age, opacity, angle)
    }
  }
}
