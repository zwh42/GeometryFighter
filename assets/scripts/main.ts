// Runtime entry for both targets: the WeChat mini-game package and the
// browser preview build. The bundle boots the standalone renderer stack —
// no engine layer sits between the game and WebGL.

import { BOSS_NAMES } from './boss-run.ts'
import type { BossKind } from './boss-run.ts'
import { GameApp } from './game-app.ts'
import { GlSurface } from './gl-surface.ts'
import { WebPlatform, WeChatPlatform } from './platform.ts'
import { createPreviewRanking } from './ranking-preview.ts'
import type { DomCanvas, PlatformHost, WebDocument, WebWindow } from './platform.ts'

function previewFlags(): URLSearchParams {
  return new URLSearchParams((globalThis as { location?: { search: string } }).location?.search ?? '')
}

function boot(): void {
  let platform: PlatformHost
  if (globalThis.wx) platform = new WeChatPlatform()
  else {
    const win = window as unknown as WebWindow
    const doc = document as unknown as WebDocument
    const canvas = doc.getElementById('game') as DomCanvas | null
    if (!canvas) throw new Error('missing #game canvas element')
    platform = new WebPlatform(win, doc, canvas)
    armWebPreview(platform as WebPlatform, win, doc)
  }
  const surface = new GlSurface(platform.glCanvas, platform.createImage)
  const app = new GameApp(platform, surface)
  // `?renderer=direct` forces the CPU vertex path in the browser preview so
  // both backends can be compared on the same build.
  const directPreview = !globalThis.wx && previewFlags().get('renderer') === 'direct'
  app.renderer.setInstanced(surface.instanced && !directPreview)
  ;(globalThis as { __novaBreach?: GameApp }).__novaBreach = app
  if (!globalThis.wx) armWebPreviewDemo(app)
  app.start()
}

// The browser preview draws a sample leaderboard through the open data runtime.
function armWebPreview(platform: WebPlatform, win: WebWindow, doc: WebDocument): void {
  platform.attachRanking(createPreviewRanking(doc, win.localStorage))
}

// Browser-preview-only art QA hook: `?demo=play|boss|fission|swarm|warning|missile|showcase` starts a hands-free
// run so combat frames and silhouettes can be screenshotted without touch input. Inert in WeChat.
function armWebPreviewDemo(app: GameApp): void {
  const mode = previewFlags().get('demo')
  if (mode && Object.prototype.hasOwnProperty.call(BOSS_NAMES, mode)) return app.runHandsFreeDemo('boss', mode as BossKind)
  if (mode !== 'gates' && mode !== 'chase' && mode !== 'charge' && mode !== 'swap' &&
      mode !== 'evolution' && mode !== 'cores' && mode !== 'play' && mode !== 'boss' && mode !== 'warning' && mode !== 'missile' && mode !== 'showcase') return
  app.runHandsFreeDemo(mode)
}

boot()
