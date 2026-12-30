// HUD, hangar/refit/route cards, touch stick, and text-label layout renderer
// extracted from GameApp.

import { AirframeBuild, BUILD_GOLD, BUILD_TEAL, FIELD_REPAIR_COST, FLIGHT_MODS, FRAME_NAMES } from './airframe.ts'
import { BOSS_WARNING_LEAD, BOSS_WAVE_INTERVAL, FRAME_FITS, LINKS, RUSH_FAULT_AT, RUSH_SECONDS, UPGRADES } from './boss-run.ts'
import { GAME_NAME } from './branding.ts'
import type { Vector } from './core-types.ts'
import {
  COLORS,
  COMBAT_ART_SCALE,
  LAYOUT,
  MODE_COPY,
  STROKES,
  TOUCH,
  WEAPON_PICKUP_ART,
  WEAPON_PICKUP_LABELS
} from './design-tokens.ts'
import { previewFrame } from './evolution-art.ts'
import { CORES, CORE_FROM_BOSS } from './flight-core.ts'
import { REWARD_SECONDS, SORTIES } from './flight-events.ts'
import type { FrameOptions } from './gl-surface.ts'
import type { LeaderboardPanel } from './leaderboard-panel.ts'
import type { PlatformHost } from './platform.ts'
import { hudLayout } from './presentation.ts'
import { drawRankBadge, type RankCollection } from './ranks.ts'
import type { VectorRenderer } from './renderer.ts'
import { AIM_ASSIST_HALF_ANGLE, HULL_REPAIR_COST, clamp, type GeometryWorld } from './simulation.ts'
import type { GameMode } from './simulation-types.ts'
import type { SocialLink } from './social.ts'
import type { TextLabel } from './text-surface.ts'
import type { StickState, TouchControls } from './touch-controls.ts'
import { victoryCaption, type Era, type EraDeck } from './visual-era.ts'

export const MODE_CARD_WIDTH = 420
export const MODE_CARD_HEIGHT = 104
export const CORE_CARD = { y: -202, width: 618, height: 108 }
export const ROUTE_CARDS = [
  { y: 116, color: BUILD_TEAL, title: '巡航' },
  { y: -60, color: BUILD_GOLD, title: '强袭' }
] as const
export const ROUTE_WIDTH = 618
export const ROUTE_HEIGHT = 160
export const REROLL_Y = -302
export const FIRST_REFIT_CARDS = [
  { y: 62, width: 604, height: 162 },
  { y: -126, width: 604, height: 162 }
] as const
export const SYSTEM_REFIT_CARDS = [
  { y: 224, width: 616, height: 124 },
  { y: 84, width: 616, height: 124 },
  { y: -72, width: 616, height: 148 },
  { y: -236, width: 616, height: 148 }
] as const
export const COMPACT_REFIT_CARDS = [
  { y: 152, width: 616, height: 94 },
  { y: 46, width: 616, height: 94 },
  { y: -72, width: 616, height: 118 },
  { y: -202, width: 616, height: 118 }
] as const
export const REFIT_TITLES = ['gunTitle', 'armorTitle', 'modTitle', 'altModTitle'] as const
export const REFIT_DETAILS = ['gunDetail', 'armorDetail', 'modDetail', 'altModDetail'] as const
export const REFIT_NOTES = ['modNote', 'altModNote'] as const
export const RANKING_BUTTON_WIDTH = 202
export const RANKING_BUTTON_GAP = 16
export const RANKING_BUTTON_HEIGHT = 44
export const HIGH_SCORE_FLASH_SECONDS = 0.55
const HUD_REFRESH_INTERVAL = 0.1

const BOSS_TACTICS = {
  gate: '横墙换道，竖墙守中',
  trace: '反向甩开预判线',
  cage: '从缺口冲出包围圈',
  scissors: '顺着夹角躲开交点',
  rail: '侧移避开轨道',
  fan: '贴近扇面外侧',
  avalanche: '穿过交错冰阵',
  clock: '跟随指针转向',
  web: '斜穿电网空隙',
  mirror: '避开镜像落点',
  tide: '在双环间停留',
  scythe: '绕过弧形刀锋',
  comet: '横穿流星尾迹',
  siege: '先拆炮塔减火力',
  rift: '避开光束通道',
  orbit: '从弹幕缺口穿过',
  mine: '绕开雷区',
  lance: '横移躲避冲刺',
  prism: '跟着光束间隙移动',
  vortex: '逆着引力飞行',
  twin: '避开双核连线光束',
  spiral: '穿行两轮错位弹幕',
  fission: '半血分裂，优先击破子核',
  swarm: '击落蜂机，解除俯冲预警'
} as const

export interface ModeCardRect {
  readonly mode: GameMode
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export function refitColor(build: AirframeBuild, i: number): string {
  if (i >= 2) return FLIGHT_MODS[build.offeredMod(i)!].color
  return i === 0 ? BUILD_GOLD : BUILD_TEAL
}

export function scoreText(value: number): string {
  return `00000000${Math.floor(value)}`.slice(-8)
}

export interface HudRenderContext {
  readonly world: GeometryWorld
  readonly platform: PlatformHost
  readonly touchControls: TouchControls
  readonly leftStick: StickState
  readonly leaderboardPanel: LeaderboardPanel
  readonly rankCollection: RankCollection
  readonly social: SocialLink
  readonly frameOptions: FrameOptions
  readonly eras: EraDeck
  readonly era: Era
  readonly labelsByName: ReadonlyMap<string, TextLabel>
  readonly rankingButton: Vector
  readonly rankBookButton: Vector
  readonly unitsPerCssPixel: number
  readonly safeLeft: number
  readonly safeRight: number
  readonly safeTop: number
  readonly safeAreaBottomWorld: number
  readonly safeAreaHeightWorld: number
  readonly menuBottomWorld: number
  readonly time: number
  readonly hullPulse: number
  readonly hullWarningAt: number
  readonly highScoreFlash: number
  readonly challenge: { mode: GameMode; score: number } | null
  readonly challengePassed: boolean
  hullWarningY: number | null
  hudClock: number
  hudWorldState: string
  hudPanelVisible: boolean
  hudDrafting: boolean
  hudChoosing: boolean
  hudAwaitingPilot: boolean
  hudWorldWidth: number
  hudWorldHeight: number
  labelOf(name: string): TextLabel
  modeCardRects(): readonly ModeCardRect[]
  refitCards(build: AirframeBuild): readonly { readonly y: number; readonly width: number; readonly height: number }[]
}

export function renderWeaponGaugeLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const weapon = ctx.world.activeWeapon
  const label = ctx.labelOf('weapon')
  if (!weapon || !label.visible) return
  const scale = ctx.unitsPerCssPixel
  const color = WEAPON_PICKUP_ART[weapon]
  const ratio = clamp(ctx.world.weaponTimer / Math.max(0.1, ctx.world.weaponMaxTimer), 0, 1)
  const x = label.x - label.config.width * 0.5
  const y = label.y - 22
  const barW = 128 * scale
  const barH = 6 * scale
  renderer.setColor('#050e17', 225)
  renderer.rectFill(x - 4 * scale, y - 4 * scale, barW + 8 * scale, barH + 8 * scale)
  renderer.setColor(color, 110)
  renderer.setWidth(1.1 * scale)
  renderer.rectStroke(x - 4 * scale, y - 4 * scale, barW + 8 * scale, barH + 8 * scale)
  renderer.setColor(color, 240)
  renderer.rectFill(x, y, barW * ratio, barH)
  renderer.setColor(COLORS.white, 220)
  renderer.rectFill(x + Math.max(0, barW * ratio - 3 * scale), y, Math.min(3 * scale, barW * ratio), barH)
}

export function renderHullWarningLayer(ctx: HudRenderContext, renderer: VectorRenderer, danger: boolean): void {
  const title = ctx.labelOf('hullWarning')
  const hint = ctx.labelOf('repairHint')
  const { width, height, elapsed, hull, player } = ctx.world
  const age = elapsed - ctx.hullWarningAt
  title.visible = hint.visible = danger && age >= 0 && age < 2
  if (!title.visible) return

  if (age < 0.42) {
    renderer.setColor('#ff223d', (hull === 1 ? 50 : 38) * (1 - age / 0.42) ** 2)
    renderer.rectFill(-width / 2, -height / 2, width, height)
  }
  const top = ctx.social.target.y - (ctx.labelOf('challenge').visible ? 118 : ctx.social.available ? 82 : 45)
  const boss = ctx.world.expedition?.boss
  const safeTop = Math.max(290, boss ? boss.y + 166 : 0)
  let y = ctx.hullWarningY
  if (y === null || Math.abs(player.y - y) < 100 || y > top || (y > 100 && y < safeTop)) {
    const bottom = -height * 0.265
    y = top >= safeTop && Math.abs(player.y - top) > 120 ? top
      : Math.abs(player.y - bottom) > 120 ? bottom : player.y + 135
    ctx.hullWarningY = y
  }
  const alpha = Math.min(1, (2 - age) / 0.4)
  title.opacity = hint.opacity = alpha
  title.x = hint.x = 26
  title.y = y + 17
  hint.y = y - 19
  title.setText(hull === 1 ? '危急 · 仅剩 1 点血量' : '血量过低 · 剩余 2 点')
  title.setColor('#fff2ef')
  hint.setText(ctx.world.repairDelay > 0
    ? (ctx.world.rallyTimer > 0 ? '近战击破或避伤后回血' : '拾取碎片，避开攻击后回血')
    : '拾取绿色碎片回血')
  hint.setColor('#81ffb9')
  renderer.setColor('#290812', 218 * alpha)
  renderer.rectFill(-200, y - 44, 400, 88)
  renderer.setColor('#ff465d', 246 * alpha)
  renderer.rectFill(-200, y - 44, 5, 88)
  renderer.rectFill(195, y - 44, 5, 88)
  renderer.triangle(-151, y + 24, -175, y - 18, -127, y - 18)
  renderer.setColor('#290812', 255 * alpha)
  renderer.rectFill(-154, y - 4, 6, 15)
  renderer.rectFill(-154, y - 13, 6, 5)
}

export function renderHullGaugeLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const label = ctx.labelOf('hull')
  if (!label.visible) return
  const { hull, maxHull, repairFragments } = ctx.world
  const gap = 4
  const width = (166 + gap) / maxHull - gap
  const x = label.x - label.config.width * 0.5
  const y = label.y - 21
  const filledColor = hull <= 2 ? COLORS.red : COLORS.green
  for (let segment = 0; segment < maxHull; segment++) {
    const left = x + segment * (width + gap)
    const pulse = segment < hull ? ctx.hullPulse : 0
    renderer.setColor(segment < hull ? filledColor : '#253441', 245)
    renderer.rectFill(left, y - pulse * 5, width, 8 + pulse * 5)
    if (segment === hull && repairFragments > 0 && hull > 0) {
      const waiting = repairFragments === HULL_REPAIR_COST
      renderer.setColor(waiting ? BUILD_GOLD : COLORS.green, 146)
      renderer.rectFill(left, y, width * repairFragments / HULL_REPAIR_COST, waiting ? 4 : 8)
    }
  }
  if (ctx.hullPulse > 0) {
    const p = ctx.world.player
    const unit = ctx.unitsPerCssPixel
    const offset = Math.max(30 * COMBAT_ART_SCALE, 26 * unit) + (1 - ctx.hullPulse) * 5 * unit
    renderer.setColor(COLORS.red, 90 + ctx.hullPulse * 165)
    renderer.setWidth(2.3 * unit)
    for (let sign = -1; sign <= 1; sign += 2) {
      const tip = p.x + sign * offset
      const outer = tip + sign * 5 * unit
      renderer.segment(outer, p.y + 7 * unit, tip, p.y)
      renderer.segment(outer, p.y - 7 * unit, tip, p.y)
    }
  }
}

export function renderSalvageGaugeLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const label = ctx.labelOf('salvage')
  const build = ctx.world.build
  if (!label.visible || !build || (!build.fault && !ctx.world.hasRefitAhead)) return
  const width = 146
  const x = label.x + label.config.width * 0.5 - width
  const y = label.y - 20
  renderer.setColor('#554635', 235)
  renderer.rectFill(x, y, width, 4)
  if (build.fault) {
    renderer.setColor(COLORS.green, 245)
    renderer.rectFill(x, y, width * build.fault.collected / FIELD_REPAIR_COST, 4)
  } else if (build.salvage > 0) {
    renderer.setColor(BUILD_GOLD, ctx.world.hullDamaged ? 110 : 245)
    renderer.rectFill(x, y, width * Math.min(1, build.salvage / build.refitCost), 4)
  }
}

export function renderControlsLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  if (ctx.world.expedition?.choosing) return
  if (ctx.world.state !== 'playing' || ctx.world.inDeathPause) return
  const scale = ctx.touchControls.unitsPerPixel
  const defaultY = -ctx.world.height * 0.5 + TOUCH.defaultBottom * scale
  const heading = ctx.world.hasFireHeading ? ctx.world.fireHeading : null
  drawStick(renderer, ctx.leftStick, 0, defaultY, COLORS.cyan, heading, scale)
}

function drawStick(renderer: VectorRenderer, stick: StickState, defaultX: number, defaultY: number, hex: string, heading: number | null, scale: number): void {
  const baseX = stick.active ? stick.base.x : defaultX
  const baseY = stick.active ? stick.base.y : defaultY
  const knobX = stick.active ? stick.knob.x : baseX
  const knobY = stick.active ? stick.knob.y : baseY
  if (stick.active && heading !== null) {
    const sectorRadius = TOUCH.sectorRadius * scale
    renderer.setWidth(STROKES.control * scale)
    renderer.setColor(hex, 64)
    renderer.segment(baseX, baseY, baseX + Math.cos(heading - AIM_ASSIST_HALF_ANGLE) * sectorRadius, baseY + Math.sin(heading - AIM_ASSIST_HALF_ANGLE) * sectorRadius)
    renderer.segment(baseX, baseY, baseX + Math.cos(heading + AIM_ASSIST_HALF_ANGLE) * sectorRadius, baseY + Math.sin(heading + AIM_ASSIST_HALF_ANGLE) * sectorRadius)
    renderer.arc(baseX, baseY, sectorRadius, heading - AIM_ASSIST_HALF_ANGLE, heading + AIM_ASSIST_HALF_ANGLE)
    renderer.setColor(hex, 128)
    renderer.segment(baseX, baseY, baseX + Math.cos(heading) * TOUCH.headingRay * scale, baseY + Math.sin(heading) * TOUCH.headingRay * scale)
  }
  renderer.setWidth(STROKES.controlRing * scale)
  renderer.setColor(hex, stick.active ? 155 : 58)
  renderer.ring(baseX, baseY, TOUCH.ringRadius * scale)
  renderer.setColor(hex, stick.active ? 28 : 12)
  renderer.disc(baseX, baseY, TOUCH.ringRadius * scale, 20)
  renderer.setColor(hex, stick.active ? 82 : 25)
  renderer.disc(knobX, knobY, TOUCH.knobRadius * scale, 14)
  renderer.setColor(hex, stick.active ? 155 : 58)
  renderer.ring(knobX, knobY, TOUCH.knobRadius * scale, 14)
}

export function renderHangarLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  r.setColor('#081721', 255)
  r.rectFill(-ctx.world.width / 2, -ctx.world.height / 2, ctx.world.width, ctx.world.height)
  r.setWidth(1)
  r.setColor('#294653', 98)
  const halfH = ctx.world.height / 2
  for (let offset = -288; offset <= 288; offset += 96) r.segment(offset, -halfH, offset, halfH)
  for (let y = Math.floor(-halfH / 96) * 96; y < halfH; y += 96) r.segment(-360, y, 360, y)
}

export function renderRefitCardsLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  const b = ctx.world.build!
  const trackY = ctx.labelOf('refitTitle').y + 42
  for (let step = 0; step < 3; step++) {
    r.setColor(step < b.refits ? BUILD_TEAL : step === b.refits ? BUILD_GOLD : '#324954', 245)
    r.rectFill((step - 1) * 56 - 23, trackY, 46, 4)
  }
  const cards = ctx.refitCards(b)
  for (const [i, card] of cards.entries()) {
    const accent = refitColor(b, i)
    const left = -card.width / 2, bottom = card.y - card.height / 2
    r.setColor(accent === BUILD_GOLD ? '#202a2e' : '#132d32', 255)
    r.rectFill(left, bottom, card.width, card.height)
    r.setWidth(1.6)
    r.setColor(accent, 142)
    r.rectStroke(left, bottom, card.width, card.height)
    r.setColor(accent, 245)
    r.rectFill(left, bottom + 17, 4, card.height - 34)
    r.setColor(accent, 52)
    r.setWidth(1)
    r.segment(left + 162, bottom + 23, left + 162, bottom + card.height - 23)
  }
  const fleet = ctx.frameOptions.aircraft
  if (fleet) fleet.begin(r.layerBreak(), ctx.era, null, true)
  for (const [i, card] of cards.entries()) {
    previewFrame(r, b, i, -card.width / 2 + 84, card.y, card.height, ctx.time, fleet)
  }
}

export function renderModeCardsLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  if (ctx.leaderboardPanel.visible || ctx.world.state !== 'title') return
  for (const card of ctx.modeCardRects()) {
    const accent = MODE_COPY[card.mode].color
    renderer.setColor('#020c18', 236)
    renderer.rectFill(card.x - card.width * 0.5, card.y - card.height * 0.5, card.width, card.height)
    renderer.setColor(accent, 90)
    renderer.setWidth(1.2)
    renderer.rectStroke(card.x - card.width * 0.5, card.y - card.height * 0.5, card.width, card.height)
    renderer.setColor(accent, 225)
    renderer.setWidth(2.6)
    renderer.segment(card.x - card.width * 0.5, card.y + card.height * 0.5, card.x + card.width * 0.5, card.y + card.height * 0.5)
  }
  const ranking = ctx.rankingButton
  renderer.setColor('#020c18', 236)
  renderer.rectFill(ranking.x - RANKING_BUTTON_WIDTH * 0.5, ranking.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)
  renderer.setColor(COLORS.hud, 165)
  renderer.setWidth(1.5)
  renderer.rectStroke(ranking.x - RANKING_BUTTON_WIDTH * 0.5, ranking.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)

  const rankBook = ctx.rankBookButton
  const highest = ctx.rankCollection.highestRank
  const bookAccent = highest ? highest.color : COLORS.gold
  renderer.setColor('#020c18', 236)
  renderer.rectFill(rankBook.x - RANKING_BUTTON_WIDTH * 0.5, rankBook.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)
  renderer.setColor(bookAccent, 185)
  renderer.setWidth(1.5)
  renderer.rectStroke(rankBook.x - RANKING_BUTTON_WIDTH * 0.5, rankBook.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)
  if (highest) {
    drawRankBadge(renderer, highest.id, rankBook.x - RANKING_BUTTON_WIDTH * 0.5 + 22, rankBook.y, 13, true)
  }
}

export function renderHighScoreFlashLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const score = ctx.labelOf('score')
  if (ctx.highScoreFlash <= 0 || !score.visible || ctx.leaderboardPanel.visible || ctx.world.state === 'title') return
  const alpha = ctx.highScoreFlash / HIGH_SCORE_FLASH_SECONDS
  const x = score.x - score.config.width * 0.5 - 6
  const y = score.y - score.config.height * 0.5 - 4
  const width = score.config.width + 12
  const height = score.config.height + 8
  renderer.setColor(COLORS.gold, Math.round(124 * alpha))
  renderer.rectFill(x, y, width, height)
  renderer.setColor(COLORS.gold, Math.round(240 * alpha))
  renderer.setWidth(2)
  renderer.rectStroke(x, y, width, height)
}

export function syncHudInterface(ctx: HudRenderContext, dt: number): void {
  ctx.hudClock -= dt
  const world = ctx.world
  const panelVisible = ctx.leaderboardPanel.visible
  const choosingNow = Boolean(world.expedition?.choosing)
  const awaitingNow = world.awaitingPilot
  if (
    ctx.hudClock > 0 &&
    world.state === ctx.hudWorldState &&
    panelVisible === ctx.hudPanelVisible &&
    choosingNow === ctx.hudChoosing &&
    Boolean(world.expedition?.drafting) === ctx.hudDrafting &&
    awaitingNow === ctx.hudAwaitingPilot &&
    world.width === ctx.hudWorldWidth &&
    world.height === ctx.hudWorldHeight
  ) return
  ctx.hudClock = HUD_REFRESH_INTERVAL
  ctx.hudWorldState = world.state
  ctx.hudPanelVisible = panelVisible
  ctx.hudDrafting = Boolean(world.expedition?.drafting)
  ctx.hudChoosing = choosingNow
  ctx.hudAwaitingPilot = awaitingNow
  ctx.hudWorldWidth = world.width
  ctx.hudWorldHeight = world.height

  const hud = hudLayout({
    viewport: { width: world.width, height: world.height },
    safeArea: {
      x: ctx.safeLeft,
      y: ctx.safeAreaBottomWorld,
      width: world.width - ctx.safeLeft - ctx.safeRight,
      height: ctx.safeAreaHeightWorld
    },
    labelHeight: LAYOUT.scoreHeight,
    obstructionTop: ctx.menuBottomWorld
  })
  const fighting = world.state === 'playing' || world.state === 'paused'
  const metersY = hud.y - LAYOUT.scoreHeight * 0.5 - 14 * ctx.unitsPerCssPixel
  const hull = ctx.labelOf('hull')
  hull.visible = fighting && !panelVisible && !choosingNow
  if (hull.visible) {
    hull.x = hud.leftX + hull.config.width * 0.5
    hull.y = metersY
    hull.setColor(world.hull <= 2 ? COLORS.red : COLORS.white)
    const repair = !world.hullDamaged || !world.player.alive ? ''
      : world.repairDelay > 0 && world.repairFragments === HULL_REPAIR_COST
        ? (world.rallyTimer > 0 ? ` · 避伤 ${Math.ceil(world.repairDelay)}秒 · 近战夺回` : ` · 避伤 ${Math.ceil(world.repairDelay)}秒`)
      : ` · 修复 ${world.repairFragments}/${HULL_REPAIR_COST}`
    const condition = world.hull === 1 ? '危急' : world.hull === 2 ? '低血量' : '血量'
    hull.setText(`${condition} ${world.hull}/${world.maxHull}${repair}`)
  }
  const weaponLabel = ctx.labelOf('weapon')
  const activeWeapon = world.activeWeapon
  weaponLabel.visible = fighting && activeWeapon !== null && !world.expedition?.choosing && !ctx.leaderboardPanel.visible
  if (weaponLabel.visible && activeWeapon) {
    weaponLabel.x = hud.leftX + weaponLabel.config.width * 0.5
    weaponLabel.y = metersY - 48
    weaponLabel.setColor(WEAPON_PICKUP_ART[activeWeapon])
    weaponLabel.setText(`${WEAPON_PICKUP_LABELS[activeWeapon]}  ${world.weaponTimer.toFixed(1)} 秒`)
  }

  const systems = ctx.labelOf('buildStatus')
  const build = world.expedition?.drafting ? null : world.build
  const salvage = ctx.labelOf('salvage')
  salvage.visible = Boolean(fighting && !panelVisible && build && !choosingNow)
  if (salvage.visible && build) {
    salvage.x = hud.rightX - salvage.config.width * 0.5
    salvage.y = metersY
    salvage.setColor(build.fault ? COLORS.green : world.hullDamaged && build.refitCost ? '#c5b49d' : BUILD_GOLD)
    const ready = build.salvage >= build.refitCost
    const progress = `${build.salvage}/${build.refitCost}`
    if (build.fault) salvage.setText('靠近绿色碎片')
    else if (!build.refitCost) salvage.setText(build.installedLevels < build.refits ? '改装已用完' : '改装完成')
    else if (!world.hasRefitAhead) salvage.setText('最终战 · 改装结束')
    else if (world.hullDamaged) salvage.setText(`改装碎片 ${progress} · 待满血`)
    else if (ready) salvage.setText(world.expedition?.refitDelay ? '即将改装 · ' + Math.ceil(world.expedition.refitDelay) + ' 秒' : `碎片 ${progress} · 战后改装`)
    else salvage.setText(`改装碎片 ${progress}`)
  }
  systems.visible = Boolean(fighting && !panelVisible && build?.frame && !choosingNow)
  if (systems.visible && build) {
    systems.x = hud.leftX + systems.config.width / 2
    systems.y = metersY - (weaponLabel.visible ? 96 : 48)
    const slipping = build.slipCooldown > build.slipInterval - 0.8
    const fault = build.fault
    const surge = build.faultSurge > 0
    systems.setColor(fault ? COLORS.orange : surge ? COLORS.gold : slipping ? '#c4fff0' : BUILD_TEAL)
    const coaching = build.pod?.away && !build.returns ? '折返增强脉冲' :
      build.maneuvers ? '' : build.frame === 'shear' ? '横切瞄准线' : build.frame === 'lance' ? '稳住瞄准' : '驶离尾梭'
    const slip = slipping ? (build.slipStreak >= 2 ? `擦弹连击 ×${build.slipStreak}` : '擦弹反击') : !world.expedition?.boss ? coaching :
      build.slipCooldown > 0 ? `擦弹冷却 ${Math.ceil(build.slipCooldown)} 秒` :
        world.player.invulnerable > 0 || build.counter ? '' : '擦弹就绪'
    const overdrive = surge ? `超频 ${Math.ceil(build.faultSurge)}秒` : ''
    systems.setText(fault
      ? `${fault.name}抢修 · 碎片 ${fault.collected}/${FIELD_REPAIR_COST} · ${Math.ceil(fault.remaining)} 秒后脱落 · 高压泄流`
      : `火控 ${build.fire}   装甲 ${build.plates}/${build.armor}   ${build.modStatus()}   ${overdrive}   ${slip}`.replace(/\s{4,}/g, '   ').trim())
  }
  const coreStatus = ctx.labelOf('coreStatus')
  coreStatus.visible = !!(fighting && !panelVisible && !choosingNow && build?.core)
  if (coreStatus.visible && build?.core) {
    coreStatus.x = hud.rightX - coreStatus.config.width / 2
    coreStatus.y = metersY - (weaponLabel.visible ? 96 : 48)
    coreStatus.setColor(CORES[build.core].color)
    coreStatus.setText(build.dilation ? '时空减速中' :
      world.expedition?.upgrades[LINKS[build.core].part] ? CORES[build.core].name + ' · 共鸣' :
        build.core === 'clock' && !world.expedition?.boss ? '时空 · 首领战生效' : CORES[build.core].name)
  }
  const score = ctx.labelOf('score')
  score.x = hud.leftX + score.config.width * 0.5
  score.y = hud.y
  score.setText(`得分  ${scoreText(world.score)}\n最高  ${scoreText(world.highScore)}`)
  const status = ctx.labelOf('status')
  status.x = hud.rightX - status.config.width * 0.5
  status.y = hud.y
  const run = world.expedition
  if (run && world.state !== 'title') {
    const boss = run.boss
    const bossState = boss
      ? boss.phase === 'open'
        ? ' · 核心暴露'
        : boss.livingParts > 0
          ? ` · 部件 ${boss.livingParts}`
          : boss.enraged
            ? ' · 狂暴'
            : ''
      : ''
    const countdown = Math.ceil(Math.max(0, run.approach))
    const phase = run.celebrationTimer > 0
      ? victoryCaption(run, ctx.eras)
      : boss
        ? world.bossName(boss.kind) + bossState
        : run.approach <= BOSS_WARNING_LEAD
          ? `首领接近 · ${countdown} 秒`
          : `清剿敌群 · 首领 ${countdown} 秒后到达`
    const waveNumber = Math.min(world.wave, run.stages.length)
    const wave = `${run.rush ? '强袭' : '波次'} ${waveNumber}`
    const next = '首领已击破 · 选择升级'
    status.setText(`${wave}   ×${world.multiplier}\n${run.choosing && !run?.drafting && world.build ? '等待改装' : run.choosing ? next : phase}`)
  } else {
    const highest = ctx.rankCollection.highestRank
    const rankLine = highest ? `${highest.grade} · ${highest.title}` : '准备出击'
    status.setText(`首领远征\n${rankLine}`)
  }

  const title = ctx.labelOf('title')
  const prompt = ctx.labelOf('prompt')
  title.y = LAYOUT.titleY
  prompt.y = LAYOUT.promptY
  const showTitle = world.state === 'title' && !ctx.leaderboardPanel.visible
  score.visible = status.visible = showTitle || (fighting && !choosingNow)
  if (showTitle) ctx.labelOf('message').visible = false
  title.visible = showTitle
  prompt.visible = world.state === 'paused' || showTitle

  for (const card of ctx.modeCardRects()) {
    const label = ctx.labelOf(card.mode)
    label.visible = showTitle
    label.x = card.x
    label.y = card.y
    label.setColor(MODE_COPY[card.mode].color)
    label.setText(MODE_COPY.expedition.name)
  }

  const ranking = ctx.labelOf('ranking')
  ranking.visible = showTitle
  ranking.x = ctx.rankingButton.x
  ranking.y = ctx.rankingButton.y
  ranking.setText(ctx.platform.touchFirst ? '排行榜' : '排行榜 · L')
  ranking.setColor(COLORS.hud)

  const rankBook = ctx.labelOf('rankBook')
  rankBook.visible = showTitle
  if (showTitle) {
    const rankSnapshot = ctx.rankCollection.snapshot()
    rankBook.x = ctx.rankBookButton.x + (rankSnapshot.highestRank ? 12 : 0)
    rankBook.y = ctx.rankBookButton.y
    rankBook.setText(`军衔 ${rankSnapshot.unlockedCount}/${rankSnapshot.totalRanks}${ctx.platform.touchFirst ? '' : ' · M'}`)
    rankBook.setColor(rankSnapshot.highestRank ? rankSnapshot.highestRank.color : COLORS.gold)
  }

  if (showTitle) {
    title.setText(GAME_NAME)
    title.setColor('#b6f6ff')
    prompt.setText(ctx.platform.touchFirst ? '点击出击 · 拖动下半屏移动' : '回车出击 · 拖动、方向键或 WASD 移动')
  } else if (world.state === 'paused') {
    prompt.setText(ctx.platform.touchFirst ? '已暂停 · 点击继续' : '已暂停 · 点击或按 P 继续')
  }
  const choosing = Boolean(run?.choosing && world.state === 'playing')
  const refitCards = choosing && build ? ctx.refitCards(build) : []
  const compact = refitCards === COMPACT_REFIT_CARDS
  for (const [i, titleName] of REFIT_TITLES.entries()) {
    const t = ctx.labelOf(titleName)
    const caption = ctx.labelOf(REFIT_DETAILS[i])
    const card = refitCards[i]
    t.visible = caption.visible = Boolean(card)
    if (!card || !build) continue
    const [name, detail] = build.card(i)
    t.setText(ctx.platform.touchFirst ? name : `${i + 1}   ${name}`)
    t.setColor(refitColor(build, i))
    caption.setText(detail)
    caption.setColor('#dee9e8')
    t.x = caption.x = 76
    t.y = card.y + (i >= 2 ? (compact ? 34 : 38) : 20)
    caption.y = card.y - (i >= 2 ? 3 : 22)
  }
  for (const [i, name] of REFIT_NOTES.entries()) {
    const note = ctx.labelOf(name)
    const card = refitCards[i + 2]
    note.visible = Boolean(card)
    if (!card || !build) continue
    note.setText(build.modNote(i + 2, true))
    note.setColor('#bfcecc')
    note.x = 76
    note.y = card.y - (compact ? 36 : 40)
  }
  for (const [i, name] of (['leftUpgrade', 'rightUpgrade'] as const).entries()) {
    const label = ctx.labelOf(name)
    const route = ctx.labelOf(i ? 'rightRoute' : 'leftRoute')
    route.visible = label.visible = Boolean(choosing && run?.drafting)
    if (label.visible && run) {
      const card = run.stages[run.cleared - 1].choices[i]
      const [part, detail] = UPGRADES[card]
      const upgrade = run.upgrades[card] ? part + ' ×' + (run.upgrades[card] + 1) : part
      const frame = world.build?.frame
      const link = world.build?.core && LINKS[world.build.core]
      const move = frame === 'lance' ? '稳瞄' : frame === 'shear' ? '横切' : frame === 'relay' ? '折返' : '机动'
      const synergy = link?.part === card && !run.upgrades[card] ? move + '共鸣 · ' + link.effect : ''
      const next = run.routeBoss(i === 1)
      const spec = ROUTE_CARDS[i]
      const fit = frame && FRAME_FITS[frame].includes(card)
      const risk = i ? '高危弹幕 · 故障泄流增伤 · 首领双倍分' : '无故障 · ' + (world.hullDamaged ? '修复 1 点血量' : '机体完好')
      const prefix = ctx.platform.touchFirst ? '' : (i + 1) + '   '
      route.setText(prefix + spec.title + '   ' + world.bossName(next) + '   ' + (i ? RUSH_SECONDS : BOSS_WAVE_INTERVAL) + ' 秒后迎战')
      route.setColor(spec.color)
      label.setText(risk + '\n' + upgrade + (fit ? '〔适配〕' : '') + ' · ' + detail + '\n' +
        (synergy || BOSS_TACTICS[next] + ' · ' + CORES[CORE_FROM_BOSS[next]].name))
      label.setColor('#d9e8ea')
      route.x = label.x = 51
      route.y = spec.y + 49
      label.y = spec.y - 19
    }
  }
  const reroll = ctx.labelOf('reroll')
  reroll.visible = !!(choosing && run?.drafting && run.rerolls)
  if (reroll.visible && run) {
    reroll.y = REROLL_Y
    reroll.setColor(COLORS.hud)
    reroll.setText((ctx.platform.touchFirst ? '' : 'R   ') + '重抽装备 · 剩余 ' + run.rerolls + ' 次')
  }
  const offer = world.offeredCore
  const coreName = ctx.labelOf('coreName'), coreDetail = ctx.labelOf('coreDetail')
  coreName.visible = coreDetail.visible = Boolean(choosing && offer)
  if (choosing && offer) {
    const core = CORES[offer]
    coreName.x = coreDetail.x = 48
    coreName.y = CORE_CARD.y + 21
    coreDetail.y = CORE_CARD.y - 21
    coreName.setColor(core.color)
    coreName.setText((ctx.platform.touchFirst ? '' : '3 · ') + core.name + (world.build?.core ? '   替换' + CORES[world.build.core].name + ' · 放弃升级' : '   装配'))
    coreDetail.setText('巡航 · ' + (run?.upgrades[LINKS[offer].part] ? '共鸣 · ' + LINKS[offer].effect : core.effect))
    coreDetail.setColor('#dbe9f0')
  }
  if (choosing) {
    ctx.labelOf('message').visible = false
    prompt.visible = !run?.drafting
  }
  const heading = ctx.labelOf('refitTitle')
  const briefing = ctx.labelOf('refitHint')
  heading.visible = briefing.visible = Boolean(choosing && world.build)
  if (choosing && run?.drafting) {
    const core = world.build?.core
    heading.y = 288
    heading.setColor(COLORS.white)
    heading.setText('第 ' + (run.cleared + 1) + ' 区 · 选择航线')
    briefing.y = 232
    briefing.setColor(core ? CORES[core].color : COLORS.hud)
    briefing.setText(core ? CORES[core].name + ' · ' + (run.upgrades[LINKS[core].part]
      ? '机动共鸣 · ' + LINKS[core].effect
      : CORES[core].effect) : '选择航线并装配对应装备')
  }
  if (choosing && !run?.drafting && world.build && run) {
    const subtitleY = compact ? 222 : world.build.frame ? 324 : 184
    prompt.y = subtitleY - (prompt.config.height - prompt.config.lineHeight) / 2
    prompt.setText(world.build.frame
      ? `火控 ${world.build.fire}    装甲 ${world.build.plates}/${world.build.armor}    ${world.build.mod ? FLIGHT_MODS[world.build.mod].name : '未装机翼'}`
      : '选择机架 · 每区可改装一次')
    heading.y = subtitleY + (compact ? 40 : 50)
    heading.setColor(COLORS.white)
    const name = world.build.frame ? FRAME_NAMES[world.build.frame] : ''
    heading.setText(name ? `${name} · 第 ${world.build.refits + 1} 次改装` : '首次改装')
    briefing.y = compact ? -293 : world.build.frame ? -356 : -254
    const next = run.stages[run.cleared].kind
    briefing.setText(`${world.build.refitCost} 枚碎片 · ${world.bossName(next)} · ${BOSS_TACTICS[next]}`)
    briefing.setColor('#b5c8c9')
  }
  if (world.awaitingPilot && world.state === 'playing') {
    prompt.visible = true
    prompt.y = -105
    const steer = ctx.platform.touchFirst ? '拖动下半屏出击' : '拖动或按方向键出击'
    const b = world.build
    const tip = b?.frame === 'relay' ? '飞离尾梭，沿金色箭头折返' :
      b?.frame === 'shear' ? '横切瞄准线，触发双翼交火' : '稳住瞄准方向，触发贯穿炮'
    prompt.setText(b?.frame && (b.frame === 'relay' ? !b.returns : !b.maneuvers) ? steer + '\n' + tip : steer)
  }
  const stripY = metersY - (systems.visible || coreStatus.visible ? 86 : 40) - (weaponLabel.visible ? 48 : 0)
  const objective = ctx.labelOf('objective')
  const target = world.flightTarget
  const reward = world.flightReward
  const faultSoon = build && run && run.rush && !run.boss && !run.celebrationTimer && run.approach <= RUSH_FAULT_AT + 3 &&
    run.approach > RUSH_FAULT_AT ? build.nextFault : null
  objective.visible = !!(world.state === 'playing' && world.player.alive && !choosingNow && !world.awaitingPilot &&
    (target || reward || faultSoon))
  if (objective.visible) {
    objective.x = 0
    objective.y = stripY - 10
    objective.setColor(target?.color ?? (faultSoon ? COLORS.green : reward ? SORTIES[reward].color : COLORS.white))
    if (target) {
      const left = Math.ceil(target.remaining) + ' 秒'
      if (target.kind === 'swap') {
        const core = CORES[target.core!]
        objective.setText(`停留 0.8 秒换${core.name} · 绕过保留 · ${left}\n${core.effect}`)
      } else {
        const route = SORTIES[target.kind]
        const count = target.kind === 'gates' ? (target.progress ? ' 1/2' : ' 0/2') : ''
        const hint = faultSoon ? faultSoon.name + '即将故障 · 留意绿色碎片' :
          `奖励  ${route.reward} ${REWARD_SECONDS} 秒 · ${run?.rerolls === 2 ? '重抽已满' : '重抽 +1'}`
        objective.setText(`${route.goal}${count} · ${left}\n${hint}`)
      }
    } else if (faultSoon) objective.setText(`${faultSoon.name}即将故障 · 留意绿色碎片`)
    else if (reward) objective.setText(`${SORTIES[reward].reward} · ${Math.ceil(world.rewardTime)} 秒   重抽 ×${run?.rerolls}`)
  }
  const socialY = objective.visible ? stripY - 79 : stripY
  ctx.social.placeTarget(0, socialY)
  const challenge = ctx.labelOf('challenge')
  const challenged = ctx.challenge !== null && ctx.challenge.mode === world.mode && fighting && !ctx.challengePassed
  challenge.visible = challenged && !choosingNow
  if (challenged) {
    challenge.x = 0
    challenge.y = socialY - 44
    challenge.setText(`挑战目标 ${scoreText(ctx.challenge?.score ?? 0)} 分`)
    challenge.setColor(COLORS.hud)
  }
  if (ctx.leaderboardPanel.visible) {
    for (const label of ctx.labelsByName.values()) label.visible = false
  }
}
