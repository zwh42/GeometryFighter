// High-density Geometry Wars firework, shatter-shard, flare, shockwave, and
// pixel floating-score system. Zero per-particle heap allocation: particles
// live in flat Structure-of-Arrays Float32Arrays and render as single-record
// GPU tapered sparks, starburst flares, and analytic shockwave rings.

import { POPUP_GLYPHS } from './popup-data.ts'
import { HitMarks } from './combat-signals.ts'
import { Pyrotechnics } from './pyrotechnics.ts'
import { companionFireworkRgb, hexToRgb } from './color.ts'
import type { RgbTuple } from './color.ts'
import type { VectorRenderer } from './renderer.ts'
export { companionFireworkRgb, hexToRgb } from './color.ts'
export type { RgbTuple } from './color.ts'

export const FIREWORK_CAPACITY = 2048
const SHARD_CAPACITY = 192
const FLARE_CAPACITY = 64
const SHOCKWAVE_CAPACITY = 36
const POPUP_CAPACITY = 44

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

// Use 5 × 7 numerals and 14 × 14 Chinese glyphs. Store horizontal runs once.
const GLYPH_PATTERNS = {
  '0': '01110 10001 10011 10101 11001 10001 01110',
  '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00010 00100 01000 11111',
  '3': '11110 00001 00001 01110 00001 00001 11110',
  '4': '00010 00110 01010 10010 11111 00010 00010',
  '5': '11111 10000 10000 11110 00001 00001 11110',
  '6': '01110 10000 10000 11110 10001 10001 01110',
  '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110',
  '9': '01110 10001 10001 01111 00001 00001 01110',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '×': '00000 10001 01010 00100 01010 10001 00000',
  '!': '00100 00100 00100 00100 00100 00000 00100',
  '.': '00000 00000 00000 00000 00000 00000 00100',
  '?': '01110 10001 00001 00010 00100 00000 00100',
  ...POPUP_GLYPHS
}
const PIXEL_GLYPHS: Record<string, ReturnType<typeof pixelGlyph>> = {}
for (const [character, pattern] of Object.entries(GLYPH_PATTERNS)) PIXEL_GLYPHS[character] = pixelGlyph(pattern)

function pixelGlyph(pattern: string) {
  const rows = pattern.split(' ')
  const runs = []
  for (let index = 0; index < rows.length; index++) {
    const pattern = /1+/g
    let run
    while ((run = pattern.exec(rows[index]))) {
      runs.push({ x: run.index, y: rows.length - 1 - index, width: run[0].length })
    }
  }
  return { width: rows[0].length, height: rows.length, runs }
}

function glyphAdvance(character: string): number {
  return character === ' ' ? 6 : (PIXEL_GLYPHS[character] ?? PIXEL_GLYPHS['?']).width + 1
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
  readonly bursts = new Pyrotechnics()
  readonly marks = new HitMarks()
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
    this.bursts.clear()
    this.marks.clear()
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
      text,
      scale,
      life,
      maxLife: life,
      r: rgb.r,
      g: rgb.g,
      b: rgb.b
    })
  }

  update(dt: number, halfWidth: number, halfHeight: number, gravitySources: readonly GravitySource[], celDt = dt): void {
    if (dt <= 0) return
    // The pixel explosion sheet finishes before the 680 ms era exchange.
    // Embers, sparks and shockwaves follow the combat slow motion.
    this.bursts.update(celDt)
    this.marks.tick(celDt)
    const boundX = Math.max(40, halfWidth - 10)
    const boundY = Math.max(40, halfHeight - 10)
    const hasGravity = gravitySources.length > 0

    // Update firework particles in compact swap-remove loop with cached local TypedArrays.
    const px = this.px
    const py = this.py
    const pvx = this.pvx
    const pvy = this.pvy
    const plife = this.plife
    const pmaxLife = this.pmaxLife
    const pwidth = this.pwidth
    const pdrag = this.pdrag
    const pr1 = this.pr1
    const pg1 = this.pg1
    const pb1 = this.pb1
    const pr2 = this.pr2
    const pg2 = this.pg2
    const pb2 = this.pb2
    const pbounce = this.pbounce
    const gLen = gravitySources.length
    let count = this.particleCount
    let index = 0
    while (index < count) {
      const life = plife[index] - dt
      if (life <= 0) {
        count -= 1
        if (index < count) {
          px[index] = px[count]
          py[index] = py[count]
          pvx[index] = pvx[count]
          pvy[index] = pvy[count]
          plife[index] = plife[count]
          pmaxLife[index] = pmaxLife[count]
          pwidth[index] = pwidth[count]
          pdrag[index] = pdrag[count]
          pr1[index] = pr1[count]
          pg1[index] = pg1[count]
          pb1[index] = pb1[count]
          pr2[index] = pr2[count]
          pg2[index] = pg2[count]
          pb2[index] = pb2[count]
          pbounce[index] = pbounce[count]
        }
        continue
      }
      plife[index] = life
      let vx = pvx[index]
      let vy = pvy[index]
      let x = px[index]
      let y = py[index]

      if (hasGravity) {
        for (let g = 0; g < gLen; g += 1) {
          const well = gravitySources[g]
          const dx = well.x - x
          const dy = well.y - y
          const distSq = dx * dx + dy * dy
          if (distSq < 67600 && distSq > 64) {
            const invDist = 1 / Math.sqrt(distSq)
            const pull = well.mass * 22000 * invDist * dt
            vx += (dx * invDist * 0.85 - dy * invDist * 0.55) * pull
            vy += (dy * invDist * 0.85 + dx * invDist * 0.55) * pull
          }
        }
      }

      // 2nd-order Padé/Taylor approximation for exp(-drag * dt): <0.04% error at 60Hz, 10x faster than Math.exp.
      const d = pdrag[index] * dt
      const drag = d < 0.25 ? 1 - d + 0.5 * d * d : Math.exp(-d)
      vx *= drag
      vy *= drag
      x += vx * dt
      y += vy * dt

      if (pbounce[index] !== 0) {
        if (x < -boundX) { x = -boundX; vx = Math.abs(vx) * 0.72 }
        else if (x > boundX) { x = boundX; vx = -Math.abs(vx) * 0.72 }
        if (y < -boundY) { y = -boundY; vy = Math.abs(vy) * 0.72 }
        else if (y > boundY) { y = boundY; vy = -Math.abs(vy) * 0.72 }
      }

      px[index] = x
      py[index] = y
      pvx[index] = vx
      pvy[index] = vy
      index += 1
    }
    this.particleCount = count

    // Update geometric shatter shards.
    let shardWrite = 0
    const shardDrag = this.shards.length > 0 ? Math.exp(-3.4 * dt) : 1
    for (let i = 0; i < this.shards.length; i += 1) {
      const shard = this.shards[i]
      shard.life -= dt
      if (shard.life <= 0) continue
      shard.vx *= shardDrag
      shard.vy *= shardDrag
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
    const popupDrag = this.popups.length > 0 ? Math.exp(-2.8 * dt) : 1
    for (let i = 0; i < this.popups.length; i += 1) {
      const popup = this.popups[i]
      popup.life -= dt
      if (popup.life <= 0) continue
      popup.y += popup.vy * dt
      popup.vy *= popupDrag
      this.popups[popupWrite++] = popup
    }
    this.popups.length = popupWrite
  }

  render(renderer: VectorRenderer, time: number, qualityTier: number, pixelArt = false, popupCeiling = Infinity, halfWidth = Infinity): void {
    // 1. Analytic shockwaves (delicate crisp pulse on normal kills, intense rings on supernovas).
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const wave = this.shockwaves[i]
      const ratio = wave.life / wave.maxLife
      const major = wave.strength >= 44
      const peak = pixelArt ? (major ? 153 : 94) : (major ? 220 : 120)
      const alpha = Math.floor(Math.min(1, ratio * 1.15) * peak)
      renderer.setRgb(wave.r, wave.g, wave.b, alpha)
      renderer.shockRing(wave.x, wave.y, wave.radius, Math.max(4.5, wave.bandWidth * (0.45 + ratio * 0.85)), major ? 0.82 : 0.58)
    }

    // 2. Incandescent starburst flares.
    for (let i = 0; i < this.flares.length; i += 1) {
      const flare = this.flares[i]
      const ratio = flare.life / flare.maxLife
      const peak = pixelArt ? (flare.maxRadius > 100 ? 92 : 152) : 245
      const alpha = Math.floor(ratio * ratio * peak)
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

    // 4. High-density dual-hue firework sparks (bulk single-pass direct buffer emitter!).
    const count = this.particleCount
    if (count > 0) {
      // In the first few frames the particles still overlap at the source.
      // Keep the backlit pixels visible as their paths separate, without a
      // jump in brightness when part of a volley expires.
      const tailFactor = (qualityTier >= 1 ? 0.06 : 0.044) * (pixelArt ? 0.78 : 1)
      const brightness = pixelArt ? Math.max(0.4, Math.min(0.8, 88 / count)) : 1
      renderer.emitFireworkSparks(
        count,
        this.px, this.py, this.pvx, this.pvy,
        this.plife, this.pmaxLife, this.pwidth,
        this.pr1, this.pg1, this.pb1,
        this.pr2, this.pg2, this.pb2,
        time, tailFactor, brightness
      )
    }

    // 5. Pixel score popups in world space.
    for (let i = 0; i < this.popups.length; i += 1) {
      const popup = this.popups[i]
      if (popup.y >= popupCeiling || Math.abs(popup.x) > halfWidth + 20) continue
      const ratio = popup.life / popup.maxLife
      const fade = Math.min(1, ratio * 4, (popupCeiling - popup.y) / 32)
      this.drawPixelText(renderer, popup.x, popup.y, popup.text, 2 * popup.scale, popup.r, popup.g, popup.b, Math.floor(fade * 235), halfWidth)
    }
  }

  private drawPixelText(renderer: VectorRenderer, cx: number, cy: number, text: string, pixel: number, r: number, g: number, b: number, alpha: number, halfWidth: number): void {
    let width = -1
    for (const character of text) width += glyphAdvance(character)
    const limit = Math.max(0, halfWidth - 12 - width * pixel * 0.5)
    let x = Math.max(-limit, Math.min(limit, cx)) - width * pixel * 0.5
    renderer.setRgb(r, g, b, alpha)
    for (const character of text) {
      if (character === ' ') {
        x += 6 * pixel
        continue
      }
      const glyph = PIXEL_GLYPHS[character] ?? PIXEL_GLYPHS['?']
      const baseY = cy - glyph.height * pixel * 0.5
      for (const run of glyph.runs) {
        renderer.rectFill(x + run.x * pixel, baseY + run.y * pixel, run.width * pixel, pixel)
      }
      x += (glyph.width + 1) * pixel
    }
  }
}
