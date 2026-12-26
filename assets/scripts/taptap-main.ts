import { bootWebGame } from './web-game.ts'
import { TapTapPlatform } from './taptap-platform.ts'
import type { TapHost } from './taptap-platform.ts'

bootWebGame(canvas => new TapTapPlatform(canvas, (window as Window & { tap?: TapHost }).tap))
