import { AIR_AUDIO } from './air-audio-data.ts'
import { BOSS_AUDIO } from './boss-audio-data.ts'
import { SPACE_AUDIO } from './space-audio-data.ts'
import { COMBAT_SAMPLE_RATE, EXPLOSION_PCM16_BASE64, SHOT_PCM16_BASE64 } from './combat-audio-data.ts'

export const EFFECT_SAMPLE_RATE = COMBAT_SAMPLE_RATE

const TAU = Math.PI * 2
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_LUT = new Uint8Array(128)
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) BASE64_LUT[BASE64_ALPHABET.charCodeAt(i)] = i
let shotPcm: Float32Array | null = null
let explosionPcm: Float32Array | null = null

function decodePcm16(encoded: string): Float32Array {
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  const samples = new Float32Array((encoded.length * 3 / 4 - padding) / 2)
  let bits = 0
  let packed = 0
  let lowByte = -1
  let sampleIndex = 0
  for (let index = 0; index < encoded.length - padding; index += 1) {
    packed = (packed << 6) | BASE64_LUT[encoded.charCodeAt(index)]
    bits += 6
    if (bits < 8) continue
    bits -= 8
    const byte = (packed >>> bits) & 255
    if (lowByte < 0) {
      lowByte = byte
    } else {
      const word = lowByte | (byte << 8)
      samples[sampleIndex++] = (word >= 32768 ? word - 65536 : word) / 32768
      lowByte = -1
    }
  }
  return samples
}

// Inverse of scripts/prepare-air-audio.js. Each block holds signed deltas
// of one width, packed low bits first. Decode once, on demand.
export function decodeAirPcm(encoded: string): Float32Array {
  let cursor = 0
  const digit = () => BASE64_LUT[encoded.charCodeAt(cursor++)]
  const pcm = new Float32Array((digit() << 12) | (digit() << 6) | digit())
  let sample = 0
  for (let i = 0; i < pcm.length;) {
    const width = digit()
    if (!width || width > 17) throw new Error('Invalid air audio block')
    const end = Math.min(i + 24, pcm.length)
    const shift = 32 - width
    let word = 0, bits = 0
    while (i < end) {
      while (bits < width) {
        word |= digit() << bits
        bits += 6
      }
      sample += (word << shift) >> shift
      pcm[i++] = sample / 32768
      word >>>= width
      bits -= width
    }
  }
  if (cursor !== encoded.length) throw new Error('Invalid air audio length')
  return pcm
}

function pitchSamples(source: Float32Array, rate: number): Float32Array {
  if (rate === 1) return source
  const samples = new Float32Array(Math.ceil(source.length / rate))
  for (let index = 0; index < samples.length; index += 1) {
    const position = Math.min(source.length - 1, index * rate)
    const lower = Math.floor(position)
    const upper = Math.min(source.length - 1, lower + 1)
    samples[index] = source[lower] + (source[upper] - source[lower]) * (position - lower)
  }
  samples[0] = 0
  samples[samples.length - 1] = 0
  return samples
}

export function toneSamples(frequency: number, duration: number, type: OscillatorType, slide: number): Float32Array {
  const samples = new Float32Array(Math.ceil(duration * EFFECT_SAMPLE_RATE))
  let phase = 0
  for (let index = 0; index < samples.length; index += 1) {
    const progress = index / samples.length
    const pitch = frequency * Math.pow(Math.max(25 / frequency, slide), progress)
    phase += TAU * pitch / EFFECT_SAMPLE_RATE
    let wave = Math.sin(phase)
    if (type === 'triangle') wave = Math.asin(wave) * 2 / Math.PI
    // A few harmonics keep the digital edge without a harsh full-band square.
    if (type === 'square') wave = (wave + Math.sin(phase * 3) / 3 + Math.sin(phase * 5) / 5) * 0.72
    if (type === 'sawtooth') wave = (wave - Math.sin(phase * 2) / 2 + Math.sin(phase * 3) / 3) * 0.66
    const attack = Math.min(1, index / (EFFECT_SAMPLE_RATE * 0.0015))
    samples[index] = wave * attack * Math.exp(-7 * progress) * Math.min(1, (samples.length - 1 - index) / 32)
  }
  return samples
}

export function shotSamples(power: number): Float32Array {
  if (!shotPcm) shotPcm = decodePcm16(SHOT_PCM16_BASE64)
  return pitchSamples(shotPcm, 1 + power * 0.025)
}

export function explosionSamples(size: number): Float32Array {
  if (!explosionPcm) explosionPcm = decodePcm16(EXPLOSION_PCM16_BASE64)
  return pitchSamples(explosionPcm, 1 - size * 0.035)
}

const frames = (ms: number): number => Math.round(ms * EFFECT_SAMPLE_RATE / 1000)

type Texture = keyof typeof SPACE_AUDIO
export type Fragment = keyof typeof BOSS_AUDIO
const fragmentData = { ...BOSS_AUDIO, ...AIR_AUDIO }
type SampleName = keyof typeof fragmentData
const fragments: Partial<Record<SampleName, Float32Array>> = {}
const decodedLayers: Partial<Record<Texture, Float32Array>> = {}

// Bake all the layers of a sound into one mono buffer on its first use.
// Offsets, attacks and decay lengths are in ms, including for delayed notes.
export class SoundClip {
  private readonly pcm: Float32Array
  private seed: number

  constructor(ms: number) {
    this.pcm = new Float32Array(frames(ms))
    this.seed = this.pcm.length
  }

  sample(start: number, source: Float32Array, level: number): void {
    const offset = frames(start)
    const length = Math.min(source.length, this.pcm.length - offset)
    for (let i = 0; i < length; i++) this.pcm[offset + i] += source[i] * level
  }

  texture(name: Texture, start: number, level: number): void {
    const source = decodedLayers[name] ?? (decodedLayers[name] = decodePcm16(SPACE_AUDIO[name]))
    const offset = frames(start)
    const length = Math.min(source.length, this.pcm.length - offset)
    const fade = Math.min(frames(55), Math.floor(length / 3))
    for (let i = 0; i < length; i++) {
      this.pcm[offset + i] += source[i] * level * Math.min(1, (length - 1 - i) / fade)
    }
  }

  // Resample only the audible portion. Slow, reversed fragments work as
  // intakes without an extra node or a second copy in the package.
  fragment(name: SampleName, start: number, duration: number, rate: number, level: number): void {
    let source = fragments[name]
    if (!source) {
      const decode = name in AIR_AUDIO ? decodeAirPcm : decodePcm16
      source = fragments[name] = decode(fragmentData[name])
    }
    const offset = frames(start)
    const length = Math.min(frames(duration), this.pcm.length - offset, Math.floor((source.length - 1) / Math.abs(rate)))
    const fade = Math.min(frames(48), length / 3)
    for (let i = 0; i < length; i++) {
      const position = rate < 0 ? (length - 1 - i) * -rate : i * rate
      const j = Math.floor(position)
      const sample = source[j] + (source[j + 1] - source[j]) * (position - j)
      this.pcm[offset + i] += sample * level * Math.min(1, i / 18, (length - i - 1) / fade)
    }
  }

  // A turbine with a moving fundamental and beating upper partials. The
  // harmonics carry the perceived pitch even below a phone's bass cutoff.
  drive(start: number, duration: number, fromHz: number, toHz: number, flutterHz: number, level: number, rise = 0.12): void {
    const offset = frames(start)
    const length = Math.min(frames(duration), this.pcm.length - offset)
    let phase = 0, speed = TAU * fromHz / EFFECT_SAMPLE_RATE
    const glide = Math.pow(toHz / fromHz, 1 / length)
    const flutter = TAU * flutterHz / EFFECT_SAMPLE_RATE
    for (let i = 0; i < length; i++) {
      const p = i / length
      phase += speed
      speed *= glide
      const mod = Math.sin(i * flutter)
      const rotor = Math.sin(phase + 0.35 * mod) + 0.53 * Math.sin(phase * 2.012) +
        0.36 * Math.sin(phase * 3.02 + mod) + 0.25 * Math.sin(phase * 4.98)
      const env = Math.min(1, p / rise) * (1 - Math.max(0, p - rise) / (1 - rise)) ** 1.5
      this.pcm[offset + i] += rotor * level * env * (0.75 + 0.25 * mod)
    }
  }

  // Inharmonic sidebands collapse into a clean carrier as the capacitor discharges.
  ion(start: number, duration: number, fromHz: number, toHz: number, ratio: number, depth: number, level: number, attack = 1): void {
    let phase = 0
    let speed = TAU * fromHz / EFFECT_SAMPLE_RATE
    const glide = Math.pow(toHz / fromHz, 1 / frames(duration))
    const soften = Math.exp(-7 / frames(duration))
    this.layer(start, duration, level, attack, () => {
      phase += speed
      speed *= glide
      depth *= soften
      return Math.sin(phase + depth * Math.sin(phase * ratio))
    })
  }

  // A short filtered reflection through the ship's structure. Walk backwards
  // to avoid feeding the delay back into itself.
  hull(delay: number, level: number): void {
    const lag = Math.max(1, frames(delay))
    for (let i = this.pcm.length - 1; i > lag; i--) {
      const j = i - lag
      this.pcm[i] += level * (this.pcm[j - 1] + 2 * this.pcm[j] + this.pcm[j + 1]) / 4
    }
  }

  private layer(start: number, duration: number, level: number, attack: number, next: () => number): void {
    const offset = frames(start)
    const length = Math.min(frames(duration), this.pcm.length - offset)
    const rise = Math.max(1, frames(attack))
    const decay = Math.exp(-4.8 / Math.max(1, length - rise))
    for (let i = 0; i < length; i++) {
      this.pcm[offset + i] += next() * level * Math.min(1, i / rise, (length - 1 - i) / 24)
      if (i >= rise) level *= decay
    }
  }

  sweep(start: number, duration: number, fromHz: number, toHz: number, level: number, attack = 1): void {
    const base = toHz * TAU / EFFECT_SAMPLE_RATE
    let bend = (fromHz - toHz) * TAU / EFFECT_SAMPLE_RATE
    const glide = Math.exp(-6 / frames(duration))
    let phase = 0
    this.layer(start, duration, level, attack, () => {
      phase += base + bend
      bend *= glide
      return Math.sin(phase)
    })
  }

  // The difference of two low-pass filters colours the noise. Keep a local
  // seed so buffer eviction and regeneration never affect gameplay randomness.
  noise(start: number, duration: number, lowHz: number, highHz: number, level: number, attack = 1): void {
    const slow = 1 - Math.exp(-TAU * lowHz / EFFECT_SAMPLE_RATE)
    const fast = 1 - Math.exp(-TAU * highHz / EFFECT_SAMPLE_RATE)
    let low = 0, high = 0
    this.layer(start, duration, level, attack, () => {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0
      const white = this.seed / 2147483648
      low += (white - low) * slow
      high += (white - high) * fast
      return high - low
    })
  }

  // A pair of moving low-pass filters leaves a noisy, descending band.
  // A slower release gives engines and structural failures a physical tail.
  plume(start: number, duration: number, fromHz: number, toHz: number, level: number, rise: number): void {
    const offset = frames(start)
    const length = Math.min(frames(duration), this.pcm.length - offset)
    if (length <= 0) return
    const attack = Math.max(1, frames(rise))
    let high = 0, low = 0
    let cutoff = 1 - Math.exp(-TAU * fromHz / EFFECT_SAMPLE_RATE)
    const bend = Math.pow((1 - Math.exp(-TAU * toHz / EFFECT_SAMPLE_RATE)) / cutoff, 1 / length)
    for (let i = 0; i < length; i++) {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0
      high += (this.seed / 2147483648 - high) * cutoff
      low += (high - low) * cutoff * 0.21
      const env = Math.min(1, i / attack) * (1 - i / length) ** 2
      this.pcm[offset + i] += (high - low) * env * level
      cutoff *= bend
    }
  }

  // A glassy attack dies away faster than the tuned body.
  bell(start: number, duration: number, hz: number, level: number): void {
    this.sweep(start, duration, hz * 1.012, hz, level, 2.5)
    this.sweep(start, duration * 0.6, hz * 2.01, hz * 2.01, level * 0.29)
    this.sweep(start, duration * 0.24, hz * 3.76, hz * 3.76, level * 0.17)
    if (duration > 160) this.sweep(start + 37, duration - 37, hz * 0.996, hz * 0.996, level * 0.25, 13)
  }

  finish(): Float32Array {
    const end = this.pcm.length - 1
    for (let i = 0; i <= end; i++) {
      this.pcm[i] = 0.74 * Math.tanh(this.pcm[i] * 1.35) * Math.min(1, (end - i) / 96)
    }
    this.pcm[0] = this.pcm[end] = 0
    return this.pcm
  }
}
