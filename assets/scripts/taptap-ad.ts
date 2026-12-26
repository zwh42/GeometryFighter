import type { RewardedAdResult } from './platform.ts'

export interface TapVideo {
  onLoad(listener: () => void): void
  onError(listener: (error: unknown) => void): void
  onClose(listener: (result?: { isEnded?: boolean }) => void): void
  load(): Promise<void>
  show(): Promise<void>
}

// TapTap owns a single video object. A fulfilled show() only confirms it opened.
// A late close after a timeout has no request ID, so retire that session.
export class TapRewardedVideo {
  private readonly create: () => TapVideo
  private video?: TapVideo
  private status: 'idle' | 'loading' | 'ready' | 'showing' | 'disabled' = 'idle'
  private pending?: (result: RewardedAdResult) => void

  constructor(create: () => TapVideo) {
    this.create = create
  }

  get ready(): boolean { return this.status === 'ready' }

  prepare(): void {
    if (this.status !== 'idle') return
    this.status = 'loading'
    try {
      if (!this.video) {
        // Creation starts the first load. Subsequent loads start automatically on close.
        const video = this.create()
        video.onLoad(() => {
          if (this.status === 'loading' || this.status === 'idle') this.status = 'ready'
        })
        video.onError(() => {
          if (this.pending) this.pending({ ended: false })
          else if (this.status !== 'disabled') this.status = 'idle'
        })
        video.onClose(result => this.pending?.({ ended: result?.isEnded === true }))
        this.video = video
      } else {
        void this.video.load().catch(() => {
          if (this.status === 'loading') this.status = 'idle'
        })
      }
    } catch {
      this.status = 'disabled'
    }
  }

  show(): Promise<RewardedAdResult> {
    const video = this.video
    if (!video || !this.ready) return Promise.resolve({ ended: false })
    this.status = 'showing'
    return new Promise(resolve => {
      const finish = (result: RewardedAdResult): void => {
        if (this.pending !== finish) return
        clearTimeout(timer)
        this.pending = undefined
        if (this.status !== 'disabled') this.status = 'idle'
        resolve(result)
      }
      const timer = setTimeout(() => {
        this.status = 'disabled'
        finish({ ended: false })
      }, 180000)
      this.pending = finish
      try {
        void video.show().catch(() => finish({ ended: false }))
      } catch {
        finish({ ended: false })
      }
    })
  }
}
