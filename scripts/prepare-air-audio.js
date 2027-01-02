'use strict'

// Offline import. Keep the four uncut stereo Sound reels outside the game.
// The cut points below are specific to these takes, including their pre-roll.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const dir = process.argv[2]
if (!dir) throw Error('Usage: node scripts/prepare-air-audio.js <wav-directory> [--check]')
const masters = {
  cannon: '0326271e91c98d11d9206d8b063cb4dab16b7110eafbfba6d5c2e8c11a2a47cb',
  impact: 'ac0bec4f54a3c946b840189be3ef06596f1e6cd2c62264bb46f3f28c25c79b71',
  airburst: '6622eba9617dfe223e442f6f81f4242026e2b7cdd95d3a58ba85069caa0e630a',
  flight: '71772b0fb8563851def6c452008186d5b421e7f2cfb286f4faa81af87f0a9403'
}
for (const [name, hash] of Object.entries(masters)) {
  const file = join(dir, name + '.wav')
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== hash) {
    throw Error('Cut list does not match ' + file)
  }
}

// Start and end in ms at 48 kHz, speed, high-pass, presence centre and gain.
// Shift long movements here so their full arcs survive the runtime envelopes.
const cuts = {
  roundA: ['cannon', 149, 287, 1.15, 89, 630, 4],
  roundB: ['cannon', 2343, 2481, 1.17, 89, 630, 4],
  roundC: ['cannon', 4760, 4898, 1.13, 89, 630, 4],
  puncture: ['impact', 182, 276, 1, 220, 925, 3],
  plate: ['impact', 1847, 1935, 0.83, 325, 2700, 2],
  splinter: ['impact', 2793, 2864, 0.84, 250, 1600, 3],
  latch: ['impact', 3755, 3854, 1, 180, 900, 1],
  debris: ['impact', 5434, 5880, 1.24, 135, 1060, 4],
  flak: ['airburst', 190, 702, 1.65, 77, 350, 4],
  fire: ['airburst', 1979, 2904, 1.48, 91, 612, 3],
  blast: ['airburst', 4738, 5528, 1.14, 62, 375, 4],
  rack: ['flight', 142, 687, 1.32, 96, 1150, 3],
  zip: ['flight', 1476, 1688, 1.07, 345, 3100, -3],
  flyby: ['flight', 2998, 3940, 1.38, 101, 1920, 3],
  burner: ['flight', 6060, 7650, 1.96, 80, 680, 3]
}

// Last useful time in the resampled clip, rounded up with at least a
// millisecond of guard for interpolation. Do not store unreachable tails.
const keepMs = { debris: 355, flak: 248, fire: 580, blast: 677, rack: 378, flyby: 662 }

// Signed first differences, lossless. One Base64 digit specifies the width
// for each 24-sample block. Since 24 is a multiple of six, every full block
// ends on a digit boundary. A 3-digit frame count handles the final block.
function pack(samples) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const n = samples.length
  if (n >= 1 << 18) throw Error('Air sample too long')
  let text = chars[n >> 12] + chars[(n >> 6) & 63] + chars[n & 63]
  const delta = new Int32Array(24)
  let previous = 0
  for (let at = 0; at < n; at += 24) {
    const length = Math.min(24, n - at)
    let width = 1
    for (let i = 0; i < length; i++) {
      const x = samples[at + i], d = x - previous
      previous = x
      delta[i] = d
      width = Math.max(width, 33 - Math.clz32(d < 0 ? ~d : d))
    }
    text += chars[width]
    const mask = (1 << width) - 1
    let bits = 0, word = 0
    for (let i = 0; i < length; i++) {
      word |= (delta[i] & mask) << bits
      bits += width
      while (bits >= 6) {
        text += chars[word & 63]
        word >>>= 6
        bits -= 6
      }
    }
    if (bits) text += chars[word]
  }
  return text
}

function cut(id, [name, start, end, speed, highpass, centre, gain]) {
  const filters = [
    'atrim=start_sample=' + start * 48 + ':end_sample=' + end * 48,
    'asetrate=' + Math.round(48000 * speed), 'aresample=22050',
    'highpass=f=' + highpass, 'equalizer=f=' + centre + ':t=q:w=0.8:g=' + gain, 'lowpass=f=8150'
  ]
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, name + '.wav'),
    '-af', filters.join(','), '-ac', '1', '-ar', '22050', '-f', 'f32le', '-'])
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  const peak = pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (!(peak > 0.01 && Number.isFinite(peak))) throw Error('Invalid cut in ' + name)
  const limit = keepMs[id] ? Math.round(keepMs[id] * 22.05) : pcm.length
  const data = new Int16Array(Math.min(pcm.length, limit))
  for (let i = 0; i < data.length; i++) {
    const fade = Math.min(1, i / 8, (pcm.length - 1 - i) / 176, (data.length - 1 - i) / 22)
    data[i] = Math.round(30800 * fade * pcm[i] / peak)
  }
  const packed = pack(data)
  if (process.argv.includes('--check')) {
    const { decodeAirPcm } = require('../assets/scripts/combat-audio.ts')
    const decoded = decodeAirPcm(packed)
    if (decoded.length !== data.length || data.some((v, i) => v !== decoded[i] * 32768)) {
      throw Error('Air audio round trip failed for ' + id)
    }
  }
  return packed
}

const entries = Object.entries(cuts).map(([id, spec]) => "  " + id + ": '" + cut(id, spec) + "'")
const output = '// OpenAI Sound · 22050 Hz mono, lossless PCM16 deltas. Generated by scripts/prepare-air-audio.js.\n' +
  'export const AIR_AUDIO = {\n' + entries.join(',\n') + '\n}\n'
const path = join(__dirname, '../assets/scripts/air-audio-data.ts')
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== output) throw Error('Outdated air audio data')
} else {
  writeFileSync(path, output)
}
console.log(entries.length, 'air combat cuts,', Buffer.byteLength(output), 'bytes')
