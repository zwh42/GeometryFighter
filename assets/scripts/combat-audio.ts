import { COMBAT_SAMPLE_RATE, EXPLOSION_PCM16_BASE64, SHOT_PCM16_BASE64 } from './combat-audio-data.ts'

export const EFFECT_SAMPLE_RATE = COMBAT_SAMPLE_RATE

const TAU = Math.PI * 2
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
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
    packed = (packed << 6) | BASE64_ALPHABET.indexOf(encoded[index])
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
