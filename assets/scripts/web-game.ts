import { GameApp } from './game-app.ts'
import { GAME_NAME } from './branding.ts'
import { GlSurface } from './gl-surface.ts'
import type { PlatformHost } from './platform.ts'

export function bootWebGame(createPlatform: (canvas: HTMLCanvasElement) => PlatformHost): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  try {
    const platform = createPlatform(canvas)
    const surface = new GlSurface(platform.glCanvas, platform.createImage)
    const app = new GameApp(platform, surface, { localScoresOnly: true })
    app.renderer.setInstanced(surface.instanced)
    app.start()
  } catch (error) {
    canvas.hidden = true
    document.querySelector<HTMLElement>('#game-error')!.hidden = false
    console.error(`${GAME_NAME} could not start`, error)
  }
}
