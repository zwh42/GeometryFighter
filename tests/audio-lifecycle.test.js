'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Synth } = require('../assets/scripts/synth.ts')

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
  assert.equal(context.oscillators.length, 1)
  assert.equal(context.connectedVoices(), 0)
  assert.equal(context.oscillators[0].stops.at(-1), 0)
  assert.equal(context.oscillators[0].onended, null)
  synth.setPaused(false)
  await settleTransitions()
  assert.equal(context.state, 'running')
  synth.update(1000, true)
  assert.deepEqual(synth.beatSnapshot(), beforePause)
  assert.equal(context.oscillators.length, 1)
  context.currentTime = 0.27
  synth.update(1000.27, true)
  assert.equal(context.oscillators.length, 2)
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
  assert.equal(context.oscillators.length, 16)
  for (let index = 0; index < 4; index += 1) {
    context.currentTime += 0.03
    synth.tone(760, 10, 0.05, 'sine')
  }
  assert.equal(context.connectedVoices(), 20)
  synth.tone(210, 0.42, 0.1, 'sawtooth')
  assert.equal(context.connectedVoices(), 20)
  assert.equal(context.oscillators.at(-1).frequency.value, 210)
  assert.equal(context.gains.at(-1).gain.value, 0.1)
  assert.equal(context.connectedNodes(), 40)
  for (const oscillator of context.oscillators) oscillator.end()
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
  assert.ok(context.oscillators.slice(0, -1).every(oscillator => oscillator.onended === null))
  assert.equal(context.connectedNodes(), 2)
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
    this.oscillators = []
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

  createOscillator() {
    const oscillator = new AudioNodeFake()
    oscillator.frequency = new AudioParamFake()
    oscillator.stops = []
    oscillator.start = () => {}
    oscillator.stop = time => { oscillator.stops.push(time ?? this.currentTime) }
    oscillator.end = () => { if (oscillator.onended) oscillator.onended() }
    this.oscillators.push(oscillator)
    return oscillator
  }

  createGain() {
    const gain = new AudioNodeFake()
    gain.gain = new AudioParamFake()
    this.gains.push(gain)
    return gain
  }

  connectedVoices() { return this.oscillators.filter(node => node.connected).length }
  connectedNodes() { return [...this.oscillators, ...this.gains].filter(node => node.connected).length }
}

class AudioNodeFake {
  constructor() { this.connected = false }
  connect() { this.connected = true }
  disconnect() { this.connected = false }
}

class AudioParamFake {
  setValueAtTime(value) { this.value = value }
  exponentialRampToValueAtTime() {}
}
