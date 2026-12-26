import { SoundClip, explosionSamples, shotSamples } from './combat-audio.ts'

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093]

function sound(ms: number, volume: number, gapMs: number, compose: (clip: SoundClip, step: number) => void, steps = 1) {
  return {
    volume, cooldown: gapMs / 1000, steps,
    render(step: number) {
      const clip = new SoundClip(ms)
      compose(clip, step)
      return clip.finish()
    }
  }
}

// Ascending priority when multiple pellets land on the same frame.
export const IMPACT = { hull: 0, armor: 1, core: 2, pierce: 3 } as const

// Separate a very short fracture from the sound of the material behind it.
// The exit crack is reserved for a projectile that actually kept travelling.
function impact(c: SoundClip, surface: number): void {
  c.noise(0, 21, 1260, 6700, 2.3, 0.25)
  c.fragment('snap', 0, 27, 1.41, 0.82)
  c.ion(0, 34, 2110, 571, 1.73, 2.7, 0.47, 0.4)
  c.sweep(1, 85, 582, 141, 0.66, 0.8)
  if (surface === IMPACT.armor) {
    // Hard plate: uneven overtones and a much shorter, damped recoil.
    c.fragment('blade', 3, 76, 1.22, 0.52)
    c.sweep(2, 102, 1770, 1691, 0.32)
    c.sweep(6, 73, 3240, 3081, 0.27)
    c.sweep(8, 96, 708, 582, 0.26)
  } else if (surface === IMPACT.core) {
    // Exposed reactor: a bright current arcs up behind the first puncture.
    c.ion(4, 96, 1200, 1840, 1.77, 3.7, 0.32, 2)
    c.sweep(8, 88, 1890, 2370, 0.17, 4)
    c.noise(11, 69, 1130, 4640, 1.23, 1.2)
    c.plume(2, 103, 3590, 912, 0.85, 4)
  } else if (surface === IMPACT.pierce) {
    c.fragment('shard', 4, 103, 1.21, 0.47)
    c.noise(24, 46, 681, 4650, 1.36, 0.45)
    c.sweep(25, 101, 2840, 547, 0.54)
    c.sweep(26, 94, 395, 112, 0.57)
    c.plume(24, 120, 4350, 531, 0.68, 7)
  } else {
    c.fragment('shard', 1, 67, 1.17, 0.53)
    c.sweep(7, 58, 2560, 1620, 0.26)
    c.plume(4, 96, 4960, 673, 0.88, 3)
  }
  c.hull(14, 0.15)
}

function blast(size: number) {
  return sound(440 + 20 * size, 0.064 + size * 0.008, 55, c => {
    // A small hull vents once. Larger ships rupture a second time after
    // the initial shock, then spin down through a deeper band.
    c.texture(size === 2 ? 'reactor' : 'rupture', 0, 0.77)
    c.sample(4, explosionSamples(size), 0.32)
    c.fragment('blade', 0, 220 + size * 80, 1.34 - size * 0.31, 0.7)
    c.sweep(0, 236, 277 - size * 41, 74 - size * 12, 0.99, 2)
    c.plume(2, 357 + 54 * size, 3210 - size * 640, 138, 1.45, 9)
    c.drive(7, 327 + size * 54, 131 - size * 17, 58 - size * 9, 21, 0.57)
    if (size > 0) {
      c.fragment('shard', 61, 265, 0.67, 0.55)
      c.sweep(79, 311, 181, 64, 0.59, 3)
      c.plume(71, 341, 1540, 108, 1.09, 14)
    }
    if (size === 2) {
      c.fragment('howl', 125, 343, 0.61, 0.6)
      c.ion(143, 313, 148, 44, 1.91, 2.2, 0.64, 5)
    }
    c.hull(43 + size * 11, 0.19)
  })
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
  // Start the electrical snap on the muzzle flash. The paired plasma
  // sweeps separate as the cannon grows, over a short, low recoil pulse.
  bullet: sound(180, 0.055, 40, (c, tier) => {
    const pitch = 1 - tier * 0.085
    c.texture('cannon', 0, 0.51)
    c.sample(0, shotSamples(tier), 0.23)
    c.noise(0, 16, 1000, 5200, 1.25, 0.35)
    c.ion(0, 29, 430, 1910, 1.59, 2.7, 0.69, 0.5)
    c.sweep(1, 153, 345 - tier * 39, 88 - tier * 7, 0.95, 2)
    c.drive(4, 129, 177 - tier * 15, 72, 19, 0.41 + tier * 0.095, 0.059)
    c.drive(2, 113, 1050 * pitch, 79, 31, 0.54, 0.093)
    c.ion(3, 134, 1870 * pitch, 132, 1.52, 1.59, 0.73, 6)
    c.plume(2, 114, 4170, 261, 1.15, 4)
    if (tier >= 2) c.ion(9, 113, 683, 115, 2.41, 2.45, 0.52)
    if (tier >= 3) c.fragment('blade', 4, 89, 0.86, 0.27 + (tier - 3) * 0.18)
    c.hull(33, 0.2)
  }, 5),
  missile: sound(316, 0.059, 76, c => {
    c.fragment('snap', 0, 89, 0.76, 0.86)
    c.fragment('pass', 16, 300, 1.47, 0.81)
    c.texture('thrust', 0, 0.77)
    c.plume(13, 301, 3690, 419, 1.18, 38)
    c.drive(1, 241, 91, 312, 24, 0.48, 0.31)
    c.sweep(0, 104, 356, 92, 0.65)
  }),
  cluster: sound(188, 0.055, 40, c => {
    c.fragment('snap', 0, 176, 0.71, 0.87)
    for (const t of [0, 29, 55]) c.ion(t, 95, 540 - 4 * t, 104, 2.6, 2.3, 0.44)
    c.sweep(0, 153, 442, 82, 0.86)
    c.noise(0, 58, 430, 4600, 1.28)
    c.sweep(14, 105, 790, 228, 0.38)
  }),
  ricochet: sound(164, 0.055, 40, c => {
    c.fragment('shard', 0, 147, 0.92, 0.64)
    c.ion(0, 121, 712, 1880, 1.47, 1.3, 0.36, 3)
    c.ion(21, 115, 824, 316, 1.47, 1.1, 0.32)
    c.sweep(0, 92, 1180, 398, 0.57)
    c.sweep(0, 136, 428, 206, 0.32)
    c.bell(5, 140, 1490, 0.22)
  }),
  overload: sound(160, 0.055, 40, c => {
    c.drive(0, 146, 258, 82, 57, 0.61, 0.04)
    c.texture('cannon', 0, 0.98)
    c.ion(0, 152, 394, 69, 2.42, 3.1, 0.76)
    c.ion(16, 105, 889, 124, 1.64, 1.2, 0.43)
    c.sample(0, shotSamples(3), 0.48)
    c.sweep(0, 77, 710, 132, 0.69)
    c.noise(1, 46, 520, 4200, 1.02)
    c.sweep(8, 65, 992, 305, 0.23)
  }),
  hit: sound(148, 0.033, 64, impact, Object.keys(IMPACT).length),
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
    c.fragment('blade', 0, 268, 0.96, 0.82)
    c.plume(0, 274, 3180, 220, 0.87, 8)
    c.texture('rail', 0, 1.18)
    c.ion(0, 267, 685, 53, 1.48, 2.5, 0.69)
    c.ion(11, 252, 183, 62, 2.05, 1.7, 0.5)
    c.sample(0, shotSamples(1), 0.7)
    c.noise(0, 85, 760, 5500, 1.25)
    c.sweep(0, 238, 585, 82, 0.78)
    c.sweep(3, 178, 1780, 245, 0.55)
  }),
  shear: sound(248, 0.06, 80, c => {
    c.fragment('pass', 0, 244, 1.52, 1.08)
    c.plume(32, 210, 2470, 550, 0.68, 16)
    c.ion(0, 192, 733, 120, 1.43, 1.9, 0.53)
    c.ion(49, 185, 918, 158, 1.43, 1.9, 0.49)
    c.sweep(0, 158, 995, 172, 0.62)
    c.sweep(23, 183, 240, 1140, 0.58)
    c.noise(0, 215, 710, 4900, 1.23, 16)
  }),
  relay: sound(308, 0.06, 80, c => {
    c.fragment('pass', 0, 279, -1.21, 0.93)
    c.plume(7, 291, 1370, 343, 0.74, 11)
    c.texture('fold', 0, 0.83)
    c.ion(0, 179, 285, 869, 2.04, 2.3, 0.55, 6)
    c.ion(93, 200, 578, 107, 2.04, 2.3, 0.49)
    c.sweep(0, 184, 675, 145, 0.66)
    c.sweep(68, 240, 138, 755, 0.52, 7)
    c.noise(6, 185, 420, 2850, 0.97)
  }),
  echo: sound(210, 0.047, 70, (c, frame) => {
    const pitch = [855, 1230, 445][frame]
    c.ion(0, 159, pitch, frame === 2 ? 1030 : 181, 1.44, 1.69, 0.53)
    c.ion(51, 152, pitch * 0.78, 119, 1.44, 1.69, 0.35)
    c.sweep(0, 116, 1180, 426, 0.55)
    c.sweep(39, 148, 890, 322, 0.31)
    c.bell(2, 158, 1046.5, 0.27)
  }, 3),
  counter: sound(256, 0.058, 125, c => {
    c.fragment('pass', 0, 255, 1.83, 1.12)
    c.texture('fold', 0, 1)
    c.ion(37, 205, 420, 1500, 1.57, 2, 0.54, 24)
    c.noise(0, 158, 760, 5400, 0.98, 37)
    c.sweep(0, 205, 220, 1330, 0.49, 18)
    c.bell(52, 204, 1318.51, 0.41)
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
  boost: sound(620, 0.054, 540, c => {
    c.fragment('pass', 0, 609, 0.96, 0.95)
    c.drive(0, 585, 84, 172, 21, 0.42, 0.43)
    c.plume(11, 599, 2680, 166, 1.26, 96)
    c.texture('thrust', 0, 1.07)
    c.ion(0, 315, 114, 640, 2.01, 2.4, 0.57, 84)
    c.ion(114, 490, 286, 59, 2.04, 1.8, 0.59, 30)
    c.noise(0, 609, 151, 2820, 1.54, 112)
    c.sweep(82, 499, 175, 66, 0.46, 29)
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
  damage: sound(490, 0.092, 100, (c, danger) => {
    c.fragment('blade', 0, 341, 0.6, 0.87)
    c.ion(0, 280, 191, 77, 2.72, 3.6, 0.77)
    c.ion(68, 235, 221, 102, 1.78, 3.1, 0.59)
    if (danger) {
      for (const at of [124, 274]) {
        c.sweep(at, 178, 622, 622, 0.48, 6)
        c.sweep(at, 165, 933, 933, 0.3, 5)
      }
    }
    c.noise(0, 114, 370, 3850, 1.48)
    c.sweep(0, 267, 246, 75, 0.94)
    c.sweep(0, 173, 501, 164, 0.47)
    c.sweep(72, 246, 241, 124, 0.52)
    c.noise(72, 64, 575, 2950, 0.81)
    c.sweep(73, 210, 483, 250, 0.36)
  }, 2),
  death: sound(840, 0.114, 300, c => {
    c.drive(0, 813, 123, 36, 17, 0.58)
    c.plume(14, 820, 1480, 113, 1.78, 12)
    c.plume(170, 655, 792, 108, 1.52, 58)
    c.texture('reactor', 0, 1.24)
    c.ion(126, 710, 215, 39, 1.93, 3.8, 0.62, 15)
    c.ion(260, 474, 478, 38, 1.27, 2.4, 0.5, 11)
    c.sample(0, explosionSamples(2), 0.92)
    c.sweep(0, 573, 226, 47, 0.83)
    c.sweep(12, 787, 637, 78, 0.5, 42)
    c.sweep(56, 775, 436, 62, 0.42, 34)
    c.noise(90, 729, 118, 1660, 0.8, 35)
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
    c.fragment('blade', 0, 391, 0.87, 0.79)
    c.plume(0, 439, 1990, 226, 1.43, 19)
    c.texture('rupture', 0, 1.14)
    c.ion(62, 345, 299, 60, 2.62, 2.4, 0.62)
    c.sample(0, explosionSamples(0), 0.65)
    c.sweep(0, 263, 315, 94, 0.82)
    c.sweep(0, 322, 843, 571, 0.37)
    c.noise(48, 163, 1320, 6350, 1.12)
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
