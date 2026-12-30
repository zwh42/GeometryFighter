// Shared color parsing, packing, and firework palette helpers.
// Centralized here so renderer, effects, and WebGL surfaces share one cached
// implementation with zero per-frame allocations.

export interface RgbTuple {
  readonly r: number
  readonly g: number
  readonly b: number
}

const packedRgbCache = new Map<string, number>()
const tupleRgbCache = new Map<string, RgbTuple>()
const colorBytes = new Uint8Array(4)
const colorWord = new Uint32Array(colorBytes.buffer)
colorBytes[0] = 1
export const IS_LITTLE_ENDIAN = colorWord[0] === 1
colorBytes[0] = 0

export function packRgb(r: number, g: number, b: number): number {
  const cr = r < 0 ? 0 : r > 255 ? 255 : r | 0
  const cg = g < 0 ? 0 : g > 255 ? 255 : g | 0
  const cb = b < 0 ? 0 : b > 255 ? 255 : b | 0
  if (IS_LITTLE_ENDIAN) return (cr | (cg << 8) | (cb << 16)) >>> 0
  colorBytes[0] = cr
  colorBytes[1] = cg
  colorBytes[2] = cb
  colorBytes[3] = 0
  return colorWord[0]
}

export function parseHexRgb(hex: string): number {
  const cached = packedRgbCache.get(hex)
  if (cached !== undefined) return cached
  const number = Number.parseInt(hex.startsWith('#') ? hex.slice(1) : hex, 16)
  const packed = packRgb((number >> 16) & 255, (number >> 8) & 255, number & 255)
  packedRgbCache.set(hex, packed)
  return packed
}

export function hexToRgb(hex: string): RgbTuple {
  let cached = tupleRgbCache.get(hex)
  if (cached) return cached
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  const value = Number.parseInt(clean, 16)
  cached = { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
  tupleRgbCache.set(hex, cached)
  return cached
}

export function tintOf(hex: string): readonly [number, number, number] {
  const rgb = hexToRgb(hex)
  return [rgb.r / 255, rgb.g / 255, rgb.b / 255]
}

const COMPANION_DEFAULT: RgbTuple = { r: 255, g: 228, b: 120 }
const COMPANION_CYAN: RgbTuple = { r: 74, g: 130, b: 255 }
const COMPANION_MAGENTA: RgbTuple = { r: 255, g: 205, b: 85 }
const COMPANION_GREEN: RgbTuple = { r: 215, g: 255, b: 78 }
const COMPANION_VIOLET: RgbTuple = { r: 255, g: 82, b: 224 }
const COMPANION_GOLD: RgbTuple = { r: 255, g: 76, b: 54 }
const COMPANION_CRIMSON: RgbTuple = { r: 255, g: 196, b: 64 }
const COMPANION_LIME: RgbTuple = { r: 66, g: 239, b: 255 }

const COMPANION_BY_HEX: Readonly<Record<string, RgbTuple>> = {
  '#43f6ff': COMPANION_CYAN,
  '#42efff': COMPANION_CYAN,
  '#ff48ed': COMPANION_MAGENTA,
  '#73ff80': COMPANION_GREEN,
  '#4dff67': COMPANION_GREEN,
  '#9d61ff': COMPANION_VIOLET,
  '#aa9aff': COMPANION_VIOLET,
  '#ffe45c': COMPANION_GOLD,
  '#ffb45c': COMPANION_GOLD,
  '#ff9f2f': COMPANION_GOLD,
  '#ff506d': COMPANION_CRIMSON,
  '#ff554d': COMPANION_CRIMSON,
  '#ff6658': COMPANION_CRIMSON,
  '#d8ff7a': COMPANION_LIME,
  '#b9ff36': COMPANION_LIME
}

// Geometry Wars dual-hue firework companion palette: pairs each primary neon
// color with a hot secondary hue so explosions bloom as multi-tone pyrotechnics.
export function companionFireworkRgb(hex: string): RgbTuple {
  return COMPANION_BY_HEX[hex] ?? COMPANION_BY_HEX[hex.toLowerCase()] ?? COMPANION_DEFAULT
}
