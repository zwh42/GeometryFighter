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
  assert.ok(Math.max(...pcm.map(Math.abs)) * a < 0.025)
  assert.ok(Math.sqrt(pcm.reduce((n, x) => n + x * x, 0) / pcm.length) * a < 0.0065)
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
    const shot = SOUND_BANK.bullet.render(i)
    assert.ok(rms(shot, 0, 20) > 0.4)
    assert.ok(rms(shot, 100, 180) < 0.08)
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
