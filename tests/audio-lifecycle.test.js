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
    assert.equal(music.volume, 0.24)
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
  context.currentTime = 0.1
  synth.shoot(1)
  synth.explosion(12)
  assert.equal(context.sources[2].buffer, shot)
  assert.equal(context.sources[3].buffer, explosion)
  synth.setPaused(true)
  synth.shoot(1)
  synth.explosion(12)
  assert.equal(context.sources.length, 4)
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
    ...[12, 36, 65].map((count, size) => ({ play: () => synth.explosion(count), volume: 0.085 + size * 0.01, minimum: 0.4, maximum: 0.5 }))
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

test('each sound-bank variant renders audible, repeatable, click-free PCM with headroom', () => {
  const { SOUND_BANK } = require('../assets/scripts/sound-bank.ts')
  for (const [name, sound] of Object.entries(SOUND_BANK)) {
    for (let step = 0; step < sound.steps; step++) {
      const pcm = sound.render(step)
      const id = name + ':' + step
      assert.equal(pcm[0], 0, id)
      assert.equal(pcm.at(-1), 0, id)
      assert.ok(pcm.length < EFFECT_SAMPLE_RATE, id)
      assert.ok(pcm.every(s => Number.isFinite(s) && Math.abs(s) <= 0.75), id)
      const rms = Math.sqrt(pcm.reduce((sum, s) => sum + s * s, 0) / pcm.length)
      assert.ok(rms * sound.volume > 0.002, id)
      assert.deepEqual(sound.render(step), pcm, id)
    }
  }
})

test('consecutive shots vary playback rate on a shared buffer and honor actual tail lengths', () => {
  const context = new AudioContextFake()
  const makeSource = context.createBufferSource.bind(context)
  context.createBufferSource = () => Object.assign(makeSource(), { playbackRate: { value: 1 } })
  const synth = new Synth(() => context, () => assert.fail('shots must not consume the music RNG'))
  synth.unlock()
  synth.shoot()
  context.currentTime = 0.09
  synth.shoot()
  const [first, second] = context.sources
  assert.equal(first.buffer, second.buffer)
  assert.notEqual(first.playbackRate.value, second.playbackRate.value)
  assert.equal(second.stops[0], context.currentTime + second.buffer.duration / second.playbackRate.value)
  context.createBufferSource = () => Object.assign(makeSource(), { playbackRate: Object.freeze({ value: 1 }) })
  context.currentTime = 0.18
  synth.shoot()
  assert.equal(context.sources[2].stops[0], 0.18 + first.buffer.duration)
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
    synth.shoot()
    synth.explosion(72)
    tick(0.1)
    assert.equal(music.volume, 0.24)
    synth.cue('warning')
    tick(0.12)
    const attack = music.volume
    tick(0.19)
    const dipped = music.volume
    assert.ok(0 < dipped && dipped < attack && attack < 0.24)
    tick(0.42)
    tick(0.5)
    assert.ok(dipped < music.volume && music.volume < 0.24)
    tick(0.9)
    assert.equal(music.volume, 0.24)
    assert.equal(music.playCount, 1)
    synth.cue('death')
    tick(1)
    assert.ok(music.volume < 0.24)
    synth.setPaused(true)
    assert.equal(music.volume, 0)
    synth.setPaused(false)
    tick(1.1)
    assert.equal(music.volume, 0.24)
  } finally {
    globalThis.wx = saved
  }
})
