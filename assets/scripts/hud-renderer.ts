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
  PAPER_TEXT,
  STROKES,
  TOUCH,
  WEAPON_PICKUP_ART,
  WEAPON_PICKUP_LABELS
} from './design-tokens.ts'
import { AMBER, ION } from './pixel-light.ts'
import { FOCUS_SPEED, polarityColor } from './combat-drive.ts'
import { BAY, FROST, INK, RAIL, STEEL, bevelMark, panel, selector, steppedBox } from './pixel-ui.ts'
import { drawAirframe } from './airframe-art.ts'
import { coreEmblem, previewFrame } from './evolution-art.ts'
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
import { drawPixelPilot, MONO, victoryCaption, type Era, type EraDeck } from './visual-era.ts'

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
  hudVictory: string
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

const FLIGHT_LABELS = ['score', 'status', 'hull', 'salvage', 'buildStatus', 'coreStatus', 'objective', 'challenge', 'weapon'] as const

// A pilot crossing the top of the arena should see the ship and any nearby
// rounds first. Fade individual labels using geometry only, without changing
// their content or uploading new textures. Keep score popups below them.
export function flightTextFloor(ctx: HudRenderContext): number {
  const w = ctx.world
  const live = w.state === 'playing' && w.player.alive && !w.expedition?.choosing
  let floor = Infinity
  for (const key of FLIGHT_LABELS) {
    const label = ctx.labelOf(key)
    label.opacity = 1
    if (!live || !label.visible) continue
    const half = label.config.height * 0.5
    floor = Math.min(floor, label.y - half - 8)
    const dx = Math.abs(label.x - w.player.x) - label.config.width * 0.5
    const dy = Math.abs(label.y - w.player.y) - half
    const minimum = key === 'hull' ? 0.55 : 0.19
    const clear = clamp((Math.max(dx, dy) - 16) / 60, 0, 1)
    label.opacity = minimum + (1 - minimum) * clear
    if (w.drive.critical && key !== 'hull') label.opacity *= 0.33
  }
  return floor
}

// TextLabel positions the texture by its center but draws its first line
// from the top. Reserve that full offset under the actual lowest HUD row.
export function placeFlightMessage(ctx: HudRenderContext, floor: number, victoryBelow: boolean): void {
  const label = ctx.labelOf('message')
  const w = ctx.world
  label.opacity = 1
  label.y = w.inDeathPause ? 0 : LAYOUT.messageY
  if (w.state === 'paused') label.y = w.height * 0.22
  else if (w.state === 'playing' && w.player.alive) {
    if (w.drive.critical) label.opacity = 0
    if (!label.visible || !Number.isFinite(floor)) return
    const victory = w.expedition?.celebrationTimer
    const below = floor - label.config.height / 2
    label.y = victory && victoryBelow ? -w.height * 0.24 :
      victory || w.expedition?.boss ? below : Math.min(below, LAYOUT.messageY)
    if (!victory && !w.drive.critical) {
      const top = label.y + label.config.height / 2
      const height = label.config.lineHeight * (label.string.includes('\n') ? 2 : 1)
      const dx = Math.abs(w.player.x) - Math.min(320, label.string.length * label.config.fontSize / 2)
      const dy = Math.abs(w.player.y - top + height / 2) - height / 2
      label.opacity = 0.18 + 0.82 * clamp((Math.max(dx, dy) - 16) / 60, 0, 1)
    }
  }
}

// Soft backing stays translucent and stops at the gauges. Enemies entering
// through the top of the playfield must never pass behind an opaque panel.
export function renderFlightStrip(ctx: HudRenderContext, r: VectorRenderer): void {
  const score = ctx.labelOf('score')
  if (!score.visible || ctx.frameOptions.ink || ctx.leaderboardPanel.visible) return
  const hull = ctx.labelOf('hull')
  const x = score.x - score.config.width / 2 - 12
  const right = ctx.labelOf('status')
  const width = right.x + right.config.width / 2 + 12 - x
  const top = score.y + score.config.height / 2
  const bottom = hull.visible ? hull.y - 30 : top - 80
  const fade = hull.visible && ctx.world.player.y > bottom - 48 ? 0.34 : 1
  r.setColor(INK, (hull.visible ? 119 : 160) * fade)
  steppedBox(r, x, bottom, width, top - bottom)
  r.setColor(RAIL, 128 * fade)
  r.rectFill(x + 8, bottom, width - 16, 2)
}

export function renderWeaponGaugeLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const weapon = ctx.world.activeWeapon
  const label = ctx.labelOf('weapon')
  if (!weapon || !label.visible) return
  const scale = ctx.unitsPerCssPixel
  const color = WEAPON_PICKUP_ART[weapon]
  const ratio = clamp(ctx.world.weaponTimer / Math.max(0.1, ctx.world.weaponMaxTimer), 0, 1)
  const fade = label.opacity
  const x = label.x - label.config.width * 0.5
  const y = label.y - 22
  const barW = 128 * scale
  const barH = 6 * scale
  renderer.setColor('#050e17', 225 * fade)
  renderer.rectFill(x - 4 * scale, y - 4 * scale, barW + 8 * scale, barH + 8 * scale)
  renderer.setColor(color, 97 * fade)
  renderer.rectFill(x, y, barW, barH)
  renderer.setColor(color, 240 * fade)
  renderer.rectFill(x, y, barW * ratio, barH)
  renderer.setColor(INK, 210 * fade)
  for (let i = 1; i < 8; i++) renderer.rectFill(x + i * barW / 8, y, 2, barH)
  renderer.setColor(COLORS.white, 220 * fade)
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
  const fade = label.opacity
  const x = label.x - label.config.width * 0.5
  const y = label.y - 21
  const filledColor = ctx.frameOptions.ink ? (hull <= 2 ? '#c8201b' : '#007345') : (hull <= 2 ? COLORS.red : COLORS.green)
  if (!ctx.frameOptions.ink) {
    renderer.setColor(INK, 216 * fade)
    renderer.rectFill(x - 3, y - 3, 172, 14)
  }
  for (let segment = 0; segment < maxHull; segment++) {
    const left = x + segment * (width + gap)
    const pulse = segment < hull ? ctx.hullPulse : 0
    renderer.setColor(segment < hull ? filledColor : '#253441', 245 * fade)
    renderer.rectFill(left, y - pulse * 5, width, 8 + pulse * 5)
    if (segment < hull && !ctx.frameOptions.ink) {
      renderer.setColor(COLORS.white, 118 * fade)
      renderer.rectFill(left, y + 5, width, 3)
    }
    if (segment === hull && repairFragments > 0 && hull > 0) {
      const waiting = repairFragments === HULL_REPAIR_COST
      renderer.setColor(waiting ? BUILD_GOLD : COLORS.green, 146 * fade)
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
  const fade = label.opacity
  const x = label.x + label.config.width * 0.5 - width
  const y = label.y - 20
  const progress = build.fault ? build.fault.collected / FIELD_REPAIR_COST
    : build.refitCost ? Math.min(1, build.salvage / build.refitCost) : 1
  renderer.setColor('#554635', 235 * fade)
  renderer.rectFill(x, y, width, 8)
  renderer.setColor(build.fault ? COLORS.green : BUILD_GOLD, (!build.fault && ctx.world.hullDamaged ? 110 : 245) * fade)
  if (progress > 0) renderer.rectFill(x, y, width * progress, 8)
  renderer.setColor(INK, 213 * fade)
  for (let i = 1; i < 4; i++) renderer.rectFill(x + i * width / 4, y, 4, 8)
}

export const pulseButtonX = (width: number, right: number): number => width * 0.5 - right - 84
export const pulseButtonY = (height: number, bottom: number): number => height * 0.5 - bottom + 76

function renderPulseControl(ctx: HudRenderContext, r: VectorRenderer): void {
  const { world } = ctx, drive = world.drive
  if (world.awaitingPilot || world.expedition?.celebrationTimer) return
  const x = pulseButtonX(world.width, ctx.safeRight), y = pulseButtonY(world.height, ctx.safeAreaBottomWorld)
  const accent = drive.critical ? COLORS.red : drive.ready ? BUILD_GOLD : polarityColor(drive.polarity)
  // Stamped charge key with a cut-corner cap and ten independently lit cells.
  const overlap = Math.abs(world.player.x - x) < 100 && Math.abs(world.player.y - y) < 96 && !drive.critical
  const fade = overlap ? 0.33 : 1
  if (ctx.frameOptions.ink) {
    // Paper text stays graphite even when bullets pass behind the control.
    r.setColor(PAPER_TEXT.stock, 234 * fade)
    r.rectFill(x - 60, y - 44, 120, 90)
    r.setColor(INK, 205 * fade)
    r.setWidth(4)
    r.rectStroke(x - 60, y - 44, 120, 90)
    r.setColor(accent, 180 * fade)
    r.rectFill(x - 55, y - 40, 110, 4)
  } else {
    r.setColor(INK, 216 * fade)
    steppedBox(r, x - 62, y - 48, 124, 96, 16)
    r.setColor(accent, (drive.ready ? 228 + Math.sin(ctx.time * 7) * 25 : 150) * fade)
    steppedBox(r, x - 60, y - 44, 120, 90, 14)
    r.setColor(drive.critical ? '#631c38' : BAY, 245 * fade)
    steppedBox(r, x - 56, y - 40, 112, 82, 10)
  }
  for (let i = 0; i < 10; i++) {
    const cell = x - 48 + 10 * i
    const filled = drive.charge - i * 10
    if (filled < 10) {
      r.setColor(RAIL, (ctx.frameOptions.ink ? 50 : 155) * fade)
      r.rectFill(cell, y - 29, 8, 10)
    }
    if (filled > 0) {
      r.setColor(accent, 252 * fade)
      r.rectFill(cell, y - 29, Math.min(8, Math.max(2, Math.round(filled * 0.4) * 2)), 10)
    }
  }
  r.setColor(accent, 252 * fade)
  for (let side = -1; side <= 1; side += 2) {
    r.rectFill(x + side * 13, y + 24, side * 24, 4)
    r.rectFill(x + side * 40, y + 24, side * 4, 4)
    r.rectFill(x + side * 4, y + 22, side * 5, 8)
  }
  r.rectFill(x - 4, y + (drive.polarity === 'amber' ? 16 : 19), 8, drive.polarity === 'amber' ? 20 : 14)
  r.setColor(COLORS.white, 255 * fade)
  r.rectFill(x - 3, y + 23, 6, 6)
}

export function renderControlsLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  if (ctx.world.expedition?.choosing) return
  if (ctx.world.state !== 'playing' || ctx.world.inDeathPause) return
  const scale = ctx.touchControls.unitsPerPixel
  const defaultY = -ctx.world.height * 0.5 + TOUCH.defaultBottom * scale
  const heading = ctx.world.hasFireHeading ? ctx.world.fireHeading : null
  const color = ctx.frameOptions.ink ? (ctx.world.drive.polarity === 'amber' ? '#a14c07' : '#00558b') :
    polarityColor(ctx.world.drive.polarity)
  drawStick(renderer, ctx.leftStick, 0, defaultY, color, heading, scale)
  renderPulseControl(ctx, renderer)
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
  // Open corners keep incoming shots visible through the stick.
  const radius = TOUCH.ringRadius * scale
  const pixel = radius / 14
  renderer.setColor(hex, stick.active ? 148 : 66)
  for (let side = -1; side <= 1; side += 2) {
    renderer.rectFill(baseX - 5 * pixel, baseY + side * radius, 10 * pixel, -side * pixel)
    renderer.rectFill(baseX + side * radius, baseY - 5 * pixel, -side * pixel, 10 * pixel)
    for (let sign = -1; sign <= 1; sign += 2) {
      renderer.rectFill(baseX + sign * 5 * pixel, baseY + side * 13 * pixel, sign * 3 * pixel, -side * pixel)
      renderer.rectFill(baseX + sign * 13 * pixel, baseY + side * 5 * pixel, -sign * pixel, side * 3 * pixel)
      renderer.rectFill(baseX + sign * 9 * pixel, baseY + side * 9 * pixel, sign * pixel * 2, side * pixel * 2)
    }
  }
  const knob = TOUCH.knobRadius * scale
  if (stick.active) {
    const inner = (TOUCH.deadZone + TOUCH.responseSpan * FOCUS_SPEED) * scale
    renderer.setColor(hex, 115)
    for (let d = -1; d <= 1; d += 2) {
      renderer.rectFill(baseX - 2 * pixel, baseY + d * inner, 4 * pixel, d * pixel)
      renderer.rectFill(baseX + d * inner, baseY - 2 * pixel, d * pixel, 4 * pixel)
    }
  }
  renderer.setColor(hex, stick.active ? 86 : 28)
  steppedBox(renderer, knobX - knob, knobY - knob, knob * 2, knob * 2, pixel * 2)
  renderer.setColor(hex, stick.active ? 182 : 82)
  renderer.rectFill(knobX - pixel, knobY - pixel, pixel * 2, pixel * 2)
}

export function renderHangarLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  const { width, height } = ctx.world
  const b = ctx.world.build!, draft = ctx.world.expedition!.drafting
  const header = ctx.labelOf('refitTitle').y
  const lower = draft ? REROLL_Y - 42 : ctx.labelOf('refitHint').y - 40
  r.setColor(BAY)
  r.rectFill(-width / 2, -height / 2, width, height)
  // Side supports extend on unusually tall phones. They never cross a label.
  for (let side = -1; side <= 1; side += 2) {
    const edge = side * width / 2
    r.setColor(INK)
    r.rectFill(edge, -height / 2, -side * 30, height)
    r.setColor(STEEL)
    r.rectFill(edge - side * 8, -height / 2, -side * 12, height)
    r.setColor(RAIL)
    r.rectFill(edge - side * 14, -height / 2, -side * 4, height)
    for (let y = -height / 2; y < height / 2; y += 136) {
      r.setColor(INK)
      r.rectFill(edge, y, -side * 28, 36)
      r.setColor('#4ca4c5')
      r.rectFill(edge - side * 10, y + 6, -side * 8, 24)
    }
  }
  if (!draft) {
    // Three possible refits, mounted on either side of the frame name.
    for (let step = 0; step < 3; step++) {
      r.setColor(step < b.refits ? BUILD_TEAL : step === b.refits ? BUILD_GOLD : STEEL)
      r.rectFill((step - 1) * 50 - 20, header + 34, 40, 8)
    }
    r.setColor(STEEL)
    r.rectFill(-290, lower + 72, 580, 4)
  }
  r.setColor(RAIL)
  for (let side = -1; side <= 1; side += 2) {
    const x = side * 291
    r.rectFill(x, header + 3, -side * 56, 4)
    r.rectFill(x, header - 7, -side * 40, 4)
  }
}

function dockArt(ctx: HudRenderContext, r: VectorRenderer): void {
  const b = ctx.world.build!, draft = ctx.world.expedition!.drafting
  const fleet = ctx.frameOptions.aircraft
  const floor = Math.round((ctx.labelOf('refitTitle').y + 48) / 4) * 4
  const ceiling = ctx.world.height / 2 - Math.max(ctx.safeTop, ctx.menuBottomWorld)
  const room = ceiling - floor
  const shelf = draft ? REROLL_Y - 42 : ctx.labelOf('refitHint').y - 40
  const time = ctx.time
  if (fleet) {
    fleet.begin(r.layerBreak(), ctx.era, null, true)
    fleet.sprite('dock', 0, floor, 4)
    fleet.sprite('deck', 0, shelf, 4)
    // The two lifting arms and the cold floor strip illuminate the actual
    // loadout on the stand. The lower console lights stay below the hit areas.
    const pulse = 0.92 + 0.08 * Math.sin(time * 2.2)
    fleet.lamp(-182, floor + 190, 125, AMBER, 0.46 * pulse, 0.9)
    fleet.lamp(182, floor + 206, 125, AMBER, 0.46 * pulse, 0.9)
    fleet.lamp(0, floor + 86, 91, ION, 0.35 * pulse, 1.2, 2.25, 0)
    fleet.lamp(-280, shelf - 84, 87, ION, 0.26 * pulse, 0, 1.45, 0)
    fleet.lamp(280, shelf - 98, 87, AMBER, 0.26 * pulse, 0, 1.45, 0)
    // A short service walk, with a separate idle cycle for the gripper.
    if (shelf + ctx.world.height / 2 > 184) {
      const walk = Math.round(18 * Math.sin(time * 0.75)) * 4
      fleet.sprite('tender', walk, shelf - 184, 4, time)
    }
  }
  if (room < 156) return
  const span = Math.min(184, room - 92)
  const y = floor + Math.min(188, 86 + span / 2) + 2 * Math.round(2 * Math.sin(time * 2.2))
  const scale = span / 58
  if (fleet) fleet.preview(0, y, Math.PI / 2, b.frame ?? 'starter', scale)
  else if (!b.frame) drawPixelPilot(r, 0, y, Math.PI / 2, scale, ctx.era === MONO, false)
  if (b.frame) {
    drawAirframe(r, 0, y, Math.PI / 2, scale, b.frame, b.fire, b.armor, b.plates, undefined, b.mod, ctx.era, !!fleet)
  }
}

export function renderRefitCardsLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  const b = ctx.world.build!
  const cards = ctx.refitCards(b)
  for (const [i, card] of cards.entries()) {
    selector(r, -card.width / 2, card.y, card.width, card.height, refitColor(b, i), 160)
  }
  dockArt(ctx, r)
  const fleet = ctx.frameOptions.aircraft
  for (const [i, card] of cards.entries()) {
    const left = -card.width / 2
    previewFrame(r, b, i, left + (b.frame ? 72 : 82), card.y, card.height, ctx.time, fleet)
    if (b.frame && fleet) {
      const badge = i === 0 ? 'fire' : i === 1 ? 'armor' : b.offeredMod(i)!
      fleet.sprite(badge, left + 122, card.y - card.height / 2 + 32, 3)
    }
  }
}

export function renderRouteCardsLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  const run = ctx.world.expedition!
  const core = ctx.world.offeredCore
  for (const card of ROUTE_CARDS) {
    selector(r, -ROUTE_WIDTH / 2, card.y, ROUTE_WIDTH, ROUTE_HEIGHT, card.color, 112)
  }
  if (core) {
    const { width, y, height } = CORE_CARD
    selector(r, -width / 2, y, width, height, CORES[core].color, 112)
  }
  if (run.rerolls) panel(r, -224, REROLL_Y - 30, 448, 60, '#6ddaad', '#123e42')
  dockArt(ctx, r)
  const fleet = ctx.frameOptions.aircraft
  for (let i = 0; i < (core ? 3 : 2); i++) {
    const next = i === 2 ? core! : CORE_FROM_BOSS[run.routeBoss(i === 1)]
    const y = i === 2 ? CORE_CARD.y : ROUTE_CARDS[i].y
    if (fleet) fleet.sprite(next, -251, y, i === 2 ? 5 : 6)
    else coreEmblem(r, next, -251, y, 28, ctx.time)
  }
}

export function renderModeCardsLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  if (ctx.leaderboardPanel.visible || ctx.world.state !== 'title') return
  const base = LAYOUT.titleY + 70
  const room = ctx.labelOf('score').y - 54 - base
  const pitch = Math.min(5, Math.floor(room / 92))
  const fleet = ctx.frameOptions.aircraft
  if (pitch > 0) {
    if (fleet) {
      fleet.lamp(0, base + 51 * pitch, 65 * pitch, 0xff562c, 0.25)
      fleet.sprite('sortie', 0, base, pitch)
      fleet.lamp(-27 * pitch, base + 40 * pitch, 19 * pitch, ION, 0.42)
      fleet.lamp(59 * pitch, base + 73 * pitch, 14 * pitch, ION, 0.34 + 0.12 * Math.cos(ctx.time * 3.6))
    } else drawPixelPilot(r, 0, base + 46 * pitch, Math.PI / 2, pitch * 1.45, false, false)
  }
  const bank = -ctx.world.height / 2
  const dockY = ctx.rankingButton.y - RANKING_BUTTON_HEIGHT / 2
  if (dockY - bank >= 280) fleet?.sprite('city', 0, bank, 4, 0, 0.74)
  for (const card of ctx.modeCardRects()) {
    const accent = MODE_COPY[card.mode].color
    panel(r, card.x - card.width / 2, card.y - card.height / 2, card.width, card.height, accent, '#0d3747')
    r.setColor(accent)
    bevelMark(r, card.x - 136, card.y, 6)
    bevelMark(r, card.x + 136, card.y, 6, -1)
  }
  const ranking = ctx.rankingButton
  panel(r, ranking.x - RANKING_BUTTON_WIDTH / 2, ranking.y - RANKING_BUTTON_HEIGHT / 2,
    RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT, RAIL)
  const book = ctx.rankBookButton
  panel(r, book.x - RANKING_BUTTON_WIDTH / 2, book.y - RANKING_BUTTON_HEIGHT / 2,
    RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT, RAIL)
  const highest = ctx.rankCollection.highestRank
  if (highest) drawRankBadge(r, highest.id, book.x - RANKING_BUTTON_WIDTH / 2 + 22, book.y, 13, true)
}

export function renderPauseLayer(ctx: HudRenderContext, r: VectorRenderer): void {
  if (ctx.world.state !== 'paused' || ctx.leaderboardPanel.visible) return
  const prompt = ctx.labelOf('prompt')
  const center = prompt.y + (prompt.config.height - prompt.config.lineHeight) / 2
  if (!ctx.frameOptions.ink) {
    const { width, height } = ctx.world
    r.setColor(INK, 154)
    r.rectFill(-width / 2, -height / 2, width, height)
    panel(r, -210, center - 80, 420, 188, RAIL, BAY)
  } else {
    r.setColor(PAPER_TEXT.stock, 248)
    steppedBox(r, -210, center - 80, 420, 188, 16)
    r.setColor(INK)
    r.rectFill(-188, center - 72, 376, 4)
    r.rectFill(-188, center + 98, 376, 4)
  }
  r.setColor(ctx.frameOptions.ink ? INK : FROST)
  for (const sign of [-1, 1]) r.rectFill(sign * 6, center + 40, sign * 14, 36)
}

export function renderHighScoreFlashLayer(ctx: HudRenderContext, renderer: VectorRenderer): void {
  const score = ctx.labelOf('score')
  if (ctx.highScoreFlash <= 0 || !score.visible || ctx.leaderboardPanel.visible || ctx.world.state === 'title') return
  const alpha = score.opacity * ctx.highScoreFlash / HIGH_SCORE_FLASH_SECONDS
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
  // The style name must change on the same frame as the fleet, even between HUD ticks.
  const run = world.expedition
  const victory = run?.celebrationTimer ? victoryCaption(run, ctx.eras) : ''
  if (
    ctx.hudClock > 0 &&
    victory === ctx.hudVictory &&
    world.state === ctx.hudWorldState &&
    panelVisible === ctx.hudPanelVisible &&
    choosingNow === ctx.hudChoosing &&
    Boolean(world.expedition?.drafting) === ctx.hudDrafting &&
    awaitingNow === ctx.hudAwaitingPilot &&
    world.width === ctx.hudWorldWidth &&
    world.height === ctx.hudWorldHeight
  ) return
  ctx.hudClock = HUD_REFRESH_INTERVAL
  ctx.hudVictory = victory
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
  const pulse = ctx.labelOf('pulse'), drill = ctx.labelOf('drillHint')
  const drive = world.drive
  pulse.visible = world.state === 'playing' && !panelVisible && !choosingNow && !awaitingNow &&
    world.player.alive && !run?.celebrationTimer
  drill.visible = false
  if (pulse.visible) {
    const touch = ctx.platform.touchFirst
    pulse.x = pulseButtonX(world.width, ctx.safeRight)
    pulse.y = pulseButtonY(world.height, ctx.safeAreaBottomWorld)
    pulse.setColor(drive.ready ? COLORS.white : polarityColor(drive.polarity))
    const rescue = touch ? (ctx.leftStick.active ? '松手' : '轻点') : '空格'
    pulse.setText(drive.critical ? rescue : drive.ready ? (touch ? '清弹' : '清弹 X') : drive.charge + '%')
    pulse.opacity = Math.abs(world.player.x - pulse.x) < 100 && Math.abs(world.player.y - pulse.y) < 96 && !drive.critical ? 0.4 : 1
    const first = !run?.cleared && !run?.boss
    let hint = ''
    if (drive.critical) hint = touch ? (ctx.leftStick.active ? '松手或轻点脱险' : '轻点脱险') : '按空格脱险'
    else if (drive.ready && world.hull <= 2 && !drive.saved) hint = touch ? '致命一击时松手或轻点脱险' : '致命一击时按空格脱险'
    else if (first && world.elapsed < 4) hint = touch ? '轻推聚焦换色 · 推远加速' : '按住 Shift 聚焦换色'
    else if (first && world.elapsed < 8) hint = touch ? '擦弹蓄能 · 点右下清弹' : '擦弹蓄能 · 空格清弹'
    else if (run?.boss?.polarity && run.boss.turn === 1) hint = '同色吸收 · 异色双倍伤害'
    else if (run?.cleared === 1 && !run.boss && run.approach > (run.rush ? RUSH_SECONDS : BOSS_WAVE_INTERVAL) - 5) {
      hint = touch ? '躲开红弹 · 轻推吸收蓝弹' : '躲开红弹 · 按住 Shift 吸收蓝弹'
    }
    drill.x = -70
    drill.y = pulse.y - 39
    drill.visible = !!hint && (drive.critical || world.player.y > drill.y + 84)
    if (drill.visible) {
      drill.setText(hint)
      drill.setColor(drive.critical ? COLORS.white : drive.ready ? BUILD_GOLD : '#c5e7f1')
    }
  }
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
    hull.setText(drive.critical && pulse.visible
      ? `${world.hull}/${world.maxHull} · ${pulse.string}脱险`
      : `${condition} ${world.hull}/${world.maxHull}${repair}`)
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
    const phase = victory || (boss
      ? world.bossName(boss.kind) + bossState
      : run.approach <= BOSS_WARNING_LEAD
        ? `首领接近 · ${countdown} 秒`
        : `清剿敌群 · 首领 ${countdown} 秒后到达`)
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
    prompt.y -= 38
    title.setText(GAME_NAME)
    title.setColor('#b6f6ff')
    prompt.setText(ctx.platform.touchFirst ? '点击出击 · 拖动下半屏移动' : '回车出击 · 拖动、方向键或 WASD 移动')
  } else if (world.state === 'paused') {
    const touch = ctx.platform.touchFirst
    const resume = touch ? '已暂停 · 点击继续' : '已暂停 · 点击或按 P 继续'
    const hints = touch ? '轻推换色 · 满能点右下清弹' : 'Shift 聚焦换色 · 空格清弹'
    prompt.setText(drive.critical ? '已暂停 · 极限脱险\n' + (touch ? '轻点继续并清弹' : '按空格继续并清弹') : resume + '\n' + hints)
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
    caption.setColor('#f1faff')
    t.x = caption.x = 62
    t.y = card.y + (i >= 2 ? (compact ? 34 : 38) : 20)
    caption.y = card.y - (i >= 2 ? 3 : 22)
  }
  for (const [i, name] of REFIT_NOTES.entries()) {
    const note = ctx.labelOf(name)
    const card = refitCards[i + 2]
    note.visible = Boolean(card)
    if (!card || !build) continue
    note.setText(build.modNote(i + 2, true))
    note.setColor('#a7c9e1')
    note.x = 62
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
      route.x = label.x = 40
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
    coreName.x = coreDetail.x = 38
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
