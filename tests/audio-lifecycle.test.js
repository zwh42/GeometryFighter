'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Synth } = require('../assets/scripts/synth.ts')
const { EFFECT_SAMPLE_RATE, shotSamples, explosionSamples } = require('../assets/scripts/combat-audio.ts')
const { SHOT_PCM16_BASE64, EXPLOSION_PCM16_BASE64 } = require('../assets/scripts/combat-audio-data.ts')

test('paused packaged music resumes the same playhead and beat without processing late end callbacks', function () {
  const originalPlatform = globalThis.wx
  const music = new MusicContext()
  globalThis.wx = { createInnerAudioContext: () => music }
  try {
    const synth = new Synth(() => null, () => 0.2)
    synth.unlock()
    synth.update(0, true)
    music.currentTime = 10.3
    synth.update(10.3, true)
    const beforePause = synth.beatSnapshot()
    const level = music.volume
    const track = music.src
    synth.setPaused(true)
    synth.setPaused(true)
    synth.update(500, true)
    music.ended()
    synth.unlock()
    assert.equal(music.pauseCount, 1)
    assert.equal(music.playCount, 1)
    assert.equal(music.volume, 0)
    assert.equal(music.src, track)
    assert.equal(synth.beatSnapshot(), null)
    synth.setPaused(false)
    synth.setPaused(false)
    synth.update(1000, true)
    assert.equal(music.playCount, 2)
    assert.equal(music.currentTime, 10.3)
    assert.equal(music.volume, level)
    assert.equal(music.src, track)
    assert.deepEqual(synth.beatSnapshot(), beforePause)
  } finally {
    globalThis.wx = originalPlatform
  }
})

test('unobservable track rotation excludes the time spent paused', function () {
  const originalPlatform = globalThis.wx
  const music = { playCount: 0, play() { this.playCount += 1 }, pause() {} }
  globalThis.wx = { createInnerAudioContext: () => music }
  try {
    const synth = new Synth(() => null, () => 0)
    synth.unlock()
    synth.update(0, true)
    synth.update(59.5, true)
    const track = music.src
    synth.setPaused(true)
    synth.update(900, true)
    synth.setPaused(false)
    synth.update(1000, true)
    synth.update(1000.4, true)
    assert.equal(music.src, track)
    assert.equal(music.playCount, 2)
    synth.update(1000.6, true)
    assert.notEqual(music.src, track)
    assert.equal(music.playCount, 3)
  } finally {
    globalThis.wx = originalPlatform
  }
})

test('a subpackage loading while paused waits for foreground before creating or playing audio', function () {
  const originalPlatform = globalThis.wx
  const music = new MusicContext()
  let loaded
  let contextCreations = 0
  globalThis.wx = {
    loadSubpackage: options => { loaded = options.success },
    createInnerAudioContext: () => music
  }
  try {
    const synth = new Synth(() => { contextCreations += 1; return null })
    synth.setPaused(true)
    synth.unlock()
    loaded()
    assert.equal(music.playCount, 0)
    assert.equal(contextCreations, 0)
    synth.setPaused(false)
    assert.equal(music.playCount, 1)
    assert.equal(contextCreations, 1)
  } finally {
    globalThis.wx = originalPlatform
  }
})

test('WebAudio pause stops and disconnects active effects and preserves the remaining metronome step', async function () {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  synth.update(0, true)
  synth.update(0.1, true)
  const beforePause = synth.beatSnapshot()
  synth.setPaused(true)
  synth.update(500, true)
  synth.tone(760, 0.18, 0.05, 'sine')
  synth.unlock()
  assert.equal(context.state, 'suspended')
  assert.equal(context.sources.length, 1)
  assert.equal(context.connectedVoices(), 0)
  assert.equal(context.sources[0].stops.at(-1), 0)
  assert.equal(context.sources[0].onended, null)
  synth.setPaused(false)
  await settleTransitions()
  assert.equal(context.state, 'running')
  synth.update(1000, true)
  assert.deepEqual(synth.beatSnapshot(), beforePause)
  assert.equal(context.sources.length, 1)
  context.currentTime = 0.27
  synth.update(1000.27, true)
  assert.equal(context.sources.length, 2)
  assert.equal(synth.beatSnapshot().nextBeatIndex, 2)
})

test('a late WebAudio suspend completion is followed by resume after a rapid hide and show', async function () {
  const context = new AudioContextFake()
  let finishSuspend
  context.suspend = () => new Promise(resolve => {
    finishSuspend = () => { context.state = 'suspended'; resolve() }
  })
  const synth = new Synth(() => context)
  synth.unlock()
  synth.setPaused(true)
  synth.setPaused(false)
  finishSuspend()
  await settleTransitions()
  assert.equal(context.state, 'running')
  assert.equal(context.resumeCount, 1)
  synth.tone(210, 0.42, 0.1, 'sawtooth')
  assert.equal(context.connectedVoices(), 1)
})

test('dense effect bursts stay within the voice budget and still admit rewards and player death', function () {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  for (let frame = 0; frame < 10; frame += 1) {
    context.currentTime = frame * 0.03
    for (let event = 0; event < 300; event += 1) {
      synth.tone(90, 10, 0.04, 'sawtooth')
      synth.tone(440, 10, 0.018, 'square')
    }
    assert.ok(context.connectedVoices() <= 16)
  }
  assert.equal(context.sources.length, 16)
  for (let index = 0; index < 4; index += 1) {
    context.currentTime += 0.03
    synth.tone(760, 10, 0.05, 'sine')
  }
  assert.equal(context.connectedVoices(), 20)
  synth.tone(210, 0.42, 0.1, 'sawtooth')
  assert.equal(context.connectedVoices(), 20)
  assert.ok(context.sources.at(-1).buffer.duration >= 0.42)
  assert.equal(context.gains.at(-1).gain.value, 0.1)
  assert.equal(context.connectedNodes(), 40)
  for (const source of context.sources) source.end()
  assert.equal(context.connectedNodes(), 0)
  context.currentTime += 0.1
  synth.tone(760, 0.18, 0.05, 'sine')
  assert.equal(context.connectedVoices(), 1)
})

test('expired voices release their graph even if ended callbacks are delayed', function () {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  for (let frame = 0; frame < 100; frame += 1) {
    context.currentTime = frame * 0.1
    synth.tone(440, 0.035, 0.018, 'square')
    assert.equal(context.connectedVoices(), 1)
  }
  assert.ok(context.sources.slice(0, -1).every(source => source.onended === null))
  assert.equal(context.connectedNodes(), 2)
})

test('combat sounds use cached non-silent PCM buffers without oscillators or parameter automation', function () {
  const context = new AudioContextFake()
  delete context.state
  const synth = new Synth(() => context)
  synth.shoot()
  assert.equal(context.sources.length, 0)
  synth.unlock()
  synth.shoot(1)
  synth.explosion(12)
  assert.equal(context.sources.length, 2)
  const shot = context.sources[0].buffer
  const explosion = context.sources[1].buffer
  assert.ok(shot.duration >= 0.16 && shot.duration <= 0.2)
  assert.ok(explosion.duration >= 0.4 && explosion.duration <= 0.5)
  for (const buffer of [shot, explosion]) {
    const samples = buffer.getChannelData(0)
    const energy = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    assert.ok(energy > 0.002, `expected audible recorded signal energy, got ${energy}`)
    assert.equal(Math.abs(samples[0]), 0)
    assert.ok(Math.abs(samples.at(-1)) < 0.001)
    assert.ok(samples.every(sample => Number.isFinite(sample) && Math.abs(sample) < 1))
  }
  for (let i = 1; i <= 3; i++) {
    context.currentTime = i * 0.1
    synth.shoot(1)
    synth.explosion(12)
  }
  for (const [i, first] of [shot, explosion].entries()) {
    const takes = [0, 2, 4].map(offset => context.sources[i + offset].buffer)
    assert.equal(new Set(takes).size, 3)
    assert.equal(context.sources[i + 6].buffer, first)
    assert.notDeepEqual(takes[0].getChannelData(0), takes[1].getChannelData(0))
    assert.notDeepEqual(takes[1].getChannelData(0), takes[2].getChannelData(0))
  }
  synth.setPaused(true)
  synth.shoot(1)
  synth.explosion(12)
  assert.equal(context.sources.length, 8)
  assert.equal(context.connectedNodes(), 0)
})

test('embedded combat PCM decodes exactly and all strength variants stay at reduced volume', function () {
  for (const [encoded, samples] of [[SHOT_PCM16_BASE64, shotSamples(0)], [EXPLOSION_PCM16_BASE64, explosionSamples(0)]]) {
    const pcm = Buffer.from(encoded, 'base64')
    assert.equal(samples.length, pcm.length / 2)
    for (let index = 0; index < samples.length; index += 1) {
      assert.equal(samples[index], pcm.readInt16LE(index * 2) / 32768)
    }
  }
  assert.equal(EFFECT_SAMPLE_RATE, 22050)
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  const cases = [
    ...[0, 1, 2, 3].map(power => ({ play: () => synth.shoot(power), volume: 0.055, minimum: 0.16, maximum: 0.2 })),
    ...[12, 36, 65].map((count, size) => ({ play: () => synth.explosion(count), volume: 0.064 + size * 0.008, minimum: 0.4, maximum: 0.5 }))
  ]
  for (const effect of cases) {
    context.currentTime += 1
    effect.play()
    const buffer = context.sources.at(-1).buffer
    const gain = context.gains.at(-1).gain.value
    const samples = buffer.getChannelData(0)
    assert.equal(gain, effect.volume)
    assert.ok(buffer.duration >= effect.minimum && buffer.duration <= effect.maximum)
    assert.ok(samples.every(sample => Number.isFinite(sample) && Math.abs(sample) < 1))
    assert.equal(samples[0], 0)
    assert.equal(samples.at(-1), 0)
    const peak = Math.max(...samples.map(Math.abs))
    const energy = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    assert.ok(energy > 0.002)
    assert.ok(peak * gain < 0.08, `combat output peak exceeded quiet mix: ${peak * gain}`)
  }
})

test('combat event storms are throttled before source creation', function () {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  for (let event = 0; event < 1000; event += 1) {
    synth.shoot(1)
    synth.explosion(12)
  }
  assert.equal(context.sources.length, 2)
  context.currentTime = 0.041
  synth.shoot(1)
  synth.explosion(12)
  assert.equal(context.sources.length, 3)
  context.currentTime = 0.056
  synth.explosion(12)
  assert.equal(context.sources.length, 4)
})

test('an unavailable effects context retries on the next gesture without throwing platform errors', function () {
  const context = new AudioContextFake()
  let attempts = 0
  const synth = new Synth(() => {
    attempts += 1
    if (attempts === 1) throw { errMsg: 'audio unavailable' }
    return context
  })
  assert.doesNotThrow(() => synth.unlock())
  synth.shoot()
  assert.equal(context.sources.length, 0)
  synth.unlock()
  synth.shoot()
  assert.equal(attempts, 2)
  assert.equal(context.connectedVoices(), 1)
})

test('failed effect starts clean up the graph and allow the next event to play', function () {
  const context = new AudioContextFake()
  const createSource = context.createBufferSource.bind(context)
  let failStart = true
  context.createBufferSource = () => {
    const source = createSource()
    source.start = () => { if (failStart) throw new Error('audio interrupted') }
    return source
  }
  const synth = new Synth(() => context)
  synth.unlock()
  assert.doesNotThrow(() => synth.shoot())
  assert.equal(context.connectedNodes(), 0)
  failStart = false
  synth.shoot()
  assert.equal(context.connectedVoices(), 1)
})

test('a synchronous resume failure can recover on the next user gesture', async function () {
  const context = new AudioContextFake()
  context.state = 'suspended'
  context.resume = () => { throw new Error('gesture required') }
  const synth = new Synth(() => context)
  assert.doesNotThrow(() => synth.unlock())
  synth.shoot()
  assert.equal(context.connectedVoices(), 0)
  context.resume = () => { context.state = 'running'; return Promise.resolve() }
  synth.unlock()
  await settleTransitions()
  synth.shoot()
  assert.equal(context.connectedVoices(), 1)
})

function settleTransitions() {
  return new Promise(resolve => setImmediate(resolve))
}

class MusicContext {
  constructor() {
    this.currentTime = 0
    this.duration = 240
    this.playCount = 0
    this.pauseCount = 0
  }

  play() { this.playCount += 1 }
  pause() { this.pauseCount += 1 }
  onEnded(callback) { this.ended = callback }
}

class AudioContextFake {
  constructor() {
    this.currentTime = 0
    this.state = 'running'
    this.destination = {}
    this.sources = []
    this.gains = []
    this.resumeCount = 0
  }

  suspend() {
    this.state = 'suspended'
    return Promise.resolve()
  }

  resume() {
    this.resumeCount += 1
    this.state = 'running'
    return Promise.resolve()
  }

  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length)
    return { duration: length / sampleRate, getChannelData: () => data }
  }

  createBufferSource() {
    const source = new AudioNodeFake()
    source.stops = []
    source.start = () => {}
    source.stop = time => { source.stops.push(time ?? this.currentTime) }
    source.end = () => { if (source.onended) source.onended() }
    this.sources.push(source)
    return source
  }

  createGain() {
    const gain = new AudioNodeFake()
    gain.gain = { value: 0 }
    this.gains.push(gain)
    return gain
  }

  connectedVoices() { return this.sources.filter(node => node.connected).length }
  connectedNodes() { return [...this.sources, ...this.gains].filter(node => node.connected).length }
}

class AudioNodeFake {
  constructor() { this.connected = false }
  connect() { this.connected = true }
  disconnect() { this.connected = false }
}

test('auto-start retains only takeoff through the first gesture and asynchronous WebAudio resume', async () => {
  const context = new AudioContextFake()
  const synth = new Synth(() => context, () => 0, { createInnerAudioContext: () => new MusicContext() })
  context.state = 'suspended'
  context.resume = async () => { await Promise.resolve(); context.state = 'running' }
  synth.update(20, true)
  synth.cue('launch')
  synth.shoot(1)
  synth.cue('hit')
  synth.update(20.4, true)
  synth.unlock()
  synth.update(20.5, true)
  assert.equal(context.sources.length, 0)
  await settleTransitions()
  synth.update(20.6, true)
  synth.unlock()
  synth.update(21.6, true)
  assert.equal(context.sources.length, 1)
  assert.ok(Math.abs(context.sources[0].buffer.duration - 0.803) < 0.001)
})

test('takeoff expires with the opening hint and never survives a pause or exit', () => {
  for (const reason of ['late', 'pause', 'exit']) {
    const context = new AudioContextFake()
    const synth = new Synth(() => context, () => 0, { createInnerAudioContext: () => new MusicContext() })
    synth.update(0, true)
    synth.cue('launch')
    if (reason === 'pause') {
      synth.setPaused(true)
      synth.setPaused(false)
    }
    if (reason === 'exit') synth.update(0.1, false)
    synth.unlock()
    synth.update(reason === 'late' ? 2.5 : 0.25, true)
    assert.equal(context.sources.length, 0, reason)
    synth.cue('launch')
    assert.equal(context.sources.length, 1, reason)
  }
})

test('each sound-bank variant renders audible, repeatable, click-free PCM with headroom', () => {
  const { SOUND_BANK } = require('../assets/scripts/sound-bank.ts')
  for (const [name, sound] of Object.entries(SOUND_BANK)) {
    for (let i = 0; i < sound.steps * sound.takes; i++) {
      const step = Math.floor(i / sound.takes), take = i % sound.takes
      const pcm = sound.render(step, take)
      const id = name + ':' + step + '#' + take
      assert.equal(pcm[0], 0, id)
      assert.equal(pcm.at(-1), 0, id)
      assert.ok(pcm.length < EFFECT_SAMPLE_RATE, id)
      assert.ok(pcm.every(s => Number.isFinite(s) && Math.abs(s) <= 0.75), id)
      const rms = Math.sqrt(pcm.reduce((sum, s) => sum + s * s, 0) / pcm.length)
      assert.ok(rms * sound.volume > 0.002, id)
      assert.deepEqual(sound.render(step, take), pcm, id)
    }
  }
})

test('accepted shots rotate three cached reports independently of pitch and honor actual tail lengths', () => {
  const context = new AudioContextFake()
  const makeSource = context.createBufferSource.bind(context)
  context.createBufferSource = () => Object.assign(makeSource(), { playbackRate: { value: 1 } })
  const synth = new Synth(() => context, () => assert.fail('shots must not consume the music RNG'))
  synth.unlock()
  for (let n = 0; n < 50; n++) synth.shoot()
  context.currentTime = 0.09
  synth.shoot()
  const [first, second] = context.sources
  assert.notEqual(first.buffer, second.buffer)
  assert.notEqual(first.playbackRate.value, second.playbackRate.value)
  assert.equal(second.stops[0], context.currentTime + second.buffer.duration / second.playbackRate.value)
  context.createBufferSource = () => Object.assign(makeSource(), { playbackRate: Object.freeze({ value: 1 }) })
  context.currentTime = 0.18
  synth.shoot()
  assert.equal(context.sources[2].stops[0], 0.18 + context.sources[2].buffer.duration)
  for (let i = 3; i <= 21; i++) {
    context.currentTime = i * 0.09
    synth.shoot()
    assert.equal(context.sources[i].buffer, context.sources[i % 3].buffer)
  }
  assert.equal(new Set(context.sources.map(s => s.buffer)).size, 3)
})

test('rapid kills recede and leave independent voices for hull, shield and boss feedback', () => {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  for (let frame = 0; frame < 12; frame++) {
    context.currentTime = frame * 0.042
    synth.explosion(82)
    synth.shoot(4)
    synth.cue('hit')
    synth.geomPickup(frame + 1)
  }
  assert.ok(context.gains[4].gain.value < context.gains[0].gain.value)
  assert.ok(context.connectedVoices() <= 16)
  const before = context.sources.length
  for (const name of ['shieldBreak', 'damage', 'warning', 'victory', 'death']) synth.cue(name)
  assert.equal(context.sources.length, before + 5)
  assert.ok(context.connectedVoices() <= 20)
  assert.ok(context.sources.slice(-5).every(s => s.connected))
  synth.setPaused(true)
  assert.equal(context.connectedNodes(), 0)
})

test('packaged music dips only around key cues, recovers smoothly and resets on pause', () => {
  const saved = globalThis.wx
  const music = new MusicContext()
  globalThis.wx = { createInnerAudioContext: () => music }
  try {
    const context = new AudioContextFake()
    const synth = new Synth(() => context)
    synth.unlock()
    const tick = time => {
      context.currentTime = music.currentTime = time
      synth.update(time, true)
    }
    tick(0)
    const level = music.volume
    synth.shoot()
    synth.explosion(72)
    tick(0.1)
    assert.equal(music.volume, level)
    synth.cue('warning')
    tick(0.12)
    const attack = music.volume
    tick(0.19)
    const dipped = music.volume
    assert.ok(0 < dipped && dipped < attack && attack < level)
    tick(0.42)
    tick(0.5)
    assert.ok(dipped < music.volume && music.volume < level)
    tick(0.9)
    assert.equal(music.volume, level)
    assert.equal(music.playCount, 1)
    synth.cue('death')
    tick(1)
    assert.ok(music.volume < level)
    synth.setPaused(true)
    assert.equal(music.volume, 0)
    synth.setPaused(false)
    tick(1.1)
    assert.equal(music.volume, level)
  } finally {
    globalThis.wx = saved
  }
})

test('a dense burst of impacts leaves room for the soundtrack and reuses the softened tail', () => {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  for (const t of [0, 0.035, 0.065, 0.09, 0.13]) {
    context.currentTime = t
    synth.cue('hit')
  }
  assert.equal(context.sources.length, 3)
  const [a, b, c] = context.gains.map(g => g.gain.value)
  assert.ok(a > b && b > c)
  const buffer = context.sources[0].buffer
  assert.equal(buffer, context.sources[2].buffer)
  const pcm = buffer.getChannelData(0)
  assert.ok(buffer.duration >= 0.14 && buffer.duration <= 0.16)
  // An isolated contact breaks through the mix. Once another contact
  // overlaps, the quieter sustained-fire budget still applies.
  const peak = Math.max(...pcm.map(Math.abs))
  const rms = Math.sqrt(pcm.reduce((n, x) => n + x * x, 0) / pcm.length)
  assert.ok(peak * a > 0.03 && peak * a < 0.035)
  assert.ok(peak * b < 0.025 && rms * b < 0.0065)
})

test('positional shots have equal total power across centre and across partial stereo adapters', () => {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  const start = pan => {
    context.currentTime += 1
    synth.shoot(1, 'bullet', pan)
    return context.gains.at(-1).gain.value
  }
  const mono = start(0.45)
  context.createStereoPanner = () => Object.assign(new AudioNodeFake(), { pan: { value: 0 } })
  const centre = start(0)
  assert.equal(centre, mono)
  for (const pos of [-0.63, -0.026, 0.026, 0.63]) {
    assert.ok(Math.abs(start(pos) ** 2 - 2 * centre ** 2) < 1e-9)
  }
  context.createStereoPanner = () => { throw Error('panning unavailable') }
  assert.equal(start(0.45), mono)
})

test('counter flybys cross in both directions and never fabricate width for vertical passes', () => {
  const context = new AudioContextFake()
  const points = []
  context.createStereoPanner = () => Object.assign(new AudioNodeFake(), { pan: {
    setValueAtTime: value => points.push(value),
    linearRampToValueAtTime: value => points.push(value)
  } })
  const synth = new Synth(() => context)
  synth.unlock()
  for (const pan of [-0.62, 0.62, Math.cos(Math.PI / 2)]) {
    context.currentTime += 1
    synth.cue('counter', 0, pan)
  }
  assert.deepEqual(points, [-0.62, 0.62, 0.62, -0.62])
  assert.equal(context.sources.length, 3)
})

test('directional effects route through bounded panners and release on natural end or pause', () => {
  const context = new AudioContextFake()
  const pans = []
  context.createStereoPanner = () => {
    const panner = Object.assign(new AudioNodeFake(), { pan: { value: 0 } })
    pans.push(panner)
    return panner
  }
  const synth = new Synth(() => context)
  synth.unlock()
  synth.shoot(1, 'bullet', -0.24)
  synth.explosion(36, 1.5)
  synth.cue('lockOn')
  assert.deepEqual(pans.map(node => node.pan.value), [-0.24, 0.72])
  assert.ok(pans.every(node => node.connected))
  context.sources[0].end()
  assert.ok(!pans[0].connected && pans[1].connected)
  synth.setPaused(true)
  assert.ok(pans.every(node => !node.connected))
  assert.equal(context.connectedNodes(), 0)
})

test('missing and failing stereo adapters preserve centered combat playback', () => {
  for (const adapter of [undefined, () => { throw new Error('unavailable') }]) {
    const context = new AudioContextFake()
    context.createStereoPanner = adapter
    const synth = new Synth(() => context)
    synth.unlock()
    synth.cue('hive', 0, -0.4)
    assert.equal(context.connectedNodes(), 2)
    context.sources[0].end()
    assert.equal(context.connectedNodes(), 0)
  }
})

test('lock-on ducks incoming gunfire, preserves the strike and releases on time or pause', async () => {
  const context = new AudioContextFake()
  const synth = new Synth(() => context)
  synth.unlock()
  synth.cue('lockOn')
  synth.shoot()
  synth.cue('strike')
  assert.ok(context.gains[1].gain.value < 0.04)
  assert.equal(context.gains[2].gain.value, 0.069)
  context.currentTime = 0.6
  synth.shoot()
  assert.equal(context.gains.at(-1).gain.value, 0.055)
  synth.cue('damage', 1)
  synth.setPaused(true)
  synth.setPaused(false)
  await settleTransitions()
  assert.equal(context.state, 'running')
  synth.shoot()
  assert.equal(context.gains.at(-1).gain.value, 0.055)
})

test('the air combat cuts decode into audible fragments and all are used by the release bank', t => {
  const { AIR_AUDIO } = require('../assets/scripts/air-audio-data.ts')
  const { BOSS_AUDIO } = require('../assets/scripts/boss-audio-data.ts')
  const { SOUND_BANK } = require('../assets/scripts/sound-bank.ts')
  const { SoundClip, decodeAirPcm } = require('../assets/scripts/combat-audio.ts')
  const used = new Set()
  const original = SoundClip.prototype.fragment
  t.mock.method(SoundClip.prototype, 'fragment', function (name, ...args) {
    if (name in AIR_AUDIO) used.add(name)
    return original.call(this, name, ...args)
  })
  for (const sound of Object.values(SOUND_BANK)) {
    for (let step = 0; step < sound.steps; step++) {
      for (let take = 0; take < sound.takes; take++) sound.render(step, take)
    }
  }
  assert.deepEqual([...used].sort(), Object.keys(AIR_AUDIO).sort())
  assert.equal(used.size, 15)
  for (const name of used) {
    assert.ok(!(name in BOSS_AUDIO), name)
    const data = decodeAirPcm(AIR_AUDIO[name])
    assert.equal(data[0], 0)
    assert.equal(data.at(-1), 0)
    assert.ok(data.every(v => Number.isFinite(v) && Math.abs(v) < 1), name)
    const clip = new SoundClip(200)
    clip.fragment(name, 0, 200, 1, 1)
    const samples = clip.finish()
    assert.ok(samples.some(v => Math.abs(v) > 0.1), name)
  }
})

test('the listening score exercises the actual mixer through a sustained run and boss defeat', () => {
  const { airSequence } = require('../scripts/audition-air.js')
  const { chapters, duration, events } = airSequence()
  const context = new AudioContextFake()
  const music = new MusicContext()
  const synth = new Synth(() => context, () => 0, { createInnerAudioContext: () => music })
  synth.unlock()
  const initial = music.volume
  let peak = 0
  for (const [ms, method, ...args] of events) {
    assert.ok(ms / 1000 >= context.currentTime && ms < duration)
    context.currentTime = music.currentTime = ms / 1000
    synth.update(music.currentTime, true)
    synth[method](...args)
    peak = Math.max(peak, context.connectedVoices())
    if (ms >= 13600 && ms < 18000) assert.equal(music.volume, initial)
    if (ms >= 18500 && ms < 19500) assert.ok(music.volume < initial)
  }
  assert.equal(chapters.length, 10)
  assert.equal(context.sources.length, events.length)
  assert.ok(peak > 1 && peak <= 16)
  assert.equal(events.filter(e => e[2] === 'enemyVolley').length, 1)
  assert.equal(events.at(-1)[3], 'victory')
  assert.ok(context.currentTime + context.sources.at(-1).buffer.duration <= duration / 1000)
})

test('the release bank audibly mixes all eight bundled ElevenLabs layers without losing their tails', t => {
  const { SoundClip } = require('../assets/scripts/combat-audio.ts')
  const { SPACE_AUDIO } = require('../assets/scripts/space-audio-data.ts')
  const { SOUND_BANK } = require('../assets/scripts/sound-bank.ts')
  const prompts = require('../scripts/space-sfx-prompts.json')
  assert.deepEqual(Object.keys(SPACE_AUDIO).sort(), Object.keys(prompts).sort())
  const original = SoundClip.prototype.texture
  const used = new Set()
  let muted = false
  let current
  t.mock.method(SoundClip.prototype, 'texture', function (name, start, gain) {
    if (muted) return
    current = name
    used.add(name)
    return original.call(this, name, start, gain)
  })
  for (const [cue, sound] of Object.entries(SOUND_BANK)) {
    current = null
    const pcm = sound.render(0)
    if (!current) continue
    const frames = Buffer.from(SPACE_AUDIO[current], 'base64').length / 2
    assert.ok(frames >= pcm.length, cue + ' needs a longer ' + current + ' sample')
    muted = true
    const dry = sound.render(0)
    muted = false
    assert.ok(pcm.some((sample, i) => Math.abs(sample - dry[i]) > 0.01), cue)
  }
  assert.deepEqual([...used].sort(), Object.keys(prompts).sort())
})

test('every boss has distinct, bounded PCM at every stage and a shorter enraged charge', () => {
  const { BOSS_NAMES } = require('../assets/scripts/boss-run.ts')
  const { BOSS_LEVELS, renderBoss } = require('../assets/scripts/boss-audio.ts')
  const kinds = Object.keys(BOSS_NAMES)
  for (const [cue, level] of Object.entries(BOSS_LEVELS)) {
    const previous = []
    for (const kind of kinds) {
      // Equal duration even across bosses with different attack cadences.
      const ms = cue === 'lockOn' ? 1400 : 610
      const pcm = renderBoss(kind, cue, ms, false)
      const label = kind + '/' + cue
      assert.equal(pcm[0], 0, label)
      assert.equal(pcm.at(-1), 0, label)
      assert.ok(pcm.every(x => Number.isFinite(x) && Math.abs(x) <= 0.75), label)
      const rms = Math.sqrt(pcm.reduce((a, b) => a + b * b, 0) / pcm.length)
      assert.ok(rms * level > 0.009 && rms * level < 0.032, label)
      for (const other of previous) {
        let energy = 0
        for (let i = 0; i < pcm.length; i++) energy += (pcm[i] - other[i]) ** 2
        assert.ok(Math.sqrt(energy / pcm.length) > 0.025, label)
      }
      previous.push(pcm)
      if (cue === 'lockOn') {
        const fast = renderBoss(kind, cue, 850, true)
        assert.equal(fast.length, Math.round(EFFECT_SAMPLE_RATE * 0.785), label)
        assert.equal(pcm.length, Math.round(EFFECT_SAMPLE_RATE * 1.335), label)
      }
      if (cue === 'strike') {
        assert.deepEqual(renderBoss(kind, cue, ms, false), pcm)
        assert.notDeepEqual(renderBoss(kind, cue, ms, true), pcm)
      }
    }
  }
})

test('the music trim follows track changes and a stagger releases the charge dip early', () => {
  const context = new AudioContextFake()
  const music = new MusicContext()
  const synth = new Synth(() => context, () => 0, {
    createInnerAudioContext: () => music,
    tracks: ['music/gravity-coin-alt.mp3', 'music/neon-vector-space.mp3']
  })
  synth.unlock()
  const tick = t => {
    context.currentTime = t
    synth.update(t, true)
  }
  tick(0)
  const first = music.volume
  synth.boss('siege', 'lockOn', 1.6)
  tick(0.1)
  assert.ok(Math.abs(music.volume / first - 0.6) < 1e-6)
  music.ended()
  const second = music.volume / 0.6
  assert.ok(Math.abs(20 * Math.log10(second / first) - 5.3) < 1e-6)
  tick(0.5)
  assert.equal(music.volume, second * 0.6)
  synth.cancelLock()
  assert.equal(context.connectedVoices(), 0)
  tick(0.87)
  assert.equal(music.volume, second)
  synth.shoot()
  assert.equal(context.gains.at(-1).gain.value, 0.055)
  synth.setPaused(true)
  assert.equal(music.volume, 0)
  synth.setPaused(false)
  assert.equal(music.volume, second)
})

test('a moving boss strike sweeps across stereo while alerts stay centered and cache keys preserve the boss', () => {
  const context = new AudioContextFake()
  const points = []
  context.createStereoPanner = () => Object.assign(new AudioNodeFake(), {
    pan: {
      value: 0,
      setValueAtTime: (value, time) => points.push([value, time]),
      linearRampToValueAtTime: (value, time) => points.push([value, time])
    }
  })
  const synth = new Synth(() => context)
  synth.unlock()
  synth.boss('mirror', 'lockOn', 1.32)
  assert.equal(points.length, 0)
  context.currentTime = 1.32
  synth.boss('mirror', 'strike', 0.46, false, -0.15)
  assert.equal(points.length, 2)
  assert.equal(points[0][0], -0.72)
  assert.ok(points[1][0] > 0 && points[1][1] > points[0][1])
  const first = context.sources.at(-1).buffer
  context.currentTime += 2
  synth.boss('trace', 'strike', 0.46)
  assert.notEqual(context.sources.at(-1).buffer, first)
  context.currentTime += 2
  synth.boss('mirror', 'strike', 0.46)
  assert.equal(context.sources.at(-1).buffer, first)
})

test('cannon tiers keep a strong onset and a short tail, with a second crack only on pass-through', () => {
  const { SOUND_BANK, IMPACT } = require('../assets/scripts/sound-bank.ts')
  function rms(pcm, fromMs, toMs) {
    const part = pcm.subarray(Math.round(fromMs * EFFECT_SAMPLE_RATE / 1000), Math.round(toMs * EFFECT_SAMPLE_RATE / 1000))
    return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
  }
  for (let i = 0; i < SOUND_BANK.bullet.steps; i++) {
    for (let take = 0; take < 3; take++) {
      const shot = SOUND_BANK.bullet.render(i, take)
      assert.ok(rms(shot, 0, 20) > 0.4)
      assert.ok(rms(shot, 100, 180) < 0.025)
    }
  }
  for (let take = 0; take < 3; take++) {
    const tails = ['smallBlast', 'mediumBlast', 'largeBlast'].map(name => {
      const blast = SOUND_BANK[name].render(0, take)
      assert.equal(rms(blast, 0, 12), 0, name + ' must leave the contact transient clear')
      assert.ok(rms(blast, 19, 44) > 0.2)
      return rms(blast, 260, 405)
    })
    assert.ok(tails[0] < tails[1] && tails[1] < tails[2])
  }
  for (const surface of Object.values(IMPACT)) {
    const hit = SOUND_BANK.hit.render(surface)
    const exit = rms(hit, 25, 41)
    assert.ok(rms(hit, 0, 8) > 0.29)
    if (surface === IMPACT.pierce) assert.ok(exit > 0.3)
    else assert.ok(exit < 0.24)
  }
})

test('rapid pass-through feedback shares the hit budget and leaves music and boss priority intact', () => {
  const { IMPACT } = require('../assets/scripts/sound-bank.ts')
  const context = new AudioContextFake()
  const music = new MusicContext()
  const synth = new Synth(() => context, () => 0, { createInnerAudioContext: () => music })
  synth.unlock()
  const level = music.volume
  for (let i = 0; i < 30; i++) {
    context.currentTime = i * 0.056
    synth.update(context.currentTime, true)
    synth.shoot(5)
    const before = context.sources.length
    for (let n = 0; n < 6; n++) synth.cue('hit', i % 3 === 0 ? IMPACT.pierce : IMPACT.armor)
    assert.ok(context.sources.length <= before + 1)
    if (i % 3 === 0) assert.equal(context.sources.length, before + 1)
    assert.ok(context.connectedVoices() <= 7)
    assert.equal(music.volume, level)
  }
  const before = context.sources.length
  synth.boss('rail', 'lockOn', 1.52)
  assert.equal(context.sources.length, before + 1)
  synth.update(context.currentTime + 0.05, true)
  assert.ok(music.volume < level)
})

test('critical hit ticks transpose by a fifth of the base rate without extending voices or stacking pellets', () => {
  const report = (pitch, frozen = false) => {
    const context = new AudioContextFake()
    const source = context.createBufferSource.bind(context)
    context.createBufferSource = () => Object.assign(source(), {
      playbackRate: frozen ? Object.freeze({ value: 1 }) : { value: 1 }
    })
    const synth = new Synth(() => context, () => assert.fail('impact must not consume the music RNG'))
    synth.unlock()
    for (let i = 0; i < 80; i++) synth.cue('hit', 1, 0, 'hit', pitch)
    assert.equal(context.sources.length, 1)
    const tick = context.sources[0]
    assert.equal(tick.stops[0], context.currentTime + tick.buffer.duration / tick.playbackRate.value)
    return tick.playbackRate.value
  }
  assert.equal(report(1.2), 1.2 * report(1))
  assert.equal(report(1.2, true), 1)
})
