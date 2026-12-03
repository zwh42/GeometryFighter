// One platform seam for the standalone runtime: WeChat mini-game on one side,
// browsers on the other. The game shell sees logical-pixel touches, window
// metrics with a y-down safe area, cached storage, and a rasterizing text
// factory; it never touches wx or DOM APIs directly.

import type { LabelConfig, RasterFactory, RasterHandle } from './text-surface.ts'
import { TextLabel, TEXT_RASTER_SCALE } from './text-surface.ts'
import { COLORS } from './design-tokens.ts'

export interface TouchPoint {
  readonly id: number
  readonly x: number
  readonly y: number
}

export interface KeyEvent {
  readonly key: string
}

export interface WindowMetrics {
  readonly width: number
  readonly height: number
  readonly safeLeft: number
  readonly safeRight: number
  readonly safeTop: number
  readonly safeBottom: number
  readonly menuBottom: number
  readonly pixelRatio?: number
}

export interface TouchHandlers {
  readonly start: (point: TouchPoint) => void
  readonly move: (point: TouchPoint) => void
  readonly end: (id: number) => void
}

export interface KeyHandlers {
  readonly down: (event: KeyEvent) => void
  readonly up: (event: KeyEvent) => void
}

export interface RewardedAdResult {
  // True only when the player watched the video through to its end.
  readonly ended: boolean
}

// The open data domain draws friend rankings onto this canvas; it is the only
// channel back to the game, so nothing about friends ever reaches game logic.
export interface RankingHost {
  readonly canvas: { width: number; height: number }
  postMessage(message: unknown): void
}

export interface LaunchOptions {
  readonly query: Readonly<Record<string, string>>
  // Present when the game was opened from a card shared into a group chat.
  readonly shareTicket: string
}

export interface SharePayload {
  readonly title: string
  readonly query: string
}

export interface PlatformHost {
  readonly kind: 'wechat' | 'web'
  readonly glCanvas: unknown
  readonly createRaster: RasterFactory
  rasterizeLabel(label: TextLabel): void
  metrics(): WindowMetrics
  onResize(listener: () => void): void
  onTouch(handlers: TouchHandlers): void
  onKey(handlers: KeyHandlers): void
  onVisibility(listener: (visible: boolean) => void): void
  onFontLoaded?(listener: () => void): void
  vibrateSuperWeapon?(): void
  // Resolves when the ad closes or cannot be shown, not when it first opens.
  showInterstitialAd?(): Promise<void>
  // Present only where a rewarded video can actually be offered; its absence
  // hides every offer that depends on one.
  readonly showRewardedAd?: () => Promise<RewardedAdResult>
  // WeChat's open data domain, when the runtime and package provide one.
  readonly ranking?: RankingHost
  // Stores one leaderboard value under a key for the signed-in player.
  saveRankingScore?(key: string, value: string): Promise<boolean>
  // An active share from a tap, plus the passive menu's default card.
  readonly share?: (payload: SharePayload) => void
  setDefaultShare?(payload: SharePayload): void
  launchOptions?(): LaunchOptions
  onLaunchOptions?(listener: (options: LaunchOptions) => void): void
  storageGet(key: string): string
  storageSet(key: string, value: string): void
  requestFrame(callback: () => void): void
  now(): number
}

// The subset of CanvasRenderingContext2D the label rasterizer needs; both the
// WeChat offscreen canvas and a browser canvas provide it.
export interface RasterContext2D {
  font: string
  textBaseline: string
  textAlign: string
  lineWidth: number
  strokeStyle: string
  fillStyle: string
  clearRect(x: number, y: number, width: number, height: number): void
  strokeText(text: string, x: number, y: number): void
  fillText(text: string, x: number, y: number): void
}

const MONO_STACK = "ui-monospace,'SF Mono',Menlo,Consolas,'Courier New',monospace"
const SANS_STACK = "system-ui,-apple-system,'PingFang SC','Noto Sans SC',sans-serif"

// The bundled display face is the unmodified DingTalk JinBuTi (钉钉进步体,
// permanently free for commercial use; see fonts/LICENSE-NOTE.txt). Every
// other label stays on the stacks above.
const DISPLAY_FONT_FAMILY = 'jihekongzhan-title'
const DISPLAY_FONT_SOURCE = 'fonts/DingTalk-JinBuTi.ttf'
// wx.loadFont registers the face under the family name baked into the TTF
// ("DingTalk JinBuTi"), not under a caller-chosen name like the web FontFace
// API, so the WeChat platform adopts the returned name here.
let displayFontFamily = DISPLAY_FONT_FAMILY

function fontFor(config: LabelConfig): string {
  if (config.display) return `${Math.round(config.fontSize * TEXT_RASTER_SCALE)}px '${displayFontFamily}','PingFang SC','Noto Sans SC',sans-serif`
  return `700 ${Math.round(config.fontSize * TEXT_RASTER_SCALE)}px ${config.monospace ? MONO_STACK : SANS_STACK}`
}

// The display face registers during platform boot (synchronously through
// wx.loadFont, asynchronously through the web FontFace), so each platform
// gates a one-shot notification; the shell then re-rasterizes labels that
// were first drawn against the system CJK fallback.
class DisplayFontGate {
  private ready = false
  private listeners: (() => void)[] = []

  notify(): void {
    if (this.ready) return
    this.ready = true
    for (const listener of this.listeners) listener()
    this.listeners = []
  }

  add(listener: () => void): void {
    if (this.ready) listener()
    else this.listeners.push(listener)
  }
}

export function rasterizeLabelWith(context: RasterContext2D, label: TextLabel, pixelWidth: number, pixelHeight: number): void {
  const config = label.config
  context.clearRect(0, 0, pixelWidth, pixelHeight)
  context.font = fontFor(config)
  context.textBaseline = 'middle'
  context.textAlign = config.align
  const lines = label.string.split('\n')
  const originX = config.align === 'left' ? 0 : config.align === 'right' ? pixelWidth : pixelWidth * 0.5
  for (let index = 0; index < lines.length; index += 1) {
    const y = (index + 0.5) * config.lineHeight * TEXT_RASTER_SCALE
    if (config.outlineWidth > 0) {
      context.lineWidth = config.outlineWidth * 2 * TEXT_RASTER_SCALE
      context.strokeStyle = COLORS.background
      context.strokeText(lines[index], originX, y)
    }
    context.fillStyle = label.colorHex
    context.fillText(lines[index], originX, y)
  }
  label.dirty = false
}

interface MiniGameSafeArea {
  readonly left?: number
  readonly right?: number
  readonly top?: number
  readonly bottom?: number
}

interface MiniGameTouch {
  readonly identifier: number
  readonly clientX: number
  readonly clientY: number
}

interface MiniGameTouchEvent {
  readonly changedTouches: readonly MiniGameTouch[]
}

interface MiniGameKeyboardEvent {
  readonly type: 'keydown' | 'keyup'
  readonly key: string
}

interface MiniGameWindowInfo {
  readonly windowWidth?: number
  readonly windowHeight?: number
  readonly pixelRatio?: number
  readonly safeArea?: MiniGameSafeArea
}

interface MiniGameInterstitialAd {
  show(): Promise<void>
  onClose(listener: () => void): void
  onError(listener: (error: unknown) => void): void
}

interface MiniGameRewardedVideoAd {
  show(): Promise<void>
  load?(): Promise<void>
  onClose(listener: (result?: { isEnded?: boolean }) => void): void
  onError(listener: (error: unknown) => void): void
}

interface MiniGameLaunchResult {
  query?: Record<string, string>
  shareTicket?: string
}

interface MiniGameOpenDataContext {
  canvas: { width: number; height: number }
  postMessage(message: unknown): void
}

const INTERSTITIAL_AD_UNIT_ID = 'adunit-9e8d80cc06b9d374'
const PREVIEW_AD_SECONDS = 1.2
// Rewarded videos fund the revive and the time extension. The unit has to be
// created first (mp.weixin.qq.com → 流量主 → 广告位管理 → 激励视频) and its
// ID pasted here; while this is empty no reward offer is shown.
const REWARDED_AD_UNIT_ID = ''
// A rewarded video that never reports a close would otherwise hold the
// settlement screen forever.
const REWARDED_AD_TIMEOUT_MS = 180000
const SHARE_IMAGE = 'share.png'

interface MiniGameApi {
  createCanvas(): unknown
  createInterstitialAd?(options: { readonly adUnitId: string }): MiniGameInterstitialAd
  createRewardedVideoAd?(options: { readonly adUnitId: string }): MiniGameRewardedVideoAd
  getOpenDataContext?(): MiniGameOpenDataContext
  getLaunchOptionsSync?(): MiniGameLaunchResult
  setUserCloudStorage?(options: { readonly KVDataList: readonly { readonly key: string; readonly value: string }[]; readonly success?: () => void; readonly fail?: (error: unknown) => void }): void
  showShareMenu?(options: { readonly withShareTicket?: boolean; readonly menus?: readonly string[] }): void
  onShareAppMessage?(listener: () => { title: string; query: string; imageUrl?: string }): void
  shareAppMessage?(options: { title: string; query: string; imageUrl?: string }): void
  createOffscreenCanvas?(options?: { readonly type?: '2d' | 'webgl'; readonly width?: number; readonly height?: number }): unknown
  createWebAudioContext?(): AudioContext
  createInnerAudioContext?(): {
    loop: boolean
    autoplay: boolean
    volume: number
    src: string
    play?(): void
    pause?(): void
    readonly currentTime?: number
    readonly duration?: number
    onEnded?(callback: () => void): void
  }
  loadSubpackage?(options: { readonly name: string; readonly success: () => void }): void
  getWindowInfo?(): MiniGameWindowInfo
  getSystemInfoSync?(): MiniGameWindowInfo
  getMenuButtonBoundingClientRect?(): { readonly bottom: number }
  onWindowResize(listener: () => void): void
  onTouchStart(listener: (event: MiniGameTouchEvent) => void): void
  onTouchMove(listener: (event: MiniGameTouchEvent) => void): void
  onTouchEnd(listener: (event: MiniGameTouchEvent) => void): void
  onTouchCancel(listener: (event: MiniGameTouchEvent) => void): void
  onKeyboardEvent?(listener: (event: MiniGameKeyboardEvent) => void): void
  onHide(listener: () => void): void
  onShow(listener: (result?: MiniGameLaunchResult) => void): void
  getStorageSync(key: string): string
  setStorageSync(key: string, value: string): void
  setPreferredFramesPerSecond?(fps: number): void
  loadFont?(path: string): string
  vibrateShort?(options: { readonly type: 'heavy'; readonly fail: () => void }): void
}

export type { MiniGameApi }

declare global {
  // eslint-disable-next-line no-var
  var wx: MiniGameApi | undefined
}

function asRasterContext(handle: unknown): RasterContext2D {
  return handle as RasterContext2D
}

interface WxRasterCanvas {
  getContext?(type: '2d'): unknown
  width?: number
  height?: number
}

// wx.createOffscreenCanvas is absent on some reviewed device combinations —
// the 1.7.0 submission was rejected on iPhone 13 / iOS 26.5 / WeChat 8.0.75
// with "createOffscreenCanvas is not a function" freezing the boot screen —
// and clients predating base library 2.16.1 only provide the argument-free
// legacy form. Probe every form and finally fall back to repeated
// wx.createCanvas() calls: the constructor's first call already claimed the
// on-screen canvas for GL, so each later call returns an offscreen canvas.
function createWeChatRaster(api: MiniGameApi, width: number, height: number): RasterHandle {
  if (typeof api.createOffscreenCanvas === 'function') {
    const offscreen = api.createOffscreenCanvas.bind(api)
    const modern = sizedRaster(() => offscreen({ type: '2d', width, height }), width, height)
    if (modern !== null) return modern
    const legacy = sizedRaster(() => offscreen(), width, height)
    if (legacy !== null) return legacy
  }
  const canvas = api.createCanvas() as WxRasterCanvas
  canvas.width = width
  canvas.height = height
  return canvas
}

function sizedRaster(create: () => unknown, width: number, height: number): RasterHandle | null {
  let canvas: WxRasterCanvas | null = null
  try {
    canvas = create() as WxRasterCanvas | null
  } catch (error) {
    return null
  }
  if (!canvas || typeof canvas.getContext !== 'function' || !canvas.getContext('2d')) return null
  try {
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
  } catch (error) {
    // Locked-size legacy canvases are unusable; take the next fallback form.
    return null
  }
  return canvas.width === width && canvas.height === height ? canvas : null
}

function readLaunchOptions(result: MiniGameLaunchResult | undefined): LaunchOptions {
  const query: Record<string, string> = {}
  if (result?.query && typeof result.query === 'object') {
    for (const [key, value] of Object.entries(result.query)) if (typeof value === 'string') query[key] = value
  }
  return { query, shareTicket: typeof result?.shareTicket === 'string' ? result.shareTicket : '' }
}

function openRankingHost(api: MiniGameApi): RankingHost | undefined {
  if (typeof api.getOpenDataContext !== 'function') return undefined
  try {
    const context = api.getOpenDataContext()
    if (!context || !context.canvas || typeof context.postMessage !== 'function') return undefined
    return { canvas: context.canvas, postMessage: (message: unknown) => context.postMessage(message) }
  } catch (error) {
    console.error('开放数据域初始化失败', error)
    return undefined
  }
}

// Every optional capability below is probed separately: a base library or a
// package that lacks one must still boot into a playable game.
export class WeChatPlatform implements PlatformHost {
  readonly kind = 'wechat' as const
  readonly glCanvas: unknown
  readonly createRaster: RasterFactory
  readonly showRewardedAd?: () => Promise<RewardedAdResult>
  readonly ranking?: RankingHost
  private readonly api: MiniGameApi
  private readonly displayFont = new DisplayFontGate()
  private interstitialAd: MiniGameInterstitialAd | null = null
  private interstitialPromise: Promise<void> | null = null
  private finishInterstitialAd: (() => void) | null = null
  private rewardedAd: MiniGameRewardedVideoAd | null = null
  private rewardedPromise: Promise<RewardedAdResult> | null = null
  private finishRewardedAd: ((result: RewardedAdResult) => void) | null = null
  private rewardedTimeout: ReturnType<typeof setTimeout> | null = null
  private defaultShare: SharePayload = { title: '几何空战 · 霓虹街机射击', query: '' }

  constructor() {
    const api = globalThis.wx
    if (!api) throw new Error('WeChatPlatform requires the wx mini-game runtime')
    this.api = api
    this.glCanvas = api.createCanvas()
    this.createRaster = (width, height) => createWeChatRaster(api, width, height)
    api.setPreferredFramesPerSecond?.(60)
    this.ranking = openRankingHost(api)
    if (REWARDED_AD_UNIT_ID !== '') this.showRewardedAd = this.createRewardedAd(api)
    try {
      const loadedFamily = api.loadFont?.(DISPLAY_FONT_SOURCE)
      if (typeof loadedFamily === 'string' && loadedFamily !== '' && loadedFamily !== 'sans-serif') {
        displayFontFamily = loadedFamily
      }
    } catch (error) {
      // An unreadable font leaves labels on the system CJK stacks below.
    }
    this.displayFont.notify()
    this.initializeInterstitialAd()
    this.enableSharing()
  }

  // The rewarded video follows the documented load-then-show recovery: a
  // rejected show usually means nothing is loaded yet.
  private createRewardedAd(api: MiniGameApi): (() => Promise<RewardedAdResult>) | undefined {
    if (typeof api.createRewardedVideoAd !== 'function') return undefined
    try {
      const ad = api.createRewardedVideoAd({ adUnitId: REWARDED_AD_UNIT_ID })
      ad.onError((error) => {
        console.error('激励视频广告错误', error)
        this.settleRewardedAd({ ended: false })
      })
      // Before base library 2.1.0 the close event carries no isEnded; a close
      // from such a runtime still counts as watched.
      ad.onClose((result) => this.settleRewardedAd({ ended: result?.isEnded !== false }))
      this.rewardedAd = ad
      ad.load?.().catch(() => undefined)
      return () => this.presentRewardedAd()
    } catch (error) {
      console.error('激励视频广告初始化失败', error)
      return undefined
    }
  }

  private presentRewardedAd(): Promise<RewardedAdResult> {
    const ad = this.rewardedAd
    if (!ad) return Promise.resolve({ ended: false })
    if (this.rewardedPromise) return this.rewardedPromise
    let settle!: (result: RewardedAdResult) => void
    const pending = new Promise<RewardedAdResult>((resolve) => { settle = resolve })
    this.rewardedPromise = pending
    const finish = (result: RewardedAdResult): void => {
      // A late event from an earlier video must not settle a newer one.
      if (this.finishRewardedAd !== finish) return
      this.finishRewardedAd = null
      this.rewardedPromise = null
      if (this.rewardedTimeout !== null) clearTimeout(this.rewardedTimeout)
      this.rewardedTimeout = null
      settle(result)
    }
    this.finishRewardedAd = finish
    this.rewardedTimeout = setTimeout(() => finish({ ended: false }), REWARDED_AD_TIMEOUT_MS)
    const attempt = (retried: boolean): void => {
      if (this.finishRewardedAd !== finish) return
      let showing: Promise<void>
      try {
        showing = ad.show()
      } catch (error) {
        console.error('激励视频显示失败', error)
        finish({ ended: false })
        return
      }
      showing.catch((error: unknown) => {
        if (this.finishRewardedAd !== finish) return
        console.error('激励视频显示失败', error)
        if (retried || typeof ad.load !== 'function') {
          finish({ ended: false })
          return
        }
        // One reload, then a single second attempt.
        ad.load().then(() => attempt(true), (loadError: unknown) => {
          console.error('激励视频加载失败', loadError)
          finish({ ended: false })
        })
      })
    }
    attempt(false)
    return pending
  }

  private settleRewardedAd(result: RewardedAdResult): void {
    this.finishRewardedAd?.(result)
  }

  private enableSharing(): void {
    const api = this.api
    try {
      api.showShareMenu?.({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })
      api.onShareAppMessage?.(() => ({ ...this.defaultShare, imageUrl: SHARE_IMAGE }))
    } catch (error) {
      console.error('分享菜单初始化失败', error)
    }
  }

  private initializeInterstitialAd(): void {
    if (typeof this.api.createInterstitialAd !== 'function') return
    try {
      const ad = this.api.createInterstitialAd({ adUnitId: INTERSTITIAL_AD_UNIT_ID })
      ad.onClose(() => this.finishInterstitialAd?.())
      ad.onError((error) => {
        console.error('插屏广告错误', error)
        this.finishInterstitialAd?.()
      })
      this.interstitialAd = ad
    } catch (error) {
      console.error('插屏广告初始化失败', error)
    }
  }

  showInterstitialAd(): Promise<void> {
    const ad = this.interstitialAd
    if (!ad) return Promise.resolve()
    if (this.interstitialPromise) return this.interstitialPromise
    let complete!: () => void
    const pending = new Promise<void>((resolve) => { complete = resolve })
    const finish = (): void => {
      // A late rejection from an earlier show must not finish a newer ad.
      if (this.finishInterstitialAd !== finish) return
      this.finishInterstitialAd = null
      this.interstitialPromise = null
      complete()
    }
    this.interstitialPromise = pending
    this.finishInterstitialAd = finish
    try {
      // show() resolves on display; only onClose releases the game input.
      ad.show().catch((error: unknown) => {
        console.error('插屏广告显示失败', error)
        finish()
      })
    } catch (error) {
      console.error('插屏广告显示失败', error)
      finish()
    }
    return pending
  }

  onFontLoaded(listener: () => void): void {
    this.displayFont.add(listener)
  }

  rasterizeLabel(label: TextLabel): void {
    const canvas = label.raster as { getContext(type: '2d'): unknown }
    rasterizeLabelWith(asRasterContext(canvas.getContext('2d')), label, label.pixelWidth, label.pixelHeight)
  }

  metrics(): WindowMetrics {
    const info = this.api.getWindowInfo?.() ?? this.api.getSystemInfoSync?.() ?? {}
    const width = info.windowWidth ?? 390
    const height = info.windowHeight ?? 844
    const area = info.safeArea ?? {}
    return {
      width,
      height,
      safeLeft: area.left ?? 0,
      safeRight: width - (area.right ?? width),
      safeTop: area.top ?? 0,
      safeBottom: height - (area.bottom ?? height),
      menuBottom: this.api.getMenuButtonBoundingClientRect?.().bottom ?? 0,
      pixelRatio: typeof info.pixelRatio === 'number' && info.pixelRatio > 0 ? info.pixelRatio : 1
    }
  }

  onResize(listener: () => void): void {
    this.api.onWindowResize(listener)
  }

  onTouch(handlers: TouchHandlers): void {
    const toPoint = (touch: MiniGameTouch): TouchPoint => ({ id: touch.identifier, x: touch.clientX, y: touch.clientY })
    this.api.onTouchStart((event) => { for (const touch of event.changedTouches) handlers.start(toPoint(touch)) })
    this.api.onTouchMove((event) => { for (const touch of event.changedTouches) handlers.move(toPoint(touch)) })
    const finish = (event: MiniGameTouchEvent) => { for (const touch of event.changedTouches) handlers.end(touch.identifier) }
    this.api.onTouchEnd(finish)
    this.api.onTouchCancel(finish)
  }

  onKey(handlers: KeyHandlers): void {
    this.api.onKeyboardEvent?.((event) => {
      if (event.type === 'keydown') handlers.down({ key: event.key })
      else handlers.up({ key: event.key })
    })
  }

  onVisibility(listener: (visible: boolean) => void): void {
    this.api.onHide(() => listener(false))
    this.api.onShow(() => listener(true))
  }

  saveRankingScore(key: string, value: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof this.api.setUserCloudStorage !== 'function') {
        resolve(false)
        return
      }
      try {
        this.api.setUserCloudStorage({
          KVDataList: [{ key, value }],
          success: () => resolve(true),
          fail: (error) => {
            console.error('云端成绩保存失败', error)
            resolve(false)
          }
        })
      } catch (error) {
        console.error('云端成绩保存失败', error)
        resolve(false)
      }
    })
  }

  launchOptions(): LaunchOptions {
    return readLaunchOptions(this.api.getLaunchOptionsSync?.())
  }

  onLaunchOptions(listener: (options: LaunchOptions) => void): void {
    this.api.onShow((result) => {
      const options = readLaunchOptions(result)
      // A plain return to the foreground carries no card; only a share entry does.
      if (options.shareTicket !== '' || Object.keys(options.query).length > 0) listener(options)
    })
  }

  setDefaultShare(payload: SharePayload): void {
    this.defaultShare = payload
  }

  share(payload: SharePayload): void {
    try {
      this.api.shareAppMessage?.({ ...payload, imageUrl: SHARE_IMAGE })
    } catch (error) {
      console.error('分享失败', error)
    }
  }

  vibrateSuperWeapon(): void {
    try {
      this.api.vibrateShort?.({ type: 'heavy', fail: () => undefined })
    } catch {
      return
    }
  }

  storageGet(key: string): string {
    return this.api.getStorageSync(key) || ''
  }

  storageSet(key: string, value: string): void {
    this.api.setStorageSync(key, value)
  }

  requestFrame(callback: () => void): void {
    requestAnimationFrame(callback)
  }

  now(): number {
    return Date.now()
  }
}

export interface DomCanvas {
  getContext(type: 'webgl' | '2d', options?: unknown): unknown
  width: number
  height: number
  addEventListener(type: string, listener: (event: unknown) => void): void
  setPointerCapture?(pointerId: number): void
  style: Record<string, string>
}

interface PointerEventLike {
  readonly pointerId: number
  readonly clientX: number
  readonly clientY: number
  readonly key?: string
  preventDefault?(): void
}

// The preview package ships the display font beside index.html; a missing file
// or unsupported FontFace API just keeps the system CJK fallback.
function loadWebDisplayFont(win: WebWindow, doc: WebDocument, gate: DisplayFontGate): void {
  const FontFace = win.FontFace
  if (!FontFace || !doc.fonts) return
  const face = new FontFace(DISPLAY_FONT_FAMILY, `url(${DISPLAY_FONT_SOURCE})`)
  face.load().then(() => {
    doc.fonts?.add(face)
    gate.notify()
  }).catch(() => undefined)
}

export interface WebWindow {
  readonly innerWidth: number
  readonly innerHeight: number
  readonly devicePixelRatio?: number
  readonly localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void }
  readonly FontFace?: new (family: string, source: string) => { load(): Promise<unknown> }
  readonly navigator?: { vibrate?(duration: number): boolean }
  addEventListener(type: string, listener: (event: unknown) => void): void
}

export interface WebDocument {
  readonly visibilityState: string
  readonly fonts?: { add(font: unknown): void }
  createElement(tag: 'canvas'): DomCanvas
  getElementById(id: string): DomCanvas | null
  addEventListener(type: string, listener: () => void): void
}

export class WebPlatform implements PlatformHost {
  readonly kind = 'web' as const
  readonly glCanvas: unknown
  readonly createRaster: RasterFactory
  private rewardedPreview: ((result: RewardedAdResult) => void) | null = null
  private readonly win: WebWindow
  private readonly doc: WebDocument
  private readonly canvas: DomCanvas
  private readonly displayFont = new DisplayFontGate()

  constructor(win: WebWindow, doc: WebDocument, canvas: DomCanvas) {
    this.win = win
    this.doc = doc
    this.canvas = canvas
    this.glCanvas = canvas
    this.createRaster = (width, height) => {
      const raster = doc.createElement('canvas')
      raster.width = width
      raster.height = height
      return raster
    }
    canvas.style.width = '100vw'
    canvas.style.height = '100vh'
    canvas.style.touchAction = 'none'
    canvas.style.display = 'block'
    loadWebDisplayFont(win, doc, this.displayFont)
  }

  onFontLoaded(listener: () => void): void {
    this.displayFont.add(listener)
  }

  // The preview has no open data domain; this attaches the stand-in built on
  // the same runtime, so friend rankings show up there too.
  attachRanking(host: RankingHost): void {
    Object.defineProperty(this, 'ranking', { value: host, enumerable: true })
  }

  // The preview has no ad network. This stands in for a rewarded video that
  // finishes by itself, or that the player abandons when `completes` is false.
  enablePreviewAds(completes: boolean): void {
    Object.defineProperty(this, 'showRewardedAd', {
      value: () => new Promise<RewardedAdResult>((resolve) => {
        this.rewardedPreview = resolve
        setTimeout(() => this.finishPreviewAd(completes), PREVIEW_AD_SECONDS * 1000)
      })
    })
  }

  finishPreviewAd(ended: boolean): void {
    const resolve = this.rewardedPreview
    this.rewardedPreview = null
    resolve?.({ ended })
  }

  rasterizeLabel(label: TextLabel): void {
    rasterizeLabelWith(asRasterContext((label.raster as DomCanvas).getContext('2d')), label, label.pixelWidth, label.pixelHeight)
  }

  metrics(): WindowMetrics {
    return {
      width: this.win.innerWidth,
      height: this.win.innerHeight,
      safeLeft: 0,
      safeRight: 0,
      safeTop: 0,
      safeBottom: 0,
      menuBottom: 0,
      pixelRatio: typeof this.win.devicePixelRatio === 'number' && this.win.devicePixelRatio > 0 ? this.win.devicePixelRatio : 1
    }
  }

  onResize(listener: () => void): void {
    this.win.addEventListener('resize', listener)
  }

  onTouch(handlers: TouchHandlers): void {
    const canvas = this.canvas
    canvas.addEventListener('pointerdown', (raw) => {
      const event = raw as PointerEventLike
      event.preventDefault?.()
      canvas.setPointerCapture?.(event.pointerId)
      handlers.start({ id: event.pointerId, x: event.clientX, y: event.clientY })
    })
    canvas.addEventListener('pointermove', (raw) => {
      const event = raw as PointerEventLike
      handlers.move({ id: event.pointerId, x: event.clientX, y: event.clientY })
    })
    const finish = (raw: unknown) => handlers.end((raw as PointerEventLike).pointerId)
    canvas.addEventListener('pointerup', finish)
    canvas.addEventListener('pointercancel', finish)
  }

  onKey(handlers: KeyHandlers): void {
    this.win.addEventListener('keydown', (raw) => handlers.down({ key: (raw as PointerEventLike).key ?? '' }))
    this.win.addEventListener('keyup', (raw) => handlers.up({ key: (raw as PointerEventLike).key ?? '' }))
  }

  onVisibility(listener: (visible: boolean) => void): void {
    this.doc.addEventListener('visibilitychange', () => listener(this.doc.visibilityState === 'visible'))
  }

  vibrateSuperWeapon(): void {
    try {
      this.win.navigator?.vibrate?.(35)
    } catch {
      return
    }
  }

  storageGet(key: string): string {
    return this.win.localStorage.getItem(key) || ''
  }

  storageSet(key: string, value: string): void {
    this.win.localStorage.setItem(key, value)
  }

  requestFrame(callback: () => void): void {
    requestAnimationFrame(callback)
  }

  now(): number {
    return Date.now()
  }
}
