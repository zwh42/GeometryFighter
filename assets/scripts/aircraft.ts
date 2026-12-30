import { FLEET_RLE, FLEET_SIZE, MODEL, MODEL_COUNT, PALETTE, PAPER_MAP, PORT_MAP, RECTS } from './aircraft-data.ts'
import { COMBAT_ART_SCALE } from './design-tokens.ts'
import type { VectorRenderer } from './renderer.ts'
import type { FrameKind } from './airframe.ts'
import type { BossFight, BossKind, BossPart } from './boss-run.ts'
import type { Bullet, Enemy, Player } from './simulation.ts'
import { COAST, MONO, PAPER, PIXEL, type Era, type GuestAircraft } from './visual-era.ts'

export { FLEET_SIZE }
export const FLEET_STRIDE = 6
const SOUTH = -Math.PI / 2
const SPAN = { starter: 88, lance: 96, shear: 94, relay: 88 }
const INVERSE = 1 / FLEET_SIZE

// Decode straight into the upload buffer. No DOM, atob, network or retained
// pixel copy. Rebuild the atlas only when WebGL has lost its texture.
export function fleetPixels(): Uint8Array {
  const out = new Uint32Array(FLEET_SIZE * FLEET_SIZE)
  const palette = new Uint32Array(PALETTE.length)
  const colors = new DataView(palette.buffer)
  for (let i = 1; i < palette.length; i++) colors.setUint32(i * 4, (PALETTE[i] << 8) | 255)
  const codes = new Uint8Array(128)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (let i = 0; i < alphabet.length; i++) codes[alphabet.charCodeAt(i)] = i
  let bits = 0, carry = 0, run = 0, cursor = 0
  for (let i = 0; i < FLEET_RLE.length; i++) {
    const c = FLEET_RLE.charCodeAt(i)
    if (c === 61) break
    carry = (carry << 6) | codes[c]
    bits += 6
    if (bits < 8) continue
    bits -= 8
    const index = (carry >>> bits) & 255
    if (run < 0) run = index
    else if (run) {
      if (index) out.fill(palette[index], cursor, cursor + run)
      cursor += run
      run = 0
    } else if (index === 255) run = -1
    else out[cursor++] = palette[index]
  }
  if (cursor !== out.length || run !== 0) throw Error('Incomplete flight atlas')
  return new Uint8Array(out.buffer)
}

// Mechanical role is independent of the visual period. Turrets always use
// real part positions and vanish on the exact frame their HP runs out.
const HULL: Record<BossKind, number> = {
  scissors: MODEL.scythe, rail: MODEL.fortress, fan: MODEL.wing, avalanche: MODEL.fortress,
  clock: MODEL.orbital, web: MODEL.scythe, mirror: MODEL.scythe, tide: MODEL.orbital,
  scythe: MODEL.scythe, comet: MODEL.wing, siege: MODEL.fortress, gate: MODEL.fortress,
  trace: MODEL.wing, cage: MODEL.scythe, rift: MODEL.scythe, orbit: MODEL.orbital,
  mine: MODEL.fortress, lance: MODEL.scythe, prism: MODEL.wing, vortex: MODEL.orbital,
  twin: MODEL.scythe, spiral: MODEL.orbital, fission: MODEL.fortress, swarm: MODEL.fortress
}
const MOUNT: Record<BossPart['kind'], number> = {
  pylon: MODEL.battery, satellite: MODEL.spinner, forge: MODEL.mine, thruster: MODEL.interceptor,
  mirror: MODEL.weaver, anchor: MODEL.battery, twin: MODEL.shield, shell: MODEL.battery,
  daughter: MODEL.flanker, drone: MODEL.scout, petal: MODEL.wanderer
}
const ENEMY: Record<Enemy['kind'], number> = {
  grunt: MODEL.scout, flanker: MODEL.flanker, interceptor: MODEL.interceptor, pouncer: MODEL.dive,
  weaver: MODEL.weaver, wanderer: MODEL.wanderer, spinner: MODEL.spinner, snake: MODEL.interceptor,
  rocket: MODEL.rocket, mutator: MODEL.mine, repulsar: MODEL.shield, blackhole: -1, proton: -1
}

// xy, uv, shade, opacity. UV (0,0) is north-west on the source plate.
// One upload and draw for all seven fleets, including both scrolling charts.
export class AircraftLayer {
  // 115 enemies + 220 shots + shadows, parts, player and scrolling maps.
  data = new Float32Array(512 * 6 * FLEET_STRIDE)
  vertices = 0
  before = 0
  paper = false
  private home: Era = MONO
  private guest: GuestAircraft | null = null
  private shadows = false

  begin(before: number, home: Era, guest: GuestAircraft | null, compact: boolean): void {
    this.vertices = 0
    this.before = before
    this.home = home
    this.guest = guest
    this.paper = home === PAPER
    this.shadows = home === COAST && !compact
  }

  chart(width: number, height: number, elapsed: number, travel: number, ink = true): void {
    const id = this.paper ? PAPER_MAP : PORT_MAP
    const span = width + 48
    const length = span * RECTS[id * 4 + 3] / RECTS[id * 4 + 2]
    const offset = (elapsed * (this.paper ? 44 : 108)) % length
    const bottom = -height / 2 - 24
    // Cover the entire playfield through camera kick and on very tall screens.
    for (let y = bottom - offset; y < -bottom; y += length) {
      this.quad(id, 0, y + length / 2, span, length, 0, 1, 0.46 + 0.54 * travel, this.paper && !ink ? 0.73 : 0)
    }
  }

  player(p: Player, frame: FrameKind | null | undefined, bank: number): void {
    const id = this.home * MODEL_COUNT + MODEL[frame || 'starter']
    const size = SPAN[frame || 'starter']
    this.craft(id, p.x, p.y, size, size, p.angle, 1, 0, bank)
  }

  preview(x: number, y: number, angle: number, frame: FrameKind, scale: number): void {
    const size = SPAN[frame] * scale / COMBAT_ART_SCALE
    this.craft(this.home * MODEL_COUNT + MODEL[frame], x, y, size, size, angle, 1)
  }

  nozzle(frame: FrameKind | null | undefined): number {
    const unit = SPAN[frame || 'starter'] / 100
    return unit * (this.paper ? 39 : this.home === COAST && frame === 'relay' ? 38 : 33)
  }

  nacelle(frame: FrameKind | null | undefined): number {
    if (this.home !== COAST) return 0
    return SPAN[frame || 'starter'] * (frame === 'relay' ? 0.23 : frame === 'shear' ? 0.14 : 0.11)
  }

  // Propeller discs and nozzle flames remain attached to the fuselage even
  // while the pilot strafes across the firing direction. Time freezes on pause.
  engines(r: VectorRenderer, p: Player, frame: FrameKind | null | undefined, t: number): void {
    if (this.home !== PAPER && this.home !== COAST) return
    const twin = frame === 'relay', unit = SPAN[frame || 'starter'] / 100
    const fx = Math.cos(p.angle), fy = Math.sin(p.angle)
    const along = this.paper ? (twin ? 23 : frame === 'lance' ? 41 : 34) * unit : -this.nozzle(frame)
    const across = this.paper ? twin ? 19 * unit : 0 : this.nacelle(frame)
    const cx = p.x + along * fx, cy = p.y + along * fy
    for (let side = -1; side <= 1; side += 2) {
      const x = cx - fy * across * side, y = cy + fx * across * side
      if (this.paper) {
        const radius = (twin ? 14 : 23) * unit * Math.cos(t * 43 + side * 0.4)
        r.setColor('#ffffff', 154)
        r.setWidth(1.7)
        r.segment(x - fy * radius + 3 * fx, y + fx * radius + 3 * fy, x + fy * radius - 3 * fx, y - fx * radius - 3 * fy)
        if (!twin) return
      } else {
        const jet = 12 + 4 * Math.sin(t * 52 + side * 0.7)
        r.setColor('#49c7ff', 224)
        r.spark(x, y, x - fx * jet, y - fy * jet, 7, 0.82)
      }
    }
  }

  escort(x: number, y: number, angle: number, era: Era, opacity: number, size: number,
    hull: 'starter' | 'relay' = 'starter'): void {
    this.craft(era * MODEL_COUNT + MODEL[hull], x, y, size, size, angle, opacity)
  }

  enemy(e: Enemy, radius: number, alpha: number): void {
    const kind = ENEMY[e.kind]
    if (kind < 0 || alpha <= 0) return
    const id = (this.guest?.enemy === e ? this.guest.era : this.home) * MODEL_COUNT + kind
    const size = radius * (kind === MODEL.rocket ? 2.45 : kind === MODEL.scout ? 2.58 : 2.42)
    const hit = e.hitFlash > 0.035 ? Math.min(0.56, (e.hitFlash - 0.035) * 8) : 0
    this.craft(id, e.x, e.y, kind === MODEL.rocket ? size * 0.5 : size, size, e.angle, alpha, hit)
  }

  boss(b: BossFight, era: Era, elapsed: number): void {
    const base = era * MODEL_COUNT
    const charge = b.kind === 'lance', orbital = HULL[b.kind] === MODEL.orbital
    const target = charge ? b.hazards[0] : null
    const angle = target ? Math.atan2(target.by - target.ay, target.bx - target.ax)
      : charge ? b.heading : orbital ? SOUTH + b.age * (b.kind === 'vortex' ? -0.49 : b.kind === 'clock' ? 0.21 : 0.37)
      : SOUTH + Math.sin(elapsed * 1.25) * 0.055
    const span = b.radius * (charge ? 2.53 : orbital ? 2.84 : b.phase === 'open' ? 3.48 : 3.28)
    // Continuous fire can keep the old hit flag true for an entire attack.
    // Fade over the hit timer so the paint and panel lines remain readable.
    const hit = b.hitFlash > 0.02 ? (b.hitFlash - 0.02) * 3.4 : 0
    this.craft(base + HULL[b.kind], b.x, b.y, span, orbital ? span : span * 0.875, angle, 1, hit)
    for (const part of b.parts) {
      if (part.dead) continue
      const size = part.radius * 2.48
      const spark = part.hitFlash > 0.02 ? (part.hitFlash - 0.02) * 4.2 : 0
      this.craft(base + MOUNT[part.kind], part.x, part.y, size, size, part.angle, 1, spark)
    }
  }

  tracer(b: Bullet, dense: boolean, underFire: boolean): void {
    const speed2 = b.vx * b.vx + b.vy * b.vy
    const inv = speed2 > 1 ? 1 / Math.sqrt(speed2) : 0
    const fx = inv ? b.vx * inv : Math.cos(b.angle)
    const fy = inv ? b.vy * inv : Math.sin(b.angle)
    const length = dense ? 22 : this.home <= PIXEL || this.paper ? 24 : 34
    const tail = length * 0.32
    this.quad(this.home * MODEL_COUNT + MODEL.tracer, b.x - fx * tail, b.y - fy * tail,
      this.home <= PIXEL ? 13 : 12, length, fx, fy, dense ? 0.65 : underFire ? 0.83 : 1)
  }

  missile(b: Bullet): void {
    const id = this.home * MODEL_COUNT + (b.drone ? MODEL.battery : MODEL.missile)
    this.quad(id, b.x, b.y, b.drone ? 25 : 19, b.drone ? 25 : 38, Math.cos(b.angle), Math.sin(b.angle), 1)
  }

  private craft(id: number, x: number, y: number, w: number, h: number, angle: number,
    alpha: number, flash = 0, bank = 0): void {
    const fx = Math.cos(angle), fy = Math.sin(angle)
    if (this.shadows) this.quad(id, x + w * 0.15, y - h * 0.21, w, h, fx, fy, alpha * 0.4, 1, bank)
    this.quad(id, x, y, w, h, fx, fy, alpha, this.paper ? flash : -flash, bank)
  }

  private quad(id: number, x: number, y: number, w: number, h: number, fx: number, fy: number,
    alpha: number, shade = 0, bank = 0): void {
    const j = id * 4
    const u = RECTS[j] * INVERSE, v = RECTS[j+1] * INVERSE
    const right = u + RECTS[j+2] * INVERSE, bottom = v + RECTS[j+3] * INVERSE
    const length = h / 2
    const rx = fy * w * 0.5, ry = -fx * w * 0.5
    const dx = fx * length, dy = fy * length
    // Keep the cockpit on the simulation axis. Only the banking half-wing
    // folds in, using the same signed slip as the weapon hardpoints.
    if (bank) {
      const split = (u + right) * 0.5
      this.panel(x, y, rx, ry, dx, dy, bank > 0 ? -1 + bank * 0.29 : -1, 0, u, v, split, bottom, shade, alpha)
      this.panel(x, y, rx, ry, dx, dy, 0, bank < 0 ? 1 + bank * 0.29 : 1, split, v, right, bottom, shade, alpha)
    } else this.panel(x, y, rx, ry, dx, dy, -1, 1, u, v, right, bottom, shade, alpha)
  }

  private panel(x: number, y: number, rx: number, ry: number, dx: number, dy: number,
    l: number, r: number, u: number, v: number, right: number, bottom: number, shade: number, alpha: number): void {
    const ax = x + rx * l, ay = y + ry * l, bx = x + rx * r, by = y + ry * r
    this.vertex(ax + dx, ay + dy, u, v, shade, alpha)
    this.vertex(ax - dx, ay - dy, u, bottom, shade, alpha)
    this.vertex(bx - dx, by - dy, right, bottom, shade, alpha)
    this.vertex(bx - dx, by - dy, right, bottom, shade, alpha)
    this.vertex(bx + dx, by + dy, right, v, shade, alpha)
    this.vertex(ax + dx, ay + dy, u, v, shade, alpha)
  }

  private vertex(x: number, y: number, u: number, v: number, shade: number, opacity: number): void {
    const offset = this.vertices * FLEET_STRIDE
    if (offset + FLEET_STRIDE > this.data.length) {
      const next = new Float32Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.vertices += 1
    const buffer = this.data
    buffer[offset] = x
    buffer[offset+1] = y
    buffer[offset+2] = u
    buffer[offset+3] = v
    buffer[offset+4] = shade
    buffer[offset+5] = opacity
  }
}
