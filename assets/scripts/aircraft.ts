import {
  CODE_TREE, DISTANCE_HIGH, DISTANCE_LOW, FLEET_BITS, FLEET_WIDTH, FLEET_HEIGHT,
  MODEL, MODEL_COUNT, PALETTE, PAPER_MAP, PORT_MAP, RECTS, SPRITES, TILE_SCALE
} from './aircraft-data.ts'
import { COMBAT_ART_SCALE } from './design-tokens.ts'
import type { VectorRenderer } from './renderer.ts'
import type { FrameKind } from './airframe.ts'
import type { BossFight, BossKind, BossPart } from './boss-run.ts'
import type { Bullet, Enemy, Player } from './simulation.ts'
import { ACID, COAST, FACET, MONO, NEON, PAPER, PIXEL, STARDUST, type Era, type GuestAircraft } from './visual-era.ts'

import { FLEET_STRIDE, HullLights, ION, PLASMA } from './pixel-light.ts'

export { FLEET_WIDTH, FLEET_HEIGHT, FLEET_STRIDE }
const SOUTH = -Math.PI / 2
const SPAN = { starter: 88, lance: 96, shear: 94, relay: 88 }

// Decode straight into the upload buffer. No DOM, atob, network or retained
// pixel copy. Rebuild the atlas only when WebGL has lost its texture.
export function fleetPixels(): Uint8Array {
  const out = new Uint32Array(FLEET_WIDTH * FLEET_HEIGHT)
  const palette = new Uint32Array(PALETTE.length)
  const colors = new DataView(palette.buffer)
  for (let i = 1; i < palette.length; i++) colors.setUint32(i * 4, (PALETTE[i] << 8) | 255)
  const codes = new Uint8Array(128)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (let i = 0; i < alphabet.length; i++) codes[alphabet.charCodeAt(i)] = i
  let at = 0, bits = 0, carry = 0, cursor = 0
  function symbol(node: number): number {
    do {
      if (!bits) {
        if (at === FLEET_BITS.length) throw Error('Incomplete flight atlas')
        carry = codes[FLEET_BITS.charCodeAt(at++)]
        bits = 6
      }
      node = CODE_TREE[node + ((carry >>> --bits) & 1)]
    } while (node > 0)
    return -node
  }
  while (cursor < out.length) {
    const token = symbol(0)
    if (token < palette.length) out[cursor++] = palette[token]
    else {
      const distance = 1 + (symbol(DISTANCE_HIGH) << 8) + symbol(DISTANCE_LOW)
      const end = cursor + 3 + token - palette.length
      if (distance > cursor || end > out.length) throw Error('Invalid flight atlas span')
      // Spans can overlap. In particular a distance of one fills a solid row.
      while (cursor < end) {
        out[cursor] = out[cursor - distance]
        cursor++
      }
    }
  }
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
  weaver: MODEL.weaver, wanderer: MODEL.wanderer, spinner: MODEL.spinner, snake: MODEL.serpent,
  rocket: MODEL.rocket, mutator: MODEL.mine, repulsar: MODEL.shield, blackhole: -1, proton: -1
}
const SQUADRON = [0, MODEL.scoutB - MODEL.scout, MODEL.scoutC - MODEL.scout]

// The birth phase stays with an enemy through array compaction and hits.
// Five cycles give the alternating 0 / π formation two distinct profiles.
function enemyHull(kind: number, phase: number): number {
  if (kind < MODEL.scout || kind > MODEL.mine) return kind
  return kind + SQUADRON[((Math.abs(phase) * (15 / (2 * Math.PI))) | 0) % 3]
}

// UV (0,0) is north-west on the source plate.
// One upload and draw for all fleets, including both scrolling charts.
export class AircraftLayer {
  // Reserve room for a full salvo, incoming fire, light pools, burst cels,
  // shadows and the wing hinges. Exceptional scenes can still grow safely.
  data = new Float32Array(1024 * 6 * FLEET_STRIDE)
  private readonly lights = new HullLights()
  vertices = 0
  before = 0
  paper = false
  private home: Era = MONO
  private guest: GuestAircraft | null = null
  private shadows = false

  begin(before: number, home: Era, guest: GuestAircraft | null, compact: boolean): void {
    this.vertices = 0
    this.lights.reset()
    this.before = before
    this.home = home
    this.guest = guest
    this.paper = home === PAPER
    this.shadows = home === COAST && !compact
  }

  chart(width: number, height: number, elapsed: number, travel: number, ink = true): void {
    const id = this.paper ? PAPER_MAP : PORT_MAP
    const span = width + 48
    // Both ends of the loop meet on the same two-unit world pixel.
    const length = 2 * Math.round(span * RECTS[id * 4 + 3] / RECTS[id * 4 + 2] / 2)
    const offset = 2 * Math.round(elapsed * (this.paper ? 22 : 54)) % length
    const bottom = -height / 2 - 24
    // Cover the entire playfield through camera kick and on very tall screens.
    for (let y = bottom - offset; y < -bottom; y += length) {
      this.quad(id, 0, y + length / 2, span, length, 0, 1, 0.46 + 0.54 * travel, this.paper && !ink ? 0.73 : 0)
      if (!this.paper) {
        // Lantern room on the original 224 × 512 harbour strip.
        const lampY = y + length * (1 - 157.5 / 512)
        if (Math.abs(lampY) < height / 2 + 100) {
          const lampX = span * (182.5 / 224 - 0.5)
          const sweep = Math.max(0, Math.cos(elapsed * 1.65))
          const strength = (0.26 + sweep * sweep * 0.56) * travel
          this.lamp(lampX, lampY, 98, 0xffb030, strength, 0.6)
          this.lamp(lampX, lampY, 9, 0xffde86, strength, 0, 8, 0)
        }
      }
    }
  }

  player(p: Player, frame: FrameKind | null | undefined, bank: number, fold = 0): void {
    const id = this.home * MODEL_COUNT + MODEL[frame || 'starter']
    const size = SPAN[frame || 'starter']
    this.craft(id, p.x, p.y, size, size, p.angle, 1, 0.42 * Math.max(0, fold), bank, fold)
  }

  // Wet Pixels clips keep their authoring pivots. The engine faces +Y at
  // rest, while row zero is the leading edge on the north-facing atlas.
  sprite(name: keyof typeof SPRITES, x: number, y: number, pitch: number,
    elapsed = 0, opacity = 1, angle = Math.PI / 2, shade = 0): void {
    const clip = SPRITES[name]
    const frame = clip.count === 1 ? 0 : Math.floor(elapsed * 1000 / clip.ms) % clip.count
    const id = clip.id + frame
    const width = RECTS[id * 4 + 2], height = RECTS[id * 4 + 3]
    const side = ((width >> 1) - clip.pivot[0]) * pitch
    const aft = ((height >> 1) - clip.pivot[1]) * pitch
    const fx = Math.cos(angle), fy = Math.sin(angle)
    this.quad(id, x + fy * side - fx * aft, y - fx * side - fy * aft,
      width * pitch, height * pitch, fx, fy, opacity, shade)
  }

  // Premultiplied light cards use the ordinary sprite blend and texture.
  // Radius is the outer edge, not a hit radius. Elongated cards can follow
  // a tracer or form the thin reflection of a blast over the harbour.
  lamp(x: number, y: number, radius: number, color: number, power: number,
    reflection = 0, stretch = 1, angle = Math.PI / 2): void {
    if (power <= 0 || radius <= 0) return
    if (reflection > 0) this.lights.add(x, y, radius * 1.6, color, reflection * power)
    this.quad(SPRITES.lamp.id, x, y, radius * 2, radius * 2 * stretch,
      Math.cos(angle), Math.sin(angle), power, 2)
    const r = ((color >> 16) & 255) / 255, g = ((color >> 8) & 255) / 255, b = (color & 255) / 255
    for (let i = (this.vertices - 6) * FLEET_STRIDE; i < this.vertices * FLEET_STRIDE; i += FLEET_STRIDE) {
      this.data[i+6] = r
      this.data[i+7] = g
      this.data[i+8] = b
    }
  }

  missileShadow(b: Bullet, alpha: number): void {
    const offset = this.lights.project(b.x, b.y, 8, -12)
    this.quad(this.home * MODEL_COUNT + MODEL.missile, b.x + offset.x, b.y + offset.y, 22, 42,
      Math.cos(b.angle), Math.sin(b.angle), alpha, 1)
  }

  // The moving scenery and the fleet share one sorted alpha pass. A
  // separate flight clock keeps these accents frozen through pause/revive.
  horizon(width: number, height: number, elapsed: number, fade: number): void {
    const pitch = (width - 22) / 180
    const bottom = -height / 2 + 10
    if (this.home === MONO) {
      const drift = 2 * Math.round(Math.sin(elapsed * 0.092) * 11)
      this.lamp(-132 + drift, height * 0.214 + 30, 253, 0xb8d3ea, 0.13 * fade, 0.75)
      this.sprite('moon', -100 + drift, height * 0.214, 4, 0, 0.74 * fade)
      this.sprite('ridge', 0, bottom, pitch, 0, 0.76 * fade)
    } else if (this.home === PIXEL) {
      this.lamp(0, height * 0.238, 258, 0xff6236, 0.29 * fade, 0.68)
      this.sprite('sunset', 0, height * 0.238, 4, 0, 0.71 * fade)
      this.sprite('city', 0, bottom, pitch, 0, 0.86 * fade)
      this.lamp(0, bottom + 96, 50, 0xff5628, 0.21 * fade, 0, 3.4, 0)
    } else if (this.home === FACET) {
      const lock = Math.min(4, height / 290)
      for (let side = -1; side <= 1; side += 2) {
        const angle = side > 0 ? Math.PI / 2 : SOUTH
        this.sprite('lock', 0, side * (height * 0.36 - 32), lock, 0, 0.86 * fade, angle)
        this.sprite('stanchion', -side * (width / 2 - 64), 0, 4, 0, 0.87 * fade, angle)
        this.lamp(0, side * (height * 0.36 - 32), lock * 32, ION, 0.36 * fade, 0.36)
        this.lamp(-side * (width / 2 - 48), 0, 78, 0xff8938, 0.32 * fade, 0.35)
      }
    } else if (this.home === NEON) {
      for (let side = -1; side <= 1; side += 2) {
        const angle = side > 0 ? Math.PI / 2 : SOUTH
        this.sprite('circuit', -side * (width / 2 - 54), side * height * 0.17, 4, 0, 0.63 * fade, angle)
        this.lamp(-side * (width / 2 - 58), side * height * 0.17, 111, ION, 0.26 * fade, 0.54)
      }
    } else if (this.home === STARDUST) {
      const drift = 2 * Math.round(Math.sin(elapsed * 0.12) * 14)
      this.sprite('nebula', 0, bottom, pitch, 0, 0.72 * fade)
      const orbit = Math.min(4, height / 300)
      this.lamp(-48 + drift - 17 * orbit, height * 0.20 + 16 * orbit, 69 * orbit, 0xff775b, 0.22 * fade, 0.64)
      this.sprite('rings', -48 + drift, height * 0.20, orbit, 0, 0.78 * fade)
    } else if (this.home === ACID) {
      this.sprite('spire', -258, bottom, 4, 0, 0.81 * fade)
      this.sprite('spire', 280, bottom, 3, 0, 0.65 * fade)
      this.lamp(-258, bottom + 237, 133, PLASMA, 0.18 * fade, 0.41, 1.8)
      this.lamp(280, bottom + 180, 98, ION, 0.24 * fade, 0.35, 1.55)
    }
  }

  preview(x: number, y: number, angle: number, frame: FrameKind | 'starter', scale: number): void {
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
    const id = (this.guest?.enemy === e ? this.guest.era : this.home) * MODEL_COUNT + enemyHull(kind, e.phase)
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
    const tail = length * (0.5 - 3 / 15)
    this.quad(this.home * MODEL_COUNT + MODEL.tracer, b.x - fx * tail, b.y - fy * tail,
      this.home <= PIXEL ? 13 : 12, length, fx, fy, underFire ? 0.45 : dense ? 0.65 : 1, this.paper ? 0.32 : 0)
  }

  missile(b: Bullet, opacity = 1): void {
    const id = this.home * MODEL_COUNT + (b.drone ? MODEL.battery : MODEL.missile)
    this.quad(id, b.x, b.y, b.drone ? 25 : 22, b.drone ? 25 : 42, Math.cos(b.angle), Math.sin(b.angle), opacity)
    this.lights.illuminate(this.data, this.vertices - 6, this.vertices, b.x, b.y, b.drone ? 25 : 42)
  }

  private craft(id: number, x: number, y: number, w: number, h: number, angle: number,
    alpha: number, flash = 0, bank = 0, fold = 0): void {
    const fx = Math.cos(angle), fy = Math.sin(angle)
    if (this.shadows) {
      const offset = this.lights.project(x, y, w * 0.15, -h * 0.21)
      this.quad(id, x + offset.x, y + offset.y, w, h, fx, fy, alpha * 0.4, 1, bank, fold)
    }
    const start = this.vertices
    this.quad(id, x, y, w, h, fx, fy, alpha, this.paper ? flash : -flash, bank, fold)
    this.lights.illuminate(this.data, start, this.vertices, x, y, Math.max(w, h))
  }

  private quad(id: number, x: number, y: number, w: number, h: number, fx: number, fy: number,
    alpha: number, shade = 0, bank = 0, fold = 0): void {
    const j = id * 4
    const u = RECTS[j] / FLEET_WIDTH, v = RECTS[j+1] / FLEET_HEIGHT
    const right = u + RECTS[j+2] / FLEET_WIDTH, bottom = v + RECTS[j+3] / FLEET_HEIGHT
    w *= TILE_SCALE[id * 2]
    h *= TILE_SCALE[id * 2 + 1]
    const length = h / 2
    const rx = fy * w * 0.5, ry = -fx * w * 0.5
    const dx = fx * length, dy = fy * length
    // Keep the cockpit on the simulation axis. Only the banking half-wing
    // folds in, using the same signed slip as the weapon hardpoints.
    if (bank || fold) {
      const split = (u + right) * 0.5
      const l = bank > 0 ? -1 + bank * 0.29 : -1, r = bank < 0 ? 1 + bank * 0.29 : 1
      if (fold) {
        // The two outer strips pivot back at the cockpit seams. Using the
        // same UV cuts for the shadow prevents detached wings over the sea.
        const hinge = 0.28, du = (split - u) * hinge
        const leftRoot = l * hinge, rightRoot = r * hinge
        const span = (1 - hinge) * (1 - fold * 0.86), sweep = fold * 0.64
        this.panel(x + rx * leftRoot, y + ry * leftRoot, dx * sweep - rx * l * span, dy * sweep - ry * l * span,
          dx, dy, -1, 0, u, v, split - du, bottom, shade, alpha)
        this.panel(x, y, rx, ry, dx, dy, leftRoot, 0, split - du, v, split, bottom, shade, alpha)
        this.panel(x, y, rx, ry, dx, dy, 0, rightRoot, split, v, split + du, bottom, shade, alpha)
        this.panel(x + rx * rightRoot, y + ry * rightRoot, rx * r * span - dx * sweep, ry * r * span - dy * sweep,
          dx, dy, 0, 1, split + du, v, right, bottom, shade, alpha)
        return
      }
      this.panel(x, y, rx, ry, dx, dy, l, 0, u, v, split, bottom, shade, alpha)
      this.panel(x, y, rx, ry, dx, dy, 0, r, split, v, right, bottom, shade, alpha)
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
    buffer[offset+6] = buffer[offset+7] = buffer[offset+8] = 0
  }
}
