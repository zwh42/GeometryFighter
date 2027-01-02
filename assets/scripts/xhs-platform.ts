import { WebCanvasPlatform } from './platform.ts'
import type { DomCanvas, WebDocument, WebWindow, WindowMetrics } from './platform.ts'
import { webMusic } from './web-music.ts'

// These settings match the Xiaohongshu release form. The client rechecks eligibility.
export const XHS_RELEASE = { version: '4.3.0', rewardEnabled: true } as const
export const XHS_TRACKS = ['music/bgm.mp3', 'music/grid-runner-pulse.mp3', 'music/neon-vector-space.mp3', 'music/gravity-coin-alt.mp3']

interface Rect { width: number; height: number; bottom: number; top: number }
interface WindowInfo {
  safeArea?: Rect
  windowHeight?: number
  menuButtons?: Record<string, Rect | null>
}
interface Launch { miniToolEnv?: { buildVersion?: string | number; windowInfo?: WindowInfo } }
interface MiniTool {
  rewardAuthor?(): Promise<unknown>
  getLaunchOptions?(): Promise<Launch>
  getStorage?(options: { key: string }): Promise<{ data: string | null }>
  setStorage?(options: { key: string; data: string }): Promise<unknown>
  getWindowInfo?(): Promise<WindowInfo>
  vibrateShort?(options: { type: 'medium' | 'heavy' }): Promise<unknown>
}
export interface Xhs { launchOptions?: Launch; miniTool?: MiniTool }

const SAVE_KEY = 'nova-rift-v1'
function version(launch?: Launch): number {
  const build = String(launch?.miniToolEnv?.buildVersion)
  return /^[1-9]\d{6,}$/.test(build) && Number.isSafeInteger(Number(build)) ? Math.floor(Number(build) / 1000) : 0
}

// Hydrate once before GameApp's synchronous reads. Never overwrite a save if reading it failed.
export async function openSession(xhs: Xhs | undefined, warn: () => void) {
  const api = xhs?.miniTool
  let launch = xhs?.launchOptions
  let values = new Map<string, string>()
  let writable = false
  let pending = Promise.resolve()
  try {
    if (!version(launch) && api?.getLaunchOptions) launch = await api.getLaunchOptions()
    if (version(launch) >= 9460 && api?.getStorage && api.setStorage) {
      const { data } = await api.getStorage({ key: SAVE_KEY })
      if (data !== null && data !== '') {
        const saved = JSON.parse(data)
        if (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
          Object.values(saved).some(item => typeof item !== 'string')) throw Error('Invalid save')
        values = new Map(Object.entries(saved))
      }
      writable = true
    }
  } catch { /* Stay in memory for this session. */ }
  if (!writable) warn()
  return {
    api, client: version(launch), info: launch?.miniToolEnv?.windowInfo,
    get(key: string) { return values.get(key) || '' },
    set(key: string, value: string) {
      values.set(key, value)
      if (!writable) return
      // Serialize writes so a slower, earlier bridge call cannot roll back a high score.
      pending = pending.then(async () => {
        const save: Record<string, string> = Object.create(null)
        values.forEach((v, k) => { save[k] = v })
        await api!.setStorage!({ key: SAVE_KEY, data: JSON.stringify(save) })
      }).catch(warn)
    }
  }
}

export function containerMetrics(base: WindowMetrics, info?: WindowInfo): WindowMetrics {
  const buttons = info?.menuButtons ?? {}
  let menuBottom = 0
  for (const rect of Object.values(buttons)) {
    if (rect && rect.width > 0 && rect.height > 0 && rect.bottom <= base.height / 3)
      menuBottom = Math.max(menuBottom, rect.bottom)
  }
  return {
    ...base, menuBottom,
    safeTop: Math.max(base.safeTop, info?.safeArea?.top || 0),
    safeBottom: Math.max(base.safeBottom, info?.windowHeight && info.safeArea ? info.windowHeight - info.safeArea.bottom : 0),
    pixelRatio: Math.min(1.5, base.pixelRatio || 1, Math.sqrt(2000000 / (base.width * base.height)))
  }
}

type Session = Awaited<ReturnType<typeof openSession>>

export function authorReward(session: Pick<Session, 'client' | 'api'>, enabled: boolean, unavailable: () => void) {
  const { api, client } = session
  if (!enabled || client < 9533 || typeof api?.rewardAuthor !== 'function') return undefined
  let pending = false
  return async () => {
    if (pending) return
    pending = true
    try {
      // The client handles the gift panel. Opening it says nothing about payment.
      await api.rewardAuthor!()
    } catch { unavailable() }
    finally { pending = false }
  }
}

export class XhsPlatform extends WebCanvasPlatform {
  readonly rewardAuthor?: () => void
  readonly musicHost = webMusic(this, XHS_TRACKS)
  private readonly session: Session
  private info?: WindowInfo

  constructor(canvas: HTMLCanvasElement, session: Session) {
    super(window as unknown as WebWindow, document as unknown as WebDocument, canvas as unknown as DomCanvas, true, '.woff')
    this.rewardAuthor = authorReward(session, XHS_RELEASE.rewardEnabled, () => {
      const message = document.getElementById('reward-unavailable')!
      message.hidden = false
      window.setTimeout(() => { message.hidden = true }, 2500)
    })
    this.session = session
    this.info = session.info
  }

  storageGet(key: string): string { return this.session.get(key) }
  storageSet(key: string, value: string): void { this.session.set(key, value) }

  override metrics(): WindowMetrics {
    const style = getComputedStyle(document.getElementById('safe-area')!)
    return containerMetrics({ ...super.metrics(), safeTop: parseFloat(style.paddingTop) || 0,
      safeBottom: parseFloat(style.paddingBottom) || 0 }, this.info)
  }

  override onResize(listener: () => void): void {
    const { api, client } = this.session
    let resizeSeq = 0
    const refresh = async () => {
      const seq = ++resizeSeq
      listener()
      if (client >= 9490 && api?.getWindowInfo) {
        try {
          const next = await api.getWindowInfo()
          if (seq !== resizeSeq) return
          this.info = next
        } catch { return }
        listener()
      }
    }
    super.onResize(refresh)
    window.visualViewport?.addEventListener('resize', refresh)
    window.requestAnimationFrame(refresh)
  }

  private async pulse(type: 'medium' | 'heavy'): Promise<void> {
    const { api, client } = this.session
    if (client >= 9500 && api?.vibrateShort) {
      try { await api.vibrateShort({ type }) } catch { /* optional haptics */ }
    }
  }
  vibrateSuperWeapon(): void { void this.pulse('medium') }
  vibrateShipDestroyed(): void { void this.pulse('heavy') }
}
