// A stand-in for WeChat's open data domain in the browser preview. The preview
// has no friends, so this feeds the very same open data runtime a small sample
// list — plus the viewer's own local best — through the same runtime
// interface the mini-game uses. What the preview shows is therefore what the
// package draws.

import { cloudScoreValue, createOpenDataRuntime } from './open-data.ts'
import type { OpenDataApi, SharedCanvas } from './open-data.ts'
import { highScoreKey } from './leaderboard.ts'
import type { RankingHost } from './platform.ts'
import { GAME_MODES } from './simulation.ts'

export interface PreviewDocument {
  createElement(tag: 'canvas'): unknown
}

export interface PreviewStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const PREVIEW_FRIENDS_KEY = 'geometry-fighter-preview-friends'
// The browser preview and the game share this token key: it is what lets the
// preview's standings recognise the viewer's row.
export const PREVIEW_VIEWER_KEY = 'geometry-fighter-viewer-token'

const REPLY_MS = 150

type GameModeName = (typeof GAME_MODES)[number]

// Sample friends and their best score on each board, in GAME_MODES order.
const SAMPLE_FRIENDS: readonly (readonly [string, ...number[]])[] = [
  ['阿明', 1250, 2400, 3200],
  ['小北', 8400, 15200, 21000],
  ['老K', 36000, 98000, 88000],
  ['橙子', 125000, 310000, 260000],
  ['机器猫', 980000, 1400000, 1150000]
]

interface PreviewFriend {
  readonly nickname: string
  readonly scores: readonly number[]
}

function readFriends(storage: PreviewStorage): PreviewFriend[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PREVIEW_FRIENDS_KEY) ?? 'null')
    if (Array.isArray(parsed)) {
      const friends = parsed.filter((entry): entry is PreviewFriend => {
        if (typeof entry !== 'object' || entry === null) return false
        const record = entry as Record<string, unknown>
        return typeof record.nickname === 'string' && Array.isArray(record.scores) && record.scores.every((score) => typeof score === 'number' && Number.isFinite(score) && score >= 0)
      })
      if (friends.length > 0) return friends
    }
  } catch {
    // A damaged list falls back to the samples.
  }
  return SAMPLE_FRIENDS.map(([nickname, ...scores]) => ({ nickname, scores }))
}

export function createPreviewRanking(doc: PreviewDocument, storage: PreviewStorage): RankingHost {
  const friends = readFriends(storage)
  const canvas = doc.createElement('canvas') as SharedCanvas
  let listener: ((message: unknown) => void) | null = null

  const api: OpenDataApi = {
    onMessage(handler) { listener = handler },
    getFriendCloudStorage({ keyList, success }) {
      const key = keyList[0]
      const board = GAME_MODES.indexOf(key as GameModeName)
      const data = friends.map((friend) => ({
        nickname: friend.nickname,
        avatarUrl: '',
        KVDataList: [{ key, value: cloudScoreValue(friend.scores[board] ?? 0, '', Date.now() / 1000) }]
      }))
      // The viewer appears the way the real domain shows them: a row holding
      // their own stored best and their install token.
      const best = Number(storage.getItem(highScoreKey(key as GameModeName)) ?? 0)
      const viewer = storage.getItem(PREVIEW_VIEWER_KEY) ?? ''
      if (Number.isSafeInteger(best) && best > 0) {
        data.push({ nickname: '你', avatarUrl: '', KVDataList: [{ key, value: cloudScoreValue(best, viewer, Date.now() / 1000) }] })
      }
      setTimeout(() => success({ data }), REPLY_MS)
    },
    getSharedCanvas: () => canvas
  }
  createOpenDataRuntime(api)
  return { canvas, postMessage: (message: unknown) => listener?.(message) }
}
