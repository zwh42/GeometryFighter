'use strict'

// Offline export of the eight full-length stereo WAV masters. Ordinary builds
// ship the checked-in MP3s, without FFmpeg or access to the original sessions.
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, statSync } = require('node:fs')
const { join } = require('node:path')

const [masters, destination] = process.argv.slice(2)
if (process.argv.length !== 4) throw Error('Usage: node scripts/prepare-music.js <wav-directory> <output-directory>')

const tracks = {
  'amber-vector': 88,
  'cyan-phase-shift': 96,
  'emerald-current': 80,
  'magenta-reactor': 80,
  'nebula-pursuit': 88,
  'phosphor-pulse': 96,
  'pixel-surge': 80,
  'violet-orbit': 80
}

function run(input, args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-nostats', '-xerror', '-n',
    '-i', input, '-map', '0:a:0', '-map_metadata', '-1', ...args], { encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(result.stderr)
  return result.stderr
}

const target = 'loudnorm=I=-15:TP=-1.5:LRA=11'
function measure(input) {
  const report = run(input, ['-af', target + ':print_format=json', '-f', 'null', '-'])
  const match = report.match(/\{\s*"input_i"[\s\S]*?\}/)
  if (!match) throw Error('No loudness report for ' + input)
  return JSON.parse(match[0])
}

for (const name of Object.keys(tracks)) {
  if (!statSync(join(masters, name + '.wav')).isFile()) throw Error('Missing WAV for ' + name)
  if (existsSync(join(destination, name + '.mp3'))) throw Error('Output already exists for ' + name)
}
mkdirSync(destination, { recursive: true })
let bytes = 0
for (const [name, rate] of Object.entries(tracks)) {
  const input = join(masters, name + '.wav')
  const output = join(destination, name + '.mp3')
  const title = name.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ')
  const info = measure(input)
  const filter = [target, 'measured_I=' + info.input_i, 'measured_TP=' + info.input_tp,
    'measured_LRA=' + info.input_lra, 'measured_thresh=' + info.input_thresh,
    'offset=' + info.target_offset, 'linear=true'].join(':')
  // 88 is an average target for tracks with a wide stereo image. The 80 kbps
  // preset reserves bits for the midrange. Keep the seek table and gapless trim.
  const options = rate === 88 ? ['-abr', '1'] : rate === 80 ? ['-cutoff', '14000'] : []
  run(input, ['-af', filter, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-joint_stereo', '1',
    '-compression_level', '0', '-b:a', rate + 'k', ...options, '-write_xing', '1', '-id3v2_version', '3',
    '-metadata', 'title=' + title, output])
  const size = statSync(output).size
  bytes += size
  console.log(name, size, 'bytes')
}
console.log('Stereo soundtrack:', bytes, 'bytes')
