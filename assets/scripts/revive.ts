import type { PlatformHost } from './platform.ts'
import type { GeometryWorld } from './simulation.ts'

const INTRO_DONE = 'nova-rift-revive-intro-v1'

// Count actual flight time, never time spent in a menu, a video or the background.
// Once both first-launch conditions are met they survive restarts on this device.
export class ReviveEligibility {
  private readonly host: PlatformHost
  private eligible = false
  private flightTime = 0
  private clearedSector = false
  private prepared = false

  constructor(host: PlatformHost) {
    this.host = host
    if (host.showRewardedAd) {
      try { this.eligible = host.storageGet(INTRO_DONE) === '1' } catch {}
    }
  }

  beginRun(): void { this.prepared = false }

  advance(seconds: number, cleared: number): void {
    if (this.prepared || !this.host.showRewardedAd) return
    if (!this.eligible) {
      this.flightTime += Math.max(0, seconds)
      this.clearedSector ||= cleared > 0
      if (!this.clearedSector || this.flightTime < 60) return
      this.eligible = true
      try { this.host.storageSet(INTRO_DONE, '1') } catch {}
    }
    this.prepared = true
    this.host.prepareRewardedAd?.()
  }

  available(world: GeometryWorld): boolean {
    return this.eligible && world.canRevive && !!this.host.showRewardedAd &&
      (this.host.rewardedAdReady?.() ?? true)
  }
}
