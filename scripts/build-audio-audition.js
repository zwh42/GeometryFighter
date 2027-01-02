'use strict'

// Render the release mix and a reference with only the eight ElevenLabs layers muted.
const { execFileSync, spawnSync } = require('node:child_process')
const { mkdirSync, readFileSync, cpSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { runInNewContext } = require('node:vm')
const project = resolve(__dirname, '..')
const preview = join(project, 'build/web-preview')
const site = join(project, 'build/audio-comparison')
const rate = 22050
const bundle = readFileSync(join(preview, 'game.js'), 'utf8')
mkdirSync(site, { recursive: true })
cpSync(join(preview, 'fonts'), join(site, 'fonts'), { recursive: true })

function bankOf(muteLayers) {
  const context = {}
  const entry = "__require('main');"
  if (!bundle.includes(entry)) throw new Error('Build the browser preview first')
  runInNewContext(bundle.replace(entry, `
    globalThis.clip = __require('combat-audio').SoundClip;
    globalThis.bank = __require('sound-bank').SOUND_BANK;
  `), context)
  if (muteLayers) context.clip.prototype.texture = () => {}
  return context.bank
}
const banks = [bankOf(true), bankOf(false)]
// Milliseconds, sound, variant, stereo pan. Sparse demonstration with matching
// cue gains, timing and pan for both passes, independent of gameplay randomness.
const sequence = [
  [0,'bullet',0,-0.3], [245,'bullet',2,-0.15], [430,'bullet',4,0.1], [563,'hit',0,0.43],
  [725,'smallBlast',0,0.52], [1140,'missile',0,-0.35], [1460,'mediumBlast',0,-0.56],
  [1920,'lance'], [2270,'shear',0,0.48], [2640,'relay',0,-0.45], [2890,'echo',2,0.38],
  [3300,'hive',0,0.5], [3670,'gravity',0,-0.38], [4280,'fission',0,0.5],
  [4670,'prism',0,-0.46], [5130,'clock'], [5940,'mirror',0,-0.45], [6350,'web',0,0.45],
  [6850,'boost',0,0.38], [7480,'shield'], [7880,'shieldBreak'], [8410,'damage',1],
  [9090,'repair'], [9550,'refit',1], [10300,'lockOn'], [11150,'strike',0,0.3],
  [11600,'counter'], [11930,'lance',0,-0.26], [12140,'part',0,0.53], [12540,'exposed'],
  [13000,'overload'], [13130,'overload'], [13260,'largeBlast',0,-0.58], [13630,'victory'],
  ...Array.from({ length: 5 }, (_, tier) => [15000 + tier * 300, 'bullet', tier]),
  ...Array.from({ length: 4 }, (_, surface) => [16600 + surface * 330, 'hit', surface])
]
const mixes = banks.map(bank => {
  const stereo = new Float32Array(18 * rate * 2)
  let round = 0, blast = 0
  for (const [ms, cue, variant = 0, pan = 0] of sequence) {
    const sound = bank[cue]
    const take = cue === 'bullet' ? round++ : cue.endsWith('Blast') ? blast++ : 0
    const pcm = sound.render(variant, take % sound.takes)
    const offset = Math.round(rate * ms / 1000)
    const angle = (pan + 1) * Math.PI / 4
    for (let i = 0; i < pcm.length; i++) {
      const v = pcm[i] * sound.volume
      stereo[(offset + i) * 2] += v * Math.cos(angle)
      stereo[(offset + i) * 2 + 1] += v * Math.sin(angle)
    }
  }
  return stereo
})
const peak = mixes.reduce((m, pcm) => pcm.reduce((p, x) => Math.max(p, Math.abs(x)), m), 0)
if (Buffer.from(mixes[0].buffer).equals(Buffer.from(mixes[1].buffer))) throw new Error('Missing ElevenLabs layers')
if (!(peak > 0 && peak < 1)) throw new Error('Invalid demonstration peak')
// Match integrated loudness with a single fixed gain per recording. Keep
// all within-scene dynamics intact and leave room for MP3 reconstruction.
const inputArgs = ['-f','f32le','-ar',String(rate),'-ac','2','-i','-']
const loudness = mixes.map(pcm => {
  const result = spawnSync('ffmpeg', ['-hide_banner', ...inputArgs, '-af', 'loudnorm=print_format=json', '-f','null','-'],
    { input: Buffer.from(pcm.buffer) })
  const measurement = result.stderr.toString().match(/"input_i"\s*:\s*"(-?[\d.]+)"/)
  if (result.status || !measurement) throw new Error('Could not measure the demonstration')
  return Number(measurement[1])
})
for (const [i, pcm] of mixes.entries()) {
  const gain = 0.78 / peak * 10 ** ((Math.min(...loudness) - loudness[i]) / 20)
  const title = i ? 'Nova Breach · Complete mix with elevenlabs.io' : 'Nova Breach · Eight optional layers muted'
  execFileSync('ffmpeg', ['-v','error','-y', ...inputArgs,
    '-af','volume=' + gain, '-b:a','128k','-metadata','title=' + title,
    join(site, i ? 'elevenlabs.mp3' : 'standard.mp3')], { input: Buffer.from(pcm.buffer) })
}
require('esbuild').buildSync({
  entryPoints: [join(__dirname, 'audition-boss.js')], outfile: join(site, 'boss.js'),
  bundle: true, platform: 'browser', target: 'es2018'
})
cpSync(join(project, 'music/phosphor-pulse.mp3'), join(site, 'music/phosphor-pulse.mp3'))
cpSync(join(__dirname, 'audio-audition.html'), join(site, 'lab.html'))
console.log('Audio comparison at ' + site + '/lab.html')
