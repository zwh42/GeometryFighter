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

function blast(size: number) {
  return sound(440 + 20 * size, 0.085 + size * 0.01, 32, c => {
    c.sample(0, explosionSamples(size), 0.57 + 0.06 * size)
    c.sweep(0, 135 + 55 * size, 310 - size * 56, 86 - 15 * size, 0.64, 2)
    c.noise(0, 72, 1200, 6800, 1.1)
    c.noise(27, 86 + 30 * size, 600, 3200, 0.64)
    c.noise(55 + 15 * size, 98 + 40 * size, 1240, 5900, 0.49)
    if (size > 0) c.sweep(32, 175 + size * 65, 190, 98, 0.28, 7)
    if (size === 2) {
      c.noise(83, 155, 470, 3940, 0.96)
      c.sweep(84, 241, 302, 68, 0.47)
    }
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
  // Keep the laser transient recognizable. Higher tiers add a lower, heavier body.
  bullet: sound(180, 0.055, 40, (c, tier) => {
    c.sample(0, shotSamples(tier), 0.78 - tier * 0.07)
    c.noise(0, 26, 1150, 5400, 0.9, 0.5)
    c.sweep(0, 91, 680 - 54 * tier, 174 - 16 * tier, 0.52 + 0.045 * tier)
    c.sweep(2, 64, 1380 - tier * 96, 340, 0.24)
    if (tier > 1) c.sweep(9, 93, 455, 112, 0.28)
  }, 5),
  missile: sound(196, 0.055, 40, c => {
    c.noise(0, 176, 240, 3050, 1.5, 7)
    c.sweep(0, 105, 358, 92, 0.64)
    c.sweep(10, 185, 340, 1120, 0.24, 13)
  }),
  cluster: sound(188, 0.055, 40, c => {
    c.sweep(0, 153, 442, 82, 0.86)
    c.noise(0, 58, 430, 4600, 1.28)
    c.sweep(14, 105, 790, 228, 0.38)
  }),
  ricochet: sound(164, 0.055, 40, c => {
    c.sweep(0, 92, 1180, 398, 0.57)
    c.sweep(0, 136, 428, 206, 0.32)
    c.bell(5, 140, 1490, 0.22)
  }),
  overload: sound(160, 0.055, 40, c => {
    c.sample(0, shotSamples(3), 0.48)
    c.sweep(0, 77, 710, 132, 0.69)
    c.noise(1, 46, 520, 4200, 1.02)
    c.sweep(8, 65, 992, 305, 0.23)
  }),
  hit: sound(78, 0.04, 34, c => {
    c.noise(0, 32, 1600, 7300, 1.66, 0.4)
    c.sweep(0, 63, 930, 285, 0.78, 0.5)
    c.sweep(2, 44, 2150, 1310, 0.32)
    c.noise(8, 64, 980, 4900, 0.84)
  }),
  block: sound(134, 0.038, 48, c => {
    c.noise(0, 35, 420, 3600, 1.25)
    c.sweep(0, 102, 355, 232, 0.66)
    c.sweep(1, 126, 987, 935, 0.35)
    c.sweep(2, 93, 1556, 1490, 0.27)
  }),
  deflect: sound(125, 0.033, 60, c => {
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
    c.sample(0, shotSamples(1), 0.7)
    c.noise(0, 85, 760, 5500, 1.25)
    c.sweep(0, 238, 585, 82, 0.78)
    c.sweep(3, 178, 1780, 245, 0.55)
  }),
  shear: sound(248, 0.06, 80, c => {
    c.sweep(0, 158, 995, 172, 0.62)
    c.sweep(23, 183, 240, 1140, 0.58)
    c.noise(0, 215, 710, 4900, 1.23, 16)
  }),
  relay: sound(308, 0.06, 80, c => {
    c.sweep(0, 184, 675, 145, 0.66)
    c.sweep(68, 240, 138, 755, 0.52, 7)
    c.noise(6, 185, 420, 2850, 0.97)
  }),
  echo: sound(210, 0.047, 70, c => {
    c.sweep(0, 116, 1180, 426, 0.55)
    c.sweep(39, 148, 890, 322, 0.31)
    c.bell(2, 158, 1046.5, 0.27)
  }),
  counter: sound(256, 0.058, 125, c => {
    c.noise(0, 158, 760, 5400, 0.98, 37)
    c.sweep(0, 205, 220, 1330, 0.49, 18)
    c.bell(52, 204, 1318.51, 0.41)
  }),

  // The shield rings and bends. A hull strike has a much lower double knock.
  shield: sound(265, 0.068, 84, c => {
    c.noise(0, 48, 940, 5000, 1.23)
    c.sweep(0, 245, 745, 352, 0.62)
    c.sweep(2, 234, 1270, 714, 0.4)
    c.sweep(6, 175, 275, 126, 0.48)
    c.bell(18, 247, 1010, 0.38)
  }),
  shieldBreak: sound(348, 0.073, 100, c => {
    c.sweep(0, 287, 712, 83, 0.73)
    c.noise(0, 151, 650, 5150, 1.34)
    c.bell(24, 201, 1670, 0.32)
    c.bell(59, 248, 970, 0.27)
  }),
  recharge: sound(305, 0.052, 120, c => {
    c.sweep(0, 243, 278, 659, 0.48, 19)
    c.bell(55, 250, 987.77, 0.49)
  }),
  damage: sound(320, 0.092, 100, c => {
    c.noise(0, 114, 370, 3850, 1.48)
    c.sweep(0, 267, 246, 75, 0.94)
    c.sweep(0, 173, 501, 164, 0.47)
    c.sweep(72, 246, 241, 124, 0.52)
    c.noise(72, 64, 575, 2950, 0.81)
    c.sweep(73, 210, 483, 250, 0.36)
  }),
  death: sound(840, 0.114, 300, c => {
    c.sample(0, explosionSamples(2), 0.92)
    c.sweep(0, 573, 226, 47, 0.83)
    c.sweep(12, 787, 637, 78, 0.5, 42)
    c.sweep(56, 775, 436, 62, 0.42, 34)
    c.noise(90, 729, 118, 1660, 0.8, 35)
  }),

  // One tonal palette ties pickups, refits and the victory fireworks together.
  geom: sound(133, 0.038, 45, (c, step) => {
    c.bell(0, 133, PENTATONIC[step], 0.7 - step * 0.022)
    c.sweep(0, 45, 780, 395, 0.22)
  }, PENTATONIC.length),
  pickup: sound(285, 0.055, 98, c => {
    c.bell(0, 192, 659.25, 0.65)
    c.bell(55, 230, 987.77, 0.6)
  }),
  repair: sound(338, 0.056, 105, c => {
    c.bell(0, 264, 392, 0.6)
    c.bell(64, 274, 523.25, 0.6)
    c.sweep(30, 255, 314, 329.63, 0.33, 25)
  }),
  refit: sound(498, 0.074, 140, (c, step) => {
    const root = PENTATONIC[step]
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
    c.sweep(0, 184, 223, 392, 0.47, 8)
    c.bell(65, 259, 523.25, 0.49)
  }),

  // Boss alarms and phase changes stay rhythmically distinct from rewards.
  warning: sound(525, 0.1, 275, c => {
    alarm(c, 0, 369.99)
    alarm(c, 218, 493.88)
    c.sweep(0, 525, 135, 83, 0.38, 12)
  }),
  part: sound(456, 0.082, 82, c => {
    c.sample(0, explosionSamples(0), 0.65)
    c.sweep(0, 263, 315, 94, 0.82)
    c.sweep(0, 322, 843, 571, 0.37)
    c.noise(48, 163, 1320, 6350, 1.12)
  }),
  exposed: sound(469, 0.079, 160, c => {
    c.noise(0, 201, 1120, 6220, 1.28)
    c.sweep(0, 375, 142, 740, 0.55, 9)
    c.bell(72, 397, 987.77, 0.57)
  }),
  phase: sound(563, 0.092, 160, c => {
    c.sweep(0, 415, 385, 69, 0.82)
    c.noise(0, 325, 252, 3100, 1.25, 15)
    alarm(c, 92, 370)
    alarm(c, 237, 277.18)
  }),
  victory: sound(894, 0.105, 350, c => {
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
    c.sample(0, explosionSamples(2), 0.81)
    c.sweep(0, 708, 224, 49, 0.93)
    c.sweep(18, 632, 415, 1650, 0.32, 42)
    c.noise(36, 749, 320, 4210, 1.16, 65)
  }),
  singularity: sound(680, 0.094, 180, c => {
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
