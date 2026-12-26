import { WebPlatform } from './platform.ts'
import type { DomCanvas, WebDocument, WebWindow, WindowMetrics, RewardedAdResult } from './platform.ts'
import { TapRewardedVideo } from './taptap-ad.ts'
import type { TapVideo } from './taptap-ad.ts'

export interface TapHost {
  createRewardedVideoAd?(options: { orientation: 'portrait' }): TapVideo
  getMenuButtonBoundingClientRect?(): { bottom: number }
  onHide?(listener: () => void): void
  onShow?(listener: () => void): void
}

export class TapTapPlatform extends WebPlatform {
  private readonly tap?: TapHost
  private readonly reward?: TapRewardedVideo
  readonly showRewardedAd?: () => Promise<RewardedAdResult>

  constructor(canvas: HTMLCanvasElement, tap?: TapHost) {
    super(window as unknown as WebWindow, document as unknown as WebDocument, canvas as unknown as DomCanvas, true)
    this.tap = tap
    if (tap?.createRewardedVideoAd) {
      const reward = new TapRewardedVideo(() => tap.createRewardedVideoAd!({ orientation: 'portrait' }))
      this.reward = reward
      this.showRewardedAd = () => reward.show()
    }
  }

  prepareRewardedAd(): void { this.reward?.prepare() }
  rewardedAdReady(): boolean { return this.reward?.ready ?? false }

  override metrics(): WindowMetrics {
    const base = super.metrics()
    const style = getComputedStyle(document.getElementById('safe-area')!)
    let menuBottom = 0
    try {
      menuBottom = this.tap?.getMenuButtonBoundingClientRect?.()?.bottom ?? 0
    } catch { /* CSS covers containers without a native menu API. */ }
    return {
      ...base,
      safeTop: parseFloat(style.paddingTop) || 0, safeBottom: parseFloat(style.paddingBottom) || 0,
      safeLeft: parseFloat(style.paddingLeft) || 0, safeRight: parseFloat(style.paddingRight) || 0,
      menuBottom: Number.isFinite(menuBottom) && menuBottom <= base.height / 3 ? Math.max(0, menuBottom) : 0
    }
  }

  override onResize(listener: () => void): void {
    super.onResize(listener)
    window.visualViewport?.addEventListener('resize', listener)
    window.requestAnimationFrame(() => listener())
    this.tap?.onShow?.(listener)
  }

  override onVisibility(listener: (visible: boolean) => void): void {
    let foreground = true, page = true, active = true
    const sync = (): void => {
      if (active === (foreground && page)) return
      active = foreground && page
      listener(active)
    }
    super.onVisibility(visible => { page = visible; sync() })
    if (this.tap?.onHide && this.tap.onShow) {
      this.tap.onHide(() => { foreground = false; sync() })
      this.tap.onShow(() => { foreground = true; sync() })
    }
  }
}
