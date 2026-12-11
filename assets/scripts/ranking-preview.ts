// A stand-in for WeChat's open data domain in the browser preview. The preview
// has no friends, so this feeds the very same open data runtime a small sample
// list — plus the viewer's own local best — through the same runtime
// interface the mini-game uses. What the preview shows is therefore what the
// package draws.

import { cloudScoreValue, createOpenDataRuntime } from './open-data.ts'
import type { OpenDataApi, SharedCanvas } from './open-data.ts'
import type { RankingHost } from './platform.ts'
import { LocalLeaderboard } from './leaderboard.ts'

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

// Sample friends and their expedition bests.
const SAMPLE_FRIENDS: readonly (readonly [string, number, number])[] = [
  ['小皮', 1250, 2750],
  ['米拉', 8400, 9100],
  ['红隼', 36000, 48500],
  ['余烬', 125000, 78000],
  ['像素', 980000, 640000]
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
      const scoreSlot = key === 'forge' ? 1 : 0
      const data = friends.filter(friend => friend.scores[scoreSlot] !== undefined).map((friend) => ({
        nickname: friend.nickname,
        avatarUrl: '',
        KVDataList: [{ key, value: cloudScoreValue(friend.scores[scoreSlot], '', Date.now() / 1000) }]
      }))
      // The viewer appears the way the real domain shows them: a row holding
      // their own stored best and their install token.
      const records = new LocalLeaderboard({ storageGet: k => storage.getItem(k) ?? '', storageSet: (k, value) => storage.setItem(k, value) })
      const best = records.snapshot(key === 'forge' ? 'forge' : 'expedition').entries[0]
      const viewer = storage.getItem(PREVIEW_VIEWER_KEY) ?? ''
      if (best) {
        data.push({ nickname: '你', avatarUrl: '', KVDataList: [{ key, value: cloudScoreValue(best.score, viewer, Date.now() / 1000) }] })
      }
      setTimeout(() => success({ data }), REPLY_MS)
    },
    getSharedCanvas: () => canvas
  }
  createOpenDataRuntime(api)
  return { canvas, postMessage: (message: unknown) => listener?.(message) }
}
