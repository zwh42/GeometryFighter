export type PressurePhase = 'steady' | 'surge' | 'breather'

export interface Difficulty {
  cap: number
  batch: number
  interval: number
  speed: number
  healthBonus: number
  armoredChance: number
  phase: PressurePhase
}

export function sampleDifficulty(elapsed: number, out: Difficulty): void {
  const seconds = Math.max(0, elapsed)
  const cycle = (seconds - 36) % 34
  out.phase = seconds < 36 ? 'steady' : cycle < 7 ? 'surge' : cycle >= 28 ? 'breather' : 'steady'
  out.cap = Math.min(115, 22 + Math.floor(seconds * 0.32))
  out.batch = Math.min(9, 2 + Math.floor(seconds / 24))
  out.interval = Math.max(0.22, 0.96 - seconds * 0.0034)
  out.speed = Math.min(2.05, 1 + seconds * 0.0042)
  out.healthBonus = Math.min(3, Math.floor(seconds / 65)) + Math.floor(Math.max(0, seconds - 195) / 95)
  out.armoredChance = seconds < 42 ? 0 : Math.min(0.11, 0.055 + (seconds - 42) * 0.0003)
  if (out.phase === 'surge') {
    out.batch = Math.min(10, out.batch + 2)
    out.interval *= 0.72
  } else if (out.phase === 'breather') {
    out.batch = Math.max(1, out.batch - 1)
    out.interval *= 1.38
  }
}
