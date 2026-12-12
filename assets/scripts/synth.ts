import { BEATMAPS } from './beatmaps.ts'
import { EFFECT_SAMPLE_RATE, toneSamples } from './combat-audio.ts'
import type { ShotKind } from './simulation.ts'
import { SOUND_BANK } from './sound-bank.ts'
import type { Cue } from './sound-bank.ts'

const MUSIC_NOTES = [110, 110, 164.81, 130.81, 110, 220, 146.83, 164.81] as const
const MUSIC_STEP_SECONDS = 0.36
// The WeChat builder copies these same paths into the music subpackage.
export const MUSIC_TRACKS: readonly string[] = [
  'music/bgm.mp3',
  'music/grid-pressure.mp3',
  'music/grid-runner-pulse.mp3',
  'music/gravity-coin.mp3',
  'music/gravity-coin-alt.mp3',
  'music/violet-orbit.mp3',
  'music/phosphor-pulse.mp3',
  'music/amber-vector.mp3',
  'music/emerald-current.mp3',
  'music/magenta-reactor.mp3',
  'music/cyan-phase-shift.mp3',
  'music/pixel-surge.mp3',
  'music/nebula-pursuit.mp3',
  'music/neon-vector-space.mp3',
  'music/neon-vector-space-alt.mp3'
]
const MUSIC_HISTORY_KEY = 'geometry-fighter-music-v1'
const MUSIC_VOLUME = 0.24
const MUSIC_DIP = 0.085
const FOCUS_CUES = new Set<string>([
  'shieldBreak', 'damage', 'death', 'refit', 'counter', 'warning', 'exposed', 'phase', 'victory', 'supernova'
])
// Fallback rotation for environments that expose neither onEnded nor duration;
// every observable InnerAudioContext rotates at the natural track end instead.
const MUSIC_FALLBACK_ROTATION_SECONDS = 60
const MUSIC_REROTATE_GUARD_SECONDS = 1
// Re-anchor the integrated music clock onto currentTime readings once they
// drift apart by more than this; absorbs play() buffering delay, coarse
// update granularity, and slow clock drift.
const BEAT_SNAP_SECONDS = 0.12
// Keeps beat indices positive so a simple % 4 still identifies downbeats.
const BEAT_INDEX_BASE = 4096
const MAX_CACHED_BUFFERS = 48
// Slight variations on repeated transients without duplicating PCM or advancing the music RNG.
const STRIKE_GROUPS = new Set(['shot', 'explosion', 'hit', 'block', 'lightning'])
const STRIKE_RATES = [1, 0.975, 1.017, 0.992, 1.032, 0.982, 1.009]
const MAX_VOICES = 20
const EFFECT_VOICES = 16
const IMPORTANT_VOLUME = 0.05
const EFFECT_COOLDOWN_SECONDS = 0.012
const IMPORTANT_COOLDOWN_SECONDS = 0.025

export type AudioContextFactory = () => AudioContext | null
export type RandomSource = () => number

interface MusicHistory {
  readonly opening: string
  readonly played: readonly string[]
}

function loadMusicHistory(): MusicHistory {
  try {
    const raw = globalThis.wx?.getStorageSync?.(MUSIC_HISTORY_KEY)
    const saved = raw && JSON.parse(raw)
    if (typeof saved?.opening === 'string' && Array.isArray(saved.played)) {
      // Paths survive catalog reordering. New tracks are immediately eligible.
      const played = saved.played.filter((path: string) => MUSIC_TRACKS.includes(path))
      return { opening: saved.opening, played: [...new Set<string>(played)] }
    }
  } catch { /* Storage may be unavailable or contain invalid JSON. */ }
  return { opening: '', played: [] }
}

export interface BeatState {
  readonly secondsPerBeat: number
  readonly nextBeatIn: number
  // Index of the upcoming beat boundary; index % 4 === 0 marks a downbeat.
  readonly nextBeatIndex: number
}

interface InnerAudioContext {
  loop: boolean
  autoplay: boolean
  volume: number
  src: string
  play?(): void
  pause?(): void
  readonly currentTime?: number
  readonly duration?: number
  onEnded?(callback: () => void): void
}

interface Voice {
  readonly source: AudioBufferSourceNode
  readonly gain: GainNode
  readonly end: number
  readonly volume: number
  readonly group: string
  readonly important: boolean
}

// Pitch variation is optional on mini-game adapters with read-only playback rates.
function varyPlayback(source: AudioBufferSourceNode, strike: number): number {
  try {
    const rate = source.playbackRate
    if (rate && typeof rate.value === 'number') {
      rate.value = STRIKE_RATES[strike]
      if (Number.isFinite(rate.value) && rate.value > 0) return rate.value
    }
  } catch { /* Play at the native rate. */ }
  return 1
}

function createAudioContext(): AudioContext | null {
  const platform = globalThis.wx
  if (platform?.createWebAudioContext) return platform.createWebAudioContext()
  if (typeof globalThis.AudioContext !== 'undefined') return new globalThis.AudioContext()
  return null
}

export class Synth {
  private context: AudioContext | null = null
  private music: InnerAudioContext | null = null
  private readonly contextFactory: AudioContextFactory
  private readonly random: RandomSource
  private musicPackageReady: boolean
  private musicUnlocked = false
  private musicHistory: MusicHistory | null = null
  private nextMusicTrackAt: number | null = null
  private trackEndObservable = false
  private musicPosition = 0
  private musicDip = 0
  private dipUntil = 0
  private lastRotateGuardAt = -Infinity
  private lastSynthTime: number | null = null
  private timeline = 0
  private paused = false
  private contextTransitionPending = false
  private readonly voices: Voice[] = []
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly lastTones = new Map<string, { time: number; volume: number; strike: number }>()
  private beat: BeatState | null = null
  private nextBeat = 0
  private beatStep = 0

  constructor(contextFactory: AudioContextFactory = createAudioContext, random: RandomSource = Math.random) {
    this.contextFactory = contextFactory
    this.random = random
    const platform = globalThis.wx
    this.musicPackageReady = !platform?.loadSubpackage
    platform?.loadSubpackage?.({
      name: 'music',
      success: () => {
        this.musicPackageReady = true
        this.startMusic()
      }
    })
  }

  private playNextTrack(music: InnerAudioContext): void {
    const starting = this.musicHistory === null
    const { played, opening } = this.musicHistory ?? loadMusicHistory()
    let choices = MUSIC_TRACKS.filter(track => !played.includes(track))
    const newRound = choices.length === 0
    if (newRound) {
      // Change the order at the round boundary and never replay the last song.
      choices = MUSIC_TRACKS.filter(track => track !== played[0] && track !== played[played.length - 1])
    }
    if (starting && choices.length > 1) {
      choices = choices.filter(track => track !== opening)
    } else if (!starting && choices.length === 2) {
      // A long session can span rounds. Don't leave its opener as the only
      // possible first song if the player closes the game after this track.
      if (choices.includes(opening)) choices = [opening]
    }
    const track = choices[Math.min(choices.length - 1, Math.floor(this.random() * choices.length))]
    music.src = track
    this.musicPosition = 0
    music.play?.()
    this.musicHistory = { opening: starting ? track : opening, played: newRound ? [track] : [...played, track] }
    try {
      globalThis.wx?.setStorageSync?.(MUSIC_HISTORY_KEY, JSON.stringify(this.musicHistory))
    } catch { /* Keep shuffling in memory if the cache is full. */ }
  }

  private rotateMusic(): void {
    const music = this.music
    if (this.paused || !music?.play) return
    const now = this.timeline
    if (now - this.lastRotateGuardAt < MUSIC_REROTATE_GUARD_SECONDS) return
    this.lastRotateGuardAt = now
    this.playNextTrack(music)
  }

  private startMusic(): void {
    const platform = globalThis.wx
    if (this.paused || !this.musicUnlocked || !this.musicPackageReady || this.music || !platform?.createInnerAudioContext) return
    try {
      const music = platform.createInnerAudioContext()
      if (!music.play) return
      // Tracks play through in full; rotation happens at the natural end.
      music.loop = false
      music.autoplay = false
      music.volume = MUSIC_VOLUME
      this.trackEndObservable = typeof music.onEnded === 'function' || typeof music.duration === 'number'
      if (typeof music.onEnded === 'function') music.onEnded(() => this.rotateMusic())
      this.music = music
      this.nextMusicTrackAt = null
      this.playNextTrack(music)
    } catch (error) {
      this.music = null
      if (!(error instanceof Error)) throw error
    }
  }

  unlock(): void {
    this.musicUnlocked = true
    if (this.paused) return
    this.startMusic()
    if (!this.context || this.context.state === 'closed') {
      while (this.voices.length > 0) this.releaseVoice(this.voices[0], false)
      this.buffers.clear()
      this.lastTones.clear()
      try {
        this.context = this.contextFactory()
      } catch {
        this.context = null
      }
    }
    this.syncContextState()
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return
    this.paused = paused
    // The first resumed frame establishes a new wall-clock anchor. Music and
    // beat deadlines stay on the timeline that advances only while audible.
    this.lastSynthTime = null
    if (paused) {
      this.beat = null
      this.musicDip = this.dipUntil = 0
      if (this.music) {
        this.music.pause?.()
        this.music.volume = 0
      }
      while (this.voices.length > 0) this.releaseVoice(this.voices[0], true)
      this.lastTones.clear()
      this.syncContextState()
    } else if (this.musicUnlocked) {
      const music = this.music
      this.unlock()
      if (music) {
        music.volume = MUSIC_VOLUME
        music.play?.()
      }
    }
  }

  private syncContextState(): void {
    const context = this.context
    if (!context || context.state === 'closed' || this.contextTransitionPending) return
    const paused = this.paused
    if (context.state === (paused ? 'suspended' : 'running')) return
    const transition = paused ? context.suspend : context.resume
    if (typeof transition !== 'function') return
    this.contextTransitionPending = true
    // Serialize rapid hide/show transitions so a late suspend cannot leave a
    // foreground game silent. Autoplay rejection is retried on the next gesture.
    try {
      void Promise.resolve(transition.call(context)).then(() => {
        this.contextTransitionPending = false
        if (this.paused !== paused) this.syncContextState()
      }, () => {
        this.contextTransitionPending = false
      })
    } catch {
      this.contextTransitionPending = false
    }
  }

  update(time: number, active: boolean): void {
    if (this.paused) return
    const step = this.lastSynthTime === null ? 0 : Math.max(0, time - this.lastSynthTime)
    this.lastSynthTime = time
    this.timeline += step
    time = this.timeline
    if (this.music) {
      // Ease the backing track down for short, consequential cues, then let
      // it recover over 320 ms. Ordinary shots and kills never pump the mix.
      const dip = time < this.dipUntil
        ? Math.min(MUSIC_DIP, this.musicDip + step * MUSIC_DIP / 0.045)
        : Math.max(0, this.musicDip - step * MUSIC_DIP / 0.32)
      if (dip !== this.musicDip) {
        this.musicDip = dip
        this.music.volume = MUSIC_VOLUME - dip
      }
      this.musicPosition += step
      const observed = this.music.currentTime
      if (
        typeof observed === 'number' &&
        Number.isFinite(observed) &&
        observed >= 0 &&
        Math.abs(observed - this.musicPosition) > BEAT_SNAP_SECONDS
      ) {
        this.musicPosition = observed
      }
      if (this.trackEndObservable) {
        const duration = this.music.duration
        const endPosition = typeof observed === 'number' && Number.isFinite(observed) && observed >= 0 ? observed : this.musicPosition
        if (typeof this.music.onEnded !== 'function' && typeof duration === 'number' && duration > 0 && endPosition >= duration) {
          this.rotateMusic()
        }
      } else {
        if (this.nextMusicTrackAt === null) this.nextMusicTrackAt = time + MUSIC_FALLBACK_ROTATION_SECONDS
        while (time >= this.nextMusicTrackAt) {
          this.rotateMusic()
          this.nextMusicTrackAt += MUSIC_FALLBACK_ROTATION_SECONDS
        }
      }
      this.beat = this.beatFromMusic()
      this.nextBeat = time
      return
    }
    if (!active || !this.context) {
      this.nextBeat = time
      this.beat = null
      return
    }
    if (time < this.nextBeat) {
      this.beat = {
        secondsPerBeat: MUSIC_STEP_SECONDS,
        nextBeatIn: this.nextBeat - time,
        nextBeatIndex: this.beatStep
      }
      return
    }
    const frequency = MUSIC_NOTES[this.beatStep % MUSIC_NOTES.length]
    this.tone(frequency, 0.16, 0.045, 'triangle', 0.72)
    this.beatStep += 1
    this.nextBeat = time + MUSIC_STEP_SECONDS
    this.beat = {
      secondsPerBeat: MUSIC_STEP_SECONDS,
      nextBeatIn: MUSIC_STEP_SECONDS,
      nextBeatIndex: this.beatStep
    }
  }

  beatSnapshot(): BeatState | null {
    return this.beat
  }

  private beatFromMusic(): BeatState | null {
    const played = this.musicHistory?.played
    const track = played?.[played.length - 1]
    if (!track) return null
    const beatmap = BEATMAPS[track.replace(/^music\//, '')]
    if (!beatmap) return null
    const secondsPerBeat = 60 / beatmap.bpm
    const nextBeatIndex = Math.floor((this.musicPosition - beatmap.offset) / secondsPerBeat) + 1 + BEAT_INDEX_BASE
    const nextBeatAt = beatmap.offset + (nextBeatIndex - BEAT_INDEX_BASE) * secondsPerBeat
    return {
      secondsPerBeat,
      nextBeatIn: Math.max(0, nextBeatAt - this.musicPosition),
      nextBeatIndex
    }
  }

  shoot(power = 1, kind: ShotKind = 'bullet'): void {
    this.cue(kind, power - 1, 'shot')
  }

  explosion(count = 1): void {
    const name = count >= 65 ? 'largeBlast' : count >= 36 ? 'mediumBlast' : 'smallBlast'
    this.cue(name, 0, 'explosion')
  }

  geomPickup(streak = 1): void {
    this.cue('geom', streak - 1)
  }

  gateBlast(kills = 1): void {
    this.explosion(80)
    this.tone(180 + Math.min(18, kills) * 22, 0.28, 0.085, 'sawtooth', 0.42)
    this.tone(520 + Math.min(12, kills) * 45, 0.22, 0.06, 'triangle', 1.65)
  }

  supernova(): void {
    this.cue('supernova')
  }

  cue(name: Cue, step = 0, group: Cue | 'shot' | 'explosion' = name): void {
    const sound = SOUND_BANK[name]
    const variant = Math.max(0, Math.min(sound.steps - 1, Math.floor(step)))
    const important = group !== 'shot' && group !== 'explosion' && sound.volume >= IMPORTANT_VOLUME
    this.playEffect(`${name}:${variant}`, () => sound.render(variant), sound.volume, important, group, sound.cooldown)
  }

  tone(frequency: number, duration: number, volume: number, type: OscillatorType, slide = 1): void {
    const important = volume >= IMPORTANT_VOLUME
    const key = `tone:${frequency}:${duration}:${type}:${slide}`
    this.playEffect(key, () => toneSamples(frequency, duration, type, slide), volume, important,
      `${important ? 'important' : 'effect'}:${type}`, important ? IMPORTANT_COOLDOWN_SECONDS : EFFECT_COOLDOWN_SECONDS)
  }

  private playEffect(key: string, render: () => Float32Array, volume: number, important: boolean, group: string, cooldown: number): void {
    const context = this.context
    if (this.paused || !this.musicUnlocked || !context || (context.state && context.state !== 'running')) return
    const now = context.currentTime
    const eventTime = Math.max(now, this.timeline)
    const previous = this.lastTones.get(group)
    if (previous && eventTime - previous.time < cooldown && volume <= previous.volume) return
    let overlapping = 0
    for (let index = this.voices.length - 1; index >= 0; index -= 1) {
      const voice = this.voices[index]
      if (voice.end <= now) this.releaseVoice(voice, false)
      else if (voice.group === group) overlapping++
    }
    if (!important && this.voices.length >= EFFECT_VOICES) return
    if (this.voices.length >= MAX_VOICES) {
      let quietest = this.voices[0]
      for (const voice of this.voices) {
        if (voice.important && !quietest.important) continue
        if (!voice.important && quietest.important || voice.volume < quietest.volume) quietest = voice
      }
      if (quietest.important && quietest.volume >= volume) return
      this.releaseVoice(quietest, true)
    }
    let source: AudioBufferSourceNode | null = null
    let gain: GainNode | null = null
    let voice: Voice | null = null
    try {
      let buffer = this.buffers.get(key)
      if (!buffer) {
        const samples = render()
        buffer = context.createBuffer(1, samples.length, EFFECT_SAMPLE_RATE)
        buffer.getChannelData(0).set(samples)
        if (this.buffers.size >= MAX_CACHED_BUFFERS) {
          const oldest = this.buffers.keys().next().value
          if (oldest !== undefined) this.buffers.delete(oldest)
        }
        this.buffers.set(key, buffer)
      }
      source = context.createBufferSource()
      gain = context.createGain()
      source.buffer = buffer
      const strike = previous ? (previous.strike + 1) % STRIKE_RATES.length : 0
      const rate = STRIKE_GROUPS.has(group) ? varyPlayback(source, strike) : 1
      // Keep successive explosions from drowning out the next player cue.
      const level = group === 'explosion' ? volume / Math.sqrt(1 + 0.45 * overlapping) : volume
      const start = context.currentTime
      const end = start + buffer.duration / rate
      voice = { source, gain, end, volume: level, group, important }
      this.voices.push(voice)
      const activeVoice = voice
      source.onended = () => this.releaseVoice(activeVoice, false)
      gain.gain.value = level
      source.connect(gain)
      gain.connect(context.destination)
      source.start(start)
      source.stop(end)
      if (this.music && FOCUS_CUES.has(group)) {
        this.dipUntil = Math.max(this.dipUntil, this.timeline + Math.min(0.45, buffer.duration * 0.65))
      }
      this.lastTones.set(group, { time: eventTime, volume, strike })
    } catch {
      if (voice) this.releaseVoice(voice, true)
      else {
        source?.disconnect?.()
        gain?.disconnect?.()
      }
    }
  }

  private releaseVoice(voice: Voice, stop: boolean): void {
    const index = this.voices.indexOf(voice)
    if (index < 0) return
    this.voices.splice(index, 1)
    voice.source.onended = null
    if (stop) {
      try { voice.source.stop() } catch { /* A failed or already ended source has nothing left to stop. */ }
    }
    voice.source.disconnect?.()
    voice.gain.disconnect?.()
  }
}
