import { SoundClip, explosionSamples, shotSamples } from './combat-audio.ts'

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093]

function sound(ms: number, volume: number, gapMs: number, compose: (clip: SoundClip, step: number, take: number) => void, steps = 1, takes = 1) {
  return {
    volume, cooldown: gapMs / 1000, steps, takes,
    render(step: number, take = 0) {
      const clip = new SoundClip(ms)
      compose(clip, step, take)
      return clip.finish()
    }
  }
}

// Ascending priority when multiple pellets land on the same frame.
export const IMPACT = { hull: 0, armor: 1, core: 2, pierce: 3 } as const

const ROUNDS = ['roundA', 'roundB', 'roundC'] as const

// The pressure front carries the rhythm. The much quieter return of the
// breech moves earlier as the salvo interval falls from 88 to 56 ms.
function cannon(c: SoundClip, tier: number, take: number): void {
  const speed = 1.13 - tier * 0.082
  c.fragment(ROUNDS[take], 0, 108, speed, 2.04 + 0.05 * tier)
  c.noise(0, 16, 1020, 4900, 1.01, 0.5)
  c.plume(0, 52, 3470, 694, 0.93, 1)
  c.fragment('plate', 0, 34, 0.67 + 0.04 * take, 0.63 - 0.055 * tier)
  c.ion(1, 37, 1140 - 123 * tier, 463 - 56 * tier, 1.43, 1.6, 0.245, 1.4)
  c.sweep(0, 81, 318 - tier * 25, 119 - tier * 9, 0.43, 1.3)
  c.fragment('latch', 33 - tier * 4, 42, 0.73 + 0.042 * take, 0.43)
  if (tier > 0) c.fragment('puncture', 5 + tier, 48, 1.21 - tier * 0.094, 0.23 + 0.085 * tier)
  if (tier >= 2) c.fragment('flak', 2, 76, 1.37 - tier * 0.074, 0.16 * tier)
  if (tier >= 3) c.drive(2, 96, 155, 79, 24, 0.12 + 0.04 * tier, 0.09)
}

// Contact is immediate. Only an actual pass-through earns a second crack.
function impact(c: SoundClip, surface: number): void {
  c.noise(0, 14, 1450, 5950, 1.1, 0.24)
  c.sweep(0, 51, 688, 212, 0.41, 0.65)
  if (surface === IMPACT.armor) {
    c.fragment('plate', 0, 101, 0.84, 1.52)
    c.fragment('latch', 1, 58, 0.86, 0.79)
    c.sweep(2, 117, 1620, 1563, 0.28)
    c.sweep(5, 84, 993, 940, 0.17)
  } else if (surface === IMPACT.core) {
    c.fragment('splinter', 0, 84, 0.94, 1.37)
    c.fragment('puncture', 0, 49, 1.15, 0.82)
    c.ion(5, 113, 970, 2030, 1.48, 1.4, 0.49, 4)
    c.bell(11, 112, 1567.98, 0.26)
  } else if (surface === IMPACT.pierce) {
    c.fragment('puncture', 0, 58, 1.22, 1.46)
    c.fragment('latch', 24, 75, 1.17, 1.55)
    c.fragment('splinter', 25, 68, 0.82, 0.93)
    c.sweep(25, 72, 1190, 362, 0.49)
    c.plume(24, 95, 4800, 530, 0.82, 2)
  } else {
    c.fragment('puncture', 0, 90, 1.09, 1.82)
    c.fragment('splinter', 6, 66, 0.79, 1.05)
    c.sweep(3, 67, 2210, 962, 0.32, 1)
    c.plume(0, 83, 3650, 865, 0.86, 2)
  }
}

function blast(size: number) {
  return sound(410 + 40 * size, 0.064 + size * 0.008, 55, (c, _, take) => {
    // The hit has the first few ms to itself, even on a one-shot kill.
    const start = 13 + take * 2
    const rate = [1, 1.09, 0.94][take]
    c.fragment('flak', start, 161 + 18 * size, rate * (1.4 - size * 0.2), 0.78)
    c.fragment('fire', start + 2, 126 + size * 85, rate * (1.28 - size * 0.17), 0.88)
    c.fragment('debris', start + 24 + take * 19, 210 + size * 62, 1.37 - size * 0.24, 0.96)
    c.sweep(start, 129 + size * 45, 226 - 36 * size, 78 - 11 * size, 0.46, 3)
    if (size > 0) c.fragment('blast', 71 + 13 * take, 148 + size * 86, rate * (1.69 - 0.31 * size), size * 0.66)
    if (size === 2) c.fragment('fire', 185 + take * 16, 278, 1.31, 0.61)
  }, 1, 3)
}

function alarm(c: SoundClip, start: number, hz: number): void {
  c.sweep(start, 258, hz * 0.92, hz, 0.74, 12)
  c.sweep(start, 235, hz * 0.93, hz * 1.016, 0.36, 15)
  c.sweep(start, 232, hz * 1.84, hz * 2, 0.38, 8)
  c.sweep(start, 162, hz * 2.76, hz * 3, 0.26, 9)
  c.sweep(start + 24, 204, hz * 1.96, hz * 2, 0.42, 35)
  c.sweep(start + 28, 214, hz * 0.98, hz, 0.48, 26)
}

// Duration (ms), linear gain, minimum retrigger interval (ms), layers, variant count.
export const SOUND_BANK = {
  latchBeam: sound(128, 0.072, 110, c => {
    c.fragment('latch', 0, 78, 1.55, 1.1)
    c.sweep(0, 66, 1020, 1920, 0.46, 1.2)
    c.bell(42, 79, 1864.66, 0.52)
  }),
  pulse: sound(564, 0.088, 260, (c, rescue) => {
    c.fragment('plate', 0, 126, 0.72, 1.25)
    c.ion(2, 358, 120, 1060, 1.45, 1.28, 0.52, 6)
    c.sweep(0, 475, 198, 44, 1, 2)
    c.plume(36, 460, 4240, 210, 0.97, 48)
    c.bell(167, 359, rescue ? 1046.5 : 784, 0.33)
    if (rescue) c.bell(238, 310, 1567.98, 0.37)
  }, 2),
  lastChance: sound(117, 0.081, 250, c => {
    c.fragment('latch', 0, 58, 0.6, 1)
    c.sweep(1, 111, 538, 64, 0.8, 1.4)
  }),
  ready: sound(258, 0.053, 180, c => {
    c.bell(0, 190, 587.33, 0.54)
    c.bell(60, 184, 1174.66, 0.71)
  }),
  crystal: sound(126, 0.034, 38, (c, step) => {
    c.bell(0, 124, PENTATONIC[step + 2], 0.64)
    c.bell(12, 90, PENTATONIC[step + 2] * 1.5, 0.2)
  }, 8),
  flip: sound(113, 0.028, 128, (c, focus) => {
    c.sweep(0, 95, focus ? 510 : 957, focus ? 957 : 510, 0.57)
    c.fragment('latch', 0, 42, 1.32, 0.54)
  }, 2),
  absorb: sound(152, 0.042, 68, c => {
    c.ion(0, 142, 1364, 398, 1.6, 1.75, 0.68, 2)
    c.bell(11, 143, 1318.51, 0.34)
  }),
  graze: sound(182, 0.043, 78, (c, perfect) => {
    c.fragment('zip', 0, 143, perfect ? 0.67 : 1.08, 1.15)
    c.plume(0, 143, 3960, 1270, 0.75, 35)
    c.sweep(2, 135, 1460, perfect ? 390 : 970, 0.38)
  }, 2),
  bullet: sound(164, 0.055, 40, cannon, 5, ROUNDS.length),
  missile: sound(316, 0.059, 76, c => {
    c.fragment('latch', 0, 70, 0.87, 1.38)
    c.fragment('rack', 15, 291, 1.29, 1.25)
    c.fragment('flyby', 32, 280, 2.08, 0.48)
    c.plume(18, 274, 3200, 440, 0.84, 44)
    c.sweep(9, 113, 305, 113, 0.38)
  }),
  // A single descending whistle above the engine band, with a brief
  // reflection. In a fan this signals the firing point, not each missile.
  enemyVolley: sound(235, 0.071, 280, c => {
    c.fragment('rack', 0, 156, 1.61, 0.93)
    c.fragment('plate', 1, 70, 0.66, 0.77)
    c.fragment('zip', 16, 180, 1.07, 0.51)
    c.plume(1, 207, 2630, 430, 1.36, 27)
    c.sweep(1, 183, 1770, 758, 0.74, 11)
    c.sweep(61, 164, 1130, 467, 0.53, 12)
  }),
  cluster: sound(188, 0.055, 40, c => {
    c.fragment('roundB', 0, 107, 0.86, 1.54)
    for (const t of [0, 29, 55]) {
      c.fragment('splinter', t, 75, 1.17 - 0.008 * t, 1.15)
      c.sweep(t, 77, 580 - t * 3, 183, 0.31)
    }
  }),
  ricochet: sound(164, 0.055, 40, c => {
    c.fragment('roundC', 0, 86, 1.13, 1.66)
    c.fragment('plate', 7, 93, 0.8, 0.95)
    c.ion(8, 97, 820, 1880, 1.47, 1.3, 0.27, 5)
    c.sweep(2, 72, 491, 145, 0.38)
  }),
  overload: sound(160, 0.055, 40, c => {
    c.fragment('roundA', 0, 91, 0.84, 1.62)
    c.texture('cannon', 0, 0.52)
    c.ion(2, 84, 735, 139, 1.67, 2.1, 0.41, 2)
    c.fragment('splinter', 16, 64, 0.7, 0.78)
    c.plume(0, 81, 3550, 487, 0.72, 3)
  }),
  hit: sound(148, 0.046, 64, impact, Object.keys(IMPACT).length),
  block: sound(134, 0.038, 48, c => {
    c.fragment('shard', 0, 130, 0.54, 0.71)
    c.ion(0, 117, 428, 383, 2.74, 3.4, 0.62)
    c.noise(0, 35, 420, 3600, 1.25)
    c.sweep(0, 102, 355, 232, 0.66)
    c.sweep(1, 126, 987, 935, 0.35)
    c.sweep(2, 93, 1556, 1490, 0.27)
  }),
  deflect: sound(125, 0.029, 78, c => {
    c.noise(0, 45, 1520, 5900, 0.78)
    c.sweep(0, 105, 940, 2210, 0.56)
    c.bell(7, 112, 1420, 0.32)
  }),
  lightning: sound(116, 0.048, 47, c => {
    c.sweep(0, 85, 2190, 152, 0.51)
    for (const at of [0, 13, 31, 59]) {
      c.noise(at, 37, 820, 6700, 1.28, 0.4)
      c.sweep(at, 33, 1050 + at * 19, 320, 0.35)
    }
  }),
  split: sound(134, 0.034, 60, c => {
    c.noise(0, 48, 950, 5100, 1.24)
    c.sweep(0, 106, 930, 1690, 0.47)
    c.sweep(13, 94, 920, 510, 0.48)
  }),
  smallBlast: blast(0),
  mediumBlast: blast(1),
  largeBlast: blast(2),

  // Airframe abilities: a focused downstroke, two crossing sweeps, a delayed return.
  lance: sound(276, 0.065, 80, c => {
    c.fragment('roundB', 0, 142, 0.79, 1.82)
    c.texture('rail', 0, 0.74)
    c.fragment('blast', 11, 180, 1.52, 0.94)
    c.ion(0, 185, 748, 79, 1.46, 1.8, 0.44)
    c.sample(0, shotSamples(1), 0.28)
    c.plume(6, 215, 2890, 260, 0.75, 9)
  }),
  shear: sound(248, 0.06, 80, c => {
    c.fragment('puncture', 0, 73, 0.87, 1.06)
    c.fragment('flyby', 0, 185, 2.21, 0.82)
    c.fragment('plate', 66, 117, 0.88, 0.7)
    c.fragment('flyby', 53, 194, -2.52, 0.78)
    c.sweep(0, 133, 594, 156, 0.48)
    c.sweep(65, 168, 962, 315, 0.37)
  }),
  relay: sound(308, 0.06, 80, c => {
    c.fragment('rack', 0, 164, 1.69, 0.83)
    c.texture('fold', 0, 0.48)
    c.fragment('flyby', 84, 213, -1.68, 0.93)
    c.fragment('latch', 155, 71, 0.91, 0.7)
    c.ion(8, 179, 311, 816, 2.04, 2.3, 0.41, 6)
    c.sweep(137, 158, 827, 138, 0.54)
  }),
  echo: sound(210, 0.047, 70, (c, frame) => {
    const pitch = [855, 1230, 445][frame]
    c.ion(0, 159, pitch, frame === 2 ? 1030 : 181, 1.44, 1.69, 0.53)
    c.ion(51, 152, pitch * 0.78, 119, 1.44, 1.69, 0.35)
    c.sweep(0, 116, 1180, 426, 0.55)
    c.sweep(39, 148, 890, 322, 0.31)
    c.bell(2, 158, 1046.5, 0.27)
  }, 3),
  counter: sound(256, 0.073, 125, c => {
    c.fragment('latch', 0, 55, 1.26, 1.3)
    c.fragment('flyby', 0, 225, 2.41, 1.04)
    c.fragment('zip', 0, 178, 1.16, 0.57)
    c.noise(4, 125, 830, 4300, 0.76, 36)
    c.bell(102, 154, 1318.51, 0.64)
  }),

  // Passive cores occupy the gaps between volleys. Each has a different
  // rhythm as well as a pitch contour so they work on a single phone speaker.
  hive: sound(278, 0.046, 250, c => {
    for (const t of [0, 57, 111]) {
      c.ion(t, 160, 193 + t, 665 + t, 2.03, 2.1, 0.56, 8)
      c.noise(t, 102, 800, 3600, 0.9, 15)
    }
  }),
  gravity: sound(565, 0.049, 420, c => {
    c.plume(13, 518, 1450, 113, 1.03, 73)
    c.texture('fold', 0, 0.97)
    c.ion(0, 538, 467, 42, 1.39, 2.7, 0.72, 55)
    c.sweep(0, 560, 232, 64, 0.63, 41)
    c.noise(0, 395, 180, 2120, 1.31, 107)
    c.hull(64, 0.32)
  }),
  fission: sound(232, 0.048, 220, c => {
    c.ion(0, 203, 318, 75, 2.78, 2.1, 0.7)
    for (const t of [9, 38, 74, 129]) {
      c.noise(t, 54, 1370, 6100, 1.23)
      c.ion(t, 100, 645 + t * 4, 225, 1.35, 1.8, 0.41)
    }
  }),
  prism: sound(281, 0.044, 310, c => {
    c.ion(0, 267, 610, 1490, 2.02, 1.1, 0.55, 5)
    c.ion(0, 267, 610, 201, 2.02, 1.1, 0.55, 5)
    c.bell(56, 222, 1318.51, 0.33)
  }),
  clock: sound(713, 0.049, 600, c => {
    c.texture('fold', 0, 1.08)
    c.ion(0, 682, 250, 51, 1.42, 2.3, 0.69, 52)
    for (const t of [35, 132, 288, 523]) {
      c.noise(t, 32, 995, 4500, 1.01)
      c.bell(t, 185, 1028 - t, 0.48)
    }
  }),
  mirror: sound(239, 0.043, 185, c => {
    c.ion(0, 166, 774, 207, 1.67, 1.71, 0.57)
    c.ion(67, 166, 207, 774, 1.67, 1.71, 0.57)
    c.hull(33, 0.33)
  }),
  web: sound(212, 0.046, 325, c => {
    for (const t of [0, 17, 55, 118]) {
      c.ion(t, 92, 1021 - t * 5, 105, 2.3, 2.3, 0.54)
      c.noise(t, 49, 1100, 5250, 1.29)
    }
  }),
  launch: sound(803, 0.067, 540, c => {
    c.fragment('burner', 0, 730, 1.1, 1.24)
    c.fragment('flyby', 23, 701, 0.94, 0.85)
    c.fragment('latch', 0, 98, 0.8, 0.68)
    c.bell(14, 212, 523.25, 0.36)
    c.bell(85, 216, 783.99, 0.27)
  }),
  boost: sound(620, 0.054, 540, c => {
    c.fragment('rack', 0, 180, 1.09, 0.74)
    c.fragment('burner', 0, 601, 1.35, 1.24)
    c.fragment('flyby', 33, 564, 1.17, 0.98)
    c.texture('thrust', 0, 0.34)
    c.drive(0, 520, 89, 172, 21, 0.18, 0.45)
    c.plume(9, 548, 2560, 245, 0.63, 78)
  }),

  // The shield rings and bends. A hull strike has a much lower double knock.
  shield: sound(265, 0.068, 84, c => {
    c.fragment('shard', 0, 184, -0.69, 0.67)
    c.ion(0, 225, 619, 325, 1.52, 2.8, 0.63)
    c.ion(15, 213, 632, 336, 1.52, 1.3, 0.32)
    c.noise(0, 48, 940, 5000, 1.23)
    c.sweep(0, 245, 745, 352, 0.62)
    c.sweep(2, 234, 1270, 714, 0.4)
    c.sweep(6, 175, 275, 126, 0.48)
    c.bell(18, 247, 1010, 0.38)
  }),
  shieldBreak: sound(348, 0.073, 100, c => {
    c.fragment('shard', 18, 318, 1.04, 0.86)
    c.plume(5, 272, 5160, 1150, 0.77, 18)
    c.texture('glass', 0, 1.13)
    for (const t of [0, 21, 53, 104]) {
      c.ion(t, 131, 958 - t * 5, 175, 2.37, 2.5, 0.41)
      c.noise(t, 77, 1280, 5680, 0.87)
    }
    c.sweep(0, 287, 712, 83, 0.73)
    c.noise(0, 151, 650, 5150, 1.34)
    c.bell(24, 201, 1670, 0.32)
    c.bell(59, 248, 970, 0.27)
  }),
  recharge: sound(305, 0.052, 120, c => {
    c.ion(0, 298, 158, 615, 2.01, 1.6, 0.59, 39)
    c.sweep(0, 243, 278, 659, 0.48, 19)
    c.bell(55, 250, 987.77, 0.49)
  }),
  damage: sound(490, 0.102, 100, (c, danger) => {
    c.fragment('latch', 0, 96, 0.59, 1.42)
    c.fragment('rack', 0, 192, 0.82, 1.05)
    c.fragment('puncture', 69, 134, 0.65, 1.18)
    c.fragment('debris', 70, 272, 1.12, 0.94)
    c.fragment('plate', 72, 124, 0.61, 1.12)
    c.sweep(0, 227, 222, 74, 0.83)
    c.sweep(72, 202, 316, 94, 0.53)
    c.hull(31, 0.39)
    if (danger) {
      for (const at of [124, 274]) {
        c.sweep(at, 158, 622, 622, 0.51, 7)
        c.sweep(at, 141, 933, 933, 0.31, 6)
      }
    }
  }, 2),
  death: sound(840, 0.114, 300, c => {
    c.fragment('latch', 0, 131, 0.59, 1.17)
    c.fragment('blast', 11, 661, 1.02, 1.27)
    c.fragment('fire', 95, 530, 1.09, 0.89)
    c.fragment('debris', 338, 489, 0.72, 1.14)
    c.texture('reactor', 0, 0.72)
    c.drive(0, 801, 133, 39, 17, 0.4)
    c.ion(160, 651, 434, 58, 1.27, 2.4, 0.39, 15)
    c.sweep(0, 368, 226, 47, 0.8)
  }),

  // One tonal palette ties pickups, refits and the victory fireworks together.
  geom: sound(133, 0.03, 68, (c, step) => {
    c.bell(0, 133, PENTATONIC[step], 0.67 - step * 0.026)
    c.sweep(0, 45, 780, 395, 0.22)
  }, PENTATONIC.length),
  pickup: sound(285, 0.055, 98, c => {
    c.ion(0, 194, 247, 740, 2.01, 1.9, 0.5, 6)
    c.bell(0, 192, 659.25, 0.65)
    c.bell(55, 230, 987.77, 0.6)
  }),
  repair: sound(338, 0.056, 105, c => {
    c.texture('dock', 0, 0.81)
    c.ion(0, 255, 147, 392, 1.98, 2.1, 0.43, 9)
    c.bell(0, 264, 392, 0.6)
    c.bell(64, 274, 523.25, 0.6)
    c.sweep(30, 255, 314, 329.63, 0.33, 25)
  }),
  refit: sound(498, 0.074, 140, (c, step) => {
    c.plume(9, 243, 2440, 348, 0.66, 21)
    const root = PENTATONIC[step]
    c.texture('dock', 0, 1.24)
    c.ion(0, 165, 199, 102, 2.72, 3.2, 0.65)
    c.ion(79, 144, 315, 133, 2.72, 2.8, 0.56)
    c.noise(79, 44, 720, 3800, 1.1)
    c.noise(0, 56, 568, 4560, 1.4)
    c.sweep(0, 195, 310, 121, 0.65)
    c.bell(26, 248, root, 0.57)
    c.bell(87, 280, root * 1.5, 0.57)
    c.bell(152, 346, root * 2, 0.47)
  }, 3),
  milestone: sound(373, 0.06, 135, c => {
    c.bell(0, 245, 783.99, 0.57)
    c.bell(62, 270, 1046.5, 0.53)
    c.bell(117, 256, 1318.51, 0.42)
  }),
  wave: sound(324, 0.052, 180, c => {
    c.ion(0, 316, 109, 262, 2.02, 1.7, 0.52, 24)
    c.sweep(0, 184, 223, 392, 0.47, 8)
    c.bell(65, 259, 523.25, 0.49)
  }),

  // Boss alarms and phase changes stay rhythmically distinct from rewards.
  lockOn: sound(540, 0.073, 385, c => {
    c.ion(0, 509, 149, 485, 2.03, 1.9, 0.51, 126)
    for (const t of [0, 183, 307]) {
      c.sweep(t, 132, 810, 880, 0.48, 4)
      c.sweep(t, 107, 1215, 1320, 0.23, 5)
    }
  }),
  strike: sound(397, 0.069, 275, c => {
    c.plume(4, 382, 2900, 193, 1.17, 13)
    c.texture('rail', 0, 1.19)
    c.ion(0, 375, 277, 46, 1.51, 3.2, 0.77, 4)
    c.sweep(0, 263, 432, 102, 0.69)
    c.noise(0, 305, 320, 3620, 1.48, 9)
    c.hull(52, 0.29)
  }),
  warning: sound(525, 0.1, 275, c => {
    alarm(c, 0, 369.99)
    alarm(c, 218, 493.88)
    c.sweep(0, 525, 135, 83, 0.38, 12)
  }),
  part: sound(456, 0.082, 82, c => {
    c.fragment('plate', 8, 133, 0.62, 0.97)
    c.fragment('latch', 14, 119, 0.77, 1.21)
    c.texture('rupture', 0, 0.63)
    c.fragment('fire', 29, 345, 1.2, 1.23)
    c.fragment('debris', 96, 346, 0.98, 1.3)
    c.sweep(17, 223, 288, 84, 0.56)
  }),
  exposed: sound(469, 0.079, 160, c => {
    c.texture('glass', 0, 0.91)
    c.ion(0, 412, 185, 988, 2.04, 2.65, 0.58, 18)
    c.noise(0, 201, 1120, 6220, 1.28)
    c.sweep(0, 375, 142, 740, 0.55, 9)
    c.bell(72, 397, 987.77, 0.57)
  }),
  phase: sound(563, 0.092, 160, c => {
    c.ion(0, 527, 112, 48, 2.36, 3.4, 0.76, 10)
    c.sweep(0, 415, 385, 69, 0.82)
    c.noise(0, 325, 252, 3100, 1.25, 15)
    alarm(c, 92, 370)
    alarm(c, 237, 277.18)
  }),
  victory: sound(894, 0.105, 350, c => {
    c.plume(0, 839, 1290, 96, 1.67, 15)
    c.plume(94, 765, 710, 120, 1.45, 68)
    c.texture('reactor', 0, 1.26)
    c.ion(38, 664, 166, 49, 1.93, 3.4, 0.81, 7)
    c.sample(0, explosionSamples(2), 0.97)
    c.sweep(0, 553, 208, 51, 0.89)
    c.noise(41, 406, 390, 4240, 0.97, 21)
    c.bell(88, 542, 261.63, 0.66)
    c.bell(159, 618, 392, 0.58)
    c.bell(239, 655, 523.25, 0.48)
  }),
  firework: sound(339, 0.049, 103, (c, step) => {
    c.noise(0, 125, 1370, 6300, 0.89)
    c.bell(12, 327, PENTATONIC[step], 0.61)
  }, 8),
  supernova: sound(792, 0.11, 176, c => {
    c.drive(18, 761, 143, 38, 21, 0.71)
    c.plume(26, 755, 1540, 91, 1.73, 18)
    c.texture('reactor', 0, 1.08)
    c.ion(0, 689, 160, 45, 1.22, 3.6, 0.77, 16)
    c.ion(126, 658, 211, 61, 2.56, 2.8, 0.61)
    c.sample(0, explosionSamples(2), 0.81)
    c.sweep(0, 708, 224, 49, 0.93)
    c.sweep(18, 632, 415, 1650, 0.32, 42)
    c.noise(36, 749, 320, 4210, 1.16, 65)
  }),
  singularity: sound(680, 0.094, 180, c => {
    c.plume(138, 527, 1080, 105, 1.49, 23)
    c.texture('fold', 0, 1.12)
    c.ion(0, 610, 554, 49, 1.35, 3.5, 0.65, 89)
    c.sweep(0, 580, 980, 59, 0.7, 42)
    c.noise(0, 350, 430, 3260, 1.18, 130)
    c.sample(150, explosionSamples(1), 0.81)
    c.sweep(150, 530, 193, 56, 0.79)
  }),
  mutate: sound(244, 0.043, 88, c => {
    c.sweep(0, 241, 183, 650, 0.63, 18)
    c.sweep(4, 218, 340, 917, 0.39, 24)
    c.noise(0, 128, 440, 3250, 1.07)
  }),
  powerUp: sound(387, 0.068, 105, c => {
    c.sweep(0, 305, 184, 785, 0.6, 18)
    c.bell(60, 320, 1046.5, 0.56)
    c.bell(116, 271, 1567.98, 0.35)
  })
}

export type Cue = keyof typeof SOUND_BANK
