import { drawAirframe } from './airframe-art.ts'
import type { AirframeBuild } from './airframe.ts'
import { COLORS, EXPEDITION_RESULT, MODE_COPY } from './design-tokens.ts'
import type { LeaderboardSnapshot } from './leaderboard.ts'
import { MILITARY_RANKS, drawRankBadge, formatScoreCompact } from './ranks.ts'
import type { RankAward, RankCollectionSnapshot } from './ranks.ts'
import type { VectorRenderer } from './renderer.ts'
import type { GameMode } from './simulation.ts'
import { DEFAULT_MODE } from './simulation.ts'
import { TextLabel } from './text-surface.ts'
import type { RasterFactory } from './text-surface.ts'

// Results offer retry, sharing and a return to the title screen. The title
// screen opens the expedition standings or the pilot's rank collection.
export type PanelAction = 'retry' | 'menu' | 'share' | 'rewardAuthor' | 'close' | 'ranks' | 'standings' | 'refresh'

export interface PanelResult {
  readonly airframe?: Readonly<Pick<AirframeBuild, 'frame' | 'fire' | 'armor' | 'plates' | 'mod'>>
  readonly message: string
  // The platform can send a challenge card from a tap.
  readonly share?: boolean
  readonly rewardAuthor?: boolean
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
  subtitle: TextLabel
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
  retry: TextLabel
  menu: TextLabel
  secondary: TextLabel
  close: TextLabel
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
const FRIEND_SECTION_HEIGHT = 344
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
const MEDAL_CARD_WIDTH = 266
const MEDAL_CARD_HEIGHT = 126
const MEDAL_CARD_GAP_X = 16
const MEDAL_CARD_GAP_Y = 14
const MEDAL_GRID_FIRST_Y = 284
const HINT = '微信好友榜 · 点击刷新'
const HINT_UNAVAILABLE = '好友榜 · 请在微信中查看'

function scoreDigits(score: number): string {
  return String(Math.floor(score)).padStart(8, '0')
}

export class LeaderboardPanel {
  readonly labels: TextLabel[] = []
  private readonly area: Area = { x: 0, y: 0, width: 0, height: 0 }
  // Where the friend ranking image belongs, in world units. Zero-sized when
  // the layout has no room for it; no image should be requested or drawn then.
  readonly friendArea: Readonly<Area> = this.area
  // Whether this platform can offer friend rankings at all.
  private friendsAvailable = true
  private previewFriends = false
  private readonly portrait: PanelLabels
  // Short portrait viewports use a second, lazily built set.
  private compactLabels: PanelLabels | null = null
  private active: PanelLabels
  private readonly factory: RasterFactory
  private shown = false
  private browsing = false
  private viewingRanks = false
  private secondary: 'share' | 'rewardAuthor' | null = null
  private compact = false
  // How many local rows, and how many lines of the left column, the compact
  // panel has room for.
  private compactRows = ROW_COUNT
  private compactLines = 5
  private snapshot: LeaderboardSnapshot | null = null
  private rankAward: RankAward | null = null
  private rankCollection: RankCollectionSnapshot | null = null
  private mode: GameMode = DEFAULT_MODE
  private airframe?: PanelResult['airframe']
  private message = ''
  private width = 720
  private height = 1280
  private panelX = 0
  private panelY = 0
  private panelWidth = PORTRAIT_WIDTH
  private panelHeight = PORTRAIT_HEIGHT
  private readonly buttons: ButtonBounds[] = []
  private readonly localScoresOnly: boolean

  constructor(factory: RasterFactory, localScoresOnly = false) {
    this.factory = factory
    this.localScoresOnly = localScoresOnly
    this.portrait = makeLabels(factory, this.labels, false)
    this.active = this.portrait
  }

  get visible(): boolean { return this.shown }

  get isBrowsing(): boolean { return this.browsing }

  get isViewingRanks(): boolean { return this.viewingRanks }


  get showsFriendArea(): boolean { return !this.localScoresOnly && !this.viewingRanks && this.area.width > 0 && this.area.height > 0 }
  get selectedMode(): GameMode { return this.mode }

  // Called once with what the platform provides, before any panel is shown.
  setFriendsAvailable(available: boolean, preview = false): void {
    this.previewFriends = preview
    this.friendsAvailable = available
    this.refresh()
  }

  // A finished run. `message` carries the two-line defeat title.
  show(snapshot: LeaderboardSnapshot, mode: GameMode, result: PanelResult): void {
    this.snapshot = snapshot
    this.mode = mode
    this.airframe = result.airframe
    this.message = result.message
    this.browsing = false
    this.viewingRanks = false
    this.secondary = result.share ? 'share' : result.rewardAuthor ? 'rewardAuthor' : null
    this.rankAward = result.rankAward ?? null
    this.rankCollection = result.rankCollection ?? null
    this.shown = true
    this.refresh()
  }

  // Open the expedition standings from the title screen.
  browse(snapshot: LeaderboardSnapshot, mode: GameMode, rankCollection?: RankCollectionSnapshot): void {
    this.snapshot = snapshot
    this.mode = mode
    this.message = ''
    this.browsing = true
    this.viewingRanks = false
    this.secondary = null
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
    this.secondary = null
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
    const portraitHeight = PORTRAIT_HEIGHT - this.localOnlyOffset()
    this.compact = available < portraitHeight
    if (this.compact) {
      this.compactLabels ??= makeLabels(this.factory, this.labels, true)
      this.active = this.compactLabels
      this.panelHeight = Math.min(286, available)
      this.layoutCompact()
    } else {
      this.active = this.portrait
      this.panelHeight = portraitHeight
      this.layoutPortrait()
    }
    this.refresh()
  }

  actionAt(x: number, y: number): PanelAction | null {
    if (!this.shown) return null
    if (this.showsFriendArea && this.friendsAvailable) {
      const header = this.active.friendHeading
      if (Math.abs(x - header.x) <= this.area.width / 2 &&
          y <= header.y + header.config.height / 2 && y >= this.area.y - this.area.height / 2) return 'refresh'
    }
    for (const button of this.buttons) {
      if (Math.abs(x - button.x) <= button.width * 0.5 && Math.abs(y - button.y) <= button.height * 0.5) return button.action
    }
    return null
  }

  // Enter always means "straight back in": a retry on a result, closing the
  // standings browser.
  keyAction(key: string): PanelAction | null {
    if (!this.shown) return null
    if (key === 'r' && this.showsFriendArea && this.friendsAvailable) return 'refresh'
    if (this.viewingRanks) {
      if (key === 'escape') return this.browsing ? 'close' : 'standings'
      if (key === 'enter') return this.browsing ? 'close' : 'retry'
      if (key === 'm') return this.browsing && !this.snapshot ? 'close' : 'standings'
      return null
    }
    if (key === 'm' && this.rankCollection) return 'ranks'
    if (this.browsing) return key === 'enter' || key === 'escape' ? 'close' : null
    if (key === 'enter') return 'retry'
    if (key === 'escape') return 'menu'
    if (key === 's') return this.secondary === 'share' ? 'share' : null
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

    if (!this.browsing && !this.viewingRanks && !this.compact && this.airframe?.frame) {
      drawAirframe(renderer, left + 65, bottom + this.panelHeight - 94, Math.PI / 2, 1.75,
        this.airframe.frame, this.airframe.fire, this.airframe.armor, this.airframe.plates, undefined, this.airframe.mod)
    }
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
            : button.action === 'menu' ? COLORS.magenta : COLORS.cyan
      renderer.setColor(accent, isRankCard ? 30 : 18)
      renderer.rectFill(button.x - button.width * 0.5, button.y - button.height * 0.5, button.width, button.height)
      renderer.setColor(accent, isRankCard ? 235 : 180)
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
    place(labels.subtitle, top - 80)
    place(labels.rank, top - 126)
    // The portrait block folds the rank context into the rank line, so this
    // label only shows in the compact two-column layout.
    place(labels.rankContext, top - 126)
    place(labels.currentScore, top - 172)
    // Stacked without gaps or overlaps: heading, 300-unit friend picture,
    // then the local list.
    place(labels.friendHeading, top - 214)
    const offset = this.localOnlyOffset()
    place(labels.heading, top - 566 + offset)
    place(labels.columns, top - 596 + offset)
    for (let index = 0; index < labels.rows.length; index += 1) place(labels.rows[index], top - 634 - index * 36 + offset)
    place(labels.footnote, top - 822 + offset)
    labels.rankAward.x = this.panelX + 36
    labels.rankAward.y = top - 884 + offset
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

  private localOnlyOffset(): number {
    return this.localScoresOnly && !this.viewingRanks ? FRIEND_SECTION_HEIGHT : 0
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
    const column = [labels.death, labels.subtitle, labels.rank, labels.rankContext, labels.currentScore]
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

  // Portrait anchors the rank award and action rows to the panel top.
  // Compact has a single row above the panel's bottom edge, with short labels.
  private layoutButtons(): void {
    const labels = this.active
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
        this.placeRow([{ action: 'close', label: labels.close }], y, 160, 0, 52, leftX)
        return
      }
      // Sharing needs a tap on a touch layout; this one has no room for it.
      this.placeRow([
        { action: 'retry' as PanelAction, label: labels.retry },
        { action: 'menu' as PanelAction, label: labels.menu }
      ], y, COMPACT_BUTTON_WIDTH, COMPACT_BUTTON_GAP, COMPACT_BUTTON_HEIGHT, leftX)
      return
    }
    const top = this.panelY + this.panelHeight * 0.5 + this.localOnlyOffset()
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
      if (this.rankCollection) this.placeRow([{ action: 'ranks', label: labels.standings }], top - 884, WIDE_BUTTON_WIDTH, 0, 68)
      this.placeRow([{ action: 'close', label: labels.close }], top - 972, WIDE_BUTTON_WIDTH, 0, 82)
      return
    }
    if (this.rankAward) {
      // Reserve the upper card slot for the Military Rank award banner (clickable to open the Honor Collection).
      this.buttons.push({ action: 'ranks', x: this.panelX, y: top - 884, width: WIDE_BUTTON_WIDTH, height: 84 })
    }
    const retry = { action: 'retry' as PanelAction, label: labels.retry }
    const menu = { action: 'menu' as PanelAction, label: labels.menu }
    if (this.secondary) this.placeRow([retry, { action: this.secondary, label: labels.secondary }, menu], top - 972, THIRD_BUTTON_WIDTH, THIRD_BUTTON_GAP, 82)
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
    const leftIndex: Record<'death' | 'subtitle' | 'rank' | 'rankContext' | 'currentScore', number> = { death: 0, subtitle: 1, rank: 2, rankContext: 3, currentScore: 4 }
    const leftFits = (name: keyof typeof leftIndex): boolean => !compact || leftIndex[name] < this.compactLines
    const rowCount = compact ? this.compactRows : ROW_COUNT
    for (let index = 0; index < labels.rows.length; index += 1) {
      const entry = snapshot.entries[index]
      let text = `  ${String(index + 1).padStart(2, '0')}  --------    `
      if (entry) {
        const tag = entry.current ? '本局' : entry.legacy ? '旧版' : '   '
        text = `${entry.current ? '>' : ' '} ${String(entry.rank).padStart(2, '0')}  ${scoreDigits(entry.score)} ${tag}`
      }
      labels.rows[index].visible = index < rowCount
      labels.rows[index].setText(text)
      labels.rows[index].setColor(entry?.current ? COLORS.hud : index === 0 && entry ? COLORS.cyan : '#a1bfd4')
    }
    const persistence = snapshot.persistence
    const baseFootnote = persistence === 'unavailable'
      ? '成绩保存失败'
      : persistence === 'recovered'
        ? '已恢复可读取的成绩'
        : `本机共 ${snapshot.total} 局 · 同分并列`
    const inlineRankNote = this.rankAward && compact
      ? `${this.rankAward.rank.grade} ${this.rankAward.rank.title} · ${this.rankAward.unlockedCount}/${this.rankAward.totalRanks}`
      : null
    labels.footnote.setText(inlineRankNote ?? baseFootnote)
    labels.footnote.setColor(inlineRankNote && this.rankAward ? this.rankAward.rank.color : '#7796ab')
    labels.heading.setColor(COLORS.cyan)
    labels.columns.setColor('#a1bfd4')
    for (const name of ['heading', 'columns', 'footnote'] as const) labels[name].visible = true
    for (const name of ['death', 'subtitle', 'rank'] as const) labels[name].visible = leftFits(name)
    labels.friendHeading.setText(!this.friendsAvailable ? HINT_UNAVAILABLE : this.previewFriends ? '好友榜演示 · 点击刷新' : HINT)
    labels.friendHeading.setColor(COLORS.cyan)
    labels.friendHeading.visible = this.showsFriendArea

    if (this.browsing) {
      labels.death.setText('排行榜')
      labels.death.setColor(COLORS.white)
      labels.subtitle.setText(accent.name)
      labels.subtitle.setColor(accent.color)
      const best = scoreDigits(current?.score ?? snapshot.entries[0]?.score ?? 0)
      labels.rank.setText(`最高 ${best}`)
      labels.rank.setColor(COLORS.hud)
      // "N runs" takes the line under the best; the narrow left column of
      // the compact layout reaches it one line further down instead.
      const runs = snapshot.total === 0 ? '暂无战绩' : `已出击 ${snapshot.total} 局`
      labels.currentScore.setText(compact ? '' : runs)
      labels.currentScore.setColor('#a1bfd4')
      labels.currentScore.visible = !compact
      labels.rankContext.setText(runs)
      labels.rankContext.setColor(COLORS.white)
      labels.rankContext.visible = compact && leftFits('rankContext')
      labels.heading.setText('本机前五')
      labels.columns.setText(accent.name)
      if (!compact && this.rankCollection) {
        const count = `${this.rankCollection.unlockedCount}/${this.rankCollection.totalRanks}`
        labels.standings.setText(`军衔图鉴\n已解锁 ${count}`)
        labels.standings.setColor(COLORS.gold)
        labels.standings.visible = true
      }
      labels.close.setText('返回')
      labels.close.setColor(COLORS.cyan)
      labels.close.visible = true
      return
    }

    const message = this.message.split('\n')
    labels.death.setText(message[0] || EXPEDITION_RESULT.ended)
    const cleared = message[0] === EXPEDITION_RESULT.cleared
    labels.death.setColor(cleared ? COLORS.hud : COLORS.red)
    labels.subtitle.setText(message[1] || '任务结束')
    labels.subtitle.setColor(COLORS.hud)
    const rankNumber = current ? String(current.rank).padStart(2, '0') : null
    // The narrow left column of the compact layout cannot hold the context.
    labels.rank.setText(rankNumber === null ? '暂无战绩' : compact ? `第 ${rankNumber} 名` : `本机第 ${current?.rank} 名`)
    labels.rank.setColor(COLORS.hud)
    labels.rankContext.setText(current
      ? `本机第 ${current.rank} 名`
      : '暂无本机成绩')
    labels.rankContext.setColor(COLORS.white)
    labels.rankContext.visible = compact && leftFits('rankContext')
    labels.currentScore.setText(`本局 ${scoreDigits(current?.score ?? 0)}`)
    labels.currentScore.setColor(COLORS.hud)
    labels.currentScore.visible = leftFits('currentScore')
    labels.heading.setText('排行榜')
    labels.columns.setText(`${accent.name} · 本机前五`)
    if (!compact && this.rankAward) {
      const award = this.rankAward
      const tag = award.newlyUnlocked ? '★ 新解锁'
        : award.promoted ? '★ 晋升' : `获得 ×${award.earnedCount}`
      const progress = award.nextRank
        ? `距下一军衔还差 ${formatScoreCompact(award.pointsToNext)} 分`
        : '已达最高军衔'
      const count = `${award.unlockedCount}/${award.totalRanks}`
      labels.rankAward.setText(`${award.rank.grade} · ${award.rank.title}  ${tag}\n${progress} · 军衔 ${count} ▸`)
      labels.rankAward.setColor(award.rank.color)
      labels.rankAward.visible = true
    }
    // The label is as narrow as a third-row button, so the same caption
    // serves both the two-button and the three-button row.
    labels.retry.setText('再战')
    labels.retry.setColor(COLORS.cyan)
    labels.retry.visible = true
    labels.secondary.setText(this.secondary === 'rewardAuthor' ? '赞赏作者' : '邀请挑战')
    labels.secondary.setColor(COLORS.hud)
    // Only a layout that draws the button shows its caption.
    labels.secondary.visible = this.secondary !== null && !compact
    labels.menu.setText('回主页')
    labels.menu.setColor(COLORS.magenta)
    labels.menu.visible = true
  }

  private refreshRanksView(): void {
    const collection = this.rankCollection
    if (!collection) return
    const labels = this.active
    const compact = this.compact
    this.layoutButtons()

    const leftIndex: Record<'death' | 'subtitle' | 'rank' | 'rankContext' | 'currentScore', number> = { death: 0, subtitle: 1, rank: 2, rankContext: 3, currentScore: 4 }
    const leftFits = (name: keyof typeof leftIndex): boolean => !compact || leftIndex[name] < this.compactLines

    labels.death.setText('军衔图鉴')
    labels.death.setColor(COLORS.gold)
    labels.death.visible = leftFits('death')
    labels.subtitle.setText('远征荣誉')
    labels.subtitle.setColor(COLORS.cyan)
    labels.subtitle.visible = leftFits('subtitle')

    const highest = collection.highestRank
    labels.rank.setText(highest
      ? compact ? `${highest.grade} 级` : `${highest.grade} · ${highest.title}`
      : '暂无军衔')
    labels.rank.setColor(highest ? highest.color : '#a1bfd4')
    labels.rank.visible = leftFits('rank')

    const count = `${collection.unlockedCount} / ${collection.totalRanks}`
    const summary = `已解锁 ${count} · 共 ${collection.totalRuns} 局`
    labels.currentScore.setText(compact ? '' : summary)
    labels.currentScore.setColor('#a1bfd4')
    labels.currentScore.visible = !compact
    labels.rankContext.setText(`已解锁 ${count}`)
    labels.rankContext.setColor(COLORS.white)
    labels.rankContext.visible = compact && leftFits('rankContext')

    const nextText = collection.nextTarget
      ? `下一军衔需 ${formatScoreCompact(collection.nextTarget.minScore)} 分 · ${collection.nextTarget.title}`
      : '已解锁全部军衔'
    const saveText = collection.persistence === 'unavailable' ? '保存失败' : '已保存到本机'
    labels.footnote.setText(compact ? nextText : `${nextText}  ·  ${saveText}`)
    labels.footnote.setColor(collection.nextTarget ? '#8eb0c9' : COLORS.gold)
    labels.footnote.visible = true

    if (compact) {
      labels.heading.setText('军衔')
      labels.heading.setColor(COLORS.gold)
      labels.heading.visible = true
      labels.columns.setText('评级 · 军衔 · 状态')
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
        const status = item.unlocked ? `×${item.count}` : '—'
        labels.rows[i].setText(`${item.rank.grade.padEnd(3, ' ')} ${item.rank.title}  ${status}`)
        labels.rows[i].setColor(item.unlocked ? item.rank.color : '#5b768c')
        labels.rows[i].visible = true
      }
    } else {
      for (let i = 0; i < labels.medalCards.length && i < collection.items.length; i += 1) {
        const item = collection.items[i]
        const card = labels.medalCards[i]
        if (item.unlocked) {
          card.setText(`${item.rank.title}\n${item.rank.grade} · 获得 ×${item.count}\n最高 ${formatScoreCompact(item.bestScore)} 分`)
          card.setColor(item.rank.color)
        } else {
          card.setText(`${item.rank.title}\n${item.rank.grade} · 未解锁\n需 ${formatScoreCompact(item.rank.minScore)} 分`)
          card.setColor('#6a8599')
        }
        card.visible = true
      }
    }

    if (this.browsing) {
      if (!compact && this.snapshot) {
        labels.standings.setText('排行榜')
        labels.standings.setColor(COLORS.cyan)
        labels.standings.visible = true
      }
      labels.close.setText('返回主页')
      labels.close.setColor(COLORS.cyan)
      labels.close.visible = true
    } else {
      labels.standings.setText(compact ? '返回' : '返回结算')
      labels.standings.setColor(COLORS.cyan)
      labels.standings.visible = true
      labels.retry.setText('再战')
      labels.retry.setColor(COLORS.gold)
      labels.retry.visible = true
    }
  }
}

function makeLabels(factory: RasterFactory, registry: TextLabel[], compact: boolean): PanelLabels {
  const label = (width: number, fontSize: number, lineHeight: number, lines = 1, monospace = false, align: 'left' | 'center' | 'right' = 'center', display = false): TextLabel => {
    const item = new TextLabel({ width, height: lineHeight * lines, fontSize, lineHeight, outlineWidth: 1, align, monospace, display, fitText: true }, factory)
    item.visible = false
    registry.push(item)
    return item
  }
  const leftWidth = compact ? 224 : 540
  const listWidth = compact ? 264 : 540
  return {
    death: label(leftWidth, compact ? 27 : 40, compact ? 36 : 50, 1, false, 'center', true),
    subtitle: label(leftWidth, compact ? 14 : 18, compact ? 22 : 26),
    rank: label(leftWidth, 30, compact ? 42 : 40, 1, true),
    rankContext: label(leftWidth, compact ? 16 : 22, compact ? 24 : 32, 1, false),
    currentScore: label(leftWidth, compact ? 24 : 40, compact ? 28 : 44, 1, true),
    friendHeading: label(listWidth, 22, 32, 1, false),
    heading: label(listWidth, compact ? 21 : 24, compact ? 30 : 32),
    columns: label(listWidth, compact ? 14 : 18, compact ? 22 : 26, 1, false),
    rows: Array.from({ length: ROW_COUNT }, () => label(listWidth, compact ? 24 : 33, compact ? 28 : 36, 1, true)),
    footnote: label(listWidth, compact ? 13 : 16, compact ? 20 : 24, 1, true),
    rankAward: label(compact ? 1 : 432, 18, 30, 2, true, 'left'),
    medalCards: compact ? [] : MILITARY_RANKS.map(() => label(176, 15, 26, 3, true, 'left')),
    standings: label(compact ? COMPACT_BUTTON_WIDTH : HALF_BUTTON_WIDTH, compact ? 15 : 21, compact ? 20 : 28, 2, false),
    retry: label(compact ? COMPACT_BUTTON_WIDTH : THIRD_BUTTON_WIDTH, compact ? 15 : 22, compact ? 20 : 30, 2, false),
    menu: label(compact ? COMPACT_BUTTON_WIDTH : THIRD_BUTTON_WIDTH, compact ? 15 : 22, compact ? 20 : 30, 2, false),
    secondary: label(THIRD_BUTTON_WIDTH, 20, 28, 2, false),
    close: label(compact ? 160 : WIDE_BUTTON_WIDTH, compact ? 16 : 22, compact ? 24 : 30, compact ? 1 : 2, false),
  }
}
