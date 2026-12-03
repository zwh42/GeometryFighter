// Runtime entry for both targets: the WeChat mini-game package and the
// browser preview build. The bundle boots the standalone renderer stack —
// no engine layer sits between the game and WebGL.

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
  const surface = new GlSurface(platform.glCanvas)
  const app = new GameApp(platform, surface)
  // `?renderer=direct` forces the CPU vertex path in the browser preview so
  // both backends can be compared on the same build.
  const directPreview = !globalThis.wx && previewFlags().get('renderer') === 'direct'
  app.renderer.setInstanced(surface.instanced && !directPreview)
  ;(globalThis as { __geometryFighter?: GameApp }).__geometryFighter = app
  if (!globalThis.wx) armWebPreviewDemo(app)
  app.start()
}

// Browser-preview stand-ins for what only the mini-game has: friend rankings
// drawn from a sample list, and — with `?ads` — a rewarded video that resolves
// by itself (`?ads&ad=skip` for one the player abandons).
function armWebPreview(platform: WebPlatform, win: WebWindow, doc: WebDocument): void {
  const flags = previewFlags()
  platform.attachRanking(createPreviewRanking(doc, win.localStorage))
  if (flags.has('ads')) platform.enablePreviewAds(flags.get('ad') !== 'skip')
}

// Browser-preview-only art QA hook: `?demo=play|boss|missile|showcase` starts a hands-free
// run so combat frames and silhouettes can be screenshotted without touch input. Inert in WeChat.
function armWebPreviewDemo(app: GameApp): void {
  const mode = previewFlags().get('demo')
  if (mode !== 'play' && mode !== 'boss' && mode !== 'missile' && mode !== 'showcase') return
  app.runHandsFreeDemo(mode)
}

boot()
