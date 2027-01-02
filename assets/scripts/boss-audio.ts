import type { BossKind } from './core-types.ts'
import { SoundClip } from './combat-audio.ts'
import type { Fragment } from './combat-audio.ts'

export type BossCue = 'warning' | 'arrival' | 'lockOn' | 'strike' | 'phase' | 'victory'

// A gesture is replayed at different lengths during approach, charge and
// discharge. Time coordinates are fractions of the current gesture.
class Gesture {
  private readonly clip: SoundClip
  private readonly ms: number
  private readonly gain: number
  private readonly pitch: number

  constructor(clip: SoundClip, ms: number, gain: number, pitch: number) {
    this.clip = clip
    this.ms = ms
    this.gain = gain
    this.pitch = pitch
  }

  sample(name: Fragment, at: number, rate: number, gain = 1, width = 1): void {
    this.clip.fragment(name, at * this.ms, width * this.ms, rate * this.pitch, this.gain * gain)
  }

  engine(at: number, span: number, from: number, to: number, flutter: number, rise = 0.15): void {
    this.clip.drive(at * this.ms, span * this.ms, from * this.pitch, to * this.pitch, flutter, 0.62 * this.gain, rise)
  }

  arc(at: number, span: number, from: number, to: number, depth = 2): void {
    this.clip.ion(at * this.ms, span * this.ms, from * this.pitch, to * this.pitch, 1.43, depth, 0.63 * this.gain, 4)
  }

  clang(at: number, hz: number, span = 0.32): void {
    this.clip.bell(at * this.ms, span * this.ms, hz * this.pitch, this.gain * 0.57)
  }
}

// Each score follows the geometry of that boss's attack. Keep this exhaustive
// so a new boss cannot silently inherit another boss's voice.
const signatures: Record<BossKind, (g: Gesture) => void> = {
  scissors(g) {
    g.sample('blade', 0, 1.13)
    g.arc(0, 0.55, 1360, 167)
    g.sample('blade', 0.34, 0.74)
    g.arc(0.34, 0.65, 225, 1420)
  },
  rail(g) {
    g.sample('horn', 0, 0.66)
    g.engine(0, 1, 81, 46, 13)
    for (const t of [0.06, 0.18, 0.54, 0.66]) g.sample('snap', t, 0.61, 0.84, 0.19)
  },
  fan(g) {
    for (const t of [0, 0.23, 0.46]) {
      g.sample('pass', t, 1.35 - t, 0.83, 0.47)
      g.engine(t, 0.46, 129 + 195 * t, 68, 19)
    }
  },
  avalanche(g) {
    g.sample('blade', 0, 0.54)
    for (const t of [0, 0.12, 0.31, 0.39, 0.56, 0.77]) {
      g.sample('shard', t, 1.28 - t, 0.93, 0.24)
      g.clang(t, 1390 - t * 1030, 0.23)
    }
  },
  clock(g) {
    for (const t of [0, 0.25, 0.5, 0.75]) {
      g.sample('snap', t, t % 0.5 ? 1.18 : 0.74)
      g.clang(t, t % 0.5 ? 472 : 236, 0.25)
    }
    g.engine(0, 1, 62, 113, 4, 0.64)
  },
  web(g) {
    g.sample('howl', 0, 1.17, 0.7)
    for (const t of [0, 0.07, 0.27, 0.46, 0.52, 0.76]) {
      g.arc(t, 0.24, 910 - t * 440, 109, 5)
      g.sample('snap', t, 1.59, 0.78, 0.14)
    }
  },
  mirror(g) {
    g.sample('shard', 0, -0.86, 1, 0.48)
    g.arc(0, 0.5, 179, 985)
    g.sample('shard', 0.48, 0.86)
    g.arc(0.48, 0.52, 985, 179)
  },
  tide(g) {
    g.sample('howl', 0, 0.56)
    g.engine(0, 0.65, 48, 131, 6, 0.47)
    g.engine(0.41, 0.59, 135, 41, 5, 0.27)
  },
  scythe(g) {
    g.sample('blade', 0, -0.96, 0.85, 0.39)
    g.sample('blade', 0.38, 0.82)
    g.engine(0, 0.96, 381, 62, 11, 0.41)
  },
  comet(g) {
    for (const t of [0, 0.14, 0.25, 0.43, 0.49]) g.arc(t, 0.5, 1510 - t * 1740, 89)
    g.sample('pass', 0.05, 1.14)
    g.sample('blade', 0.54, 0.65)
  },
  siege(g) {
    g.sample('horn', 0, 0.51)
    g.sample('blade', 0.08, 0.54)
    g.engine(0, 1, 65, 54, 3)
    g.sample('snap', 0.59, 0.48)
  },
  gate(g) {
    for (const t of [0, 0.2, 0.4, 0.6]) {
      g.sample('blade', t, 1.27, 0.89, 0.27)
      g.clang(t, 277 * (1 + t * 2), 0.36)
    }
  },
  trace(g) {
    g.sample('pass', 0, 1.06)
    for (const t of [0, 0.24, 0.45]) g.arc(t, 0.45, 819, 115)
  },
  cage(g) {
    g.engine(0, 0.83, 63, 161, 28, 0.76)
    g.engine(0, 0.83, 281, 161, 28, 0.76)
    g.sample('snap', 0, 0.68)
    g.sample('blade', 0.62, 0.94)
  },
  rift(g) {
    g.sample('howl', 0, 0.81, 1.21)
    g.arc(0, 0.65, 285, 37, 4)
    g.arc(0.29, 0.65, 296, 1095, 4)
    g.sample('shard', 0.4, 0.58)
  },
  orbit(g) {
    for (const t of [0, 0.33, 0.66]) {
      g.sample('pass', t, -1.1, 0.91, 0.34)
      g.engine(t, 0.34, 78, 206, 9, 0.39)
    }
  },
  mine(g) {
    for (const t of [0, 0.35, 0.49]) {
      g.sample('snap', t, 0.53 + t)
      g.engine(t, 0.47, 156, 48, 16)
    }
    g.sample('howl', 0.43, 0.64, 0.78)
  },
  lance(g) {
    g.sample('pass', 0, 0.76)
    g.engine(0, 0.78, 112, 390, 21, 0.55)
    g.sample('blade', 0.51, 1.15)
    g.arc(0.51, 0.49, 698, 73)
  },
  prism(g) {
    g.sample('shard', 0, 0.71)
    for (const hz of [373, 539, 761]) g.clang((hz - 373) / 950, hz, 0.57)
    g.engine(0, 1, 95, 280, 9, 0.51)
  },
  vortex(g) {
    g.sample('howl', 0, -0.59, 1.22)
    g.engine(0, 1, 167, 32, 14, 0.57)
    g.sample('horn', 0.44, 0.42, 0.92)
  },
  twin(g) {
    g.sample('horn', 0, 0.83, 0.84, 0.36)
    g.engine(0, 0.52, 142, 103, 6)
    g.sample('horn', 0.42, 0.59, 0.94, 0.54)
    g.engine(0.42, 0.58, 103, 142, 7)
  },
  spiral(g) {
    g.engine(0, 1, 81, 216, 24, 0.51)
    for (const t of [0, 0.22, 0.39, 0.52, 0.62, 0.7, 0.76]) {
      g.sample('snap', t, 0.62 + t, 0.8, 0.14)
      g.arc(t, 0.26, 188 + t * 710, 113)
    }
  },
  fission(g) {
    g.sample('blade', 0, 0.44, 1.24)
    g.engine(0, 0.56, 167, 53, 12)
    for (const t of [0.36, 0.47, 0.64]) {
      g.sample('shard', t, 0.6 + t, 0.87, 0.34)
      g.arc(t, 0.34, 188, 1590 * t)
    }
  },
  swarm(g) {
    g.sample('howl', 0, 1.31)
    for (const t of [0, 0.13, 0.31, 0.47]) g.engine(t, 0.53, 194 + t * 140, 107, 49 + t * 39, 0.34)
  }
}

// Travel is confined to the strike. Cockpit warnings always stay centered.
export const STRIKE_TRAVEL: Partial<Record<BossKind, number>> = {
  scissors: 0.49, fan: 0.54, clock: 0.45, mirror: 0.62, scythe: 0.51, comet: 0.58,
  trace: 0.6, orbit: 0.43, lance: 0.54, prism: 0.45, twin: 0.58, spiral: 0.4
}

export const BOSS_LEVELS = {
  warning: 0.121, arrival: 0.148, lockOn: 0.089, strike: 0.136, phase: 0.137, victory: 0.15
}

export function renderBoss(kind: BossKind, cue: BossCue, durationMs: number, enraged: boolean): Float32Array {
  const ms = cue === 'lockOn' ? durationMs - 65 : cue === 'strike' ? durationMs + 145 :
    cue === 'warning' ? 1140 : cue === 'arrival' ? 1030 : cue === 'phase' ? 760 : 1340
  const c = new SoundClip(ms)
  const voice = signatures[kind]
  const pitch = enraged ? 1.13 : 1
  if (cue === 'warning') {
    // A distant identification call with two short cockpit alerts.
    voice(new Gesture(c, ms, 0.8, 0.81))
    for (const t of [0, 232]) {
      c.sweep(t, 207, 440, 466, 0.42, 9)
      c.sweep(t, 184, 660, 699, 0.24, 11)
    }
    c.drive(0, ms, 61, 81, 7, 0.34, 0.52)
    c.hull(119, 0.34)
  } else if (cue === 'arrival') {
    c.plume(0, ms, 1640, 127, 1.45, 62)
    c.sweep(0, 535, 241, 49, 0.79, 4)
    voice(new Gesture(c, ms, 1.16, 0.93))
    c.hull(72, 0.27)
  } else if (cue === 'lockOn') {
    voice(new Gesture(c, ms, 0.58, pitch))
    c.drive(0, ms, 58, enraged ? 219 : 162, enraged ? 25 : 14, 0.41, 0.82)
    for (const fraction of [0, 0.48, 0.8]) {
      c.sweep(ms * fraction, 143, 810, 880, 0.58, 4)
      c.sweep(ms * fraction, 118, 1215, 1320, 0.31, 5)
    }
  } else if (cue === 'strike') {
    c.texture('rail', 0, 0.23)
    c.plume(0, ms, 2710, 205, 0.62, 11)
    c.sweep(0, 323, 368, 57, 0.86)
    voice(new Gesture(c, ms, 1.23, pitch))
    if (enraged) c.ion(89, 313, 353, 67, 2.43, 4.5, 0.66)
    c.hull(51, 0.24)
  } else if (cue === 'phase') {
    c.texture('reactor', 0, 0.67)
    voice(new Gesture(c, ms, 1.1, 1.22))
    c.drive(0, ms, 93, 45, 22, 0.7, 0.22)
    c.sweep(95, 287, 392, 370, 0.48, 17)
    c.sweep(286, 327, 293, 277, 0.51, 17)
  } else {
    // Start with the defeated boss's own voice. Pull back into the wing
    // fold, then land the upper note on the 680 ms sector change.
    voice(new Gesture(c, 631, 0.9, 0.61))
    c.fragment('blast', 15, 572, 1.1, 1.23)
    c.fragment('fire', 33, 333, 1.22, 0.91)
    c.fragment('debris', 103, 355, 0.95, 1.14)
    c.drive(0, 540, 131, 39, 16, 0.45)
    c.fragment('flyby', 262, 412, -0.75, 0.54)
    c.fragment('latch', 680, 135, 0.72, 1.23)
    c.fragment('burner', 620, 711, 1.19, 0.76)
    c.bell(356, 482, 261.63, 0.42)
    c.bell(508, 510, 392, 0.38)
    c.bell(680, 646, 523.25, 0.43)
  }
  // Keep the loudest sustained gestures in line with the percussive ones.
  const pcm = c.finish()
  let energy = 0
  for (const sample of pcm) energy += sample * sample
  const trim = Math.min(1, 0.203 / Math.sqrt(energy / pcm.length))
  for (let i = 0; i < pcm.length; i++) pcm[i] *= trim
  return pcm
}
