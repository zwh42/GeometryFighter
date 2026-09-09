export type PressurePhase = 'steady' | 'surge' | 'breather'

export interface Difficulty {
  cap: number
  batch: number
  interval: number
  speed: number
  phase: PressurePhase
}

export function sampleDifficulty(elapsed: number, out: Difficulty): void {
  const seconds = Math.max(0, elapsed)
  const cycle = (seconds - 45) % 36
  out.phase = seconds < 45 ? 'steady' : cycle < 6 ? 'surge' : cycle >= 30 ? 'breather' : 'steady'
  out.cap = Math.min(100, 18 + Math.floor(seconds * 0.24))
  out.batch = Math.min(7, 1 + Math.floor(seconds / 28))
  out.interval = Math.max(0.24, 1.1 - seconds * 0.0035)
  out.speed = Math.min(1.95, 1 + seconds * 0.0038)
  if (out.phase === 'surge') {
    out.batch = Math.min(8, out.batch + 1)
    out.interval *= 0.72
  } else if (out.phase === 'breather') {
    out.batch = Math.max(1, out.batch - 1)
    out.interval *= 1.4
  }
}
