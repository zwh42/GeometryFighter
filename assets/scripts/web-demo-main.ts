import { GameApp } from './game-app.ts'
import { GAME_NAME } from './branding.ts'
import { GlSurface } from './gl-surface.ts'
import { WebPlatform } from './platform.ts'
import type { DomCanvas, WebDocument, WebWindow } from './platform.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const notice = document.querySelector<HTMLElement>('#game-error')!
const platform = new WebPlatform(
  window as unknown as WebWindow,
  document as unknown as WebDocument,
  canvas as unknown as DomCanvas,
  true
)

try {
  const surface = new GlSurface(platform.glCanvas)
  const app = new GameApp(platform, surface, { localScoresOnly: true })
  app.renderer.setInstanced(surface.instanced)
  app.start()
} catch (error) {
  canvas.hidden = true
  notice.hidden = false
  console.error(`${GAME_NAME} could not start`, error)
}
