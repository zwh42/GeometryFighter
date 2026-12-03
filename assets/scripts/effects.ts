// High-density Geometry Wars firework, shatter-shard, flare, shockwave, and
// vector floating-score system. Zero per-particle heap allocation: particles
// live in flat Structure-of-Arrays Float32Arrays and render as single-record
// GPU tapered sparks, starburst flares, and analytic shockwave rings.

import type { VectorRenderer } from './renderer.ts'

export const FIREWORK_CAPACITY = 2048
const SHARD_CAPACITY = 192
const FLARE_CAPACITY = 64
const SHOCKWAVE_CAPACITY = 36
const POPUP_CAPACITY = 44

export interface RgbTuple {
  readonly r: number
  readonly g: number
  readonly b: number
}

const HEX_RGB_CACHE = new Map<string, RgbTuple>()

export function hexToRgb(hex: string): RgbTuple {
  let cached = HEX_RGB_CACHE.get(hex)
  if (cached) return cached
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  const value = Number.parseInt(clean, 16)
  cached = { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
  HEX_RGB_CACHE.set(hex, cached)
  return cached
}

// Geometry Wars dual-hue firework companion palette: pairs each primary neon
// color with a hot secondary hue so explosions bloom as multi-tone pyrotechnics.
export function companionFireworkRgb(hex: string): RgbTuple {
  const key = hex.toLowerCase()
  if (key === '#43f6ff' || key === '#42efff') return { r: 74, g: 130, b: 255 } // cyan -> electric cobalt
  if (key === '#ff48ed') return { r: 255, g: 205, b: 85 } // magenta -> hot gold
  if (key === '#73ff80' || key === '#4dff67') return { r: 215, g: 255, b: 78 } // green -> neon lime
  if (key === '#9d61ff' || key === '#aa9aff') return { r: 255, g: 82, b: 224 } // violet -> electric pink
  if (key === '#ffe45c' || key === '#ffb45c' || key === '#ff9f2f') return { r: 255, g: 76, b: 54 } // gold/orange -> molten crimson
  if (key === '#ff506d' || key === '#ff554d' || key === '#ff6658') return { r: 255, g: 196, b: 64 } // crimson -> solar amber
  if (key === '#d8ff7a' || key === '#b9ff36') return { r: 66, g: 239, b: 255 } // lime -> cyan
  return { r: 255, g: 228, b: 120 }
}

export interface GravitySource {
  readonly x: number
  readonly y: number
  readonly mass: number
}

export interface FireworkBurstOptions {
  readonly x: number
  readonly y: number
  readonly color: string
  readonly secondaryColor?: string
  readonly count: number
  readonly minSpeed: number
  readonly maxSpeed: number
  readonly duration: number
  readonly width?: number
  readonly angle?: number
  readonly spread?: number
  readonly bounce?: boolean
}

export interface ShockwaveOptions {
  readonly x: number
  readonly y: number
  readonly radius: number
  readonly speed: number
  readonly life: number
  readonly strength: number
  readonly color: string
  readonly bandWidth?: number
}

// Compact arcade vector glyphs on a [0,1] x [0,1] cell (pairs of x1,y1,x2,y2).
const VECTOR_GLYPHS: Readonly<Record<string, readonly number[]>> = {
  '0': [0, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 1],
  '1': [0.55, 0, 0.55, 1, 0.25, 0.8, 0.55, 1],
  '2': [0, 1, 1, 1, 1, 1, 1, 0.5, 1, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0, 0, 1, 0],
  '3': [0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0.2, 0.5, 1, 0.5],
  '4': [0, 1, 0, 0.45, 0, 0.45, 1, 0.45, 0.85, 1, 0.85, 0],
  '5': [1, 1, 0, 1, 0, 1, 0, 0.55, 0, 0.55, 1, 0.55, 1, 0.55, 1, 0, 1, 0, 0, 0],
  '6': [1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0.5, 1, 0.5, 0, 0.5],
  '7': [0, 1, 1, 1, 1, 1, 0.35, 0],
  '8': [0, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0.5, 1, 0.5],
  '9': [1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0.5, 0, 0.5, 1, 0.5, 0, 0, 1, 0],
  '+': [0.5, 0.15, 0.5, 0.85, 0.12, 0.5, 0.88, 0.5],
  'X': [0.1, 0.1, 0.9, 0.9, 0.1, 0.9, 0.9, 0.1],
  '×': [0.15, 0.18, 0.85, 0.82, 0.15, 0.82, 0.85, 0.18],
  '!': [0.5, 0.3, 0.5, 1, 0.5, 0, 0.5, 0.14],
  'A': [0, 0, 0.5, 1, 0.5, 1, 1, 0, 0.2, 0.4, 0.8, 0.4],
  'B': [0, 0, 0, 1, 0, 1, 0.85, 1, 0.85, 1, 1, 0.75, 1, 0.75, 0.8, 0.5, 0.8, 0.5, 0, 0.5, 0.8, 0.5, 1, 0.25, 1, 0.25, 0.85, 0, 0.85, 0, 0, 0],
  'C': [1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0],
  'D': [0, 0, 0, 1, 0, 1, 0.75, 1, 0.75, 1, 1, 0.7, 1, 0.7, 1, 0.3, 1, 0.3, 0.75, 0, 0.75, 0, 0, 0],
  'E': [1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.5, 0.8, 0.5],
  'F': [1, 1, 0, 1, 0, 1, 0, 0, 0, 0.5, 0.8, 0.5],
  'G': [1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0.45, 1, 0.45, 0.5, 0.45],
  'H': [0, 0, 0, 1, 1, 0, 1, 1, 0, 0.5, 1, 0.5],
  'I': [0.5, 0, 0.5, 1, 0.2, 1, 0.8, 1, 0.2, 0, 0.8, 0],
  'K': [0, 0, 0, 1, 1, 1, 0, 0.45, 0.2, 0.55, 1, 0],
  'L': [0, 1, 0, 0, 0, 0, 1, 0],
  'M': [0, 0, 0, 1, 0, 1, 0.5, 0.45, 0.5, 0.45, 1, 1, 1, 1, 1, 0],
  'N': [0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1],
  'O': [0, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0],
  'P': [0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 0.55, 1, 0.55, 0, 0.55],
  'R': [0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 0.55, 1, 0.55, 0, 0.55, 0.45, 0.55, 1, 0],
  'S': [1, 1, 0, 1, 0, 1, 0, 0.52, 0, 0.52, 1, 0.52, 1, 0.52, 1, 0, 1, 0, 0, 0],
  'T': [0, 1, 1, 1, 0.5, 1, 0.5, 0],
  'U': [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1],
  'V': [0, 1, 0.5, 0, 0.5, 0, 1, 1],
  'W': [0, 1, 0.25, 0, 0.25, 0, 0.5, 0.55, 0.5, 0.55, 0.75, 0, 0.75, 0, 1, 1]
}

interface ShatterShard {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  halfLength: number
  life: number
  maxLife: number
  r: number
  g: number
  b: number
}

interface CoreFlare {
  x: number
  y: number
  radius: number
  maxRadius: number
  flare: number
  life: number
  maxLife: number
  r: number
  g: number
  b: number
}

export interface Shockwave {
  x: number
  y: number
  radius: number
  speed: number
  life: number
  maxLife: number
  strength: number
  bandWidth: number
  r: number
  g: number
  b: number
  color: string
}

interface ScorePopup {
  x: number
  y: number
  vy: number
  text: string
  scale: number
  life: number
  maxLife: number
  r: number
  g: number
  b: number
}

export class FireworkEffects {
  // Structure-of-Arrays particle buffers (zero heap churn).
  private readonly px = new Float32Array(FIREWORK_CAPACITY)
  private readonly py = new Float32Array(FIREWORK_CAPACITY)
  private readonly pvx = new Float32Array(FIREWORK_CAPACITY)
  private readonly pvy = new Float32Array(FIREWORK_CAPACITY)
  private readonly plife = new Float32Array(FIREWORK_CAPACITY)
  private readonly pmaxLife = new Float32Array(FIREWORK_CAPACITY)
  private readonly pwidth = new Float32Array(FIREWORK_CAPACITY)
  private readonly pdrag = new Float32Array(FIREWORK_CAPACITY)
  private readonly pr1 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pg1 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pb1 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pr2 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pg2 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pb2 = new Uint8Array(FIREWORK_CAPACITY)
  private readonly pbounce = new Uint8Array(FIREWORK_CAPACITY)
  particleCount = 0
  particleBudget = FIREWORK_CAPACITY
  private replaceCursor = 0

  private readonly shards: ShatterShard[] = []
  private readonly flares: CoreFlare[] = []
  readonly shockwaves: Shockwave[] = []
  private readonly popups: ScorePopup[] = []

  clear(): void {
    this.particleCount = 0
    this.replaceCursor = 0
    this.shards.length = 0
    this.flares.length = 0
    this.shockwaves.length = 0
    this.popups.length = 0
  }

  setBudget(budget: number): void {
    this.particleBudget = Math.max(256, Math.min(FIREWORK_CAPACITY, Math.floor(budget)))
    if (this.particleCount > this.particleBudget) this.particleCount = this.particleBudget
  }

  spawnFirework(options: FireworkBurstOptions): void {
    const primary = hexToRgb(options.color)
    const secondary = options.secondaryColor ? hexToRgb(options.secondaryColor) : companionFireworkRgb(options.color)
    const baseWidth = options.width ?? 4.2
    const spread = options.spread ?? 2.1
    const bounce = options.bounce === false ? 0 : 1
    const count = options.count
    for (let index = 0; index < count; index += 1) {
      let slot: number
      if (this.particleCount < this.particleBudget) {
        slot = this.particleCount++
      } else {
        if (this.particleCount === 0) return
        slot = this.replaceCursor % this.particleCount
        this.replaceCursor = (this.replaceCursor + 1) % this.particleCount
      }
      const directional = options.angle !== undefined && (index & 3) !== 0
      const theta = directional ? options.angle! + (Math.random() - 0.5) * spread : Math.random() * Math.PI * 2
      // Bias velocity distribution so some sparks scream fast and others linger as rich core embers.
      const speedMix = Math.pow(Math.random(), 0.72)
      const speed = options.minSpeed + (options.maxSpeed - options.minSpeed) * speedMix
      const life = options.duration * (0.45 + Math.random() * 0.75)
      const useHotWhite = (index % 7) === 0
      this.px[slot] = options.x + (Math.random() - 0.5) * 4
      this.py[slot] = options.y + (Math.random() - 0.5) * 4
      this.pvx[slot] = Math.cos(theta) * speed
      this.pvy[slot] = Math.sin(theta) * speed
      this.plife[slot] = life
      this.pmaxLife[slot] = life
      this.pwidth[slot] = baseWidth * (0.65 + Math.random() * 0.75)
      this.pdrag[slot] = 1.65 + Math.random() * 2.4
      this.pr1[slot] = useHotWhite ? 255 : primary.r
      this.pg1[slot] = useHotWhite ? 255 : primary.g
      this.pb1[slot] = useHotWhite ? 255 : primary.b
      this.pr2[slot] = secondary.r
      this.pg2[slot] = secondary.g
      this.pb2[slot] = secondary.b
      this.pbounce[slot] = bounce
    }
  }

  // Geometric vector fragments of a destroyed enemy flying outward & spinning.
  spawnShatter(x: number, y: number, radius: number, color: string, pieces = 6, baseSpeed = 240): void {
    const rgb = hexToRgb(color)
    for (let index = 0; index < pieces; index += 1) {
      if (this.shards.length >= SHARD_CAPACITY) this.shards.shift()
      const theta = (index / pieces) * Math.PI * 2 + (Math.random() - 0.5) * 0.45
      const speed = baseSpeed * (0.55 + Math.random() * 0.95)
      const life = 0.28 + Math.random() * 0.26
      this.shards.push({
        x: x + Math.cos(theta) * radius * 0.45,
        y: y + Math.sin(theta) * radius * 0.45,
        vx: Math.cos(theta) * speed,
        vy: Math.sin(theta) * speed,
        angle: theta + Math.PI * 0.5,
        spin: (Math.random() - 0.5) * 16,
        halfLength: Math.max(4, radius * (0.45 + Math.random() * 0.4)),
        life,
        maxLife: life,
        r: rgb.r,
        g: rgb.g,
        b: rgb.b
      })
    }
  }

  spawnFlare(x: number, y: number, maxRadius: number, color: string, life = 0.18, flare = 1.1): void {
    if (this.flares.length >= FLARE_CAPACITY) this.flares.shift()
    const rgb = hexToRgb(color)
    this.flares.push({
      x, y, radius: maxRadius * 0.35, maxRadius, flare, life, maxLife: life,
      r: rgb.r, g: rgb.g, b: rgb.b
    })
  }

  spawnShockwave(options: ShockwaveOptions): void {
    if (this.shockwaves.length >= SHOCKWAVE_CAPACITY) this.shockwaves.shift()
    const rgb = hexToRgb(options.color)
    this.shockwaves.push({
      x: options.x,
      y: options.y,
      radius: options.radius,
      speed: options.speed,
      life: options.life,
      maxLife: options.life,
      strength: options.strength,
      bandWidth: options.bandWidth ?? 22,
      r: rgb.r,
      g: rgb.g,
      b: rgb.b,
      color: options.color
    })
  }

  spawnPopup(x: number, y: number, text: string, color: string, scale = 1, life = 0.85): void {
    if (this.popups.length >= POPUP_CAPACITY) this.popups.shift()
    const rgb = hexToRgb(color)
    this.popups.push({
      x,
      y,
      vy: 42 + scale * 16,
      text: text.toUpperCase(),
      scale,
      life,
      maxLife: life,
      r: rgb.r,
      g: rgb.g,
      b: rgb.b
    })
  }

  update(dt: number, halfWidth: number, halfHeight: number, gravitySources: readonly GravitySource[]): void {
    if (dt <= 0) return
    const boundX = Math.max(40, halfWidth - 10)
    const boundY = Math.max(40, halfHeight - 10)
    const hasGravity = gravitySources.length > 0

    // Update firework particles in compact swap-remove loop.
    let index = 0
    while (index < this.particleCount) {
      const life = this.plife[index] - dt
      if (life <= 0) {
        this.particleCount -= 1
        const last = this.particleCount
        if (index < last) {
          this.px[index] = this.px[last]
          this.py[index] = this.py[last]
          this.pvx[index] = this.pvx[last]
          this.pvy[index] = this.pvy[last]
          this.plife[index] = this.plife[last]
          this.pmaxLife[index] = this.pmaxLife[last]
          this.pwidth[index] = this.pwidth[last]
          this.pdrag[index] = this.pdrag[last]
          this.pr1[index] = this.pr1[last]
          this.pg1[index] = this.pg1[last]
          this.pb1[index] = this.pb1[last]
          this.pr2[index] = this.pr2[last]
          this.pg2[index] = this.pg2[last]
          this.pb2[index] = this.pb2[last]
          this.pbounce[index] = this.pbounce[last]
        }
        continue
      }
      this.plife[index] = life
      let vx = this.pvx[index]
      let vy = this.pvy[index]
      let x = this.px[index]
      let y = this.py[index]

      if (hasGravity) {
        for (let g = 0; g < gravitySources.length; g += 1) {
          const well = gravitySources[g]
          const dx = well.x - x
          const dy = well.y - y
          const distSq = dx * dx + dy * dy
          if (distSq < 260 * 260 && distSq > 64) {
            const invDist = 1 / Math.sqrt(distSq)
            const pull = well.mass * 22000 * invDist * dt
            // Inward suction + subtle orbital swirl.
            vx += (dx * invDist * 0.85 - dy * invDist * 0.55) * pull
            vy += (dy * invDist * 0.85 + dx * invDist * 0.55) * pull
          }
        }
      }

      const drag = Math.exp(-this.pdrag[index] * dt)
      vx *= drag
      vy *= drag
      x += vx * dt
      y += vy * dt

      if (this.pbounce[index] !== 0) {
        if (x < -boundX) { x = -boundX; vx = Math.abs(vx) * 0.72 }
        else if (x > boundX) { x = boundX; vx = -Math.abs(vx) * 0.72 }
        if (y < -boundY) { y = -boundY; vy = Math.abs(vy) * 0.72 }
        else if (y > boundY) { y = boundY; vy = -Math.abs(vy) * 0.72 }
      }

      this.px[index] = x
      this.py[index] = y
      this.pvx[index] = vx
      this.pvy[index] = vy
      index += 1
    }

    // Update geometric shatter shards.
    let shardWrite = 0
    for (let i = 0; i < this.shards.length; i += 1) {
      const shard = this.shards[i]
      shard.life -= dt
      if (shard.life <= 0) continue
      const drag = Math.exp(-3.4 * dt)
      shard.vx *= drag
      shard.vy *= drag
      shard.x += shard.vx * dt
      shard.y += shard.vy * dt
      shard.angle += shard.spin * dt
      this.shards[shardWrite++] = shard
    }
    this.shards.length = shardWrite

    // Update core flares.
    let flareWrite = 0
    for (let i = 0; i < this.flares.length; i += 1) {
      const flare = this.flares[i]
      flare.life -= dt
      if (flare.life <= 0) continue
      const progress = 1 - flare.life / flare.maxLife
      flare.radius = flare.maxRadius * (0.35 + 0.65 * Math.sqrt(progress))
      this.flares[flareWrite++] = flare
    }
    this.flares.length = flareWrite

    // Update analytic shockwave rings.
    let waveWrite = 0
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const wave = this.shockwaves[i]
      wave.life -= dt
      if (wave.life <= 0) continue
      wave.radius += wave.speed * dt
      this.shockwaves[waveWrite++] = wave
    }
    this.shockwaves.length = waveWrite

    // Update world-space vector popups.
    let popupWrite = 0
    for (let i = 0; i < this.popups.length; i += 1) {
      const popup = this.popups[i]
      popup.life -= dt
      if (popup.life <= 0) continue
      popup.y += popup.vy * dt
      popup.vy *= Math.exp(-2.8 * dt)
      this.popups[popupWrite++] = popup
    }
    this.popups.length = popupWrite
  }

  render(renderer: VectorRenderer, time: number, qualityTier: number): void {
    // 1. Analytic shockwaves (delicate crisp pulse on normal kills, intense rings on bombs/gates/supernovas).
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const wave = this.shockwaves[i]
      const ratio = wave.life / wave.maxLife
      const major = wave.strength >= 44
      const alpha = Math.floor(Math.min(1, ratio * 1.15) * (major ? 220 : 120))
      renderer.setRgb(wave.r, wave.g, wave.b, alpha)
      renderer.shockRing(wave.x, wave.y, wave.radius, Math.max(4.5, wave.bandWidth * (0.45 + ratio * 0.85)), major ? 0.82 : 0.58)
    }

    // 2. Incandescent starburst flares.
    for (let i = 0; i < this.flares.length; i += 1) {
      const flare = this.flares[i]
      const ratio = flare.life / flare.maxLife
      const alpha = Math.floor(ratio * ratio * 245)
      renderer.setRgb(flare.r, flare.g, flare.b, alpha)
      renderer.glowOrb(flare.x, flare.y, flare.radius, flare.flare * ratio, 0.96)
    }

    // 3. Geometric shatter shards.
    for (let i = 0; i < this.shards.length; i += 1) {
      const shard = this.shards[i]
      const ratio = shard.life / shard.maxLife
      const dx = Math.cos(shard.angle) * shard.halfLength * (0.55 + ratio * 0.45)
      const dy = Math.sin(shard.angle) * shard.halfLength * (0.55 + ratio * 0.45)
      renderer.setWidth(Math.max(1.8, 5.2 * ratio))
      renderer.setRgb(shard.r, shard.g, shard.b, Math.floor(ratio * 240))
      renderer.neonSegment(shard.x - dx, shard.y - dy, shard.x + dx, shard.y + dy, 0.8)
    }

    // 4. High-density dual-hue firework sparks (1 GPU record per spark).
    const count = this.particleCount
    const tailFactor = qualityTier >= 1 ? 0.06 : 0.044
    for (let i = 0; i < count; i += 1) {
      const ratio = this.plife[i] / this.pmaxLife[i]
      const vx = this.pvx[i]
      const vy = this.pvy[i]
      const speedSq = vx * vx + vy * vy
      const speed = Math.sqrt(speedSq)
      // Interpolate from primary hue to secondary hue as the firework ages.
      const colorMix = 1 - ratio
      const r = this.pr1[i] + (this.pr2[i] - this.pr1[i]) * colorMix
      const g = this.pg1[i] + (this.pg2[i] - this.pg1[i]) * colorMix
      const b = this.pb1[i] + (this.pb2[i] - this.pb1[i]) * colorMix
      // Subtle ember twinkle near end of life.
      const twinkle = ratio < 0.35 ? 0.65 + 0.35 * Math.sin(time * 38 + i * 1.9) : 1
      const speedBoost = Math.min(1, 0.42 + speed / 340)
      const alpha = Math.floor(Math.min(1, ratio * 1.45) * speedBoost * twinkle * 245)
      const x = this.px[i]
      const y = this.py[i]
      // Guarantee even slow drifting embers still draw a crisp luminous spark.
      const stretch = Math.max(3.5, Math.min(58, speed * tailFactor))
      const invSpeed = speed > 0.01 ? 1 / speed : 1
      const tailX = x - vx * invSpeed * stretch
      const tailY = y - vy * invSpeed * stretch
      const width = Math.max(1.5, this.pwidth[i] * (0.4 + ratio * 0.75))
      renderer.setRgb(r, g, b, alpha)
      renderer.spark(x, y, tailX, tailY, width, 0.65 + ratio * 0.3)
    }

    // 5. Crisp world-space arcade vector score popups.
    for (let i = 0; i < this.popups.length; i += 1) {
      const popup = this.popups[i]
      const ratio = popup.life / popup.maxLife
      const fade = ratio < 0.25 ? ratio / 0.25 : 1
      this.drawVectorText(renderer, popup.x, popup.y, popup.text, 10 * popup.scale, popup.r, popup.g, popup.b, Math.floor(fade * 235))
    }
  }

  private drawVectorText(renderer: VectorRenderer, cx: number, cy: number, text: string, height: number, r: number, g: number, b: number, alpha: number): void {
    const charW = height * 0.62
    const gap = height * 0.28
    const totalW = text.length * charW + Math.max(0, text.length - 1) * gap
    const startX = cx - totalW * 0.5
    const baseY = cy - height * 0.5
    renderer.setWidth(Math.max(2.2, height * 0.28))
    renderer.setRgb(r, g, b, alpha)
    for (let i = 0; i < text.length; i += 1) {
      const glyph = VECTOR_GLYPHS[text[i]]
      if (!glyph) continue
      const ox = startX + i * (charW + gap)
      for (let s = 0; s < glyph.length; s += 4) {
        renderer.neonSegment(
          ox + glyph[s] * charW,
          baseY + glyph[s + 1] * height,
          ox + glyph[s + 2] * charW,
          baseY + glyph[s + 3] * height,
          0.75
        )
      }
    }
  }
}
