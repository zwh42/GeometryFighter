// Friend rankings live in WeChat's open data domain. That domain can read
// friend data but cannot pass any of it back to the game: the only thing that
// crosses the boundary is pixels on a shared canvas. This module therefore
// turns standings, and "the next friend to beat", into a picture — and nothing
// else.
//
// It is written against a small runtime interface so one implementation serves
// as the mini-game's open data package, as the browser preview's simulated
// friend list, and under unit tests.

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
    fail(error?: { errMsg?: string }): void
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
  // The viewer's install token, as written beside their score. It is how a
  // row is recognised as the viewer's own.
  readonly viewer: string
  // A score the viewer was challenged to beat, or 0.
  readonly challenge: number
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

export type RankingMessage = StandingsMessage | TargetMessage

export type FriendListState = 'idle' | 'loading' | 'ready' | 'empty' | 'denied' | 'failed'

export interface FriendRow {
  readonly name: string
  readonly avatar: string
  readonly score: number
  readonly self: boolean
}

// One leaderboard per active game mode. Keys are cloud-storage keys, so they stay
// short and never change.
export const RANKING_KEYS: readonly string[] = ['expedition', 'survival']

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
const NAME_LIMIT = 12
const MAX_DIMENSION = 4096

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
  const points = Math.max(0, Math.min(99999999, Number.isFinite(score) ? Math.floor(score) : 0))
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
  const width = dimension(record.width)
  const height = dimension(record.height)
  if (width === null || height === null) return null
  if (record.type === 'ranking') {
    const challenge = typeof record.challenge === 'number' && Number.isFinite(record.challenge) && record.challenge > 0 ? Math.floor(record.challenge) : 0
    return { type: 'ranking', key: record.key, width, height, viewer: record.viewer, challenge }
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
export function parseFriendRows(data: unknown, key: string, viewer: string): FriendRow[] {
  if (!Array.isArray(data)) return []
  const rows: FriendRow[] = []
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    // The typed reference spells it `nickname`; the overview table spells it
    // `nickName`, so both are accepted.
    const rawName = typeof record.nickname === 'string' ? record.nickname : typeof record.nickName === 'string' ? record.nickName : ''
    const stored = readStoredValue(record, key)
    const score = stored === null ? null : readScore(stored)
    if (score === null) continue
    rows.push({
      name: rawName.trim().slice(0, NAME_LIMIT),
      avatar: typeof record.avatarUrl === 'string' ? record.avatarUrl : '',
      score,
      self: viewer !== '' && typeof stored === 'object' && stored !== null && (stored as Record<string, unknown>).viewer === viewer
    })
  }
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

// The friend just above a live score: the smallest score strictly greater.
export function nextTarget(rows: readonly FriendRow[], score: number): FriendRow | null {
  let next: FriendRow | null = null
  for (const row of rows) {
    if (row.self || row.score <= score) continue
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
  let listKey = ''
  let requestId = 0
  let loadedAt = 0
  let view: RankingMessage | null = null
  let queued = false
  let renderCount = 0
  // What the previous target message showed, to notice a friend being passed.
  let lastNext: FriendRow | null = null
  let flash: { text: string; until: number } | null = null

  api.onMessage(receive)

  function receive(message: unknown): void {
    const parsed = parseRankingMessage(message)
    if (!parsed) return
    if (parsed.key !== listKey) {
      // Another board: no passing carries over.
      lastNext = null
      flash = null
    }
    view = parsed
    // Play never triggers a fetch: the first authorization prompt belongs on
    // a screen the player opened for it, not in the middle of a run.
    ensureList(parsed.key, parsed.type === 'ranking')
    render()
  }

  function ensureList(key: string, mayFetch: boolean): void {
    if (listKey === key) {
      const usable = state === 'ready' || state === 'empty'
      const fresh = now() - loadedAt < MAX_LIST_AGE_MS
      // A usable list always serves play; a standings view refreshes it once
      // it goes stale.
      if (usable && (!mayFetch || fresh)) return
      if (state === 'loading' || !mayFetch) return
      fetch(key)
      return
    }
    // A different board. Play shows nothing until a standings view has loaded
    // it once; that view fetches now.
    if (!mayFetch) {
      listKey = key
      requestId += 1
      state = 'idle'
      rows = []
      return
    }
    fetch(key)
  }

  function fetch(key: string): void {
    const currentRequest = ++requestId
    if (typeof api.getFriendCloudStorage !== 'function') {
      state = 'failed'
      listKey = key
      return
    }
    state = 'loading'
    listKey = key
    try {
      api.getFriendCloudStorage({
        keyList: [key],
        success(result) {
          // A reply for a board the player already left says nothing useful.
          if (currentRequest !== requestId) return
          rows = parseFriendRows(result?.data, key, view?.viewer ?? '')
          loadedAt = now()
          state = rows.length === 0 ? 'empty' : 'ready'
          preloadAvatars()
          render()
        },
        fail(error) {
          if (currentRequest !== requestId) return
          const message = typeof error?.errMsg === 'string' ? error.errMsg : ''
          state = /auth|deny|denied|reject/i.test(message) ? 'denied' : 'failed'
          render()
        }
      })
    } catch {
      state = 'failed'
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
    context.font = '24px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const top = canvas.height / 2 - (lines.length - 1) * 18
    for (let index = 0; index < lines.length; index += 1) context.fillText(lines[index], canvas.width / 2, top + index * 36)
  }

  function drawStandings(context: OpenDataContext2D, view: StandingsMessage): void {
    if (state === 'loading') return caption('正在读取好友排行…')
    if (state === 'denied') return caption('尚未授权好友信息\n右上角「…」→ 设置 中开启后可见')
    if (state === 'failed') return caption('好友排行暂时不可用')
    if (state === 'idle') return caption('好友排行尚未读取')
    if (rows.length === 0) return caption('还没有同玩好友上榜\n把游戏分享给好友，一起比分数')
    const width = canvas.width
    const height = canvas.height
    const capacity = Math.max(1, Math.floor((height - FOOTER_HEIGHT) / ROW_HEIGHT))
    const shown = rows.slice(0, capacity)
    // The viewer stays visible even when they sit below the rows that fit.
    const selfIndex = rows.findIndex((row) => row.self)
    if (selfIndex >= capacity) shown[capacity - 1] = rows[selfIndex]
    for (let index = 0; index < shown.length; index += 1) {
      const row = shown[index]
      const rank = rows.indexOf(row) + 1
      const top = index * ROW_HEIGHT
      if (row.self) {
        context.fillStyle = 'rgba(185, 255, 54, 0.16)'
        context.fillRect(8, top + 4, width - 16, ROW_HEIGHT - 8)
      }
      context.font = 'bold 26px sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillStyle = row.self ? INK.self : INK.muted
      context.fillText(String(rank).padStart(2, '0'), 34, top + ROW_HEIGHT / 2)
      drawAvatar(context, row, 70, top + (ROW_HEIGHT - AVATAR_SIZE) / 2)
      context.textAlign = 'left'
      context.fillStyle = row.self ? INK.self : INK.name
      context.fillText(fitName(context, displayName(row)), 128, top + ROW_HEIGHT / 2)
      context.textAlign = 'right'
      context.fillStyle = row.self ? INK.self : INK.score
      context.fillText(formatScore(row.score), width - 18, top + ROW_HEIGHT / 2)
    }
    context.font = '22px sans-serif'
    context.textAlign = 'center'
    context.fillStyle = INK.faint
    const footer = height - FOOTER_HEIGHT / 2
    if (view.challenge > 0) {
      context.fillText(`挑战目标 ${formatScore(view.challenge)}`, width / 2, footer)
      return
    }
    context.fillText(selfIndex >= 0 ? `共 ${rows.length} 位上榜 · 绿色是你` : `共 ${rows.length} 位上榜`, width / 2, footer)
  }

  function drawTarget(context: OpenDataContext2D, view: TargetMessage): void {
    if (state !== 'ready') return
    const next = nextTarget(rows, view.score)
    // The score moved past whoever was next: say so, for a moment.
    if (lastNext !== null && (next === null || next.score > lastNext.score)) {
      flash = { text: `超越 ${displayName(lastNext)}！`, until: now() + PASS_FLASH_MS }
    }
    lastNext = next
    if (flash) {
      if (now() < flash.until) {
        context.fillStyle = INK.self
        context.font = 'bold 28px sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(flash.text, canvas.width / 2, canvas.height / 2)
        return
      }
      flash = null
    }
    if (next === null) return
    const middle = canvas.height / 2
    drawAvatar(context, next, 4, (canvas.height - AVATAR_SIZE) / 2)
    context.textBaseline = 'middle'
    context.textAlign = 'left'
    context.font = '22px sans-serif'
    context.fillStyle = INK.muted
    context.fillText('下一目标', 60, middle)
    context.font = 'bold 26px sans-serif'
    context.fillStyle = INK.name
    context.fillText(fitName(context, displayName(next)), 60 + 96, middle)
    context.textAlign = 'right'
    context.fillStyle = INK.score
    context.fillText(formatScore(next.score), canvas.width - 8, middle)
  }

  function drawAvatar(context: OpenDataContext2D, row: FriendRow, x: number, y: number): void {
    const image = row.avatar === '' ? undefined : avatars.get(row.avatar)
    const loaded = image !== undefined && image !== null && image.width > 0 && image.height > 0
    context.save()
    context.beginPath()
    context.arc(x + AVATAR_SIZE / 2, y + AVATAR_SIZE / 2, AVATAR_SIZE / 2, 0, Math.PI * 2)
    context.closePath()
    context.clip()
    if (loaded) context.drawImage(image, x, y, AVATAR_SIZE, AVATAR_SIZE)
    else {
      context.fillStyle = `hsl(${hueOf(row.name)}, 68%, 44%)`
      context.fillRect(x, y, AVATAR_SIZE, AVATAR_SIZE)
      context.fillStyle = INK.initial
      context.font = `bold ${Math.round(AVATAR_SIZE * 0.46)}px sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(displayName(row).slice(0, 1), x + AVATAR_SIZE / 2, y + AVATAR_SIZE / 2 + 1)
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
function fitName(context: OpenDataContext2D, name: string): string {
  const limit = 300
  if (typeof context.measureText === 'function' && context.textAlign === 'left') {
    if (context.measureText(name).width <= limit) return name
    let cut = name
    while (cut.length > 1 && context.measureText(`${cut}…`).width > limit) cut = cut.slice(0, -1)
    return `${cut}…`
  }
  const width = (text: string): number => {
    let total = 0
    for (const character of text) total += character.charCodeAt(0) > 0x2e7f ? 26 : 15
    return total
  }
  if (width(name) <= limit) return name
  let cut = name
  while (cut.length > 1 && width(`${cut}…`) > limit) cut = cut.slice(0, -1)
  return `${cut}…`
}

function hueOf(name: string): number {
  let hash = 0
  for (let index = 0; index < name.length; index += 1) hash = (hash * 31 + name.charCodeAt(index)) % 360
  return hash
}
