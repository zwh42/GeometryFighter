import { COLORS, MODE_COPY } from './design-tokens.ts'
import type { LeaderboardSnapshot } from './leaderboard.ts'
import { MILITARY_RANKS, drawRankBadge, formatScoreCompact } from './ranks.ts'
import type { RankAward, RankCollectionSnapshot } from './ranks.ts'
import type { VectorRenderer } from './renderer.ts'
import type { GameMode } from './simulation.ts'
import { DEFAULT_MODE, VISIBLE_MODES } from './simulation.ts'
import { TextLabel } from './text-surface.ts'
import type { RasterFactory } from './text-surface.ts'

// A result panel offers a retry, the title screen and — when a rewarded video
// is available — one revive for the run that just ended. Opened from the title
// screen it browses a mode's standings or the pilot's rank collection instead.
export type PanelAction = 'retry' | 'menu' | 'revive' | 'share' | 'close' | 'ranks' | 'standings' | GameMode

export interface PanelResult {
  readonly message: string
  // The run may continue once if the player watches a rewarded video.
  readonly revive: boolean
  // The platform can send a challenge card from a tap.
  readonly share?: boolean
  // Military rank evaluation & persistent collection snapshot for the finished run.
  readonly rankAward?: RankAward
  readonly rankCollection?: RankCollectionSnapshot
}

interface ButtonBounds {
  action: PanelAction
  x: number
  y: number
  width: number
  height: number
}

interface PanelLabels {
  death: TextLabel
  english: TextLabel
  rank: TextLabel
  rankContext: TextLabel
  currentScore: TextLabel
  friendHeading: TextLabel
  heading: TextLabel
  columns: TextLabel
  rows: TextLabel[]
  footnote: TextLabel
  rankAward: TextLabel
  medalCards: TextLabel[]
  standings: TextLabel
  revive: TextLabel
  retry: TextLabel
  menu: TextLabel
  share: TextLabel
  close: TextLabel
  // One per GAME_MODES entry, in order.
  tabs: TextLabel[]
}

interface Area {
  x: number
  y: number
  width: number
  height: number
}

const ROW_COUNT = 5
const PORTRAIT_WIDTH = 620
// Height of the portrait panel: result block, friend ranking, local list and
// two button rows, in fixed offsets from the panel's top edge.
const PORTRAIT_HEIGHT = 1032
const WIDE_BUTTON_WIDTH = 528
const HALF_BUTTON_WIDTH = 254
const HALF_BUTTON_GAP = 20
const THIRD_BUTTON_WIDTH = 164
const THIRD_BUTTON_GAP = 16
const COMPACT_BUTTON_WIDTH = 68
const COMPACT_BUTTON_GAP = 8
// The compact button row: its centre above the panel's bottom edge, its height.
const COMPACT_BUTTON_ROW_Y = 44
const COMPACT_BUTTON_HEIGHT = 62
const TAB_WIDTH = 118
const TAB_GAP = 10
const COMPACT_TAB_WIDTH = 54
const COMPACT_TAB_GAP = 6
const MEDAL_CARD_WIDTH = 266
const MEDAL_CARD_HEIGHT = 126
const MEDAL_CARD_GAP_X = 16
const MEDAL_CARD_GAP_Y = 14
const MEDAL_GRID_FIRST_Y = 284
const HINT = '只显示同样玩过的微信好友'
const HINT_UNAVAILABLE = '仅在微信小游戏内可用'

function scoreDigits(score: number): string {
  return String(Math.floor(score)).padStart(8, '0')
}

function isGameMode(value: PanelAction): value is GameMode {
  return value === 'expedition' || value === 'survival'
}

export class LeaderboardPanel {
  readonly labels: TextLabel[] = []
  private readonly area: Area = { x: 0, y: 0, width: 0, height: 0 }
  // Where the friend ranking image belongs, in world units. Zero-sized when
  // the layout has no room for it; no image should be requested or drawn then.
  readonly friendArea: Readonly<Area> = this.area
  // Whether this platform can offer friend rankings at all.
  private friendsAvailable = true
  private readonly portrait: PanelLabels
  // Landscape and near-square viewports use a second, lazily built set.
  private landscape: PanelLabels | null = null
  private active: PanelLabels
  private readonly factory: RasterFactory
  private shown = false
  private browsing = false
  private viewingRanks = false
  private revive = false
  private shareOffered = false
  private compact = false
  // How many local rows, and how many lines of the left column, the compact
  // panel has room for.
  private compactRows = ROW_COUNT
  private compactLines = 5
  private snapshot: LeaderboardSnapshot | null = null
  private rankAward: RankAward | null = null
  private rankCollection: RankCollectionSnapshot | null = null
  private mode: GameMode = DEFAULT_MODE
  private message = ''
  private width = 720
  private height = 1280
  private panelX = 0
  private panelY = 0
  private panelWidth = PORTRAIT_WIDTH
  private panelHeight = PORTRAIT_HEIGHT
  private readonly buttons: ButtonBounds[] = []

  constructor(factory: RasterFactory) {
    this.factory = factory
    this.portrait = makeLabels(factory, this.labels, false)
    this.active = this.portrait
  }

  get visible(): boolean { return this.shown }

  get isBrowsing(): boolean { return this.browsing }

  get isViewingRanks(): boolean { return this.viewingRanks }

  get reviveOffered(): boolean { return this.revive }

  get showsFriendArea(): boolean { return !this.viewingRanks && this.area.width > 0 && this.area.height > 0 }
  get selectedMode(): GameMode { return this.mode }

  // Called once with what the platform provides, before any panel is shown.
  setFriendsAvailable(available: boolean): void {
    this.friendsAvailable = available
    this.refresh()
  }

  // A finished run. `message` carries the two-line defeat title.
  show(snapshot: LeaderboardSnapshot, mode: GameMode, result: PanelResult): void {
    this.snapshot = snapshot
    this.mode = mode
    this.message = result.message
    this.browsing = false
    this.viewingRanks = false
    this.revive = result.revive
    this.shareOffered = result.share === true
    this.rankAward = result.rankAward ?? null
    this.rankCollection = result.rankCollection ?? null
    this.shown = true
    this.refresh()
  }

  // The same panel as a standings browser: no run, mode tabs instead of retry.
  browse(snapshot: LeaderboardSnapshot, mode: GameMode, rankCollection?: RankCollectionSnapshot): void {
    this.snapshot = snapshot
    this.mode = mode
    this.message = ''
    this.browsing = true
    this.viewingRanks = false
    this.revive = false
    this.shareOffered = false
    this.rankAward = null
    this.rankCollection = rankCollection ?? null
    this.shown = true
    this.refresh()
  }

  // Opens the persistent Military Rank Honor Collection directly from the title screen.
  browseRanks(rankCollection: RankCollectionSnapshot, snapshot?: LeaderboardSnapshot, mode: GameMode = DEFAULT_MODE): void {
    if (snapshot) this.snapshot = snapshot
    this.mode = mode
    this.message = ''
    this.browsing = true
    this.viewingRanks = true
    this.revive = false
    this.shareOffered = false
    this.rankAward = null
    this.rankCollection = rankCollection
    this.shown = true
    this.refresh()
  }

  setViewingRanks(viewing: boolean): void {
    if (!this.shown) return
    if (viewing && !this.rankCollection) return
    this.viewingRanks = viewing
    this.refresh()
  }

  hide(): void {
    this.shown = false
    this.viewingRanks = false
    for (const label of this.labels) label.visible = false
    this.buttons.length = 0
  }

  layout(width: number, height: number, safeLeft: number, safeRight: number, safeTop: number, safeBottom: number, menuBottom: number): void {
    this.width = width
    this.height = height
    const left = -width * 0.5 + safeLeft
    const right = width * 0.5 - safeRight
    const top = height * 0.5 - Math.max(safeTop, menuBottom)
    const bottom = -height * 0.5 + safeBottom
    this.panelX = (left + right) * 0.5
    this.panelY = (top + bottom) * 0.5
    const available = top - bottom - 24
    this.panelWidth = Math.min(PORTRAIT_WIDTH, right - left - 24)
    this.compact = available < PORTRAIT_HEIGHT
    if (this.compact) {
      this.landscape ??= makeLabels(this.factory, this.labels, true)
      this.active = this.landscape
      this.panelHeight = Math.min(286, available)
      this.layoutCompact()
    } else {
      this.active = this.portrait
      this.panelHeight = PORTRAIT_HEIGHT
      this.layoutPortrait()
    }
    this.refresh()
  }

  actionAt(x: number, y: number): PanelAction | null {
    if (!this.shown) return null
    for (const button of this.buttons) {
      if (Math.abs(x - button.x) <= button.width * 0.5 && Math.abs(y - button.y) <= button.height * 0.5) return button.action
    }
    return null
  }

  // Enter always means "straight back in": a retry on a result, closing the
  // browser. Digits pick a mode; V takes the revive when one is offered.
  keyAction(key: string): PanelAction | null {
    if (!this.shown) return null
    if (this.viewingRanks) {
      if (key === 'escape') return this.browsing ? 'close' : 'standings'
      if (key === 'enter') return this.browsing ? 'close' : 'retry'
      if (key === 'm') return this.browsing && !this.snapshot ? 'close' : 'standings'
      return null
    }
    const index = VISIBLE_MODES.findIndex((_, position) => String(position + 1) === key)
    if (index >= 0) return VISIBLE_MODES[index]
    if (key === 'm' && this.rankCollection) return 'ranks'
    if (this.browsing) return key === 'enter' || key === 'escape' ? 'close' : null
    if (key === 'enter') return 'retry'
    if (key === 'escape') return 'menu'
    if (key === 'v') return this.revive ? 'revive' : null
    if (key === 's') return this.shareOffered ? 'share' : null
    return null
  }

  render(renderer: VectorRenderer): void {
    if (!this.shown) return
    renderer.setColor(COLORS.background, 208)
    renderer.rectFill(-this.width * 0.5, -this.height * 0.5, this.width, this.height)
    const left = this.panelX - this.panelWidth * 0.5
    const bottom = this.panelY - this.panelHeight * 0.5
    renderer.setColor('#040e1b', 246)
    renderer.rectFill(left, bottom, this.panelWidth, this.panelHeight)
    renderer.setWidth(1.5)
    renderer.setColor(this.viewingRanks ? COLORS.gold : COLORS.cyan, 150)
    renderer.rectStroke(left, bottom, this.panelWidth, this.panelHeight)
    renderer.setColor(this.viewingRanks ? COLORS.cyan : COLORS.magenta, 192)
    renderer.segment(left, bottom + this.panelHeight - 6, left + this.panelWidth * 0.28, bottom + this.panelHeight - 6)

    if (this.viewingRanks && !this.compact && this.rankCollection) {
      this.renderMedalGrid(renderer)
    } else {
      const rows = this.active.rows
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]
        if (!row.visible) continue
        if (!this.viewingRanks && this.snapshot?.entries[index]?.current) {
          renderer.setColor(COLORS.hud, 22)
          renderer.rectFill(row.x - row.config.width * 0.5, row.y - row.config.height * 0.5, row.config.width, row.config.height)
        }
        renderer.setColor(this.viewingRanks ? COLORS.gold : COLORS.cyan, 30)
        renderer.setWidth(1)
        renderer.segment(row.x - row.config.width * 0.5, row.y - row.config.height * 0.5, row.x + row.config.width * 0.5, row.y - row.config.height * 0.5)
      }
      // The friend image lands on a framed well, so a ranking that is not
      // available still leaves a deliberate, closed shape.
      const area = this.area
      if (this.showsFriendArea) {
        renderer.setColor('#081826', 246)
        renderer.rectFill(area.x - area.width * 0.5, area.y - area.height * 0.5, area.width, area.height)
        renderer.setColor(COLORS.cyan, 36)
        renderer.setWidth(1)
        renderer.rectStroke(area.x - area.width * 0.5, area.y - area.height * 0.5, area.width, area.height)
      }
    }

    for (const button of this.buttons) {
      const isRankCard = button.action === 'ranks' && this.rankAward !== null && !this.browsing
      const accent = isRankCard ? this.rankAward!.rank.color
        : button.action === 'ranks' ? COLORS.gold
          : button.action === 'standings' ? COLORS.cyan
            : isGameMode(button.action) ? MODE_COPY[button.action].color
              : button.action === 'revive' ? COLORS.green : button.action === 'menu' ? COLORS.magenta : COLORS.cyan
      const selected = this.browsing && !this.viewingRanks && button.action === this.mode
      renderer.setColor(accent, isRankCard ? 30 : selected ? 70 : 18)
      renderer.rectFill(button.x - button.width * 0.5, button.y - button.height * 0.5, button.width, button.height)
      renderer.setColor(accent, isRankCard ? 235 : selected ? 255 : 180)
      renderer.setWidth(isRankCard ? 2 : 1.5)
      renderer.rectStroke(button.x - button.width * 0.5, button.y - button.height * 0.5, button.width, button.height)
      if (isRankCard && this.rankAward) {
        drawRankBadge(renderer, this.rankAward.rank.id, button.x - button.width * 0.5 + 46, button.y, 26, true)
      }
    }
  }

  private renderMedalGrid(renderer: VectorRenderer): void {
    const collection = this.rankCollection
    if (!collection) return
    const top = this.panelY + this.panelHeight * 0.5
    const colOffset = (MEDAL_CARD_WIDTH + MEDAL_CARD_GAP_X) * 0.5
    for (let i = 0; i < collection.items.length; i += 1) {
      const item = collection.items[i]
      const col = i % 2
      const row = Math.floor(i / 2)
      const cx = this.panelX + (col === 0 ? -colOffset : colOffset)
      const cy = top - MEDAL_GRID_FIRST_Y - row * (MEDAL_CARD_HEIGHT + MEDAL_CARD_GAP_Y)
      const left = cx - MEDAL_CARD_WIDTH * 0.5
      const bottom = cy - MEDAL_CARD_HEIGHT * 0.5
      const accent = item.unlocked ? item.rank.color : '#2a4154'
      renderer.setColor(item.unlocked ? '#071929' : '#05111b', 244)
      renderer.rectFill(left, bottom, MEDAL_CARD_WIDTH, MEDAL_CARD_HEIGHT)
      renderer.setWidth(item.unlocked ? 1.8 : 1)
      renderer.setColor(accent, item.unlocked ? 215 : 85)
      renderer.rectStroke(left, bottom, MEDAL_CARD_WIDTH, MEDAL_CARD_HEIGHT)
      if (item.unlocked) {
        renderer.setWidth(2.6)
        renderer.setColor(accent, 240)
        renderer.segment(left, bottom + MEDAL_CARD_HEIGHT, left + MEDAL_CARD_WIDTH, bottom + MEDAL_CARD_HEIGHT)
      }
      drawRankBadge(renderer, item.rank.id, cx - 88, cy, 26, item.unlocked)
    }
  }

  // ---- geometry ---------------------------------------------------------

  private layoutPortrait(): void {
    const labels = this.active
    const top = this.panelY + this.panelHeight * 0.5
    const place = (label: TextLabel, y: number): void => { label.x = this.panelX; label.y = y }
    place(labels.death, top - 42)
    place(labels.english, top - 80)
    place(labels.rank, top - 126)
    // The portrait block folds the rank context into the rank line, so this
    // label only shows in the compact two-column layout.
    place(labels.rankContext, top - 126)
    place(labels.currentScore, top - 172)
    // Stacked without gaps or overlaps: heading, 300-unit friend picture,
    // then the local list.
    place(labels.friendHeading, top - 214)
    place(labels.heading, top - 566)
    place(labels.columns, top - 596)
    for (let index = 0; index < labels.rows.length; index += 1) place(labels.rows[index], top - 634 - index * 36)
    place(labels.footnote, top - 822)
    labels.rankAward.x = this.panelX + 36
    labels.rankAward.y = top - 884
    const colOffset = (MEDAL_CARD_WIDTH + MEDAL_CARD_GAP_X) * 0.5
    for (let i = 0; i < labels.medalCards.length; i += 1) {
      const col = i % 2
      const row = Math.floor(i / 2)
      labels.medalCards[i].x = this.panelX + (col === 0 ? -colOffset : colOffset) + 38
      labels.medalCards[i].y = top - MEDAL_GRID_FIRST_Y - row * (MEDAL_CARD_HEIGHT + MEDAL_CARD_GAP_Y)
    }
    this.area.x = this.panelX
    this.area.y = top - 382
    this.area.width = 540
    this.area.height = 300
  }

  // Two columns: the result and its buttons on the left, the local list on
  // the right. Both give way to the room there is: lines that would run into
  // the buttons are dropped, and a short panel shows fewer rows.
  private layoutCompact(): void {
    const labels = this.active
    const panelTop = this.panelY + this.panelHeight * 0.5
    const panelBottom = this.panelY - this.panelHeight * 0.5
    const leftX = this.panelX - this.panelWidth * 0.5 + 24 + 112
    const rightX = this.panelX + this.panelWidth * 0.5 - 24 - 132
    const place = (label: TextLabel, x: number, y: number): void => { label.x = x; label.y = y }
    const column = [labels.death, labels.english, labels.rank, labels.rankContext, labels.currentScore]
    const buttonTop = panelBottom + COMPACT_BUTTON_ROW_Y + COMPACT_BUTTON_HEIGHT / 2
    let center = panelTop - column[0].config.height / 2
    this.compactLines = 0
    for (let index = 0; index < column.length; index += 1) {
      if (index > 0) center -= (column[index - 1].config.height + column[index].config.height) / 2
      // The title line always shows; the rest only while they clear the buttons.
      if (index > 0 && center - column[index].config.height / 2 < buttonTop) break
      place(column[index], leftX, center)
      this.compactLines = index + 1
    }
    place(labels.heading, rightX, panelTop - 27)
    place(labels.columns, rightX, panelTop - 54)
    this.compactRows = Math.max(1, Math.min(ROW_COUNT, Math.floor((this.panelHeight - 120) / 28)))
    const rowStep = Math.min(32, (this.panelHeight - 120) / this.compactRows)
    for (let index = 0; index < this.compactRows; index += 1) place(labels.rows[index], rightX, panelTop - 86 - index * rowStep)
    place(labels.footnote, rightX, panelBottom + 20)
    // Two columns leave no room for the friend image.
    this.area.x = this.area.y = 0
    this.area.width = this.area.height = 0
  }

  // Places buttons evenly on one row around `centerX` (the panel's centre
  // unless a column asks otherwise).
  private placeRow(items: readonly { action: PanelAction; label: TextLabel }[], y: number, width: number, gap: number, height: number, centerX = this.panelX): void {
    const step = width + gap
    for (let index = 0; index < items.length; index += 1) {
      const x = centerX + (index - (items.length - 1) * 0.5) * step
      items[index].label.x = x
      items[index].label.y = y
      this.buttons.push({ action: items[index].action, x, y, width, height })
    }
  }

  // Portrait anchors its button rows to the panel top so the height is fixed:
  // the revive sits alone on an upper row, retry and company on the lower one.
  // Compact has a single row above the panel's bottom edge, with short labels.
  private layoutButtons(): void {
    const labels = this.active
    const showTabs = VISIBLE_MODES.length > 1
    const tabs = showTabs ? VISIBLE_MODES.map((mode, index) => ({ action: mode as PanelAction, label: labels.tabs[index] })) : []
    if (this.compact) {
      const y = this.panelY - this.panelHeight * 0.5 + COMPACT_BUTTON_ROW_Y
      // Under the left column, never across the list on the right.
      const leftX = this.panelX - this.panelWidth * 0.5 + 24 + 112
      if (this.viewingRanks) {
        if (this.browsing) {
          this.placeRow([{ action: 'close', label: labels.close }], y, 160, 0, 52, leftX)
        } else {
          this.placeRow([
            { action: 'standings', label: labels.standings },
            { action: 'retry', label: labels.retry }
          ], y, COMPACT_BUTTON_WIDTH, COMPACT_BUTTON_GAP, COMPACT_BUTTON_HEIGHT, leftX)
        }
        return
      }
      if (this.browsing) {
        if (showTabs) this.placeRow(tabs, y, COMPACT_TAB_WIDTH, COMPACT_TAB_GAP, 44, leftX)
        else this.placeRow([{ action: 'close', label: labels.close }], y, 160, 0, 52, leftX)
        return
      }
      // Sharing needs a tap on a touch layout; this one has no room for it.
      this.placeRow([
        ...(this.revive ? [{ action: 'revive' as PanelAction, label: labels.revive }] : []),
        { action: 'retry' as PanelAction, label: labels.retry },
        { action: 'menu' as PanelAction, label: labels.menu }
      ], y, COMPACT_BUTTON_WIDTH, COMPACT_BUTTON_GAP, COMPACT_BUTTON_HEIGHT, leftX)
      return
    }
    const top = this.panelY + this.panelHeight * 0.5
    if (this.viewingRanks) {
      if (this.browsing) {
        if (this.snapshot) this.placeRow([{ action: 'standings', label: labels.standings }], top - 884, WIDE_BUTTON_WIDTH, 0, 68)
        this.placeRow([{ action: 'close', label: labels.close }], top - 972, WIDE_BUTTON_WIDTH, 0, 82)
      } else {
        this.placeRow([
          { action: 'standings', label: labels.standings },
          { action: 'retry', label: labels.retry }
        ], top - 972, HALF_BUTTON_WIDTH, HALF_BUTTON_GAP, 82)
      }
      return
    }
    if (this.browsing) {
      if (showTabs) this.placeRow(tabs, top - 884, TAB_WIDTH, TAB_GAP, 44)
      else if (this.rankCollection) this.placeRow([{ action: 'ranks', label: labels.standings }], top - 884, WIDE_BUTTON_WIDTH, 0, 68)
      this.placeRow([{ action: 'close', label: labels.close }], top - 972, WIDE_BUTTON_WIDTH, 0, 82)
      return
    }
    if (this.revive) {
      this.placeRow([{ action: 'revive', label: labels.revive }], top - 884, WIDE_BUTTON_WIDTH, 0, 92)
    } else if (this.rankAward) {
      // Reserve the upper card slot for the Military Rank award banner (clickable to open the Honor Collection).
      this.buttons.push({ action: 'ranks', x: this.panelX, y: top - 884, width: WIDE_BUTTON_WIDTH, height: 84 })
    }
    const retry = { action: 'retry' as PanelAction, label: labels.retry }
    const menu = { action: 'menu' as PanelAction, label: labels.menu }
    if (this.shareOffered) this.placeRow([retry, { action: 'share', label: labels.share }, menu], top - 972, THIRD_BUTTON_WIDTH, THIRD_BUTTON_GAP, 82)
    else this.placeRow([retry, menu], top - 972, HALF_BUTTON_WIDTH, HALF_BUTTON_GAP, 82)
  }

  // ---- text -------------------------------------------------------------

  private refresh(): void {
    for (const label of this.labels) label.visible = false
    this.buttons.length = 0
    if (!this.shown) return
    if (this.viewingRanks) {
      this.refreshRanksView()
      return
    }
    if (!this.snapshot) return
    const labels = this.active
    const snapshot = this.snapshot
    const current = snapshot.current
    const accent = MODE_COPY[this.mode]
    const compact = this.compact
    this.layoutButtons()
    // The compact left column shows only the lines that fit; the order here
    // is the order layoutCompact stacked them in.
    const leftIndex: Record<'death' | 'english' | 'rank' | 'rankContext' | 'currentScore', number> = { death: 0, english: 1, rank: 2, rankContext: 3, currentScore: 4 }
    const leftFits = (name: keyof typeof leftIndex): boolean => !compact || leftIndex[name] < this.compactLines
    const rowCount = compact ? this.compactRows : ROW_COUNT
    for (let index = 0; index < labels.rows.length; index += 1) {
      const entry = snapshot.entries[index]
      let text = `  ${String(index + 1).padStart(2, '0')}  --------    `
      if (entry) {
        const tag = entry.current ? 'YOU' : entry.legacy ? 'OLD' : '   '
        text = `${entry.current ? '>' : ' '} ${String(entry.rank).padStart(2, '0')}  ${scoreDigits(entry.score)} ${tag}`
      }
      labels.rows[index].visible = index < rowCount
      labels.rows[index].setText(text)
      labels.rows[index].setColor(entry?.current ? COLORS.hud : index === 0 && entry ? COLORS.cyan : '#a1bfd4')
    }
    const persistence = snapshot.persistence
    const baseFootnote = persistence === 'unavailable' ? '本次记录暂未保存到设备' : persistence === 'recovered' ? '已恢复可用记录 · 同分并列' : `本机 ${snapshot.total} 局 · 同分并列`
    const inlineRankNote = this.rankAward && (compact || this.revive)
      ? `${this.rankAward.rank.grade} ${this.rankAward.rank.title} · 收藏 ${this.rankAward.unlockedCount}/${this.rankAward.totalRanks}`
      : null
    labels.footnote.setText(inlineRankNote ?? baseFootnote)
    labels.footnote.setColor(inlineRankNote && this.rankAward ? this.rankAward.rank.color : '#7796ab')
    labels.heading.setColor(COLORS.cyan)
    labels.columns.setColor('#a1bfd4')
    for (const name of ['heading', 'columns', 'footnote'] as const) labels[name].visible = true
    for (const name of ['death', 'english', 'rank'] as const) labels[name].visible = leftFits(name)
    labels.friendHeading.setText(`好友排行 · ${this.friendsAvailable ? HINT : HINT_UNAVAILABLE}`)
    labels.friendHeading.setColor(COLORS.cyan)
    labels.friendHeading.visible = this.showsFriendArea

    if (this.browsing) {
      labels.death.setText(accent.name)
      labels.death.setColor(COLORS.white)
      labels.english.setText(accent.english)
      labels.english.setColor(accent.color)
      const best = scoreDigits(current?.score ?? snapshot.entries[0]?.score ?? 0)
      labels.rank.setText(compact ? `最高 ${best}` : `本机最高 ${best}`)
      labels.rank.setColor(COLORS.hud)
      // "N runs" takes the line under the best; the narrow left column of
      // the compact layout reaches it one line further down instead.
      const runs = snapshot.total > 0 ? `共 ${snapshot.total} 局` : '还没有成绩，开一局吧'
      labels.currentScore.setText(compact ? '' : runs)
      labels.currentScore.setColor('#a1bfd4')
      labels.currentScore.visible = !compact
      labels.rankContext.setText(runs)
      labels.rankContext.setColor(COLORS.white)
      labels.rankContext.visible = compact && leftFits('rankContext')
      labels.heading.setText('本机纪录 · TOP 5')
      labels.columns.setText(accent.name)
      if (VISIBLE_MODES.length > 1) {
        for (const tab of labels.tabs) {
          const mode = VISIBLE_MODES[labels.tabs.indexOf(tab)]
          const selected = mode === this.mode
          tab.setText(MODE_COPY[mode].name)
          tab.setColor(selected ? MODE_COPY[mode].color : '#a1bfd4')
          tab.visible = true
        }
      } else if (!compact && this.rankCollection) {
        labels.standings.setText(`荣誉军衔册 · 收藏 ${this.rankCollection.unlockedCount}/${this.rankCollection.totalRanks}\nRANK COLLECTION`)
        labels.standings.setColor(COLORS.gold)
        labels.standings.visible = true
      }
      labels.close.setText(compact ? '返回 · BACK' : '返回主页\nBACK')
      labels.close.setColor(COLORS.cyan)
      labels.close.visible = !compact || VISIBLE_MODES.length <= 1
      return
    }

    const message = this.message.split('\n')
    labels.death.setText(message[0] || '本局落幕')
    labels.death.setColor(message[0]?.includes('凯旋') ? COLORS.hud : COLORS.red)
    labels.english.setText(message[1] || 'GAME OVER')
    labels.english.setColor(COLORS.magenta)
    const rankNumber = current ? String(current.rank).padStart(2, '0') : null
    // The narrow left column of the compact layout cannot hold the context.
    labels.rank.setText(rankNumber === null ? 'NO RECORD' : compact ? `NO. ${rankNumber}` : `NO. ${rankNumber} · 历史第 ${current?.rank} 名`)
    labels.rank.setColor(COLORS.hud)
    labels.rankContext.setText(current ? `历史第 ${current.rank} 名 · ${accent.name}` : '本机尚无历史成绩')
    labels.rankContext.setColor(COLORS.white)
    labels.rankContext.visible = compact && leftFits('rankContext')
    labels.currentScore.setText(`YOU ${scoreDigits(current?.score ?? 0)}`)
    labels.currentScore.setColor(COLORS.hud)
    labels.currentScore.visible = leftFits('currentScore')
    labels.heading.setText('HIGH SCORES')
    labels.columns.setText(`${accent.name} · 本机 TOP 5`)
    labels.revive.setText(compact ? '续命\nREVIVE' : '看视频 · 满血续命\nREVIVE · WATCH AD')
    labels.revive.setColor(COLORS.green)
    labels.revive.visible = this.revive
    if (!compact && !this.revive && this.rankAward) {
      const award = this.rankAward
      const tag = award.newlyUnlocked ? '★ 首次收藏' : award.promoted ? '★ 晋升最高' : `已收藏 ×${award.earnedCount}`
      const progress = award.nextRank
        ? `距【${award.nextRank.title}】差 ${formatScoreCompact(award.pointsToNext)} 分`
        : '已登顶最高几何元帅'
      labels.rankAward.setText(`军衔评定  ${award.rank.grade} · ${award.rank.title}   ${tag}\n${progress}  ·  军衔册 ${award.unlockedCount}/${award.totalRanks} ▸`)
      labels.rankAward.setColor(award.rank.color)
      labels.rankAward.visible = true
    }
    // The label is as narrow as a third-row button, so the same caption
    // serves both the two-button and the three-button row.
    labels.retry.setText(compact ? '再来\nRETRY' : '再来一局\nRETRY')
    labels.retry.setColor(COLORS.cyan)
    labels.retry.visible = true
    labels.share.setText('挑战好友\nCHALLENGE')
    labels.share.setColor(COLORS.hud)
    // Only a layout that draws the button shows its caption.
    labels.share.visible = this.shareOffered && !compact
    labels.menu.setText('主页\nMENU')
    labels.menu.setColor(COLORS.magenta)
    labels.menu.visible = true
  }

  private refreshRanksView(): void {
    const collection = this.rankCollection
    if (!collection) return
    const labels = this.active
    const compact = this.compact
    this.layoutButtons()

    const leftIndex: Record<'death' | 'english' | 'rank' | 'rankContext' | 'currentScore', number> = { death: 0, english: 1, rank: 2, rankContext: 3, currentScore: 4 }
    const leftFits = (name: keyof typeof leftIndex): boolean => !compact || leftIndex[name] < this.compactLines

    labels.death.setText('荣誉军衔册')
    labels.death.setColor(COLORS.gold)
    labels.death.visible = leftFits('death')
    labels.english.setText('PILOT RANK COLLECTION')
    labels.english.setColor(COLORS.cyan)
    labels.english.visible = leftFits('english')

    const highest = collection.highestRank
    labels.rank.setText(highest ? (compact ? `${highest.grade} ${highest.title}` : `最高军衔 · ${highest.grade} ${highest.title}`) : '尚未定级')
    labels.rank.setColor(highest ? highest.color : '#a1bfd4')
    labels.rank.visible = leftFits('rank')

    const summary = `已收藏 ${collection.unlockedCount} / ${collection.totalRanks} 枚   累计 ${collection.totalRuns} 局`
    labels.currentScore.setText(compact ? '' : summary)
    labels.currentScore.setColor('#a1bfd4')
    labels.currentScore.visible = !compact
    labels.rankContext.setText(`收藏 ${collection.unlockedCount} / ${collection.totalRanks}`)
    labels.rankContext.setColor(COLORS.white)
    labels.rankContext.visible = compact && leftFits('rankContext')

    const nextText = collection.nextTarget
      ? `下一目标【${collection.nextTarget.title}】${formatScoreCompact(collection.nextTarget.minScore)} 分`
      : '已集齐全部 8 枚几何军衔'
    const saveText = collection.persistence === 'unavailable' ? '本次记录暂未保存到设备' : '军衔收藏永久保存在本机'
    labels.footnote.setText(compact ? nextText : `${nextText}  ·  ${saveText}`)
    labels.footnote.setColor(collection.nextTarget ? '#8eb0c9' : COLORS.gold)
    labels.footnote.visible = true

    if (compact) {
      labels.heading.setText('军衔图鉴')
      labels.heading.setColor(COLORS.gold)
      labels.heading.visible = true
      labels.columns.setText('评级 · 门槛 · 收藏状态')
      labels.columns.setColor('#a1bfd4')
      labels.columns.visible = true
      const rowCount = this.compactRows
      const highestTier = highest ? highest.tier : 0
      const start = Math.max(0, Math.min(collection.items.length - rowCount, highestTier - Math.floor(rowCount / 2)))
      for (let i = 0; i < labels.rows.length; i += 1) {
        const item = collection.items[start + i]
        if (!item || i >= rowCount) {
          labels.rows[i].visible = false
          continue
        }
        const status = item.unlocked ? `×${item.count}` : '未解锁'
        labels.rows[i].setText(`${item.rank.grade.padEnd(3, ' ')} ${item.rank.title}  ${status}`)
        labels.rows[i].setColor(item.unlocked ? item.rank.color : '#5b768c')
        labels.rows[i].visible = true
      }
    } else {
      for (let i = 0; i < labels.medalCards.length && i < collection.items.length; i += 1) {
        const item = collection.items[i]
        const card = labels.medalCards[i]
        if (item.unlocked) {
          card.setText(`${item.rank.grade} · ${item.rank.title}\n收藏 ×${item.count} · ${formatScoreCompact(item.bestScore)}\n门槛 ${formatScoreCompact(item.rank.minScore)} 分`)
          card.setColor(item.rank.color)
        } else {
          card.setText(`${item.rank.grade} · ${item.rank.title}\n未解锁 · ${formatScoreCompact(item.rank.minScore)} 分\n${item.rank.english}`)
          card.setColor('#6a8599')
        }
        card.visible = true
      }
    }

    if (this.browsing) {
      if (!compact && this.snapshot) {
        labels.standings.setText('查看排行榜\nSTANDINGS')
        labels.standings.setColor(COLORS.cyan)
        labels.standings.visible = true
      }
      labels.close.setText(compact ? '返回 · BACK' : '返回主页\nBACK')
      labels.close.setColor(COLORS.cyan)
      labels.close.visible = true
    } else {
      labels.standings.setText(compact ? '返回\nBACK' : '返回结算\nBACK')
      labels.standings.setColor(COLORS.cyan)
      labels.standings.visible = true
      labels.retry.setText(compact ? '再来\nRETRY' : '再来一局\nRETRY')
      labels.retry.setColor(COLORS.gold)
      labels.retry.visible = true
    }
  }
}

function makeLabels(factory: RasterFactory, registry: TextLabel[], compact: boolean): PanelLabels {
  const label = (width: number, fontSize: number, lineHeight: number, lines = 1, monospace = true, align: 'left' | 'center' | 'right' = 'center'): TextLabel => {
    const item = new TextLabel({ width, height: lineHeight * lines, fontSize, lineHeight, outlineWidth: 1, align, monospace }, factory)
    item.visible = false
    registry.push(item)
    return item
  }
  const leftWidth = compact ? 224 : 540
  const listWidth = compact ? 264 : 540
  return {
    death: label(leftWidth, compact ? 27 : 40, compact ? 36 : 50, 1, false),
    english: label(leftWidth, compact ? 14 : 18, compact ? 22 : 26),
    rank: label(leftWidth, 30, compact ? 42 : 40),
    rankContext: label(leftWidth, compact ? 16 : 22, compact ? 24 : 32, 1, false),
    currentScore: label(leftWidth, compact ? 18 : 34, compact ? 28 : 44),
    friendHeading: label(listWidth, 22, 32, 1, false),
    heading: label(listWidth, compact ? 21 : 24, compact ? 30 : 32),
    columns: label(listWidth, compact ? 14 : 18, compact ? 22 : 26, 1, false),
    rows: Array.from({ length: ROW_COUNT }, () => label(listWidth, compact ? 18 : 26, compact ? 28 : 36)),
    footnote: label(listWidth, compact ? 13 : 16, compact ? 20 : 24, 1, false),
    rankAward: label(compact ? 1 : 432, 18, 30, 2, false, 'left'),
    medalCards: compact ? [] : MILITARY_RANKS.map(() => label(176, 15, 26, 3, false, 'left')),
    standings: label(compact ? COMPACT_BUTTON_WIDTH : HALF_BUTTON_WIDTH, compact ? 15 : 21, compact ? 20 : 28, 2, false),
    revive: label(compact ? COMPACT_BUTTON_WIDTH : WIDE_BUTTON_WIDTH, compact ? 15 : 24, compact ? 20 : 32, 2, false),
    retry: label(compact ? COMPACT_BUTTON_WIDTH : THIRD_BUTTON_WIDTH, compact ? 15 : 22, compact ? 20 : 30, 2, false),
    menu: label(compact ? COMPACT_BUTTON_WIDTH : THIRD_BUTTON_WIDTH, compact ? 15 : 22, compact ? 20 : 30, 2, false),
    share: label(THIRD_BUTTON_WIDTH, 20, 28, 2, false),
    close: label(compact ? 160 : WIDE_BUTTON_WIDTH, compact ? 16 : 22, compact ? 24 : 30, compact ? 1 : 2, false),
    tabs: VISIBLE_MODES.map(() => label(compact ? COMPACT_TAB_WIDTH : TAB_WIDTH, compact ? 12 : 17, compact ? 20 : 24, 1, false))
  }
}
