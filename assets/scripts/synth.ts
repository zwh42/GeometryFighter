import { BOSS_LEVELS, STRIKE_TRAVEL, renderBoss } from './boss-audio.ts'
import type { BossCue } from './boss-audio.ts'
import type { BeatState, BossKind, InnerAudioContext, MusicHost, ShotKind } from './core-types.ts'
import { BEATMAPS } from './beatmaps.ts'
import { EFFECT_SAMPLE_RATE, toneSamples } from './combat-audio.ts'
import { IMPACT, SOUND_BANK } from './sound-bank.ts'
import type { Cue } from './sound-bank.ts'
export type { BeatState, MusicHost } from './core-types.ts'

const MUSIC_NOTES = [110, 110, 164.81, 130.81, 110, 220, 146.83, 164.81] as const
const MUSIC_STEP_SECONDS = 0.36
const MUSIC_HISTORY_KEY = 'geometry-fighter-music-v1'
const MUSIC_VOLUME = 0.24
// Integrated LUFS of the shipped MP3s (FFmpeg ebur128). Match bgm.mp3
// without transcoding, shifting the beat map, or changing the music clock.
const TRACK_LUFS: Record<string, number> = {
  'music/bgm.mp3': -16.4,
  'music/grid-pressure.mp3': -14.7,
  'music/grid-runner-pulse.mp3': -14.5,
  'music/gravity-coin.mp3': -13.5,
  'music/gravity-coin-alt.mp3': -13.2,
  'music/violet-orbit.mp3': -15.4,
  'music/phosphor-pulse.mp3': -15.4,
  'music/amber-vector.mp3': -15.4,
  'music/emerald-current.mp3': -15.4,
  'music/magenta-reactor.mp3': -15.4,
  'music/cyan-phase-shift.mp3': -15.4,
  'music/pixel-surge.mp3': -15.4,
  'music/nebula-pursuit.mp3': -15.4,
  'music/neon-vector-space.mp3': -18.5,
  'music/neon-vector-space-alt.mp3': -18.5
}
export const MUSIC_TRACKS: readonly string[] = Object.keys(TRACK_LUFS)
const REFERENCE_LUFS = TRACK_LUFS['music/bgm.mp3']
const MUSIC_DIP = 0.4
const FOCUS_CUES = new Set<string>([
  'shieldBreak', 'damage', 'death', 'refit', 'counter', 'warning', 'arrival', 'strike', 'lockOn', 'exposed', 'phase', 'victory', 'supernova'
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
const MAX_CACHED_BUFFERS = 96
// Seven accents against three recorded takes give a 21-shot cycle. Neither
// the firing rhythm nor the music/gameplay random streams change.
const STRIKE_GROUPS = new Set(['shot', 'explosion', 'hit', 'block', 'lightning'])
const STRIKE_RATES = [1, 0.975, 1.017, 0.992, 1.032, 0.982, 1.009]
const SHOT_ACCENTS = [1, 0.85, 0.94, 0.82, 0.97, 0.86, 0.91]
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

function loadMusicHistory(host?: MusicHost): MusicHistory {
  try {
    const raw = host?.getStorageSync?.(MUSIC_HISTORY_KEY)
    const saved = raw && JSON.parse(raw)
    if (typeof saved?.opening === 'string' && Array.isArray(saved.played)) {
      // Paths survive catalog reordering. New tracks are immediately eligible.
      const played = saved.played.filter((path: string) => (host?.tracks ?? MUSIC_TRACKS).includes(path))
      return { opening: saved.opening, played: [...new Set<string>(played)] }
    }
  } catch { /* Storage may be unavailable or contain invalid JSON. */ }
  return { opening: '', played: [] }
}

interface Voice {
  readonly source: AudioBufferSourceNode
  readonly gain: GainNode
  readonly panner: StereoPannerNode | null
  readonly end: number
  readonly volume: number
  readonly group: string
  readonly important: boolean
}

// Pitch variation is optional on mini-game adapters with read-only playback rates.
function varyPlayback(source: AudioBufferSourceNode, strike: number, pitch: number): number {
  try {
    const rate = source.playbackRate
    if (rate && typeof rate.value === 'number') {
      rate.value = STRIKE_RATES[strike] * pitch
      if (Number.isFinite(rate.value) && rate.value > 0) return rate.value
    }
  } catch { /* Play at the native rate. */ }
  return 1
}

// WeChat adapters may expose a partial Web Audio API. Fall back to the
// original mono route even when a panner factory exists but throws.
function connectOutput(context: AudioContext, gain: GainNode, pan: number, travel: number, duration: number): StereoPannerNode | null {
  let panner: StereoPannerNode | null = null
  if ((Math.abs(travel) > 0.025 || Math.abs(pan) > 0.025) && context.createStereoPanner) {
    try {
      panner = context.createStereoPanner()
      const bound = (value: number) => Math.max(-0.72, Math.min(0.72, value))
      const motion = panner.pan
      motion.value = bound(pan)
      if (travel && motion.linearRampToValueAtTime && motion.setValueAtTime) {
        const start = context.currentTime
        const side = pan < 0 ? -travel : travel
        motion.setValueAtTime(bound(pan + side), start)
        motion.linearRampToValueAtTime(bound(pan - side), start + duration * 0.79)
      }
      panner.connect(context.destination)
      gain.connect(panner)
      return panner
    } catch {
      panner?.disconnect?.()
    }
  }
  gain.connect(context.destination)
  return null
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
  private readonly musicHost?: MusicHost
  private musicPackageReady: boolean
  private musicUnlocked = false
  private musicHistory: MusicHistory | null = null
  private nextMusicTrackAt: number | null = null
  private trackEndObservable = false
  private musicPosition = 0
  private musicLevel = MUSIC_VOLUME
  private musicDip = 0
  private dipUntil = 0
  private focusUntil = 0
  private lockUntil = 0
  private lastRotateGuardAt = -Infinity
  private readonly beatScratch: { secondsPerBeat: number; nextBeatIn: number; nextBeatIndex: number } = {
    secondsPerBeat: MUSIC_STEP_SECONDS,
    nextBeatIn: MUSIC_STEP_SECONDS,
    nextBeatIndex: 0
  }
  private lastSynthTime: number | null = null
  private timeline = 0
  private launchUntil = 0
  private paused = false
  private contextTransitionPending = false
  private readonly voices: Voice[] = []
  private readonly buffers = new Map<string, AudioBuffer>()
  private readonly lastTones = new Map<string, { time: number; volume: number; strike: number }>()
  private beat: BeatState | null = null
  private nextBeat = 0
  private beatStep = 0

  constructor(contextFactory: AudioContextFactory = createAudioContext, random: RandomSource = Math.random, platform: MusicHost | undefined = globalThis.wx) {
    this.contextFactory = contextFactory
    this.random = random
    this.musicHost = platform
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
    const { played, opening } = this.musicHistory ?? loadMusicHistory(this.musicHost)
    const tracks = this.musicHost?.tracks ?? MUSIC_TRACKS
    let choices = tracks.filter(track => !played.includes(track))
    const newRound = choices.length === 0
    if (newRound) {
      // Change the order at the round boundary and never replay the last song.
      choices = tracks.filter(track => (tracks.length < 3 || track !== played[0]) && (tracks.length === 1 || track !== played[played.length - 1]))
    }
    if (starting && choices.length > 1) {
      choices = choices.filter(track => track !== opening)
    } else if (!starting && choices.length === 2) {
      // A long session can span rounds. Don't leave its opener as the only
      // possible first song if the player closes the game after this track.
      if (choices.includes(opening)) choices = [opening]
    }
    const track = choices[Math.min(choices.length - 1, Math.floor(this.random() * choices.length))]
    const loudness = TRACK_LUFS[track] ?? REFERENCE_LUFS
    this.musicLevel = MUSIC_VOLUME * 10 ** ((REFERENCE_LUFS - loudness) / 20)
    music.src = track
    music.volume = this.musicLevel * (1 - this.musicDip)
    this.musicPosition = 0
    music.play?.()
    this.musicHistory = { opening: starting ? track : opening, played: newRound ? [track] : [...played, track] }
    try {
      this.musicHost?.setStorageSync?.(MUSIC_HISTORY_KEY, JSON.stringify(this.musicHistory))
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
    const platform = this.musicHost
    if (this.paused || !this.musicUnlocked || !this.musicPackageReady || this.music || !platform?.createInnerAudioContext) return
    try {
      const music = platform.createInnerAudioContext()
      if (!music.play) return
      // Tracks play through in full; rotation happens at the natural end.
      music.loop = false
      music.autoplay = false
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
      this.focusUntil = this.dipUntil = this.lockUntil = 0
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
      this.launchUntil = 0
      this.musicDip = this.dipUntil = this.focusUntil = this.lockUntil = 0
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
        music.volume = this.musicLevel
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
        if (this.paused !== paused) this.syncContextState()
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
    if (this.launchUntil) {
      if (!active || time >= this.launchUntil) this.launchUntil = 0
      else if (this.effectContext()) this.cue('launch')
    }
    if (this.music) {
      // Ease the backing track down for short, consequential cues, then let
      // it recover over 320 ms. Ordinary shots and kills never pump the mix.
      const dip = time < Math.max(this.dipUntil, this.lockUntil)
        ? Math.min(MUSIC_DIP, this.musicDip + step * MUSIC_DIP / 0.045)
        : Math.max(0, this.musicDip - step * MUSIC_DIP / 0.32)
      if (dip !== this.musicDip) {
        this.musicDip = dip
        this.music.volume = this.musicLevel * (1 - dip)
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
    const key = track.startsWith('music/') ? track.slice(6) : track
    const beatmap = BEATMAPS[key]
    if (!beatmap) return null
    const secondsPerBeat = 60 / beatmap.bpm
    const nextBeatIndex = Math.floor((this.musicPosition - beatmap.offset) / secondsPerBeat) + 1 + BEAT_INDEX_BASE
    const nextBeatAt = beatmap.offset + (nextBeatIndex - BEAT_INDEX_BASE) * secondsPerBeat
    this.beatScratch.secondsPerBeat = secondsPerBeat
    this.beatScratch.nextBeatIn = Math.max(0, nextBeatAt - this.musicPosition)
    this.beatScratch.nextBeatIndex = nextBeatIndex
    return this.beatScratch
  }

  boss(kind: BossKind, cue: BossCue, seconds = 0, enraged = false, pan = 0): void {
    const ms = cue === 'lockOn' ? Math.round(Math.max(0.85, seconds) * 1000) :
      cue === 'strike' ? Math.round(Math.max(0.3, seconds) * 1000) : 0
    const key = `boss:${kind}:${cue}:${ms}:${Number(enraged)}`
    this.playEffect(key, () => renderBoss(kind, cue, ms, enraged), BOSS_LEVELS[cue], true, cue, 0.16,
      pan, cue === 'strike' ? STRIKE_TRAVEL[kind] : 0)
  }

  // A stagger, split or defeat can interrupt a charge before the last pulse.
  cancelLock(): void {
    this.lockUntil = 0
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const voice = this.voices[i]
      if (voice.group !== 'lockOn') continue
      const level = voice.gain.gain
      if (this.context && level.linearRampToValueAtTime && level.setValueAtTime) {
        try {
          const now = this.context.currentTime
          level.setValueAtTime(level.value, now)
          level.linearRampToValueAtTime(0, now + 0.012)
          voice.source.stop(now + 0.013)
          continue
        } catch { /* Some adapters cannot reschedule stop. */ }
      }
      this.releaseVoice(voice, true)
    }
  }

  shoot(power = 1, kind: ShotKind = 'bullet', pan = 0): void {
    this.cue(kind, power - 1, pan, 'shot')
  }

  explosion(count = 1, pan = 0): void {
    const name = count >= 65 ? 'largeBlast' : count >= 36 ? 'mediumBlast' : 'smallBlast'
    this.cue(name, 0, pan, 'explosion')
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

  cue(name: Cue, step = 0, pan = 0, group: Cue | 'shot' | 'explosion' = name, pitch = 1): void {
    // Auto-start can precede the first gesture and WebAudio resume. Keep
    // only the takeoff, and only while the opening control hint is on screen.
    if (name === 'launch') {
      this.launchUntil = !this.paused && !this.effectContext() ? this.timeline + 2.5 : 0
      if (this.launchUntil) return
    }
    const sound = SOUND_BANK[name]
    const variant = Math.max(0, Math.min(sound.steps - 1, Math.floor(step)))
    const important = group !== 'shot' && group !== 'explosion' && sound.volume >= IMPORTANT_VOLUME
    // A real pass-through should survive a nearby ordinary hit. The two
    // events still share one voice group and cannot stack on the same frame.
    const cooldown = name === 'hit' && variant === IMPACT.pierce ? 0.04 : sound.cooldown
    const travel = name === 'counter' ? pan : name === 'boost' ? 0.39 : name === 'shear' ? 0.34 : 0
    this.playEffect(`${name}:${variant}`, take => sound.render(variant, take), sound.volume, important, group, cooldown,
      name === 'counter' ? 0 : pan, travel, sound.takes, pitch)
  }

  tone(frequency: number, duration: number, volume: number, type: OscillatorType, slide = 1): void {
    const important = volume >= IMPORTANT_VOLUME
    const key = `tone:${frequency}:${duration}:${type}:${slide}`
    this.playEffect(key, () => toneSamples(frequency, duration, type, slide), volume, important,
      `${important ? 'important' : 'effect'}:${type}`, important ? IMPORTANT_COOLDOWN_SECONDS : EFFECT_COOLDOWN_SECONDS)
  }

  private effectContext(): AudioContext | null {
    const context = this.context
    return !this.paused && this.musicUnlocked && context && (!context.state || context.state === 'running') ? context : null
  }

  private playEffect(key: string, render: (take: number) => Float32Array, volume: number, important: boolean, group: string, cooldown: number, pan = 0, travel = 0, takes = 1, pitch = 1): void {
    const context = this.effectContext()
    if (!context) return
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
      const strike = previous ? previous.strike + 1 : 0
      const take = strike % takes
      if (take) key += '#' + take
      let buffer = this.buffers.get(key)
      if (buffer) {
        this.buffers.delete(key)
        this.buffers.set(key, buffer)
      } else {
        const samples = render(take)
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
      const rate = STRIKE_GROUPS.has(group) ? varyPlayback(source, strike % STRIKE_RATES.length, pitch) : 1
      // Attenuate overlapping tails without changing the backing track.
      const overlapWeight = group === 'explosion' ? 0.55 : group === 'hit' ? 1.12 : group === 'shot' ? 0.45 : 0
      const room = important ? 1 : 1 / Math.sqrt(1 + Math.max(0, this.voices.length - 6) * 0.15)
      // Let gunfire return with the music rather than jumping by 6 dB on
      // the first shot after an alert. A zero deadline means no active dip.
      const release = Math.min(this.focusUntil ? eventTime - this.focusUntil : Infinity,
        this.lockUntil ? this.timeline - this.lockUntil : Infinity)
      const focus = important ? 1 : 0.49 + 0.51 * Math.min(1, Math.max(0, release / 0.23))
      // Preserve the leading shot. Let successive rounds breathe slightly
      // between accents, especially when the salvo interval drops below 60 ms.
      const accent = group === 'shot' && overlapping && key.startsWith('bullet:') ? SHOT_ACCENTS[strike % SHOT_ACCENTS.length] : 1
      const start = context.currentTime
      const end = start + buffer.duration / rate
      const panner = connectOutput(context, gain, pan, travel, end - start)
      // Direct mono routes at unity to both speakers. StereoPanner splits
      // the same power across them, which otherwise drops 3 dB off centre.
      const level = (panner ? Math.SQRT2 : 1) * volume * room * focus * accent / Math.sqrt(1 + overlapWeight * overlapping)
      voice = { source, gain, panner, end, volume: level, group, important }
      this.voices.push(voice)
      const activeVoice = voice
      source.onended = () => this.releaseVoice(activeVoice, false)
      gain.gain.value = level
      source.connect(gain)
      source.start(start)
      source.stop(end)
      if (FOCUS_CUES.has(group)) {
        // Hold through the charge and into the strike. Don't pump between
        // pulses. Ordinary attacks and kills never restart this envelope.
        if (group === 'lockOn' && key.startsWith('boss:')) {
          this.lockUntil = this.timeline + buffer.duration + 0.09
        } else {
          const hold = buffer.duration * 0.64
          this.focusUntil = Math.max(this.focusUntil, eventTime + hold)
          this.dipUntil = Math.max(this.dipUntil, this.timeline + hold)
        }
        for (const tail of this.voices) {
          if (tail.important || tail.volume === 0) continue
          const level = tail.gain.gain
          // Only lower existing tails. Leave partial mini-game adapters alone.
          try {
            if (level.value > tail.volume * 0.55) level.setTargetAtTime?.(tail.volume * 0.55, start, 0.009)
          } catch { /* Incoming voices are already attenuated. */ }
        }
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
    voice.panner?.disconnect?.()
  }
}
