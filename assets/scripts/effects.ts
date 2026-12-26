// High-density Geometry Wars firework, shatter-shard, flare, shockwave, and
// pixel floating-score system. Zero per-particle heap allocation: particles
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
  // Chinese popup glyphs rasterized from Noto Sans SC. See fonts/OFL-NotoSansSC.txt.
  '件': '00000000000000 00010000100000 00010110100000 00110110100000 00100111111100 01101100100000 11101000100000 00100000100000 00101111111110 00100000100000 00100000100000 00100000100000 00100000100000 00100000100000',
  '僚': '00000000000000 00000000000000 00010001100000 00111111111110 00111011011010 01100110001110 01100111111100 11111100001110 00100111111100 00100111111100 00100111111100 00100100101100 00101100100110 00100011100000',
  '光': '00000000000000 00000010000000 00100010001100 00110010001000 00010010011000 00000010000000 11111111111110 11111111111110 00001000100000 00001000100000 00011000100000 00011000100010 01110000100010 11000000111110',
  '击': '00000000000000 00000011000000 00000011000000 00111111111110 00000011000000 00000011000000 00000011000000 01111111111111 00000011000000 00110011000100 00110011000100 00110011000100 00111111111100 00111111111100',
  '发': '00000000000000 00010011001000 00110011001100 00110010000100 00111111111110 00000110000000 00000110000000 00001111111100 00001110001100 00011110011000 00110011110000 01100001110000 01000111111100 00001100001110',
  '地': '00000000000000 00100000010000 00100010010000 00100010010000 00100010011100 11111011111100 00100111110100 00101110010100 00100010010100 00111010011100 11110010010000 11000010000010 00000010000110 00000011111100',
  '奇': '00000000000000 00000011000000 00000011000000 00111111111110 00000111100000 00111100111100 01111111111110 01111111111110 00000000001100 00111111001100 00100001001100 00110001001100 00111111001100 00100000111100',
  '射': '00000000000000 00011000000100 00011000000100 01111110000100 01100110111110 01111111111111 01100110000100 01111110100100 01111110110100 01111110010100 00011110000100 00110110000100 11100110000100 00001110011100',
  '弧': '00000000000000 00000000000110 01111011111110 00001010100100 00001010100100 01111010100100 01000010100100 01000010100100 01111010100100 00001010100110 00001111111110 00001101101010 00011101111010 01110101001010',
  '弹': '00000000000000 00000000000100 01111001000100 00001001101100 00001011111110 01111010110010 01000011111110 01001010110010 01111011111110 00001000110000 00001000110000 00011111111111 00011000010000 01110000010000',
  '护': '00000000000000 00010000010000 00010000011000 00010001111110 01111111111111 00010011000011 00010011000011 00011111111111 01111011000011 00010011000000 00010011000000 00010010000000 00010110000000 01110100000000',
  '散': '00000000000000 00100100110000 00111100100000 11111111100000 00100100111110 11111111100100 01111111100100 01111111111100 01100110111100 01111110011000 01100110011000 01111110111100 01100111101110 01101111000110',
  '新': '00000000000000 00010000000000 00011000111110 01111111110000 00100100100000 00101100100000 01111111111111 00011000100100 01111111100100 00011001100100 01111111100100 01011011100100 00011001000100 00110001000100',
  '星': '00000000000000 00000000000000 00111111111000 00100000001000 00111111111000 00100000001000 00111111111000 00110010000000 01111111111100 11000010000000 00111111111000 00000011000000 00000010000000 11111111111110',
  '机': '00000000000000 00010000000000 00010011111100 00010011001100 01111111001100 00110011001100 00111011001100 00111011001100 01111111001100 01010111001100 11010011001101 00010010001101 00010110001101 00010100001111',
  '束': '00000000000000 00000011000000 00000011000000 01111111111110 00000011000000 00111111111100 00100011001100 00100011000100 00111111111100 00000111100000 00001111110000 00111011011000 11100011001110 01000011000000',
  '棱': '00000000000000 00100000100000 00100000100000 00100111111100 11111000100000 00101111111110 01110111111100 01111111101110 01100001111100 11100111001100 10100101011000 00100001110000 00100111111100 00101110001110',
  '死': '00000000000000 00000000000000 01111111111110 01111111111110 00010000100000 00111110100110 00100110101100 01100110111000 01110110110000 00011100100000 00001100100000 00011000100010 00110000100010 01100000111110',
  '点': '00000000000000 00000010000000 00000011000000 00000011111100 00000010000000 00111111111000 00111111111000 00100000001000 00100000001000 00111111111000 00000000000000 00101101101100 01101100100110 01000100100110',
  '爆': '00000000000000 00100000000000 00100011111110 00100011111110 01101011111110 01111011111110 01110111111110 00100001101100 00100111111110 00110011010110 00111101010110 01111001111100 01000111010110 01000000110000',
  '电': '00000000000000 00000011000000 00000011000000 01111111111110 01100011000110 01100011000110 01111111111110 01100011000110 01100011000110 01111111111110 01100011000010 00000011000011 00000011000011 00000011111110',
  '盾': '00000000000000 00000001111110 00111111111000 00110000100000 00111111111111 00110001100000 00110001100000 00111111111100 00111100000100 00111111111100 00111100000100 00101111111100 01101100000100 01001111111100',
  '破': '00000000000000 00000000010000 01111100010000 00110011111111 00110011010011 00100011010011 01111111111110 01101111111111 01101111100110 01101111110110 01101111011100 01111110011100 01100110110111 00000101100001',
  '编': '00000000000000 00010000010000 00010000011000 00110011111110 00101011000010 01111011111110 01110011111110 00110011111110 00111011010110 01111011010110 01000111111110 00111111010110 01100111010110 00000101010110',
  '裂': '00000000000000 00000000000010 01111111010010 00111110010010 01110010010010 00011100010010 00011000000110 01100011001100 01111111111111 00001111100110 00111000111100 01101000011000 00011111001110 00011100000010',
  '超': '00000000000000 00011000000000 00011001111110 01111110100110 00011000100100 01111111101100 01111111000000 01011001111100 01011111000100 01011001000100 01111001111100 01111000000000 01111000000000 11001111111110',
  '踪': '00000000000000 00000000010000 01111000110000 01001111111110 01001110000010 01111011111110 00010000000000 01011000000000 01011111111110 01010000010000 01010011010110 01111111010010 11110110010010 00000000110000',
  '载': '00000000000000 00001000110100 01111111110110 00001000110010 01111111111110 01111111111110 00010000010000 01111111010110 00101100010100 01111111011100 00001100011000 01111111011011 01111100111110 00001101100110',
  '追': '00000000000000 00000000100000 00100000110000 00110011111100 00000010000100 00000011111100 01110010000000 01110010000000 00010011111110 00010010000110 00010011111110 00110011111110 01111100000000 01000111111111',
  '部': '00000000000000 00001000000000 00011000011110 01111111010110 00100010010110 00110110010100 00110110010100 01111111010100 00000000010010 01111111010010 01100011010010 01100011011110 01111111010000 01100011010000',
  '镜': '00000000000000 00000000010000 00110011111110 00111101100110 01100000101100 01111011111111 00111000000000 00010011111110 01111111111110 00010011111110 00010001111110 00010101101100 00111001101101 00110111001111',
  '队': '00000000000000 00000000100000 01111000100000 01011000100000 01011000100000 01010000100000 01010000110000 01001001110000 01001001110000 01011001110000 01011011011000 01000011001100 01000110001110 01001100000110',
  '集': '00000000000000 00011011000000 00111111111100 01111111111100 11111111111100 00110011000000 00111111111100 00110011000000 00111111111110 00110011000000 11111111111110 00001111110000 01110010011100 11000010000110',
  '雷': '00000000000000 00000000000000 01111111111100 00000010000000 01111111111110 01000010000010 01011010111010 00111110111000 00111111111100 00111111111100 00111111111100 00111111111100 00111111111100 00111111111100',
  '齐': '00000000000000 00000000000000 00000011000000 01111111111110 00001000010000 00000111100000 00000111110000 01111100111110 00011000010000 00011000011000 00011000011000 00011000011000 00110000011000 00100000011000',
  '！': '00000000000000 00000000000000 00000000000000 00011000000000 00011000000000 00011000000000 00011000000000 00011000000000 00011000000000 00010000000000 00000000000000 00011000000000 00011000000000 00000000000000'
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
      text,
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
    // 1. Analytic shockwaves (delicate crisp pulse on normal kills, intense rings on supernovas).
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

    // 4. High-density dual-hue firework sparks (bulk single-pass direct buffer emitter!).
    const count = this.particleCount
    if (count > 0) {
      const tailFactor = qualityTier >= 1 ? 0.06 : 0.044
      renderer.emitFireworkSparks(
        count,
        this.px, this.py, this.pvx, this.pvy,
        this.plife, this.pmaxLife, this.pwidth,
        this.pr1, this.pg1, this.pb1,
        this.pr2, this.pg2, this.pb2,
        time, tailFactor
      )
    }

    // 5. Pixel score popups in world space.
    for (let i = 0; i < this.popups.length; i += 1) {
      const popup = this.popups[i]
      const ratio = popup.life / popup.maxLife
      const fade = ratio < 0.25 ? ratio / 0.25 : 1
      this.drawPixelText(renderer, popup.x, popup.y, popup.text, 2 * popup.scale, popup.r, popup.g, popup.b, Math.floor(fade * 235))
    }
  }

  private drawPixelText(renderer: VectorRenderer, cx: number, cy: number, text: string, pixel: number, r: number, g: number, b: number, alpha: number): void {
    let width = -1
    for (const character of text) width += glyphAdvance(character)
    let x = cx - width * pixel * 0.5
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
