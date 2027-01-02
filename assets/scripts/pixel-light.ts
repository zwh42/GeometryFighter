// Lights are registered in world space each frame. The brightest transient
// sources are submitted before steady engines and rounds. Crowded volleys
// still get a ground pool even when the reflected-light budget is full.
export const FLEET_STRIDE = 9 // x y, u v, material, opacity, linear light RGB
export const AMBER = 0xff8126
export const ION = 0x38d9ff
export const PLASMA = 0xf44edb
export const THREAT = 0xff3218

const LIGHT_WORDS = 6
const MAX_LIGHTS = 32
// A broad flash can move an existing shadow. Tiny tracer glints and the
// missile's own motor must never steer it as the missile rotates.
const CAST_RADIUS = 140
const CAST_FALLOFF = Math.fround(1 / (CAST_RADIUS * CAST_RADIUS))

export class HullLights {
  private readonly points = new Float32Array(MAX_LIGHTS * LIGHT_WORDS)
  private readonly shadow = { x: 0, y: 0 }
  private used = 0
  private castEnd = 0

  reset(): void { this.used = this.castEnd = 0 }

  add(x: number, y: number, radius: number, rgb: number, power: number): void {
    if (this.used >= this.points.length || radius <= 0 || power <= 0) return
    const p = this.points
    const i = this.used
    this.used += LIGHT_WORDS
    if (radius >= CAST_RADIUS) this.castEnd = this.used
    p[i] = x
    p[i + 1] = y
    p[i + 2] = 1 / (radius * radius)
    p[i + 3] = (rgb >> 16 & 255) * (power / 255)
    p[i + 4] = (rgb >> 8 & 255) * (power / 255)
    p[i + 5] = (rgb & 255) * (power / 255)
  }

  // Blend directions, not the identity of the brightest lamp. Two flashes
  // crossing the hull then shorten the shadow without flipping it abruptly.
  project(x: number, y: number, sx: number, sy: number): { x: number; y: number } {
    const p = this.points, shadow = this.shadow
    let weight = 0, ax = 0, ay = 0
    for (let i = 0; i < this.castEnd; i += LIGHT_WORDS) {
      if (p[i+2] > CAST_FALLOFF) continue
      const dx = x - p[i], dy = y - p[i+1]
      const d2 = dx * dx + dy * dy
      const falloff = 1 - d2 * p[i+2]
      if (falloff <= 0) continue
      const energy = falloff * falloff * Math.max(p[i+3], p[i+4], p[i+5])
      const gain = energy / Math.sqrt(d2 + 256)
      ax += dx * gain
      ay += dy * gain
      weight += energy
    }
    if (weight > 0) {
      const reach = 1.2 * Math.sqrt(sx * sx + sy * sy)
      sx = (0.55 * sx + reach * ax) / (0.55 + weight)
      sy = (0.55 * sy + reach * ay) / (0.55 + weight)
    }
    shadow.x = sx
    shadow.y = sy
    return shadow
  }

  // A local gradient across each hull catches the near wing, leaving the far
  // wing in shadow. Banking and folding use the deformed vertex positions, so
  // both sides of every hinge get exactly the same incident colour.
  illuminate(data: Float32Array, from: number, to: number, x: number, y: number, span: number): void {
    if (!this.used) return
    const p = this.points
    let red = 0, green = 0, blue = 0
    let rx = 0, gx = 0, bx = 0, ry = 0, gy = 0, by = 0
    for (let i = 0; i < this.used; i += LIGHT_WORDS) {
      const dx = p[i] - x, dy = p[i + 1] - y
      const d2 = dx * dx + dy * dy
      const falloff = 1 - d2 * p[i + 2]
      if (falloff <= 0) continue
      const k = falloff * falloff
      const r = p[i + 3] * k, g = p[i + 4] * k, b = p[i + 5] * k
      const inv = 1.65 / (Math.sqrt(d2 + 64) * span)
      const nx = dx * inv, ny = dy * inv
      red += r * 0.44
      green += g * 0.44
      blue += b * 0.44
      rx += r * nx
      gx += g * nx
      bx += b * nx
      ry += r * ny
      gy += g * ny
      by += b * ny
    }
    if (red + green + blue <= 0) return
    for (let i = from * FLEET_STRIDE; i < to * FLEET_STRIDE; i += FLEET_STRIDE) {
      const dx = data[i] - x, dy = data[i+1] - y
      data[i+6] = Math.min(0.85, Math.max(0, red + rx * dx + ry * dy))
      data[i+7] = Math.min(0.85, Math.max(0, green + gx * dx + gy * dy))
      data[i+8] = Math.min(0.85, Math.max(0, blue + bx * dx + by * dy))
    }
  }
}
