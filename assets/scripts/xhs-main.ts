import { bootWebGame } from './web-game.ts'
import { openSession, XhsPlatform } from './xhs-platform.ts'
import type { Xhs } from './xhs-platform.ts'

async function start(): Promise<void> {
  const warning = document.getElementById('session-only')!
  let warned = false
  const warn = () => {
    if (warned) return
    warned = true
    warning.hidden = false
    window.setTimeout(() => { warning.hidden = true }, 4000)
  }
  const host = (window as Window & { xhs?: Xhs }).xhs
  // A stalled bridge must not block play or let an empty save replace the real one.
  const session = await Promise.race([
    openSession(host, warn),
    new Promise<null>(resolve => window.setTimeout(() => resolve(null), 1800))
  ]) ?? await openSession(undefined, warn)
  bootWebGame(canvas => new XhsPlatform(canvas, session))
  document.getElementById('loading')!.hidden = true
}
void start()
