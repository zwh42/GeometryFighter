// Entry of the mini-game's open data domain package. It runs in its own
// context with wx.onMessage, wx.getFriendCloudStorage and the shared canvas,
// and never loads anything from the game itself.
import { createOpenDataRuntime } from './open-data.ts'
import type { OpenDataApi } from './open-data.ts'

const api = (globalThis as { wx?: OpenDataApi }).wx
if (typeof api?.getSharedCanvas === 'function') createOpenDataRuntime(api)
