// The main-domain half of friend rankings. It never sees a friend: it hands
// the open data domain a board key, a picture size and the live score, then
// presents whatever comes back as an image overlay. The open data domain
// also compares completed scores with the player's existing cloud record.

import { STANDINGS_IMAGE, TARGET_IMAGE, rankingKeyOf } from './open-data.ts'
import type { RankingMessage } from './open-data.ts'
import type { PlatformHost, RankingHost } from './platform.ts'

// A picture from the open data domain, placed in world units. The surface
// uploads the canvas again whenever `revision` changes.
export interface ImageOverlay {
  readonly source: unknown
  revision: number
  x: number
  y: number
  width: number
  height: number
}

export interface OverlayArea {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

// World-unit sizes of the two pictures: the result panel's friend well, and
// the strip under the HUD during play.
export const STANDINGS_AREA: Readonly<OverlayArea> = { x: 0, y: 0, width: 540, height: 300 }
export const TARGET_WIDTH = 420
export const TARGET_HEIGHT = TARGET_WIDTH * TARGET_IMAGE.height / TARGET_IMAGE.width

const VIEWER_TOKEN_KEY = 'geometry-fighter-viewer-token'
// The live score reaches the open data domain this often during play. Each
// message costs one small canvas upload, so it is paced rather than per frame.
const TARGET_INTERVAL_FRAMES = 15
// While standings are on screen their canvas is re-uploaded on this cadence:
// the open data domain finishes drawing on its own schedule.
const STANDINGS_INTERVAL_FRAMES = 6
type Storage = Pick<PlatformHost, 'storageGet' | 'storageSet'>

// A random install token. It identifies this player's own row and carries no
// account or device information.
function loadViewerToken(storage: Storage): string {
  try {
    const stored = storage.storageGet(VIEWER_TOKEN_KEY)
    if (/^[a-f0-9]{24,64}$/.test(stored)) return stored
  } catch {
    // Create a session token when the stored token is unavailable.
  }
  let random = ''
  for (let index = 0; index < 40; index += 1) random += Math.floor(Math.random() * 16).toString(16)
  const token = `${Date.now().toString(16).padStart(12, '0')}${random}`.slice(0, 52)
  try {
    storage.storageSet(VIEWER_TOKEN_KEY, token)
  } catch {
    // Without storage the token lasts for this session only.
  }
  return token
}

export class SocialLink {
  readonly available: boolean
  readonly standings: ImageOverlay
  readonly target: ImageOverlay
  readonly viewer: string
  private readonly standingsOverlay: readonly ImageOverlay[]
  private readonly targetOverlay: readonly ImageOverlay[]
  private static readonly EMPTY_OVERLAYS: readonly ImageOverlay[] = []
  private readonly host: RankingHost | null
  private frame = 0
  private lastTargetFrame = Number.NEGATIVE_INFINITY
  private standingsVisible = false
  private playing = false
  private key = ''

  constructor(platform: PlatformHost) {
    this.host = platform.ranking ?? null
    this.available = this.host !== null
    this.viewer = this.available ? loadViewerToken(platform) : ''
    this.standings = { source: this.host?.canvas ?? null, revision: 0, ...STANDINGS_AREA }
    this.target = { source: this.host?.canvas ?? null, revision: 0, x: 0, y: 0, width: TARGET_WIDTH, height: TARGET_HEIGHT }
    this.standingsOverlay = [this.standings]
    this.targetOverlay = [this.target]
  }

  publishScore(mode: string, score: number): void {
    const key = rankingKeyOf(mode)
    if (key === null || !Number.isFinite(score) || score < 0) return
    this.post({ type: 'publish', key, score, viewer: this.viewer })
  }

  // Opens the standings for a board inside the given area of the panel.
  showStandings(mode: string, challenge = 0, refresh = false): boolean {
    const key = rankingKeyOf(mode)
    if (!this.host || key === null) return false
    this.key = key
    this.standingsVisible = true
    this.post({ type: 'ranking', key, width: STANDINGS_IMAGE.width, height: STANDINGS_IMAGE.height, viewer: this.viewer, challenge: Math.max(0, Math.floor(challenge)), refresh })
    this.standings.revision += 1
    return true
  }

  get standingsShown(): boolean {
    return this.standingsVisible
  }

  hideStandings(): void {
    this.standingsVisible = false
  }

  // A new run on a board: the strip restarts from the first message.
  beginRun(mode: string): void {
    this.key = rankingKeyOf(mode) ?? ''
    this.lastTargetFrame = Number.NEGATIVE_INFINITY
  }

  // The strip is wanted only while a run is live.
  setPlaying(playing: boolean): void {
    this.playing = playing
  }

  placeTarget(x: number, y: number): void {
    this.target.x = x
    this.target.y = y
  }

  refreshTarget(score: number): void {
    if (!this.host || !this.playing || this.key === '') return
    if (this.frame - this.lastTargetFrame < TARGET_INTERVAL_FRAMES) return
    this.lastTargetFrame = this.frame
    // Sent even for an unchanged score: the open data domain needs fresh
    // messages to let a "passed" notice expire.
    this.post({ type: 'target', key: this.key, width: TARGET_IMAGE.width, height: TARGET_IMAGE.height, viewer: this.viewer, score: Math.max(0, Math.floor(score)) })
    this.target.revision += 1
  }

  // Call once per frame.
  advance(): void {
    this.frame += 1
    if (this.standingsVisible && this.frame % STANDINGS_INTERVAL_FRAMES === 0) this.standings.revision += 1
  }

  overlays(): readonly ImageOverlay[] {
    if (!this.available) return SocialLink.EMPTY_OVERLAYS
    if (this.standingsVisible) return this.standingsOverlay
    return this.playing ? this.targetOverlay : SocialLink.EMPTY_OVERLAYS
  }

  private post(message: RankingMessage): void {
    const host = this.host
    if (!host) return
    try {
      // WeChat gives the main domain ownership of the shared canvas dimensions.
      if (message.type !== 'publish') {
        if (host.canvas.width !== message.width) host.canvas.width = message.width
        if (host.canvas.height !== message.height) host.canvas.height = message.height
      }
      host.postMessage(message)
    } catch (error) {
      console.error('Could not send message to the open-data context', error)
    }
  }
}
