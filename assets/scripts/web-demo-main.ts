import { bootWebGame } from './web-game.ts'
import { WebPlatform } from './platform.ts'
import type { DomCanvas, WebDocument, WebWindow } from './platform.ts'

bootWebGame(canvas => new WebPlatform(
  window as unknown as WebWindow,
  document as unknown as WebDocument,
  canvas as unknown as DomCanvas,
  true
))
