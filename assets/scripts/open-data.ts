// Friend rankings live in WeChat's open data domain. That domain can read
// friend data but cannot pass any of it back to the game: the only thing that
// crosses the boundary is pixels on a shared canvas. This module therefore
// turns standings, and "the next friend to beat", into a picture — and nothing
// else.
//
// It is written against a small runtime interface so one implementation serves
// as the mini-game's open data package, as the browser preview's simulated
// friend list, and under unit tests.

import { arcadeCanvasFont, containsHan, fontFamily } from './arcade-font.ts'

export interface OpenDataImage {
  src: string
  width: number
  height: number
  onload: (() => void) | null
  onerror: (() => void) | null
}

export interface OpenDataContext2D {
  fillStyle: string
  font: string
  textAlign: string
  textBaseline: string
  clearRect(x: number, y: number, width: number, height: number): void
  fillRect(x: number, y: number, width: number, height: number): void
  fillText(text: string, x: number, y: number): void
  beginPath(): void
  closePath(): void
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void
  fill(): void
  save(): void
  restore(): void
  clip(): void
  drawImage(image: unknown, x: number, y: number, width: number, height: number): void
  measureText?(text: string): { width: number }
}

export interface SharedCanvas {
  width: number
  height: number
  getContext(type: '2d'): OpenDataContext2D | null
  createImage?(): OpenDataImage
}

export interface OpenDataApi {
  onMessage(listener: (message: unknown) => void): void
  // Only a real open data domain has this.
  getFriendCloudStorage?(options: {
    keyList: string[]
    success(result?: { data?: unknown }): void
    fail(error?: { errMsg?: string; errno?: number }): void
  }): void
  getUserInfo?(options: {
    openIdList: string[]
    success(result?: { data?: unknown }): void
    fail(): void
  }): void
  getUserCloudStorage?(options: {
    keyList: string[]
    success(result?: { KVDataList?: unknown }): void
    fail(): void
  }): void
  setUserCloudStorage?(options: {
    KVDataList: { key: string; value: string }[]
    success(): void
    fail(): void
  }): void
  getSharedCanvas(): SharedCanvas
  createImage?(): OpenDataImage
}

// The full standings picture for the result panel and the ranking browser.
export interface StandingsMessage {
  readonly type: 'ranking'
  readonly key: string
  readonly width: number
  readonly height: number
  // Legacy records can carry an install token. The open domain prefers the
  // account ID returned by getUserInfo(['selfOpenId']).
  readonly viewer: string
  // A score the viewer was challenged to beat, or 0.
  readonly challenge: number
  readonly refresh?: boolean
}

// The strip shown during play: whoever is next above the live score.
export interface TargetMessage {
  readonly type: 'target'
  readonly key: string
  readonly width: number
  readonly height: number
  readonly score: number
  readonly viewer: string
}

interface PublishMessage {
  readonly type: 'publish'
  readonly key: string
  readonly score: number
  readonly viewer: string
}

export type RankingMessage = StandingsMessage | TargetMessage | PublishMessage
type RankingView = StandingsMessage | TargetMessage

export type FriendListState = 'idle' | 'loading' | 'ready' | 'empty' | 'denied' | 'consent' | 'unconfigured' | 'failed'

export interface FriendRow {
  readonly name: string
  readonly avatar: string
  readonly score: number
  readonly self: boolean
}

// Keep the existing cloud-storage key for expedition scores.
export const RANKING_KEYS: readonly string[] = ['expedition']

// Pixel sizes of the two pictures. The standings fill the result panel's
// friend well (540×300 world units at 1.2 px per unit); the target strip is
// small enough to re-upload several times a second during play.
export const STANDINGS_IMAGE: Readonly<{ width: number; height: number }> = { width: 648, height: 360 }
export const TARGET_IMAGE: Readonly<{ width: number; height: number }> = { width: 504, height: 56 }

const ROW_HEIGHT = 62
const FOOTER_HEIGHT = 50
const AVATAR_SIZE = 44
const MAX_LIST_AGE_MS = 60000
const PASS_FLASH_MS = 2600
const STALLED_READ_MS = 10000
const NAME_LIMIT = 48
const MAX_DIMENSION = 4096
const MAX_CLOUD_SCORE = 99999999

const INK = {
  self: '#b9ff36',
  name: '#e6f4ff',
  muted: '#a1bfd4',
  faint: '#7796ab',
  score: '#42efff',
  initial: '#04121d'
} as const

// The value stored beside a score. `wxgame` is the block the mini-game centre
// reads for its own leaderboard; `viewer` is ours and only tells the open data
// domain which row belongs to the player.
export function cloudScoreValue(score: number, viewer: string, updateTimeSeconds: number): string {
  const points = Math.max(0, Math.min(MAX_CLOUD_SCORE, Number.isFinite(score) ? Math.floor(score) : 0))
  return JSON.stringify({ wxgame: { score: points, update_time: Math.floor(Math.max(0, updateTimeSeconds)) }, viewer })
}

export function rankingKeyOf(mode: string): string | null {
  return RANKING_KEYS.includes(mode) ? mode : null
}

export function parseRankingMessage(message: unknown): RankingMessage | null {
  if (typeof message !== 'object' || message === null) return null
  const record = message as Record<string, unknown>
  if (typeof record.key !== 'string' || !RANKING_KEYS.includes(record.key)) return null
  if (typeof record.viewer !== 'string') return null
  if (record.type === 'publish') {
    if (typeof record.score !== 'number' || !Number.isFinite(record.score) || record.score < 0) return null
    return { type: 'publish', key: record.key, score: Math.min(MAX_CLOUD_SCORE, Math.floor(record.score)), viewer: record.viewer }
  }
  const width = dimension(record.width)
  const height = dimension(record.height)
  if (width === null || height === null) return null
  if (record.type === 'ranking') {
    const challenge = typeof record.challenge === 'number' && Number.isFinite(record.challenge) && record.challenge > 0 ? Math.floor(record.challenge) : 0
    const view = { type: 'ranking' as const, key: record.key, width, height, viewer: record.viewer, challenge }
    return record.refresh === true ? { ...view, refresh: true } : view
  }
  if (record.type === 'target') {
    if (typeof record.score !== 'number' || !Number.isFinite(record.score) || record.score < 0) return null
    return { type: 'target', key: record.key, width, height, viewer: record.viewer, score: Math.floor(record.score) }
  }
  return null
}

function dimension(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_DIMENSION ? Math.floor(value) : null
}

// Normalises what getFriendCloudStorage returns: every friend who stores this
// key, best score first, ties by name. A row without a readable score is
// dropped rather than shown as zero.
interface SelfProfile { id: string; name: string; avatar: string }
interface BoardSync {
  pending: { key: string; score: number | null; viewer: string } | null
  checked: boolean
  syncFailed: boolean
  publishing: boolean
  syncedScore: number
  ownScore: number | null
  viewer: string
}

function accountId(record: Record<string, unknown>): string {
  return typeof record.openid === 'string' ? record.openid : typeof record.openId === 'string' ? record.openId : ''
}

export function parseFriendRows(
  data: unknown, key: string, viewer: string, profile: SelfProfile | null = null, ownScore: number | null = null
): FriendRow[] {
  if (!Array.isArray(data)) return []
  const rows: FriendRow[] = []
  let self: FriendRow | null = null
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    // The typed reference spells it `nickname`; the overview table spells it
    // `nickName`, so both are accepted.
    const rawName = typeof record.nickname === 'string' ? record.nickname : typeof record.nickName === 'string' ? record.nickName : ''
    const stored = readStoredValue(record, key)
    const score = stored === null ? null : readScore(stored)
    if (score === null) continue
    const id = accountId(record)
    const isSelf = profile && id ? profile.id === id : viewer !== '' && stored?.viewer === viewer
    const row = {
      name: Array.from(rawName.trim()).slice(0, NAME_LIMIT).join(''),
      avatar: typeof record.avatarUrl === 'string' ? record.avatarUrl : '',
      score,
      self: isSelf
    }
    if (!isSelf) rows.push(row)
    else if (!self || score > self.score) self = row
  }
  if (self) rows.push({ ...self, score: Math.max(self.score, ownScore ?? 0) })
  else if (profile && ownScore !== null) rows.push({ name: profile.name || '你', avatar: profile.avatar, score: ownScore, self: true })
  rows.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return rows
}

function readStoredValue(record: Record<string, unknown>, key: string): Record<string, unknown> | null {
  if (!Array.isArray(record.KVDataList)) return null
  for (const kv of record.KVDataList) {
    if (typeof kv !== 'object' || kv === null) continue
    const item = kv as Record<string, unknown>
    if (item.key !== key || typeof item.value !== 'string') continue
    try {
      const parsed: unknown = JSON.parse(item.value)
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return null
}

function readScore(stored: Record<string, unknown>): number | null {
  const wxgame = typeof stored.wxgame === 'object' && stored.wxgame !== null ? (stored.wxgame as Record<string, unknown>).score : undefined
  const source = typeof wxgame === 'number' ? wxgame : stored.score
  return typeof source === 'number' && Number.isFinite(source) && source >= 0 ? Math.floor(source) : null
}

// The friend just above a live score: the lowest score still to beat, including a tie.
export function nextTarget(rows: readonly FriendRow[], score: number): FriendRow | null {
  let next: FriendRow | null = null
  for (const row of rows) {
    if (row.self || row.score < score) continue
    if (next === null || row.score < next.score) next = row
  }
  return next
}

export function formatScore(score: number): string {
  return String(Math.max(0, Math.floor(Number.isFinite(score) ? score : 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export interface OpenDataRuntime {
  readonly state: FriendListState
  readonly rows: readonly FriendRow[]
  readonly renderCount: number
  readonly canvas: SharedCanvas
  // Delivers a message as the main domain would.
  receive(message: unknown): void
  // Runs a render waiting for the next animation frame.
  flush(): void
}

export interface OpenDataRuntimeOptions {
  now?(): number
  schedule?(callback: () => void): void
}

export function createOpenDataRuntime(api: OpenDataApi, options: OpenDataRuntimeOptions = {}): OpenDataRuntime {
  const now = options.now ?? (() => Date.now())
  const schedule = options.schedule ?? ((callback: () => void) => { requestAnimationFrame(callback) })
  const canvas = api.getSharedCanvas()
  const context = canvas.getContext('2d')
  const avatars = new Map<string, OpenDataImage>()
  let state: FriendListState = 'idle'
  let rows: FriendRow[] = []
  let requestId = 0
  let loadedAt = 0
  let view: RankingView | null = null
  const boards = new Map<string, BoardSync>()
  let friendData: unknown[] = []
  let profile: SelfProfile | null = null
  let lookingUpSelf = false
  let requestedAt = 0

  function syncFor(key: string): BoardSync {
    let board = boards.get(key)
    if (!board) {
      board = { pending: null, checked: false, syncFailed: false, publishing: false, syncedScore: -1, ownScore: null, viewer: '' }
      boards.set(key, board)
    }
    return board
  }
  let queued = false
  let renderCount = 0
  let bodyFont: string | undefined
  let scoreFont: string | undefined
  let chineseFont: string | undefined
  // What the previous target message showed, to notice a friend being passed.
  let lastNext: FriendRow | null = null
  let flash: { text: string; until: number } | null = null

  api.onMessage(receive)

  function receive(message: unknown): void {
    const fontUpdate = message as { type?: string; body?: unknown; mono?: unknown; chinese?: unknown } | null
    if (fontUpdate?.type === 'ranking-fonts') {
      const body = fontFamily(fontUpdate.body)
      const mono = fontFamily(fontUpdate.mono)
      const chinese = fontFamily(fontUpdate.chinese)
      if (body !== bodyFont || mono !== scoreFont || chinese !== chineseFont) {
        bodyFont = body
        scoreFont = mono
        chineseFont = chinese
        render()
      }
      return
    }
    const parsed = parseRankingMessage(message)
    if (!parsed) return
    const board = syncFor(parsed.key)
    if (parsed.type === 'publish') {
      if (parsed.score > board.syncedScore && (!board.pending || parsed.score >= (board.pending.score ?? -1))) board.pending = parsed
      if (board.pending && !board.publishing) void publish(board)
      return
    }
    if (view?.key !== parsed.key) {
      requestId++
      loadedAt = Number.NEGATIVE_INFINITY
      state = 'idle'
      rows = []
      friendData = []
      lastNext = flash = null
    }
    view = parsed
    // Live target updates reuse an authorized list and never ask for access.
    if (parsed.type === 'ranking') {
      if (api.getUserCloudStorage && !board.pending && !board.publishing && (!board.checked || parsed.refresh)) {
        // A fresh read also reconciles the last completed local best if another
        // device wrote a lower value after our earlier confirmation.
        board.pending = { key: parsed.key, score: board.syncedScore >= 0 ? board.syncedScore : null, viewer: parsed.viewer }
      }
      if (board.pending && !board.publishing) void publish(board)
      ensureList(parsed.key, parsed.refresh)
    }
    render()
  }

  async function publish(board: BoardSync): Promise<void> {
    if (!api.getUserCloudStorage) return
    board.publishing = true
    try {
      while (board.pending) {
        const candidate = board.pending
        const { key, score, viewer } = candidate
        const existing = await new Promise<Record<string, unknown> | null>((resolve, reject) => {
          api.getUserCloudStorage!({ keyList: [key], success(result) {
            if (!Array.isArray(result?.KVDataList)) { reject(); return }
            resolve(readStoredValue({ KVDataList: result.KVDataList }, key))
          }, fail: () => reject() })
        })
        const storedScore = existing ? readScore(existing) : null
        const storedViewer = typeof existing?.viewer === 'string' ? existing.viewer : ''
        const improved = score !== null && score > (storedScore ?? -1)
        if (improved) {
          if (!api.setUserCloudStorage) throw new Error('Cloud score writes are unavailable')
          await new Promise<void>((resolve, reject) => {
            api.setUserCloudStorage!({
              KVDataList: [{ key, value: cloudScoreValue(score, viewer, now() / 1000) }],
              success: () => resolve(), fail: () => reject()
            })
          })
        }
        const nextScore = improved ? score : storedScore
        const nextViewer = improved ? viewer : storedViewer
        const changed = nextScore !== board.ownScore || nextViewer !== board.viewer
        board.ownScore = nextScore
        board.viewer = nextViewer
        board.checked = true
        board.syncFailed = false
        if (score !== null) board.syncedScore = Math.max(score, board.syncedScore)
        if (board.pending === candidate) board.pending = null
        if ((changed || improved) && view?.key === key) {
          loadedAt = Number.NEGATIVE_INFINITY
          if (improved && view.type === 'ranking') fetch(key)
          else if (state === 'ready' || state === 'empty') rebuildRows(key)
        }
      }
    } catch {
      board.syncFailed = board.pending?.score != null
      // Keep this board's highest completed score for the next retry.
    } finally {
      board.publishing = false
      render()
    }
  }

  function rebuildRows(key: string): void {
    if (!view || view.key !== key) return
    const board = syncFor(key)
    rows = parseFriendRows(friendData, key, board.viewer || view.viewer, profile, board.ownScore)
    state = rows.length ? 'ready' : 'empty'
    preloadAvatars()
    render()
  }

  function lookupSelf(): void {
    if (profile || lookingUpSelf || !api.getUserInfo) return
    lookingUpSelf = true
    try {
      api.getUserInfo({
        openIdList: ['selfOpenId'],
        success(result) {
          lookingUpSelf = false
          const user = Array.isArray(result?.data) ? result.data[0] : null
          if (!user || !accountId(user)) return
          profile = { id: accountId(user), name: typeof user.nickName === 'string' ? user.nickName : '你',
            avatar: typeof user.avatarUrl === 'string' ? user.avatarUrl : '' }
          if (view && (state === 'ready' || state === 'empty')) rebuildRows(view.key)
        },
        fail() { lookingUpSelf = false }
      })
    } catch { lookingUpSelf = false }
  }

  function ensureList(key: string, refresh = false): void {
    const usable = state === 'ready' || state === 'empty'
    if (state === 'loading' && (!refresh || now() - requestedAt < STALLED_READ_MS)) return
    if (!refresh && usable && now() - loadedAt < MAX_LIST_AGE_MS) return
    fetch(key)
  }

  function fetch(key: string): void {
    const currentRequest = ++requestId
    requestedAt = now()
    if (typeof api.getFriendCloudStorage !== 'function') {
      state = 'failed'
      render()
      return
    }
    state = 'loading'
    render()
    try {
      api.getFriendCloudStorage({
        keyList: [key],
        success(result) {
          if (currentRequest !== requestId) return
          if (!Array.isArray(result?.data)) { state = 'failed'; render(); return }
          friendData = result.data
          loadedAt = now()
          rebuildRows(key)
          lookupSelf()
        },
        fail(error) {
          if (currentRequest !== requestId) return
          const message = error?.errMsg ?? ''
          const code = error?.errno
          if (code === 112 || code === 1025 || code === 1026 || /not declared|announce your privacy usage|implement the privacy pop-up/i.test(message)) state = 'unconfigured'
          else if (code === 104 || /privacy permission is not authorized/i.test(message)) state = 'consent'
          else state = /auth deny|auth denied|denied|reject|not authorized/i.test(message) ? 'denied' : 'failed'
          render()
        }
      })
    } catch {
      state = 'failed'
      render()
    }
  }

  function preloadAvatars(): void {
    if (!context) return
    for (const row of rows) {
      if (row.avatar === '' || avatars.has(row.avatar)) continue
      const image = api.createImage?.() ?? canvas.createImage?.()
      if (!image) return
      avatars.set(row.avatar, image)
      image.onload = () => render()
      image.onerror = () => undefined
      image.src = row.avatar
    }
  }

  function render(): void {
    if (queued || !context || !view) return
    queued = true
    schedule(() => {
      queued = false
      draw()
    })
  }

  function draw(): void {
    if (!context || !view) return
    renderCount += 1
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (view.type === 'ranking') drawStandings(context, view)
    else drawTarget(context, view)
  }

  function caption(text: string): void {
    if (!context) return
    const lines = text.split('\n')
    context.fillStyle = INK.muted
    context.font = arcadeCanvasFont(27, chineseFont)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const top = canvas.height / 2 - (lines.length - 1) * 18
    for (let index = 0; index < lines.length; index += 1) context.fillText(lines[index], canvas.width / 2, top + index * 36)
  }

  function drawStandings(context: OpenDataContext2D, view: StandingsMessage): void {
    if (state === 'loading') return caption('正在加载好友成绩…')
    if (state === 'denied') return caption('尚未允许访问好友关系。\n请打开右上角「…」→「设置」授权。')
    if (state === 'consent') return caption('请先同意隐私保护指引。\n点击榜单重试。')
    if (state === 'unconfigured') return caption('本游戏尚未开通好友榜。')
    if (state === 'failed') return caption('暂时无法读取好友成绩。')
    if (state === 'idle') return caption('好友成绩尚未加载。')
    if (rows.length === 0 && syncFor(view.key).syncFailed) return caption('成绩尚未同步。\n点击榜单重试。')
    if (rows.length === 0) return caption('暂无好友成绩。\n分享游戏，邀请好友比拼。')
    const width = canvas.width
    const height = canvas.height
    const capacity = Math.max(1, Math.floor((height - FOOTER_HEIGHT) / ROW_HEIGHT))
    const shown = rows.slice(0, capacity)
    // The viewer stays visible even when they sit below the rows that fit.
    const selfIndex = rows.findIndex((row) => row.self)
    if (selfIndex >= capacity) shown[capacity - 1] = rows[selfIndex]
    for (let index = 0; index < shown.length; index += 1) {
      const row = shown[index]
      const rank = rows.findIndex(other => other.score === row.score) + 1
      const top = index * ROW_HEIGHT
      context.fillStyle = '#213d5e'
      context.fillRect(12, top + ROW_HEIGHT - 2, width - 24, 2)
      if (row.self) {
        context.fillStyle = INK.self
        context.fillRect(4, top + 10, 4, ROW_HEIGHT - 20)
        context.fillStyle = 'rgba(185, 255, 54, 0.16)'
        context.fillRect(8, top + 4, width - 16, ROW_HEIGHT - 8)
      }
      const score = formatScore(row.score)
      const pixelScoreFont = bodyFont ?? scoreFont
      context.font = arcadeCanvasFont(30, pixelScoreFont, true)
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillStyle = row.self ? INK.self : INK.muted
      context.fillText(String(rank).padStart(2, '0'), 34, top + ROW_HEIGHT / 2)
      const scoreWidth = context.measureText?.(score).width ?? score.length * 20
      drawAvatar(context, row, 70, top + (ROW_HEIGHT - AVATAR_SIZE) / 2)
      context.textAlign = 'left'
      const name = displayName(row)
      context.font = arcadeCanvasFont(27, nameFont(name))
      context.fillStyle = row.self ? INK.self : INK.name
      context.fillText(fitName(context, name, width - 128 - 42 - scoreWidth), 128, top + ROW_HEIGHT / 2)
      context.textAlign = 'right'
      context.fillStyle = row.self ? INK.self : INK.score
      context.font = arcadeCanvasFont(30, pixelScoreFont, true)
      context.fillText(score, width - 18, top + ROW_HEIGHT / 2)
    }
    context.font = arcadeCanvasFont(24, bodyFont ?? scoreFont ?? chineseFont, true, chineseFont)
    context.textAlign = 'center'
    context.fillStyle = INK.faint
    const footer = height - FOOTER_HEIGHT / 2
    if (syncFor(view.key).syncFailed) {
      context.fillText('成绩尚未同步 · 点击重试', width / 2, footer)
      return
    }
    if (view.challenge > 0) {
      context.fillText(`挑战目标 ${formatScore(view.challenge)} 分`, width / 2, footer)
      return
    }
    const count = `共 ${rows.length} 位玩家`
    context.fillText(selfIndex >= 0 ? `${count} · 绿色为你的成绩` : count, width / 2, footer)
  }

  function drawTarget(context: OpenDataContext2D, view: TargetMessage): void {
    if (state !== 'ready') return
    const next = nextTarget(rows, view.score)
    // The score moved past whoever was next: say so, for a moment.
    if (lastNext !== null && (next === null || next.score > lastNext.score)) {
      flash = { text: `已超越 ${displayName(lastNext)}！`, until: now() + PASS_FLASH_MS }
    }
    lastNext = next
    if (flash) {
      if (now() < flash.until) {
        context.fillStyle = INK.self
        context.font = arcadeCanvasFont(28, chineseFont)
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(fitName(context, flash.text, canvas.width - 32), canvas.width / 2, canvas.height / 2)
        return
      }
      flash = null
    }
    if (next === null) return
    const middle = canvas.height / 2
    drawAvatar(context, next, 4, (canvas.height - AVATAR_SIZE) / 2)
    context.textBaseline = 'middle'
    context.textAlign = 'left'
    context.font = arcadeCanvasFont(23, chineseFont)
    context.fillStyle = INK.muted
    context.fillText(next.score === view.score ? '并列' : '追赶', 60, middle)
    const score = formatScore(next.score)
    const pixelScoreFont = bodyFont ?? scoreFont
    context.font = arcadeCanvasFont(28, pixelScoreFont, true)
    const scoreWidth = context.measureText?.(score).width ?? score.length * 20
    const name = displayName(next)
    context.font = arcadeCanvasFont(26, nameFont(name))
    context.fillStyle = INK.name
    context.fillText(fitName(context, name, canvas.width - 176 - scoreWidth), 156, middle)
    context.textAlign = 'right'
    context.fillStyle = INK.score
    context.font = arcadeCanvasFont(28, pixelScoreFont, true)
    context.fillText(score, canvas.width - 8, middle)
  }

  function nameFont(name: string): string | undefined {
    return containsHan(name) ? chineseFont ?? bodyFont : bodyFont
  }

  function drawAvatar(context: OpenDataContext2D, row: FriendRow, x: number, y: number): void {
    const image = row.avatar === '' ? undefined : avatars.get(row.avatar)
    const loaded = image !== undefined && image !== null && image.width > 0 && image.height > 0
    context.save()
    // A square mounting plate leaves the original friend picture intact.
    context.fillStyle = '#3d617e'
    context.fillRect(x - 2, y - 2, AVATAR_SIZE + 4, AVATAR_SIZE + 4)
    context.beginPath()
    context.arc(x + AVATAR_SIZE / 2, y + AVATAR_SIZE / 2, AVATAR_SIZE / 2, 0, Math.PI * 2)
    context.closePath()
    context.clip()
    if (loaded) context.drawImage(image, x, y, AVATAR_SIZE, AVATAR_SIZE)
    else {
      context.fillStyle = `hsl(${hueOf(row.name)}, 68%, 44%)`
      context.fillRect(x, y, AVATAR_SIZE, AVATAR_SIZE)
      context.fillStyle = INK.initial
      const initial = Array.from(displayName(row))[0]
      context.font = arcadeCanvasFont(24, nameFont(initial))
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(initial, x + AVATAR_SIZE / 2, y + AVATAR_SIZE / 2 + 1)
    }
    context.restore()
  }

  function flush(): void {
    if (!queued) return
    queued = false
    draw()
  }

  return {
    get state() { return state },
    get rows() { return rows },
    get renderCount() { return renderCount },
    canvas,
    receive,
    flush
  }
}

function displayName(row: FriendRow): string {
  return row.name === '' ? '微信好友' : row.name
}

// Wide glyphs count whole, narrow ones a bit over half. Used when the runtime
// offers no measureText, so a long name cannot run into the score column.
function fitName(context: OpenDataContext2D, name: string, limit: number): string {
  const width = (text: string): number => {
    if (context.measureText) return context.measureText(text).width
    let total = 0
    for (const character of text) total += character.charCodeAt(0) > 0x2e7f ? 26 : 15
    return total
  }
  if (width(name) <= limit) return name
  const letters = Array.from(name)
  while (letters.length && width(letters.join('') + '…') > limit) letters.pop()
  return width('…') <= limit ? letters.join('') + '…' : ''
}

function hueOf(name: string): number {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) % 360
  return hash
}
