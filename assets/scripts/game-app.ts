import { drawFlightEvent } from './flight-event-art.ts'
import { SORTIES, REWARD_SECONDS } from './flight-events.ts'
import { CORES, CORE_FROM_BOSS } from './flight-core.ts'
import { coreEmblem, drawEvolution, previewFrame } from './evolution-art.ts'
import { AirframeBuild, BUILD_GOLD, BUILD_TEAL, FIELD_REPAIR_COST, FLIGHT_MODS, FRAME_NAMES, SLIP_BANK_TIME } from './airframe.ts'
import { AircraftLayer } from './aircraft.ts'
import { drawAirframe } from './airframe-art.ts'
import {
  MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER, bossMaterialSlots, EraDeck, OPENING_KEY, type Era, visualEra, visualSector, victoryCaption, unfold,
  drawPixelPilot, drawPilotFaces, drawPixelEnemy, drawBossMaterial, gemstone, drawDotField, drawHangarFaces, drawStardust
} from './visual-era.ts'
import { ArenaDepth } from './arena-depth.ts'
import { GAME_NAME } from './branding.ts'
import { drawBoss, drawBossBullets, drawBossOpaqueMasks } from './boss-art.ts'
import { CLOSE_DISTANCE, FOCUS_DISTANCE, CHRONO_RADIUS, BOSS_WARNING_LEAD, BossFight, BOSS_WAVE_INTERVAL, FRAME_FITS, LINKS, RUSH_FAULT_AT, RUSH_SECONDS, UPGRADES } from './boss-run.ts'
import type { BossKind } from './boss-run.ts'
// allow: SIZE_OK — one scene-owned state surface keeps the frame loop flat.
// Standalone game shell: simulation, firework VFX, audio, and touch logic stay
// in their own engine-free modules; this class orchestrates them over the
// GPU-instanced VectorRenderer, dual-pyramid Bloom, and platform seam.

import {
  AIM_ASSIST_HALF_ANGLE,
  BLACKHOLE_ERUPT_MASS,
  CONTACT_RADIUS_SCALE,
  DEFAULT_MODE,
  GeometryWorld,
  HULL_REPAIR_COST,
  WEAPON_PICKUP_KINDS,
  snakeSegmentRadius,
  clamp,
  length
} from './simulation.ts'
import type { Ally, Bullet, ControlState, Enemy, FriendlySingularity, GameMode, Geom, Mine, Supply, Turret, Vector, WeaponPickup, Wingman, WorldEvent } from './simulation.ts'
import {
  DESIGN_WIDTH,
  GRID_SPACING,
  GridWellField,
  MAX_GRID_WARP_RIPPLES,
  MAX_PARTICLES,
  ReactiveGridLattice,
  STAR_COUNT,
  gridBounds,
  gridPointIndex,
  hudLayout,
  selectBackgroundTheme,
  titleGlowPulse
} from './presentation.ts'
import type { GridBounds } from './presentation.ts'
import { FireworkEffects, hexToRgb } from './effects.ts'
import type { GravitySource, Shockwave } from './effects.ts'
import {
  ALLY_ART,
  COLORS,
  COMBAT_ART_SCALE,
  DEATH_COPY,
  EXPEDITION_RESULT,
  ENEMY_ARMOR_ART,
  ENEMY_ART_COLOR,
  ENEMY_ART_RADIUS,
  EXHAUST_ART,
  GEOM_ART,
  GRID_LINES,
  LAYOUT,
  LIGHTNING_ART,
  MISSILE_ART,
  MODE_COPY,
  MUTATED_ART,
  PROJECTILE_ART,
  REPULSAR_SHIELD_ART,
  STROKES,
  SUPPORT_ART,
  SUPER_EVENT_ART,
  SUPER_WEAPON_ART,
  TITLE_GLOW,
  TITLE_HALO,
  TOUCH,
  TYPOGRAPHY,
  WEAPON_PICKUP_ART,
  WEAPON_PICKUP_LABELS,
  WEAPON_PICKUP_STYLE
} from './design-tokens.ts'
import { Synth, type BeatState } from './synth.ts'
import { IMPACT } from './sound-bank.ts'
import { TouchControls } from './touch-controls.ts'
import type { StickState } from './touch-controls.ts'
import {
  FIGHTER_GLOW_COLOR,
  FIGHTER_HULL_COLOR,
  FIGHTER_INNER_PATH,
  FIGHTER_INNER_STROKE,
  FIGHTER_OUTER_PATH,
  FIGHTER_OUTER_STROKE
} from './fighter-shape.ts'
import { VectorRenderer, parseHexRgb } from './renderer.ts'
import { ExhaustEmitter } from './exhaust.ts'
import { TextLabel } from './text-surface.ts'
import { LocalLeaderboard, highScoreKey } from './leaderboard.ts'
import { LeaderboardPanel } from './leaderboard-panel.ts'
import type { PanelAction } from './leaderboard-panel.ts'
import { RankCollection, drawRankBadge } from './ranks.ts'
import { SocialLink } from './social.ts'
import type { ImageOverlay } from './social.ts'
import type { DistortionLens, FrameOptions } from './gl-surface.ts'
import type { LaunchOptions, PlatformHost, SharePayload, TouchPoint } from './platform.ts'
import { ReviveEligibility } from './revive.ts'
import { RevivePanel } from './revive-panel.ts'
import type { ReviveAction } from './revive-panel.ts'
import { RankingPrivacyPrompt } from './ranking-privacy.ts'

// Under-damped coupled elastic fabric (zeta ~ 0.36) so waves visibly ring and propagate.
const GRID_SPRING_STIFFNESS = 76
const GRID_SPRING_DAMPING = 6.4
const GRID_SPRING_COUPLING = 36
const GRID_WAKE_RADIUS = 88
const GRID_WAKE_FORCE_SCALE = 0.16
const GRID_WELL_REACH_BASE = 220
const GRID_WELL_REACH_SCALE = 4.2
const GRID_WELL_RADIUS_REFERENCE = 13
const GRID_WELL_DEPTH = 26
const GRID_WELL_CONTRACTION = 0.22
const GRID_WARP_CLAMP = GRID_SPACING * 0.42
const QUALITY_PARTICLE_BUDGETS = [Math.floor(MAX_PARTICLES * 0.35), Math.floor(MAX_PARTICLES * 0.65), MAX_PARTICLES]
const QUALITY_DPR_CAPS = [1.0, 1.25, 1.75]
const MODE_CARD_WIDTH = 420
const CORE_CARD = { y: -202, width: 618, height: 108 }
const ROUTE_CARDS = [
  { y: 116, color: BUILD_TEAL, title: '巡航' },
  { y: -60, color: BUILD_GOLD, title: '强袭' }
] as const
const ROUTE_WIDTH = 618
const ROUTE_HEIGHT = 160
const REROLL_Y = -302
const FIRST_REFIT_CARDS = [
  { y: 62, width: 604, height: 162 },
  { y: -126, width: 604, height: 162 }
] as const
const SYSTEM_REFIT_CARDS = [
  { y: 224, width: 616, height: 124 },
  { y: 84, width: 616, height: 124 },
  { y: -72, width: 616, height: 148 },
  { y: -236, width: 616, height: 148 }
] as const
const COMPACT_REFIT_CARDS = [
  { y: 152, width: 616, height: 94 },
  { y: 46, width: 616, height: 94 },
  { y: -72, width: 616, height: 118 },
  { y: -202, width: 616, height: 118 }
] as const
const REFIT_TITLES = ['gunTitle', 'armorTitle', 'modTitle', 'altModTitle'] as const
const REFIT_DETAILS = ['gunDetail', 'armorDetail', 'modDetail', 'altModDetail'] as const
const REFIT_NOTES = ['modNote', 'altModNote'] as const
function refitColor(build: AirframeBuild, i: number): string {
  if (i >= 2) return FLIGHT_MODS[build.offeredMod(i)!].color
  return i === 0 ? BUILD_GOLD : BUILD_TEAL
}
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
const STARTER_TUTORIAL = 'geometry-fighter-forge-starter-seen'
const MODE_CARD_HEIGHT = 104
const RANKING_BUTTON_WIDTH = 202
const RANKING_BUTTON_GAP = 16
const RANKING_BUTTON_HEIGHT = 44
const HIGH_SCORE_WRITE_INTERVAL = 2
const HIGH_SCORE_FLASH_SECONDS = 0.55
const DEFAULT_SHARE: SharePayload = { title: GAME_NAME, query: '' }
const HUD_REFRESH_INTERVAL = 0.1
const OVERLOAD_ICON_FLAT: readonly number[] = [2, 11, -5, -1, 1, -1, -2, -11, 7, 3, 1, 3]
const LIGHTNING_ICON_FLAT: readonly number[] = [3, 10, -4, 1, 2, 1, -4, -10]
const RICOCHET_ICON_FLAT: readonly number[] = [-8, -6, 6, -1, -6, 4, 8, 8]
const SHIELD_ICON_FLAT: readonly number[] = [-9, 8, 9, 8, 8, -2, 0, -10, -8, -2]
const REPULSAR_SHELL_FLAT: readonly number[] = [0.78, 0.56, -0.35, 0.84, -0.95, 0.34, -0.52, 0, -0.95, -0.34, -0.35, -0.84, 0.78, -0.56, 0.36, 0]
const ROCKET_HULL_FLAT: readonly number[] = [1.28, 0, 0.25, 0.34, -0.55, 0.76, -0.92, 0.56, -0.58, 0.22, -0.86, 0, -0.58, -0.22, -0.92, -0.56, -0.55, -0.76, 0.25, -0.34]
const MISSILE_CONTRAIL_ALPHAS: readonly number[] = [0.42, 0.24, 0.14, 0.08]
const REGULAR_POLYGONS = new Map<number, readonly number[]>()
const AMBIENT_COLORS: readonly string[] = [COLORS.cyan, COLORS.magenta, COLORS.orange, COLORS.green, COLORS.violet, COLORS.yellow]

function regularPolygon(sides: number): readonly number[] {
  let path = REGULAR_POLYGONS.get(sides)
  if (!path) {
    const points: number[] = []
    for (let index = 0; index < sides; index += 1) {
      const angle = index / sides * Math.PI * 2
      points.push(Math.cos(angle), Math.sin(angle))
    }
    path = points
    REGULAR_POLYGONS.set(sides, path)
  }
  return path
}

const POLY_3 = regularPolygon(3)
const POLY_4 = regularPolygon(4)
const POLY_6 = regularPolygon(6)
const POLY_8 = regularPolygon(8)
const PACKED_WHITE = parseHexRgb(COLORS.white)
const PACKED_CYAN = parseHexRgb(COLORS.cyan)
const PACKED_GOLD = parseHexRgb(COLORS.gold)
const PACKED_BULLET_GLOW = parseHexRgb(PROJECTILE_ART.bulletGlow)
const PACKED_EXHAUST_HOT = parseHexRgb(EXHAUST_ART.hot)
const PACKED_EXHAUST_GOLD = parseHexRgb(EXHAUST_ART.gold)
const PACKED_EXHAUST_EMBER = parseHexRgb(EXHAUST_ART.ember)
const PACKED_MUTATED = parseHexRgb(MUTATED_ART.color)
const PACKED_REPULSAR_SHIELD = parseHexRgb(REPULSAR_SHIELD_ART.color)
const PACKED_REPULSAR_CORE = parseHexRgb(REPULSAR_SHIELD_ART.core)
const PACKED_ENEMY_COLORS: Readonly<Record<keyof typeof ENEMY_ART_COLOR, number>> = {
  wanderer: parseHexRgb(ENEMY_ART_COLOR.wanderer),
  grunt: parseHexRgb(ENEMY_ART_COLOR.grunt),
  weaver: parseHexRgb(ENEMY_ART_COLOR.weaver),
  spinner: parseHexRgb(ENEMY_ART_COLOR.spinner),
  flanker: parseHexRgb(ENEMY_ART_COLOR.flanker),
  pouncer: parseHexRgb(ENEMY_ART_COLOR.pouncer),
  interceptor: parseHexRgb(ENEMY_ART_COLOR.interceptor),
  snake: parseHexRgb(ENEMY_ART_COLOR.snake),
  rocket: parseHexRgb(ENEMY_ART_COLOR.rocket),
  repulsar: parseHexRgb(ENEMY_ART_COLOR.repulsar),
  blackhole: parseHexRgb(ENEMY_ART_COLOR.blackhole),
  mutator: parseHexRgb(ENEMY_ART_COLOR.mutator),
  proton: parseHexRgb(ENEMY_ART_COLOR.proton)
}
const MUTATOR_UNIT_COS = new Float64Array(10)
const MUTATOR_UNIT_SIN = new Float64Array(10)
for (let i = 0; i < 10; i += 1) {
  const a = i * Math.PI * 0.2
  MUTATOR_UNIT_COS[i] = Math.cos(a)
  MUTATOR_UNIT_SIN[i] = Math.sin(a)
}
const MUTATOR_JITTER_COS_STEP = Math.cos(4.7)
const MUTATOR_JITTER_SIN_STEP = Math.sin(4.7)

export interface FrameSink {
  readonly available?: boolean
  prepareAircraft?(capacity: number): boolean
  drawFrame(renderer: VectorRenderer, labels: readonly TextLabel[], options: FrameOptions): void
}

interface Star extends Vector {
  size: number
  phase: number
  depth: number
}

interface ModeCardRect {
  readonly mode: GameMode
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

type DemoMode = 'gates' | 'chase' | 'charge' | 'swap' | 'evolution' | 'cores' | 'play' | 'boss' | 'warning' | 'missile' | 'showcase'

interface LabelSpec {
  readonly name: 'score' | 'status' | 'title' | 'prompt' | 'message' | GameMode | 'ranking' | 'rankBook' | 'challenge' | 'weapon' | 'leftUpgrade' | 'rightUpgrade' | 'leftRoute' | 'rightRoute' | 'reroll' | 'coreName' | 'coreDetail' | 'coreStatus' | 'objective' | 'refitTitle' | 'refitHint' | 'buildStatus' | 'hull' | 'hullWarning' | 'repairHint' | 'salvage' | typeof REFIT_TITLES[number] | typeof REFIT_DETAILS[number] | typeof REFIT_NOTES[number]
  readonly width: number
  readonly height: number
  readonly fontSize: number
  readonly lineHeight: number
  readonly align: 'left' | 'center' | 'right'
  readonly monospace: boolean
  readonly display?: boolean
  readonly wordmark?: boolean
}

const LABEL_SPECS: readonly LabelSpec[] = [
  { name: 'score', width: LAYOUT.scoreWidth, height: LAYOUT.scoreHeight, fontSize: TYPOGRAPHY.hudPrimary, lineHeight: TYPOGRAPHY.hudPrimary + TYPOGRAPHY.lineHeightExtra, align: 'left', monospace: true },
  { name: 'status', width: 420, height: LAYOUT.scoreHeight, fontSize: TYPOGRAPHY.hudSecondary, lineHeight: TYPOGRAPHY.hudSecondary + TYPOGRAPHY.lineHeightExtra, align: 'right', monospace: true },
  { name: 'title', width: 680, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.display, lineHeight: TYPOGRAPHY.displayLineHeight, align: 'center', monospace: false, display: true, wordmark: true },
  { name: 'prompt', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.prompt, lineHeight: TYPOGRAPHY.prompt + TYPOGRAPHY.lineHeightExtra, align: 'center', monospace: false },
  { name: 'message', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.message, lineHeight: TYPOGRAPHY.message + TYPOGRAPHY.lineHeightExtra, align: 'center', monospace: true },
  ...(['leftUpgrade', 'rightUpgrade'] as const).map(name => ({ name, width: 485, height: 98, fontSize: 22, lineHeight: 32, align: 'left' as const, monospace: false })),
  ...(['leftRoute', 'rightRoute'] as const).map(name => ({ name, width: 485, height: 40, fontSize: 27, lineHeight: 38, align: 'left' as const, monospace: false })),
  { name: 'reroll', width: 438, height: 40, fontSize: 22, lineHeight: 36, align: 'center', monospace: false },
  { name: 'coreName', width: 450, height: 40, fontSize: 26, lineHeight: 34, align: 'left', monospace: false },
  { name: 'coreDetail', width: 450, height: 36, fontSize: 22, lineHeight: 31, align: 'left', monospace: false },
  { name: 'objective', width: 632, height: 72, fontSize: 24, lineHeight: 32, align: 'center', monospace: false },
  { name: 'coreStatus', width: 194, height: 36, fontSize: 20, lineHeight: 28, align: 'right', monospace: false },
  { name: DEFAULT_MODE, width: MODE_CARD_WIDTH, height: 44, fontSize: 33, lineHeight: 44, align: 'center', monospace: false },
  { name: 'ranking', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 20, lineHeight: 30, align: 'center', monospace: false },
  { name: 'rankBook', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 20, lineHeight: 30, align: 'center', monospace: true },
  { name: 'weapon', width: 220, height: 36, fontSize: 19, lineHeight: 26, align: 'left', monospace: true },
  { name: 'refitTitle', width: 652, height: 62, fontSize: 36, lineHeight: 50, align: 'center', monospace: false, display: true },
  { name: 'refitHint', width: 650, height: 42, fontSize: 22, lineHeight: 34, align: 'center', monospace: false },
  ...REFIT_TITLES.map(name => ({ name, width: 393, height: 46, fontSize: 30, lineHeight: 40, align: 'left' as const, monospace: false })),
  ...REFIT_DETAILS.map(name => ({ name, width: 393, height: 38, fontSize: 22, lineHeight: 32, align: 'left' as const, monospace: false })),
  ...REFIT_NOTES.map(name => ({ name, width: 393, height: 30, fontSize: 20, lineHeight: 26, align: 'left' as const, monospace: false })),
  { name: 'buildStatus', width: 460, height: 36, fontSize: 20, lineHeight: 28, align: 'left', monospace: true },
  { name: 'hull', width: 300, height: 36, fontSize: 28, lineHeight: 32, align: 'left', monospace: true },
  { name: 'hullWarning', width: 308, height: 42, fontSize: 29, lineHeight: 42, align: 'center', monospace: false },
  { name: 'repairHint', width: 308, height: 36, fontSize: 25, lineHeight: 36, align: 'center', monospace: false },
  { name: 'salvage', width: 280, height: 36, fontSize: 26, lineHeight: 32, align: 'right', monospace: true },
  { name: 'challenge', width: 480, height: 32, fontSize: 20, lineHeight: 32, align: 'center', monospace: true }
]

function fighterFlat(points: readonly { forward: number; side: number }[]): number[] {
  const flat: number[] = []
  for (const point of points) flat.push(point.forward, point.side)
  return flat
}

const FIGHTER_OUTER_FLAT = fighterFlat(FIGHTER_OUTER_PATH)
const FIGHTER_INNER_FLAT = fighterFlat(FIGHTER_INNER_PATH)

const MISSILE_HULL_FLAT: readonly number[] = [
  MISSILE_ART.noseForward, 0,
  MISSILE_ART.noseShoulderForward, MISSILE_ART.noseShoulderSide,
  MISSILE_ART.bodyForward, MISSILE_ART.bodySide,
  MISSILE_ART.tailForward, MISSILE_ART.tailSide,
  MISSILE_ART.capForward, MISSILE_ART.capSide,
  MISSILE_ART.capForward, -MISSILE_ART.capSide,
  MISSILE_ART.tailForward, -MISSILE_ART.tailSide,
  MISSILE_ART.bodyForward, -MISSILE_ART.bodySide,
  MISSILE_ART.noseShoulderForward, -MISSILE_ART.noseShoulderSide
]

const MISSILE_FIN_PORT: readonly number[] = [
  MISSILE_ART.finRootForward, MISSILE_ART.finRootSide,
  MISSILE_ART.finTipForward, MISSILE_ART.finTipSide,
  MISSILE_ART.finTrailForward, MISSILE_ART.finTrailSide
]

const MISSILE_FIN_STARBOARD: readonly number[] = [
  MISSILE_ART.finRootForward, -MISSILE_ART.finRootSide,
  MISSILE_ART.finTipForward, -MISSILE_ART.finTipSide,
  MISSILE_ART.finTrailForward, -MISSILE_ART.finTrailSide
]

function scoreText(value: number): string {
  return `00000000${Math.floor(value)}`.slice(-8)
}

function isGameMode(value: string): value is GameMode {
  return value === DEFAULT_MODE
}

export class GameApp {
  readonly renderer = new VectorRenderer()
  private readonly blockedKeys = new Set<string>()
  private readonly fingers = new Set<number>()
  private tutorialSeen = false
  private readonly world: GeometryWorld
  private readonly synth: Synth
  private readonly reviveEligibility: ReviveEligibility
  private revivePanel?: RevivePanel
  private reviveState: 'inactive' | 'offered' | 'watching' = 'inactive'
  private readonly controls: ControlState = {
    move: { x: 0, y: 0 },
    aim: { x: 0, y: 0 },
    independentAim: false,
    engaged: false,
    start: false,
    pause: false
  }

  private readonly touchControls = new TouchControls()
  private readonly leftStick = this.touchControls.left
  private readonly keys = new Set<string>()
  private readonly effects = new FireworkEffects()
  private readonly exhaust = new ExhaustEmitter()
  private readonly stars: Star[] = []
  private readonly combatStars: Star[] = []
  private readonly backgroundTheme = selectBackgroundTheme()
  private readonly themeGridRgb = hexToRgb(this.backgroundTheme.grid)
  private readonly themeEdgeRgb = hexToRgb(this.backgroundTheme.edge)
  private readonly arenaDepth = new ArenaDepth(this.themeEdgeRgb)
  private readonly themeGridPacked = parseHexRgb(this.backgroundTheme.grid)
  private readonly themeStarsPacked = parseHexRgb(this.backgroundTheme.stars)
  private readonly gridWells: number[] = []
  private readonly gridWellField = new GridWellField()
  private readonly activeGridRipples: Shockwave[] = []
  private readonly gravitySources: GravitySource[] = []
  private readonly gridLattice = new ReactiveGridLattice(GRID_SPRING_STIFFNESS, GRID_SPRING_DAMPING, GRID_SPRING_COUPLING)
  private readonly labels: TextLabel[] = []
  private readonly portraitNotice: TextLabel
  private readonly portraitNoticeLabels: readonly TextLabel[]
  private readonly labelsByName = new Map<string, TextLabel>()
  private readonly leaderboard: LocalLeaderboard
  readonly rankCollection: RankCollection
  private readonly leaderboardPanel: LeaderboardPanel
  private readonly social: SocialLink
  private privacyPrompt?: RankingPrivacyPrompt
  private challenge: { mode: GameMode; score: number } | null = null
  private challengePassed = false
  private runTracked = false
  private rewardTouch: number | null = null
  private leaderboardInputDelay = 0
  private interstitialAttempted = false
  private interstitialPending = false
  private readonly rankingButton: Vector = { x: 0, y: 0 }
  private readonly rankBookButton: Vector = { x: 0, y: 0 }
  private readonly pathScratch: number[] = []
  private readonly platform: PlatformHost
  private readonly sink: FrameSink
  private readonly glCanvas: { width: number; height: number; addEventListener?(type: string, handler: () => void): void }
  private gridLayout: GridBounds = gridBounds(DESIGN_WIDTH, 1280, GRID_SPACING)
  private frameDt = 0.016
  private shakeIntensity = 0
  private flashIntensity = 0
  private chromaIntensity = 0
  private borderPulse = 0
  private hullPulse = 0
  private hullWarningAt = -Infinity
  private hullWarningY: number | null = null
  private cameraZoom = 1
  private qualityTier = 2
  private eras = new EraDeck(7)
  private openings = ''
  private openingsWritable = false
  private openingPending = false
  private era: Era = NEON
  private bossEra: Era = NEON
  private readonly fleet = new AircraftLayer()
  private compactArt = false
  private dustBeat: BeatState | null = null
  private qualityHold = 0
  private qualityDirection = 0
  private frameCost = 16.7
  private frameWork = 0
  private messageTimer = 0
  private time = 0
  private titleFireworkTimer = 0.5
  private scoreToBeat: number | null = null
  private highScoreFlash = 0
  private refitTimer = 0
  private refitSystem = 0
  private readonly flightArt = { podAway: false, muzzleFlash: false, gunOffset: 0, armorOffset: 0, modOffset: 0, guardReady: false, bank: 0 }
  private highScoreClock = 0
  private storedHighScore = 0
  private savedHighScore = 0
  private highScoreWriteFailed = false
  private hudClock = 0
  private hudWorldState = ''
  private hudPanelVisible = false
  private hudDrafting = false
  private hudChoosing = false
  private hudAwaitingPilot = false
  private hudWorldWidth = 0
  private hudWorldHeight = 0
  private syncedPanelLabels = 0
  private readonly activeLenses: DistortionLens[] = []
  private readonly singularityGravityScratch: { x: number; y: number; mass: number }[] = []
  private lastFrameAt = 0
  private portraitBlocked = false
  private running = false
  private visible = true
  private contextReady = true
  private framePending = false
  private frameGeneration = 0
  private frame = this.makeFrame()
  private readonly keyboardMove: Vector = { x: 0, y: 0 }
  private readonly distortionLenses: DistortionLens[] = Array.from({ length: 4 }, () => ({ uvX: 0.5, uvY: 0.5, radiusUv: 0.1, strength: 0 }))
  private readonly frameOptions = {
    aircraft: undefined as AircraftLayer | undefined,
    ink: false,
    camera: { halfWidth: 360, halfHeight: 640, offsetX: 0, offsetY: 0 },
    background: this.backgroundTheme.background,
    depth: undefined as ArenaDepth | undefined,
    bloomIntensity: 0,
    bloomWide: true,
    bloomChroma: 0,
    trailDecay: 0.74,
    trailStrength: 0.48,
    trailShiftX: 0,
    trailShiftY: 0,
    lenses: [] as readonly DistortionLens[],
    overlays: [] as readonly ImageOverlay[]
  }
  private readonly portraitFrame = {
    background: this.backgroundTheme.background,
    camera: { halfWidth: 360, halfHeight: 180, offsetX: 0, offsetY: 0 }
  }
  private readonly gridTarget = (x: number, y: number, output: Vector): void => this.warpTarget(x, y, output)
  private unitsPerCssPixel = 1
  private devicePixelRatio = 1
  private metricsWidth = 390
  private metricsHeight = 844
  private safeAreaBottomWorld = 0
  private safeAreaHeightWorld = 0
  private safeLeft = 0
  private safeRight = 0
  private safeTop = 0
  private menuBottomWorld = 0
  private wasPlayerAlive = false
  private demoMode: DemoMode | null = null
  private demoElapsed = 0

  constructor(platform: PlatformHost, sink: FrameSink, options: { localScoresOnly?: boolean } = {}) {
    this.platform = platform
    this.synth = new Synth(undefined, undefined, platform.musicHost)
    this.reviveEligibility = new ReviveEligibility(platform)
    this.sink = sink
    this.world = new GeometryWorld()
    this.world.onEnemyBatch = (first, sequence) => this.eras.considerBatch(this.world, first, sequence)
    this.glCanvas = platform.glCanvas as { width: number; height: number }
    this.leaderboard = new LocalLeaderboard(platform)
    this.rankCollection = new RankCollection(platform)
    this.leaderboardPanel = new LeaderboardPanel(platform.createRaster, options.localScoresOnly)
    this.social = new SocialLink(platform)
    this.leaderboardPanel.setFriendsAvailable(this.social.available, platform.kind === 'web')
    this.platform.setDefaultShare?.(DEFAULT_SHARE)
    this.acceptLaunchOptions(this.platform.launchOptions?.() ?? null)
    this.platform.onLaunchOptions?.((options) => this.acceptLaunchOptions(options))
    for (const layout of LABEL_SPECS) {
      const label = new TextLabel({ ...layout, fitText: true,
        outlineWidth: [...REFIT_TITLES, ...REFIT_DETAILS, ...REFIT_NOTES, 'refitTitle', 'refitHint'].includes(layout.name) ? 0 : TYPOGRAPHY.outlineWidth }, platform.createRaster)
      this.labels.push(label)
      this.labelsByName.set(layout.name, label)
    }
    this.portraitNotice = new TextLabel({
      width: 520, height: 44, fontSize: 26, lineHeight: 44,
      outlineWidth: TYPOGRAPHY.outlineWidth, align: 'center', monospace: false
    }, platform.createRaster)
    this.portraitNotice.setText('请将设备转回竖屏继续')
    this.portraitNoticeLabels = [this.portraitNotice]
    this.labelOf('message').visible = false
    this.labelOf('weapon').visible = false
    this.labels.push(...this.leaderboardPanel.labels)
    this.syncedPanelLabels = this.leaderboardPanel.labels.length
    this.platform.onFontLoaded?.(() => {
      for (const label of this.labels) label.dirty = true
      this.portraitNotice.dirty = true
      for (const label of this.revivePanel?.labels ?? []) label.dirty = true
    })
    this.populateStars()
    try {
      this.openings = platform.storageGet(OPENING_KEY) || ''
      this.openingsWritable = true
    } catch {}
    let legacy = 0
    try {
      const value = Number(platform.storageGet(highScoreKey(DEFAULT_MODE)))
      legacy = Number.isSafeInteger(value) && value >= 0 ? value : 0
      this.leaderboard.importLegacy(DEFAULT_MODE, legacy)
      this.tutorialSeen = platform.storageGet(STARTER_TUTORIAL) === '1'
    } catch {}
    this.storedHighScore = Math.max(legacy, this.leaderboard.snapshot(DEFAULT_MODE).entries[0]?.score ?? 0)
    this.savedHighScore = this.storedHighScore
    this.world.highScore = this.storedHighScore
    this.resizeWorld()
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.bindInput()
    this.startOpeningRun()
    this.lastFrameAt = this.platform.now()
    this.requestNextFrame()
  }

  private startOpeningRun(): void {
    if (this.running && !this.portraitBlocked && !this.runTracked && this.world.state === 'title') {
      this.startMode()
    }
  }

  runHandsFreeDemo(kind: DemoMode | boolean, bossKind?: BossKind): void {
    this.leaderboardPanel.hide()
    this.reviveState = 'inactive'
    this.runTracked = false
    this.eras = new EraDeck(7)
    this.openingPending = false
    this.highScoreFlash = 0
    const mode = kind === true ? 'missile' : kind === false ? 'play' : kind
    this.world.reset(7)
    this.hullWarningAt = -Infinity
    this.exhaust.reset()
    this.effects.clear()
    this.demoMode = mode
    this.demoElapsed = 0
    if (mode === 'gates' || mode === 'chase' || mode === 'charge' || mode === 'swap') {
      this.world.reset(31, DEFAULT_MODE, true)
      const build = this.world.build!
      build.install(1)
      this.world.consumeEvents()
      if (mode === 'swap') build.core = 'hive'
      this.world.startFlightTarget(mode === 'swap' ? 'web' : mode === 'chase' ? 'comet' : mode)
      return
    }
    if (mode === 'evolution' || mode === 'cores') {
      this.world.reset(1)
      const run = this.world.expedition!, build = this.world.build!
      build.install(1)
      build.core = 'hive'
      run.cleared = mode === 'cores' ? 3 : 1
      this.world.wave = run.cleared
      this.world.consumeEvents()
      if (mode === 'cores') {
        build.install(build.offeredMod() === 'echo' ? 2 : 3)
        build.install(2)
        run.extend()
        run.stages[2].kind = 'web'
        run.stages[2].choices = ['rapid', 'rebound']
        run.rerolls = 1
        run.drafting = true
      } else {
        this.world.wave++
        while (build.salvage < build.refitCost) build.collectSalvage()
      }
      run.choosing = true
      return
    }
    if (mode === 'missile') this.world.missileTimer = Number.POSITIVE_INFINITY
    if (mode === 'boss' && this.world.expedition) {
      const stage = this.world.expedition.stages[0]
      this.world.expedition.approach = 0
      this.world.expedition.boss = new BossFight(bossKind ?? stage.kind, stage.color, 0)
      this.world.expedition.boss.layout(this.world.width, this.world.height, this.unitsPerCssPixel)
      this.world.player.x = 0
      this.world.player.y = -210
    }
    if (mode === 'showcase' && this.world.expedition) {
      // An art display uses stationary pickups while the combat drop limit stays in the spawner.
      this.world.player.invulnerable = 1e9
      this.world.player.x = 0
      this.world.player.y = -25
      const boss = new BossFight('rift', COLORS.magenta, 1)
      boss.layout(this.world.width, this.world.height, this.unitsPerCssPixel)
      boss.x = 0
      boss.y = 210
      boss.phase = 'open'
      boss.update(0.016, this.world.player, this.world.width, this.world.height)
      this.world.expedition.boss = boss
      this.world.activateWeapon('wingman')
      this.world.lightningArcs.push({
        points: [0, 0, -24, 45, 18, 95, -14, 150, 0, 210],
        branches: [[18, 95, 58, 125, 86, 158], [-24, 45, -68, 78, -92, 109]],
        primary: true,
        life: 99,
        maxLife: 99
      })
      for (let i = 0; i < WEAPON_PICKUP_KINDS.length; i += 1) {
        const row = Math.floor(i / 4)
        const columns = Math.min(4, WEAPON_PICKUP_KINDS.length - row * 4)
        const col = i % 4
        const pickup = this.world.createWeaponPickup(WEAPON_PICKUP_KINDS[i], (col - (columns - 1) * 0.5) * 144, -165 - row * 132)
        this.world.weaponPickups.push(pickup)
      }
      this.world.spawnGeoms(180, 125, 8)
    }
  }

  private labelOf(name: LabelSpec['name']): TextLabel {
    return this.labelsByName.get(name) as TextLabel
  }

  private populateStars(): void {
    let value = 0x1836ef91
    for (let index = 0; index < STAR_COUNT; index += 1) {
      value = (value * 1664525 + 1013904223) >>> 0
      const rx = value / 0x100000000
      value = (value * 1664525 + 1013904223) >>> 0
      const ry = value / 0x100000000
      const layer = index % 3
      const depth = layer === 0 ? 0.25 : layer === 1 ? 0.55 : 0.9
      const star = {
        x: rx - 0.5,
        y: ry - 0.5,
        size: (1.6 + layer * 1.1) + (index % 4) * 0.4,
        phase: index * 1.717,
        depth
      }
      this.stars.push(star)
      // The near layer flares like a pickup. Leave that layer to menus.
      if (layer !== 2) this.combatStars.push(star)
    }
  }

  private bindInput(): void {
    this.platform.onNeedPrivacyAuthorization?.(reply => {
      this.privacyPrompt ??= new RankingPrivacyPrompt(this.platform)
      this.privacyPrompt.request(reply)
      this.requestNextFrame()
    })
    this.platform.onTouch({
      start: (point) => this.onTouchStart(point),
      move: (point) => this.onTouchMove(point),
      end: (id, release) => {
        if (this.rewardTouch === id) {
          this.rewardTouch = null
          if (release && this.visible && !this.portraitBlocked && this.contextReady && this.leaderboardPanel.visible) {
            const point = this.touchToWorld(release)
            if (this.leaderboardPanel.actionAt(point.x, point.y) === 'rewardAuthor') this.platform.rewardAuthor?.()
          }
        }
        this.privacyPrompt?.touchEnd(id, release && !this.portraitBlocked ? this.touchToWorld(release) : undefined)
        if (this.reviveState === 'offered') {
          const action = this.revivePanel?.touchEnd(id, release && !this.portraitBlocked ? this.touchToWorld(release) : undefined)
          if (action) void this.handleRevive(action)
        }
        this.onTouchEnd(id)
      }
    })
    this.platform.onKey({
      down: (event) => this.onKeyDown(event.key.toLowerCase()),
      up: (event) => { this.keys.delete(event.key.toLowerCase()); this.blockedKeys.delete(event.key.toLowerCase()) }
    })
    this.platform.onVisibility((visible) => {
      this.visible = visible
      if (!visible) {
        this.privacyPrompt?.cancelTouch()
        this.suspendRun()
      } else {
        this.lastFrameAt = this.platform.now()
        if (this.social.standingsShown && !this.privacyPrompt?.visible) {
          const mode = this.leaderboardPanel.selectedMode
          this.openStandings(mode, true)
        }
        this.requestNextFrame()
      }
    })
    this.glCanvas.addEventListener?.('webglcontextlost', () => {
      this.contextReady = false
      this.suspendRun()
    })
    this.glCanvas.addEventListener?.('webglcontextrestored', () => {
      this.contextReady = true
      this.lastFrameAt = this.platform.now()
      this.requestNextFrame()
    })
    this.platform.onResize(() => this.resizeWorld())
  }

  private suspendRun(): void {
    this.rewardTouch = null
    this.revivePanel?.cancelTouch()
    this.blockedKeys.clear()
    this.fingers.clear()
    this.frameGeneration += 1
    this.frame = this.makeFrame()
    this.framePending = false
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.controls.start = false
    this.controls.pause = false
    if (this.world.state === 'playing') this.world.state = 'paused'
    this.synth.setPaused(true)
    this.persistHighScore(0, true)
  }

  private acceptLaunchOptions(options: LaunchOptions | null): void {
    if (!options) return
    const mode = options.query.challenge
    const score = Number(options.query.score)
    if (!isGameMode(mode) || !Number.isSafeInteger(score) || score <= 0) return
    this.challenge = { mode, score }
    this.challengePassed = false
    this.hudClock = 0
  }

  private openStandings(mode: GameMode, refresh = false): void {
    if (!this.leaderboardPanel.showsFriendArea) return
    const best = this.leaderboard.snapshot(mode).entries[0]
    if (best) this.social.publishScore(mode, best.score)
    this.social.showStandings(mode, this.challenge?.mode === mode ? this.challenge.score : 0, refresh)
  }

  private shareChallenge(): void {
    if (!this.platform.share) return
    this.platform.share({
      title: `${GAME_NAME} · 我在「${MODE_COPY[this.world.mode].name}」拿了 ${Math.floor(this.world.score)} 分，来挑战我！`,
      query: `challenge=${this.world.mode}&score=${Math.max(1, Math.floor(this.world.score))}`
    })
  }

  private applyCanvasResolution(): void {
    const dpr = clamp(this.devicePixelRatio, 1, QUALITY_DPR_CAPS[this.qualityTier])
    this.glCanvas.width = Math.max(1, Math.round(this.metricsWidth * dpr))
    this.glCanvas.height = Math.max(1, Math.round(this.metricsHeight * dpr))
  }

  private resizeWorld(): void {
    this.hullWarningY = null
    const metrics = this.platform.metrics()
    this.metricsWidth = metrics.width
    this.metricsHeight = metrics.height
    this.devicePixelRatio = metrics.pixelRatio ?? 1
    this.applyCanvasResolution()
    const blocked = metrics.width > metrics.height
    if (blocked !== this.portraitBlocked) {
      this.portraitBlocked = blocked
      if (blocked) {
        this.suspendRun()
        this.social.hideStandings()
      }
      this.lastFrameAt = this.platform.now()
      this.requestNextFrame()
    }
    if (blocked) {
      this.portraitFrame.camera.halfWidth = Math.max(360, metrics.width * 0.5)
      this.portraitFrame.camera.halfHeight = this.portraitFrame.camera.halfWidth * metrics.height / metrics.width
      return
    }
    const unitsPerCssPixel = DESIGN_WIDTH / metrics.width
    const worldHeight = unitsPerCssPixel * metrics.height
    this.touchControls.resize(DESIGN_WIDTH, worldHeight, unitsPerCssPixel)
    if (worldHeight !== this.world.height || unitsPerCssPixel !== this.unitsPerCssPixel) {
      this.world.resize(DESIGN_WIDTH, worldHeight, unitsPerCssPixel)
    }
    this.unitsPerCssPixel = unitsPerCssPixel
    this.safeLeft = metrics.safeLeft * this.unitsPerCssPixel
    this.safeRight = metrics.safeRight * this.unitsPerCssPixel
    this.safeTop = metrics.safeTop * this.unitsPerCssPixel
    this.safeAreaBottomWorld = worldHeight - metrics.safeBottom * this.unitsPerCssPixel
    this.safeAreaHeightWorld = Math.max(0, (metrics.height - metrics.safeTop - metrics.safeBottom) * this.unitsPerCssPixel)
    this.menuBottomWorld = metrics.menuBottom * this.unitsPerCssPixel
    this.arenaDepth.resize(this.world.width, this.world.height)
    this.gridLayout = gridBounds(this.world.width, this.world.height, GRID_SPACING)
    const cards = this.modeCardRects()
    const lowestCard = cards.reduce((minY, card) => Math.min(minY, card.y - card.height * 0.5), 0)
    const subOffset = (RANKING_BUTTON_WIDTH + RANKING_BUTTON_GAP) * 0.5
    const subY = lowestCard - 16 - RANKING_BUTTON_HEIGHT * 0.5
    this.rankingButton.x = -subOffset
    this.rankingButton.y = subY
    this.rankBookButton.x = subOffset
    this.rankBookButton.y = subY
    this.exhaust.reset()
    this.syncSticks()
    this.hudClock = 0
    if (this.leaderboardPanel.visible) {
      this.layoutLeaderboard()
      if (this.leaderboardPanel.showsFriendArea && !this.social.standingsShown) {
        this.openStandings(this.leaderboardPanel.selectedMode)
      }
    }
    this.startOpeningRun()
  }

  private touchToWorld(point: TouchPoint): TouchPoint {
    return {
      id: point.id,
      x: (point.x - this.metricsWidth * 0.5) * this.unitsPerCssPixel,
      y: -(point.y - this.metricsHeight * 0.5) * this.unitsPerCssPixel
    }
  }

  private onTouchStart(point: TouchPoint): void {
    if (this.privacyPrompt?.visible) {
      if (!this.portraitBlocked && this.visible && this.contextReady && this.sink.available !== false) this.privacyPrompt.touchStart(this.touchToWorld(point))
      return
    }
    if (!this.visible || this.portraitBlocked || this.interstitialPending || !this.contextReady || this.sink.available === false) return
    if (this.reviveState !== 'inactive') {
      if (this.reviveState === 'offered' && this.leaderboardInputDelay <= 0) this.revivePanel?.touchStart(this.touchToWorld(point))
      return
    }
    this.fingers.add(point.id)
    this.synth.unlock()
    const worldPoint = this.touchToWorld(point)
    if (this.leaderboardPanel.visible) {
      const action = this.leaderboardPanel.actionAt(worldPoint.x, worldPoint.y)
      if (action === 'rewardAuthor') {
        if (this.leaderboardInputDelay <= 0) this.rewardTouch = point.id
      } else if (action) this.handleLeaderboardAction(action)
      return
    }
    if (this.world.state === 'title') {
      const mode = this.modeCardAt(worldPoint.x, worldPoint.y)
      if (mode) {
        this.startMode()
        return
      }
      if (Math.abs(worldPoint.x - this.rankingButton.x) <= RANKING_BUTTON_WIDTH * 0.5 && Math.abs(worldPoint.y - this.rankingButton.y) <= RANKING_BUTTON_HEIGHT * 0.5) {
        this.showRanking()
        return
      }
      if (Math.abs(worldPoint.x - this.rankBookButton.x) <= RANKING_BUTTON_WIDTH * 0.5 && Math.abs(worldPoint.y - this.rankBookButton.y) <= RANKING_BUTTON_HEIGHT * 0.5) {
        this.showRankCollection()
        return
      }
      return
    }
    if (this.world.expedition?.choosing) {
      if (this.world.state === 'paused') this.world.state = 'playing'
      else if (this.world.build && !this.world.expedition.drafting && this.world.state === 'playing') {
        if (this.fingers.size === 1) {
          const index = this.refitCards(this.world.build).findIndex(card => Math.abs(worldPoint.x) <= card.width / 2 && Math.abs(worldPoint.y - card.y) <= card.height / 2)
          this.pickRefit(index)
        }
      } else if (this.world.offeredCore && this.fingers.size === 1 && Math.abs(worldPoint.y - CORE_CARD.y) <= CORE_CARD.height / 2 && Math.abs(worldPoint.x) <= CORE_CARD.width / 2) {
        this.world.chooseUpgrade(2)
      } else if (this.world.state === 'playing' && this.fingers.size === 1 && this.world.expedition.drafting) {
        if (Math.abs(worldPoint.y - REROLL_Y) <= 33 && Math.abs(worldPoint.x) <= 224) this.rerollDraft()
        else if (Math.abs(worldPoint.x) <= ROUTE_WIDTH / 2) {
          const index = ROUTE_CARDS.findIndex(card => Math.abs(worldPoint.y - card.y) <= ROUTE_HEIGHT / 2)
          if (index >= 0) this.world.chooseUpgrade(index)
        }
      }
      this.hudClock = 0
      return
    }
    if (this.world.awaitingPilot && this.fingers.size > 1) return
    if (this.world.state === 'paused') this.world.state = 'playing'
    this.controls.start = true
    this.touchControls.start(worldPoint)
    this.syncSticks()
  }

  private onTouchMove(point: TouchPoint): void {
    if (this.privacyPrompt?.visible) return
    if (this.portraitBlocked || this.leaderboardPanel.visible || this.reviveState !== 'inactive') return
    this.touchControls.move(this.touchToWorld(point))
    this.syncSticks()
  }

  private onTouchEnd(id: number): void {
    this.fingers.delete(id)
    this.touchControls.end(id)
    this.syncSticks()
  }

  private syncSticks(): void {
    const vectors = this.touchControls.vectors()
    this.controls.move = vectors.move
    this.controls.engaged = vectors.engaged
  }

  private onKeyDown(key: string): void {
    if (this.privacyPrompt?.visible) return
    if (!this.visible || !this.contextReady || this.portraitBlocked || this.interstitialPending) return
    if (this.blockedKeys.has(key)) return
    if (this.reviveState !== 'inactive') {
      this.blockedKeys.add(key)
      if (this.leaderboardInputDelay <= 0 && (key === 'v' || key === 'escape')) {
        void this.handleRevive(key === 'v' ? 'watch' : 'settle')
      }
      return
    }
    const held = this.keys.has(key)
    if (!held) this.synth.unlock()
    this.keys.add(key)
    if (this.leaderboardPanel.visible) {
      if (held) return
      const action = this.leaderboardPanel.keyAction(key)
      if (action) this.handleLeaderboardAction(action)
      return
    }
    if (!held && (this.world.state === 'title' || this.world.state === 'gameover')) {
      if (key === '1' || key === '2') {
        this.startMode()
        return
      }
      if (key === 'l' || key === 'r') {
        this.showRanking()
        return
      }
      if (key === 'm') {
        this.showRankCollection()
        return
      }
    }
    if (!held && key === 'r' && this.rerollDraft()) return
    if (!held && this.world.expedition?.choosing && (key === '1' || key === '2' || ((key === '3' || key === '4') && this.world.build?.frame) || (key === '3' && this.world.offeredCore))) {
      if (this.world.build && !this.world.expedition.drafting) this.pickRefit(Number(key) - 1)
      else this.world.chooseUpgrade(Number(key) - 1)
      this.hudClock = 0
      return
    }
    if (key === 'enter') {
      if (this.world.state === 'title' || this.world.state === 'gameover') this.startMode()
      else this.controls.start = true
    }
    if (!held && (key === 'p' || key === 'escape')) this.controls.pause = true
  }

  private modeCardRects(): readonly ModeCardRect[] {
    return [
      { mode: DEFAULT_MODE, x: 0, y: -186, width: MODE_CARD_WIDTH, height: MODE_CARD_HEIGHT }
    ]
  }

  private modeCardAt(x: number, y: number): GameMode | null {
    for (const card of this.modeCardRects()) {
      if (Math.abs(x - card.x) <= card.width * 0.5 && Math.abs(y - card.y) <= card.height * 0.5) return card.mode
    }
    return null
  }

  private rerollDraft(): boolean {
    if (!this.world.rerollUpgrades()) return false
    this.synth.cue('pickup')
    this.hudClock = 0
    return true
  }

  private pickRefit(index: number): void {
    if (!this.world.chooseUpgrade(index)) return
    this.refitTimer = 0.35
    this.refitSystem = Math.min(index, 2)
    for (const key of this.keys) this.blockedKeys.add(key)
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    if (!this.tutorialSeen && !this.demoMode) {
      this.tutorialSeen = true
      try { this.platform.storageSet(STARTER_TUTORIAL, '1') } catch {}
    }
    this.hudClock = 0
  }

  private startMode(): void {
    const mode = DEFAULT_MODE
    this.persistHighScore(0, true)
    this.scoreToBeat = this.storedHighScore > 0 ? this.storedHighScore : null
    this.highScoreFlash = 0
    this.highScoreClock = 0
    this.highScoreWriteFailed = false
    this.refitTimer = 0
    this.world.reset(undefined, mode, !this.tutorialSeen)
    // Copy the seed after setup. No extra draw from either combat or shared randomness.
    this.eras = new EraDeck(this.world.seed, this.openings)
    this.openingPending = true
    this.dustBeat = null
    this.gridLattice.setDormant(true)
    const opening = this.eras.at(0)
    if (opening <= PIXEL || opening === NEON) this.gridLattice.setDormant(false)
    this.hullWarningAt = -Infinity
    this.leaderboard.beginRun(mode)
    this.social.beginRun(mode)
    this.challengePassed = false
    this.runTracked = true
    this.reviveState = 'inactive'
    this.reviveEligibility.beginRun()
    this.interstitialAttempted = false
    this.leaderboardPanel.hide()
    this.leaderboardInputDelay = 0
    this.synth.setPaused(false)
    this.world.highScore = this.storedHighScore
    this.demoMode = null
    this.shakeIntensity = this.flashIntensity = this.chromaIntensity = this.borderPulse = 0
    this.effects.clear()
    this.exhaust.reset()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.controls.start = false
    this.controls.pause = false
    this.hudClock = 0
    this.labelOf('message').visible = false
    this.messageTimer = 0
  }

  private finishOrOfferRevive(): void {
    if (!this.reviveEligibility.available(this.world)) {
      this.showResults()
      return
    }
    this.reviveState = 'offered'
    this.revivePanel ??= new RevivePanel(this.platform)
    this.revivePanel.open(this.world.score, this.world.expedition?.cleared ?? 0)
    this.leaderboardInputDelay = 0.3
    this.synth.setPaused(true)
    for (const key of this.keys) this.blockedKeys.add(key)
    this.keys.clear()
    this.fingers.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.messageTimer = 0
    this.labelOf('message').visible = false
  }

  private async handleRevive(action: ReviveAction): Promise<void> {
    if (this.reviveState !== 'offered' || !this.visible || !this.contextReady || this.portraitBlocked) return
    this.revivePanel?.cancelTouch()
    if (action === 'watch' && this.platform.showRewardedAd) {
      const run = this.world.expedition
      this.reviveState = 'watching'
      this.revivePanel?.wait()
      let ended = false
      try { ended = (await this.platform.showRewardedAd()).ended === true } catch {}
      if (this.world.expedition !== run || this.reviveState !== 'watching') return
      if (ended && this.world.revive()) {
        this.reviveState = 'inactive'
        this.hudClock = 0
        this.exhaust.reset()
        this.effects.clear()
        this.hullWarningAt = -Infinity
        this.lastFrameAt = this.platform.now()
        return
      }
    }
    this.reviveState = 'inactive'
    this.showResults()
  }

  private showResults(): void {
    if (!this.runTracked || this.demoMode) return
    const rankAward = this.rankCollection.recordRun(this.world.score, this.platform.now())
    const snapshot = this.leaderboard.record(this.world.score)
    this.leaderboardPanel.show(snapshot, this.world.mode, {
      message: this.resultMessage(),
      airframe: this.world.build?.frame ? this.world.build : undefined,
      share: this.world.score > 0 && Boolean(this.platform.share),
      rewardAuthor: Boolean(this.platform.rewardAuthor),
      rankAward,
      rankCollection: this.rankCollection.snapshot()
    })
    this.world.state = 'gameover'
    this.synth.setPaused(true)
    this.leaderboardInputDelay = 0.3
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.controls.start = this.controls.pause = false
    this.hudClock = 0
    this.layoutLeaderboard()
    this.persistHighScore(0, true)
    if (this.leaderboardPanel.showsFriendArea) this.openStandings(this.world.mode, true)
    else if (snapshot.entries[0]) this.social.publishScore(this.world.mode, snapshot.entries[0].score)
    if (!this.platform.showRewardedAd) void this.showSettlementAd()
  }

  private resultMessage(): string {
    const build = this.world.build
    if (build) {
      const title = '首领击破 ' + (this.world.expedition?.cleared ?? 0) + (build.core ? ' · ' + CORES[build.core].name : '')
      if (!build.frame) return EXPEDITION_RESULT.ended + '\n' + title
      const hull = FRAME_NAMES[build.frame]
      if (build.mod) {
        const stat = build.guardCapacity ? `抵挡 ${build.blocks} 次` : `追射 ${build.echoVolleys} 次`
        return `${title}\n${hull} · ${FLIGHT_MODS[build.mod].name} · ${stat}`
      }
      const stat = build.blocks || (build.armor && !build.fire) ? `抵挡 ${build.blocks} 次` : `击破 ${build.partKills} 个部件`
      return `${title}\n${hull} · 火控 ${build.fire} / 装甲 ${build.armor} · ${stat}`
    }
    const cleared = this.world.expedition?.cleared ?? 0
    return `${EXPEDITION_RESULT.ended}\n首领击破 ${cleared}`
  }

  private showRanking(mode: GameMode = this.world.mode): void {
    const snapshot = this.leaderboard.snapshot(mode)
    this.leaderboardPanel.browse(snapshot, mode, this.rankCollection.snapshot())
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.hudClock = 0
    this.layoutLeaderboard()
    this.openStandings(mode, true)
  }

  private showRankCollection(mode: GameMode = this.world.mode): void {
    this.leaderboardPanel.browseRanks(this.rankCollection.snapshot(), this.leaderboard.snapshot(mode), mode)
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.syncSticks()
    this.hudClock = 0
    this.layoutLeaderboard()
  }

  private async showSettlementAd(): Promise<void> {
    if (this.interstitialAttempted || !this.platform.showInterstitialAd || !this.visible || !this.contextReady || this.sink.available === false) return
    this.interstitialAttempted = true
    this.interstitialPending = true
    this.synth.setPaused(true)
    try {
      await this.platform.showInterstitialAd()
    } catch (error) {
      console.error('Could not show interstitial ad', error)
    } finally {
      this.interstitialPending = false
      this.leaderboardInputDelay = 0.3
      this.keys.clear()
      this.lastFrameAt = this.platform.now()
    }
  }

  private handleLeaderboardAction(action: PanelAction): void {
    this.rewardTouch = null
    if (this.interstitialPending || this.leaderboardInputDelay > 0) return
    this.synth.unlock()
    if (action === 'refresh') {
      const mode = this.leaderboardPanel.selectedMode
      this.openStandings(mode, true)
      return
    }
    if (action === 'share') {
      this.shareChallenge()
      return
    }
    if (action === 'ranks') {
      this.leaderboardPanel.setViewingRanks(true)
      this.layoutLeaderboard()
      return
    }
    if (action === 'standings') {
      this.leaderboardPanel.setViewingRanks(false)
      this.layoutLeaderboard()
      if (this.leaderboardPanel.showsFriendArea) this.openStandings(this.leaderboardPanel.selectedMode)
      return
    }
    if (this.leaderboardPanel.isBrowsing) {
      if (action === 'close') this.leaderboardPanel.hide()
      return
    }
    if (action === 'menu') {
      this.leaderboardPanel.hide()
      this.world.state = 'title'
      this.persistHighScore(0, true)
      this.hudClock = 0
      return
    }
    if (action === 'retry') this.startMode()
  }

  private layoutLeaderboard(): void {
    this.leaderboardPanel.layout(this.world.width, this.world.height, this.safeLeft, this.safeRight,
      this.safeTop, this.world.height - this.safeAreaBottomWorld, this.menuBottomWorld)
    if (this.leaderboardPanel.labels.length > this.syncedPanelLabels) {
      for (let i = this.syncedPanelLabels; i < this.leaderboardPanel.labels.length; i += 1) {
        this.labels.push(this.leaderboardPanel.labels[i])
      }
      this.syncedPanelLabels = this.leaderboardPanel.labels.length
    }
    const { x, y, width, height } = this.leaderboardPanel.friendArea
    Object.assign(this.social.standings, { x, y, width, height })
    if (!this.leaderboardPanel.showsFriendArea) this.social.hideStandings()
  }

  private updateKeyboard(): void {
    const keys = this.keys
    const moveX = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
    const moveY = Number(keys.has('w') || keys.has('arrowup')) - Number(keys.has('s') || keys.has('arrowdown'))
    if (moveX || moveY) {
      const size = length(moveX, moveY)
      this.keyboardMove.x = moveX / size
      this.keyboardMove.y = moveY / size
      this.controls.move = this.keyboardMove
    } else if (!this.leftStick.active) {
      this.keyboardMove.x = this.keyboardMove.y = 0
      this.controls.move = this.keyboardMove
    }
    this.controls.engaged = this.leftStick.active || Boolean(moveX || moveY)
  }

  private requestNextFrame(): void {
    if (!this.running || !this.visible || !this.contextReady || this.framePending) return
    this.framePending = true
    this.platform.requestFrame(this.frame)
  }

  private makeFrame(): () => void {
    const generation = this.frameGeneration
    return () => {
      if (generation === this.frameGeneration) this.runFrame()
    }
  }

  private runFrame(): void {
    this.framePending = false
    if (!this.running || !this.visible || !this.contextReady) return
    const now = this.platform.now()
    const activeDt = Math.max(0, (now - this.lastFrameAt) / 1000)
    const dt = Math.min(activeDt, 0.05)
    this.lastFrameAt = now
    this.requestNextFrame()
    try {
      this.update(dt, activeDt)
    } catch (error) {
      this.frameGeneration += 1
      this.frame = this.makeFrame()
      this.framePending = false
      throw error
    }
    this.requestNextFrame()
  }

  update(dt: number, activeDt = dt): void {
    if (this.portraitBlocked) {
      this.renderer.begin()
      if (this.portraitNotice.dirty) this.platform.rasterizeLabel(this.portraitNotice)
      this.sink.drawFrame(this.renderer, this.portraitNoticeLabels, this.portraitFrame)
      return
    }
    if (this.privacyPrompt?.visible) {
      if (this.visible && this.contextReady && this.sink.available !== false) {
        this.privacyPrompt.draw(this.renderer)
        const camera = { halfWidth: this.world.width / 2, halfHeight: this.world.height / 2, offsetX: 0, offsetY: 0 }
        this.sink.drawFrame(this.renderer, this.privacyPrompt.labels, { camera, background: this.backgroundTheme.background })
        this.privacyPrompt.didDraw()
      }
      return
    }
    const started = this.platform.now()
    // Commit the opening only when the run actually starts. Hands-free art
    // previews may replace the opening run before its first frame.
    if (this.openingPending) {
      this.openingPending = false
      this.openings = this.eras.openings
      if (this.openingsWritable) {
        try { this.platform.storageSet(OPENING_KEY, this.openings) } catch { this.openingsWritable = false }
      }
    }
    if (this.sink.available === false && this.world.state === 'playing') this.suspendRun()
    const frameMs = Math.min(50, dt * 1000)
    this.frameCost += (frameMs - this.frameCost) * 0.08
    this.frameDt = Math.min(dt, 0.034)
    this.evaluateQuality(dt)
    if (!this.world.inDeathPause) this.time += dt
    this.leaderboardInputDelay = Math.max(0, this.leaderboardInputDelay - dt)
    if (this.reviveState !== 'inactive') {
      this.render()
      return
    }
    this.updateKeyboard()
    if (this.demoMode) {
      const previous = this.demoElapsed
      this.demoElapsed += dt
      if (this.demoMode === 'warning' && this.world.state === 'playing') {
        // Exercise both thresholds with real damage events in the browser preview.
        const target = previous < 2 && this.demoElapsed >= 2 ? 2 : previous < 5 && this.demoElapsed >= 5 ? 1 : 0
        if (target && this.world.hull > target) this.world.takePlayerHit(this.world.hull - target)
      }
      if (this.demoMode === 'showcase') {
        this.keyboardMove.x = 0
        this.keyboardMove.y = 0
        this.controls.move = this.keyboardMove
        this.controls.engaged = false
        if (this.world.expedition?.boss) {
          this.world.expedition.boss.age += dt
          this.world.expedition.boss.update(0, this.world.player, this.world.width, this.world.height)
        }
        for (const p of this.world.weaponPickups) p.age += dt
        for (const w of this.world.wingmen) w.phase += dt * 4
        this.updateVisualState(Math.min(dt, 0.034))
        this.updateFeedback(dt)
        this.updateInterface(dt)
        this.render()
        return
      }
      this.keyboardMove.x = Math.cos(this.demoElapsed * 0.72) * 0.65
      this.keyboardMove.y = Math.sin(this.demoElapsed * 0.94) * 0.72
      const target = this.world.flightTarget
      if (target && (this.demoMode === 'gates' || this.demoMode === 'chase' || this.demoMode === 'charge' || this.demoMode === 'swap')) {
        const x = target.x - this.world.player.x, y = target.y - this.world.player.y
        const scale = target.age < 1.3 ? 0 : 1 / Math.max(110, Math.hypot(x,y))
        this.keyboardMove.x = x * scale
        this.keyboardMove.y = y * scale
      }
      this.controls.move = this.keyboardMove
      this.controls.engaged = true
      if (this.demoMode === 'missile') this.world.missileTimer = Number.POSITIVE_INFINITY
    }
    this.syncAudioPause()
    this.synth.update(this.time, this.world.state === 'playing')
    const before = this.world.elapsed
    this.world.update(dt, this.controls, this.synth.beatSnapshot(), activeDt)
    if (this.runTracked && !this.demoMode && this.world.player.alive) {
      this.reviveEligibility.advance(this.world.elapsed - before, this.world.expedition?.cleared ?? 0)
    }
    this.syncAudioPause()
    this.controls.start = false
    this.controls.pause = false
    if (!this.leaderboardPanel.visible && this.social.standingsShown) this.social.hideStandings()
    this.social.advance()
    const playing = this.world.state === 'playing'
    this.social.setPlaying(playing && !this.world.expedition?.choosing)
    if (playing) {
      this.social.refreshTarget(this.world.score)
      if (!this.challengePassed && this.challenge?.mode === this.world.mode && this.runTracked && this.world.score >= this.challenge.score) {
        this.challengePassed = true
        this.showMessage('挑战达成', COLORS.hud, 1.6)
        this.synth.cue('milestone')
      }
    }
    this.updateHighScoreFlash(dt)
    this.processWorldEvents(this.world.consumeEvents())
    if (this.world.state === 'gameover' && !this.leaderboardPanel.visible && this.runTracked && !this.demoMode) this.finishOrOfferRevive()
    if (!(this.world.build && this.world.expedition?.choosing)) this.updateVisualState(this.frameDt)
    this.updateFeedback(dt)
    this.updateInterface(dt)
    this.render()
    this.persistHighScore(dt, this.world.state === 'gameover')
    this.frameWork += (Math.max(0, this.platform.now() - started) - this.frameWork) * 0.08
  }

  private syncAudioPause(): void {
    const waiting = this.world.awaitingPilot && this.world.hasRevived
    this.synth.setPaused(this.world.state === 'paused' || this.leaderboardPanel.visible || waiting)
  }

  private evaluateQuality(dt: number): void {
    if (this.world.state !== 'playing' || this.world.inDeathPause || this.leaderboardPanel.visible) {
      this.qualityHold = 0
      this.qualityDirection = 0
      return
    }
    const overloaded = this.frameCost > 19.8 && this.qualityTier > 0
    const recovered = this.frameCost < 18.6 && this.frameWork < 10 && this.qualityTier < 2
    const direction = overloaded ? -1 : recovered ? 1 : 0
    this.qualityHold = direction !== 0 && direction === this.qualityDirection ? this.qualityHold + dt : direction === 0 ? 0 : dt
    this.qualityDirection = direction
    if (overloaded && this.qualityHold >= 0.75) {
      this.qualityTier -= 1
      this.effects.setBudget(QUALITY_PARTICLE_BUDGETS[this.qualityTier])
      this.applyCanvasResolution()
      this.qualityHold = 0
    } else if (recovered && this.qualityHold >= 4) {
      this.qualityTier += 1
      this.effects.setBudget(QUALITY_PARTICLE_BUDGETS[this.qualityTier])
      this.applyCanvasResolution()
      this.qualityHold = 0
    }
  }

  private addShake(amount: number): void {
    this.shakeIntensity = Math.min(34, this.shakeIntensity + amount)
  }

  private updateFeedback(dt: number): void {
    this.refitTimer = Math.max(0, this.refitTimer - dt)
    this.shakeIntensity *= Math.exp(-13 * dt)
    if (this.shakeIntensity < 0.05) this.shakeIntensity = 0
    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 2.5)
    this.chromaIntensity = Math.max(0, this.chromaIntensity - dt * 0.055)
    this.borderPulse = Math.max(0, this.borderPulse - dt * 2.8)
    this.cameraZoom += (1 - this.cameraZoom) * (1 - Math.exp(-8 * dt))
  }

  private processWorldEvents(events: WorldEvent[]): void {
    // One audible accent per burst. Preserve every visual event and keep player
    // feedback independent of the number of kills or pickups in this frame.
    const boss = this.world.expedition?.boss
    let defeated: BossKind | undefined
    const stereoScale = 1.28 / Math.max(1, this.world.width)
    let impact = -1, impactPan = 0
    let blastPan = 0
    let largestKill = 0
    let blast: 'supernova' | 'singularity' | undefined
    let streak = 0
    let bossCue: 'part' | 'exposed' | 'phase' | 'victory' | undefined
    for (const event of events) {
      const pan = event.x * stereoScale
      // A lethal round only emits a kill. Include its contact sound, but
      // keep one dominant impact and its location across the whole volley.
      if (event.kind === 'pierce' || (event.kind === 'hit' && event.amount !== 0) ||
        (event.kind === 'kill' && event.surface)) {
        const surface = event.kind === 'pierce' ? IMPACT.pierce : IMPACT[event.surface ?? 'hull']
        if (surface > impact) { impact = surface; impactPan = pan }
        if (event.kind === 'pierce') continue
      }
      if (event.kind === 'flight_target' || event.kind === 'gate_pass' || event.kind === 'flight_reward') {
        this.hudClock = 0
        const done = event.kind === 'flight_reward'
        this.synth.cue(done ? 'powerUp' : event.kind === 'gate_pass' ? 'pickup' : 'wave', 0, pan)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 16, speed: done ? 510 : 265,
          life: 0.38, strength: done ? 24 : 11, color: event.color, bandWidth: 9 })
        if (done) {
          this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
            count: 25, minSpeed: 145, maxSpeed: 412, duration: 0.48, width: 3 })
          if (!event.amount) this.showMessage(event.text, event.color, 1.2)
        }
      } else if (event.kind === 'resonance') {
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 25, speed: 180, life: 0.32,
          strength: 15, color: event.color, bandWidth: 5 })
      } else if (event.kind === 'core_trigger' && event.core) {
        this.synth.cue(event.core, 0, pan)
      } else if (event.kind === 'boost') {
        this.synth.cue('boost', 0, pan * 0.5)
      } else if (event.kind === 'boss_lock') {
        if (boss?.phase === 'warning') this.synth.boss(boss.kind, 'lockOn', boss.phaseDuration, boss.enraged)
      } else if (event.kind === 'boss_strike') {
        if (boss?.phase === 'strike') this.synth.boss(boss.kind, 'strike', boss.phaseDuration, boss.enraged, pan)
      } else if (event.kind === 'shoot') {
        const angle = event.angle ?? this.world.player.angle
        const muzzle = 18 * this.unitsPerCssPixel
        const mx = event.x + Math.cos(angle) * muzzle
        const my = event.y + Math.sin(angle) * muzzle
        this.effects.spawnFirework({
          x: mx, y: my, color: COLORS.yellow, secondaryColor: COLORS.orange,
          count: 4, minSpeed: 90, maxSpeed: 230, duration: 0.09, width: 2.8, angle, spread: 1.1, bounce: false
        })
        this.effects.spawnFlare(mx, my, 14, COLORS.yellow, 0.05, 0.45)
        this.synth.shoot(event.amount, event.shotKind, pan * 0.45)
      } else if (event.kind === 'wall') {
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
          count: 5, minSpeed: 120, maxSpeed: 340, duration: 0.24, width: 3.0, angle: event.angle, spread: 1.6
        })
        const rgb = hexToRgb(event.color)
        this.gridLattice.kick(this.gridLayout, GRID_SPACING, event.x, event.y, 70, 95, rgb.r, rgb.g, rgb.b, 0.35)
      } else if (event.kind === 'hit') {
        const blocked = event.amount === 0
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: blocked ? event.color : COLORS.white, secondaryColor: event.color,
          count: blocked ? 6 : 10, minSpeed: 120, maxSpeed: blocked ? 260 : 380, duration: 0.22, width: 3.2,
          angle: event.angle === undefined ? undefined : event.angle + Math.PI, spread: 1.4
        })
        this.effects.spawnFlare(event.x, event.y, blocked ? 14 : 20, event.color, 0.08, 0.65)
        if (blocked) this.synth.cue('block', 0, pan)
      } else if (event.kind === 'kill') {
        if (event.enemyKind === 'snake' && event.amount === 0) {
          this.effects.spawnShatter(event.x, event.y, 8, event.color, 5, 155)
          this.effects.spawnFlare(event.x, event.y, 18, COLORS.white, 0.08, 0.65)
          continue
        }
        const count = Math.floor((event.weight > 0 ? event.weight : 42) * 1.25)
        const rgb = hexToRgb(event.color)
        const radius = event.enemyKind ? ENEMY_ART_RADIUS[event.enemyKind] * COMBAT_ART_SCALE : 20
        // Authentic Geometry Wars 2 liquid-light dual-hue firework fountain!
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: event.color,
          count, minSpeed: 120, maxSpeed: 640 + count * 3.2, duration: 0.95 + Math.min(0.7, count * 0.005),
          width: 3.6, angle: event.angle, spread: 4.4
        })
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: COLORS.white, secondaryColor: event.color,
          count: Math.max(10, Math.floor(count * 0.28)), minSpeed: 280, maxSpeed: 840, duration: 0.42, width: 3.0
        })
        this.effects.spawnShatter(event.x, event.y, radius, event.color, count >= 70 ? 8 : 5, 240 + count * 1.8)
        this.effects.spawnFlare(event.x, event.y, Math.min(74, 30 + count * 0.42), event.color, 0.14, 1.15)
        this.effects.spawnShockwave({
          x: event.x, y: event.y, radius: 6, speed: 360 + count * 2.0, life: 0.3,
          strength: Math.min(34, 16 + count * 0.2), color: event.color, bandWidth: 6.5
        })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 185 + count * 0.9, 320 + count * 3.8, rgb.r, rgb.g, rgb.b, 0.72)
        if (event.amount >= 500 || (event.amount > 0 && this.world.killChain >= 8)) {
          this.effects.spawnPopup(event.x, event.y + 8, `+${event.amount}`, event.color, event.amount >= 5000 ? 1.18 : 0.92, 0.72)
        }
        this.shakeIntensity = Math.max(this.shakeIntensity, Math.min(6.5, 1.8 + count * 0.045))
        this.chromaIntensity = Math.max(this.chromaIntensity, count >= 80 ? 0.012 : 0.004)
        if (count > largestKill) { largestKill = count; blastPan = pan }
      } else if (event.kind === 'supernova') {
        const rgb = hexToRgb(COLORS.orange)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.orange, secondaryColor: COLORS.magenta, count: 190, minSpeed: 160, maxSpeed: 1080, duration: 1.55, width: 4.4 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 80, minSpeed: 280, maxSpeed: 940, duration: 0.95, width: 3.4 })
        this.effects.spawnFlare(event.x, event.y, 145, COLORS.white, 0.28, 1.65)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 960, life: 0.72, strength: 64, color: COLORS.white, bandWidth: 13 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 660, life: 0.82, strength: 48, color: COLORS.orange, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 440, 1050, rgb.r, rgb.g, rgb.b, 0.95)
        this.effects.spawnPopup(event.x, event.y + 16, '超新星爆发！', COLORS.gold, 1.35, 1.05)
        this.showMessage(event.text, COLORS.gold, 1.35)
        this.addShake(20)
        this.cameraZoom = 0.965
        this.flashIntensity = Math.max(this.flashIntensity, 0.6)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.026)
        this.borderPulse = 1
        blast = 'supernova'
      } else if (event.kind === 'build_fault' || event.kind === 'build_lost') {
        this.hudClock = 0
        const lost = event.kind === 'build_lost'
        if (lost) this.effects.spawnShatter(event.x, event.y, 28, event.color, 5, 175)
        this.effects.spawnFlare(event.x, event.y, 34, event.color, 0.14, 0.75)
        this.showMessage(event.text, event.color, 1.2)
        this.synth.cue(lost ? 'shieldBreak' : 'block')
      } else if (event.kind === 'build_refit') {
        const { x, y, color } = event
        const rgb = hexToRgb(color)
        this.effects.spawnFirework({ x, y, color, secondaryColor: COLORS.white, count: 42 + event.amount * 10,
          minSpeed: 110, maxSpeed: 510, duration: 0.64, width: 3.6, bounce: false })
        this.effects.spawnFlare(x, y, 70 + event.amount * 10, color, 0.24, 1.2)
        this.effects.spawnShockwave({ x, y, radius: 12, speed: 410, life: 0.6, strength: 42, color, bandWidth: 18 })
        this.effects.spawnShockwave({ x, y, radius: 24, speed: 230, life: 0.42, strength: 18, color: COLORS.white, bandWidth: 8 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, x, y, 230, 510, rgb.r, rgb.g, rgb.b, 0.75)
        this.borderPulse = Math.max(this.borderPulse, 0.55)
        this.addShake(5)
        this.platform.vibrateSuperWeapon?.()
        this.synth.cue('refit', event.amount - 1)
      } else if (event.kind === 'build_shot') {
        const { x, y, color, angle } = event
        this.effects.spawnFirework({ x, y, color, secondaryColor: COLORS.white, count: 6 + 3 * event.amount,
          minSpeed: 90, maxSpeed: 340, duration: 0.24, width: 2.9, angle, spread: 0.72, bounce: false })
        this.effects.spawnFlare(x, y, 26 + 8 * event.amount, color, 0.11, 0.95)
        const frame = this.world.build?.frame ?? 'lance'
        if (color === BUILD_GOLD) this.synth.cue('echo', frame === 'lance' ? 0 : frame === 'shear' ? 1 : 2, pan)
        else this.synth.cue(frame, 0, pan)
      } else if (event.kind === 'pickup') {
        this.platform.vibrateSuperWeapon?.()
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 48, minSpeed: 130, maxSpeed: 540, duration: 0.75, width: 3.8 })
        this.effects.spawnFlare(event.x, event.y, 76, event.color, 0.18, 1.25)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 480, life: 0.45, strength: 32, color: event.color, bandWidth: 16 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 240, 480, rgb.r, rgb.g, rgb.b, 0.75)
        if (event.text) {
          this.effects.spawnPopup(event.x, event.y + 18, event.text, event.color, 1.12, 0.9)
          this.showMessage(event.text, event.color, 1.15)
        }
        this.addShake(7)
        this.synth.cue('pickup')
      } else if (event.kind === 'lightning') {
        const primaryHit = event.amount === 1
        const scale = this.unitsPerCssPixel
        if (event.amount <= 1 || this.qualityTier >= 1) {
          this.effects.spawnFirework({
            x: event.x, y: event.y, color: event.color, secondaryColor: primaryHit ? LIGHTNING_ART.primary.edge : COLORS.white,
            count: Math.max(4, Math.floor(event.weight * (this.qualityTier === 2 ? 1 : 0.6))),
            minSpeed: 110 * scale, maxSpeed: (primaryHit ? 295 : 160) * scale,
            duration: primaryHit ? 0.24 : 0.16, width: (primaryHit ? 3.2 : 2.2) * scale,
            angle: primaryHit ? event.angle : undefined, spread: 1.65, bounce: false
          })
          this.effects.spawnFlare(event.x, event.y, (primaryHit ? 34 : 12) * scale, event.color, primaryHit ? 0.12 : 0.07, 0.85)
        }
        if (primaryHit) {
          this.effects.spawnShockwave({
            x: event.x, y: event.y, radius: 7 * scale, speed: 170 * scale, life: 0.18,
            strength: 27, color: LIGHTNING_ART.primary.edge, bandWidth: 5 * scale
          })
          if (this.qualityTier >= 1) {
            const rgb = hexToRgb(event.color)
            this.gridLattice.kick(this.gridLayout, GRID_SPACING, event.x, event.y, 95, 130, rgb.r, rgb.g, rgb.b, 0.42)
          }
        }
        if (event.amount <= 1) this.synth.cue('lightning', 0, pan)
      } else if (event.kind === 'split') {
        const sparkCount = this.qualityTier === 2 ? 18 : this.qualityTier === 1 ? 10 : 6
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: sparkCount, minSpeed: 160, maxSpeed: 480, duration: 0.34, width: 3.2 })
        this.effects.spawnFlare(event.x, event.y, 32, COLORS.gold, 0.09, 1.0)
        if (this.qualityTier >= 1) {
          const rgb = hexToRgb(event.color)
          this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 320, life: 0.24, strength: 18, color: event.color, bandWidth: 6 })
          this.gridLattice.kick(this.gridLayout, GRID_SPACING, event.x, event.y, 110, 180, rgb.r, rgb.g, rgb.b, 0.45)
        }
        this.synth.cue('split', 0, pan)
      } else if (event.kind === 'boss_part') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: 32, minSpeed: 160, maxSpeed: 480, duration: 0.45, width: 3.0 })
        this.effects.spawnShatter(event.x, event.y, 26, COLORS.gold, 8, 340)
        this.effects.spawnFlare(event.x, event.y, 76, COLORS.white, 0.16, 1.12)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 740, life: 0.54, strength: 48, color: COLORS.gold, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 320, 780, rgb.r, rgb.g, rgb.b, 0.9)
        // The HUD already shows remaining parts. Keep the firing lane clear.
        if (!this.world.expedition?.boss && event.text) this.effects.spawnPopup(event.x, event.y + 16, event.text, COLORS.gold, 1.15, 0.95)
        this.addShake(8)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.009)
        bossCue ??= 'part'
      } else if (event.kind === 'boss_warning') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnShockwave({ x: 0, y: 0, radius: 24, speed: 920, life: 0.65, strength: 44, color: event.color, bandWidth: 16 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, 0, 0, 360, 720, rgb.r, rgb.g, rgb.b, 0.85)
        const teachSkim = this.world.build?.frame && event.amount === 1
        const clock = this.world.build?.core === 'clock' && this.world.build.frame
        const warning = clock ? event.text + '\n横移擦过首领弹 · 敌弹减速 2 秒' :
          teachSkim ? event.text + '\n擦过首领弹可触发反击' : event.text
        if (warning) this.showMessage(warning, event.color, teachSkim || clock ? 2.65 : 1.85)
        this.addShake(9)
        this.borderPulse = 1
        if (event.bossKind) this.synth.boss(event.bossKind, 'warning')
        else this.synth.cue('warning')
      } else if (event.kind === 'slip_counter') {
        this.hudClock = 0
        this.synth.cue('counter')
      } else if (event.kind === 'boss_defeat') {
        const rgb = hexToRgb(event.color)
        // Grand centerpiece chrysanthemum firework bloom on Boss defeat!
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: 165, minSpeed: 180, maxSpeed: 980, duration: 1.55, width: 4.6 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 95, minSpeed: 240, maxSpeed: 840, duration: 1.15, width: 3.6 })
        this.effects.spawnShatter(event.x, event.y, 38, event.color, 12, 380)
        this.effects.spawnFlare(event.x, event.y, 165, COLORS.white, 0.34, 1.75)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 18, speed: 1120, life: 0.78, strength: 68, color: COLORS.white, bandWidth: 16 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 780, life: 0.9, strength: 52, color: event.color, bandWidth: 13 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 520, life: 1.0, strength: 38, color: COLORS.gold, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 520, 1200, rgb.r, rgb.g, rgb.b, 1.0)
        this.effects.spawnPopup(event.x, event.y + 20, `+${event.amount}`, COLORS.gold, 1.45, 1.25)
        const trial = this.world.build?.core && this.world.expedition?.cleared === 1 ? CORES[this.world.build.core] : null
        this.showMessage(trial ? event.text + ' · 装配' + trial.name + '\n' + trial.effect : `★ ${event.text} ★`, COLORS.gold, 2.0)
        this.addShake(22)
        this.cameraZoom = 0.958
        this.flashIntensity = Math.max(this.flashIntensity, 0.72)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.028)
        this.borderPulse = 1
        defeated = event.bossKind
        bossCue = 'victory'
      } else if (event.kind === 'boss_firework') {
        const rgb = hexToRgb(event.color)
        const sparkBudget = this.qualityTier === 2 ? 96 : this.qualityTier === 1 ? 64 : 38
        // Layered festive aerial chrysanthemum firework shell: outer colorful bloom + glittering white-gold heart.
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: sparkBudget, minSpeed: 150, maxSpeed: 680, duration: 1.25, width: 4.2 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: event.color, count: Math.floor(sparkBudget * 0.45), minSpeed: 70, maxSpeed: 340, duration: 0.95, width: 3.2 })
        this.effects.spawnFlare(event.x, event.y, 92, COLORS.white, 0.22, 1.55)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 560, life: 0.56, strength: 38, color: event.color, bandWidth: 10 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 260, 520, rgb.r, rgb.g, rgb.b, 0.85)
        this.borderPulse = Math.max(this.borderPulse, 0.55)
        this.synth.cue('firework', (event.amount - 1) % 8)
      } else if (event.kind === 'boss_phase') {
        const rgb = hexToRgb(event.color)
        // Keep the next telegraph visible when the core opens or splits.
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
          count: this.qualityTier === 2 ? 64 : 32, minSpeed: 180, maxSpeed: 720, duration: 0.55, width: 3.5 })
        this.effects.spawnFlare(event.x, event.y, 84, COLORS.white, 0.16, 1.15)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 860, life: 0.62, strength: 56, color: event.color, bandWidth: 13 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 380, 920, rgb.r, rgb.g, rgb.b, 0.95)
        if (event.text) this.showMessage(event.text, event.color, 1.35)
        this.addShake(9)
        this.cameraZoom = Math.min(this.cameraZoom, 0.98)
        this.flashIntensity = Math.max(this.flashIntensity, 0.16)
        this.borderPulse = Math.max(this.borderPulse, 0.85)
        if (bossCue !== 'victory') bossCue = event.amount === 1 ? 'exposed' : 'phase'
      } else if (event.kind === 'geom') {
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color,
          secondaryColor: COLORS.cyan, count: event.color === BUILD_GOLD ? 7 : 5, minSpeed: 70, maxSpeed: 190, duration: 0.28, width: 3.0, bounce: false })
        streak = Math.max(streak, event.amount)
      } else if (event.kind === 'milestone') {
        if (this.world.expedition?.boss) {
          this.synth.cue('milestone')
          continue
        }
        const rgb = hexToRgb(COLORS.hud)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 16, speed: 540, life: 0.55, strength: 28, color: COLORS.hud, bandWidth: 20 })
        this.effects.spawnPopup(event.x, event.y + 20, `×${event.amount}!`, COLORS.hud, 1.35, 1.05)
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 260, 420, rgb.r, rgb.g, rgb.b, 0.65)
        this.showMessage(event.text, COLORS.hud, 1.05)
        this.synth.cue('milestone')
      } else if (event.kind === 'shield' && this.world.build && event.color === BUILD_TEAL) {
        const restored = event.amount === 0
        this.effects.spawnFirework({ x: event.x, y: event.y, color: BUILD_TEAL, secondaryColor: COLORS.white,
          count: restored ? 12 : 26, minSpeed: 55, maxSpeed: 300, duration: 0.36, width: 2.9 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: this.world.player.radius,
          speed: restored ? 120 : 265, life: 0.32, strength: restored ? 12 : 26, color: BUILD_TEAL, bandWidth: 10 })
        this.effects.spawnFlare(event.x, event.y, restored ? 32 : 48, BUILD_TEAL, 0.15, 0.9)
        this.showMessage(event.text, BUILD_TEAL, 0.75)
        this.synth.cue(restored ? 'recharge' : event.shieldBroken ? 'shieldBreak' : 'shield')
      } else if (event.kind === 'shield') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 56, minSpeed: 160, maxSpeed: 540, duration: 0.65, width: 4.0 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 18, speed: 340, life: 0.4, strength: 30, color: event.color, bandWidth: 22 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 240, 520, rgb.r, rgb.g, rgb.b, 0.85)
        this.showMessage(event.text, event.color, 0.8)
        this.synth.cue(event.shieldBroken ? 'shieldBreak' : 'shield')
      } else if (event.kind === 'hull_hit') {
        this.hudClock = 0
        if (this.world.hull <= 2) {
          this.hullWarningAt = this.world.elapsed
          this.hullWarningY = null
        }
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.red, secondaryColor: COLORS.orange,
          count: 16 + 8 * event.amount, minSpeed: 95, maxSpeed: 330, duration: 0.38, width: 3.4 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: this.world.player.radius,
          speed: 190, life: 0.28, strength: 18, color: COLORS.red, bandWidth: 11 })
        this.borderPulse = Math.max(this.borderPulse, 0.45)
        this.addShake(4)
        this.synth.cue('damage', this.world.hull <= 2 ? 1 : 0)
      } else if (event.kind === 'hull_repair') {
        this.hudClock = 0
        this.hullWarningAt = -Infinity
        this.effects.spawnFlare(event.x, event.y, 36, COLORS.green, 0.17, 0.85)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: this.world.player.radius,
          speed: 110, life: 0.3, strength: 10, color: COLORS.green, bandWidth: 8 })
        this.synth.cue('repair')
      } else if (event.kind === 'death') {
        this.hudClock = 0
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 180, minSpeed: 140, maxSpeed: 880, duration: 1.45, width: 4.8 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.red, secondaryColor: COLORS.orange, count: 140, minSpeed: 120, maxSpeed: 720, duration: 1.25, width: 4.4 })
        this.effects.spawnFlare(event.x, event.y, 160, COLORS.white, 0.34, 1.65)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 15, speed: 780, life: 0.9, strength: 58, color: COLORS.red, bandWidth: 32 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 460, life: 0.78, strength: 42, color: COLORS.white, bandWidth: 24 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 460, 1100, 255, 85, 77, 1.0)
        this.flashIntensity = 1
        this.chromaIntensity = 0.036
        this.borderPulse = 1
        this.platform.vibrateShipDestroyed?.()
        this.showMessage(DEATH_COPY.final.join('\n'), COLORS.red, 1.2)
        this.synth.cancelLock()
        this.synth.cue('death')
      } else if (event.kind === 'wave') {
        if (this.world.build && !this.world.build.frame && !this.world.expedition?.boss && event.amount === 1) {
          const steer = this.platform.touchFirst ? '自动开火 · 拖动下半屏移动' : '自动开火 · 拖动或按方向键移动'
          this.showMessage(steer, event.color, 2.5)
        } else {
          this.showMessage(event.text, event.color, 1.1)
        }
        if (event.bossKind) this.synth.boss(event.bossKind, 'arrival')
        else this.synth.cue('wave')
      } else if (event.kind === 'deflect') {
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: REPULSAR_SHIELD_ART.color, secondaryColor: COLORS.white,
          count: 10, minSpeed: 180, maxSpeed: 420, duration: 0.24, width: 3.2,
          angle: event.angle, spread: 1.35, bounce: false
        })
        this.effects.spawnFlare(event.x, event.y, 24, REPULSAR_SHIELD_ART.color, 0.08, 0.9)
        this.synth.cue('deflect', 0, pan)
      } else if (event.kind === 'mutate') {
        const rgb = hexToRgb(MUTATED_ART.color)
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: MUTATED_ART.color, secondaryColor: COLORS.cyan,
          count: 28, minSpeed: 110, maxSpeed: 420, duration: 0.55, width: 3.4
        })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 340, life: 0.32, strength: 22, color: MUTATED_ART.color, bandWidth: 8 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 170, 320, rgb.r, rgb.g, rgb.b, 0.65)
        this.synth.cue('mutate')
      } else if (event.kind === 'mine') {
        const rgb = hexToRgb(SUPER_EVENT_ART.mines)
        const count = Math.max(96, Math.floor(event.weight * 1.15))
        this.effects.spawnFirework({ x: event.x, y: event.y, color: SUPER_EVENT_ART.mines, secondaryColor: COLORS.white, count, minSpeed: 160, maxSpeed: 920, duration: 1.15, width: 4.2 })
        this.effects.spawnFlare(event.x, event.y, 115, SUPER_EVENT_ART.mines, 0.2, 1.45)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 12, speed: 780, life: 0.52, strength: 52, color: SUPER_EVENT_ART.mines, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 330, 820, rgb.r, rgb.g, rgb.b, 0.9)
        if (event.text) this.effects.spawnPopup(event.x, event.y + 12, event.text, SUPER_EVENT_ART.mines, 1.15, 0.85)
        this.addShake(14)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.018)
        if (90 > largestKill) { largestKill = 90; blastPan = pan }
      } else if (event.kind === 'singularity') {
        const rgb = hexToRgb(SUPER_EVENT_ART.singularity)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: SUPER_EVENT_ART.singularity, secondaryColor: COLORS.cyan, count: 145, minSpeed: 150, maxSpeed: 960, duration: 1.35, width: 4.2 })
        this.effects.spawnFlare(event.x, event.y, 130, COLORS.white, 0.24, 1.55)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 840, life: 0.62, strength: 58, color: SUPER_EVENT_ART.singularity, bandWidth: 12 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 390, 920, rgb.r, rgb.g, rgb.b, 0.95)
        if (event.text) this.effects.spawnPopup(event.x, event.y + 14, event.text, COLORS.cyan, 1.25, 0.95)
        this.addShake(16)
        this.cameraZoom = Math.min(this.cameraZoom, 0.968)
        blast ??= 'singularity'
      } else if (event.kind === 'blackhole') {
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.orange, count: 8, minSpeed: 60, maxSpeed: 210, duration: 0.35, width: 3.2 })
      } else if (event.kind === 'supply') {
        if (event.text) this.showMessage(event.text, event.color, 1.15)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, count: event.text ? 26 : 10, minSpeed: 90, maxSpeed: 290, duration: 0.45, width: 3.6 })
      } else if (event.kind === 'super' || event.kind === 'eruption') {
        if (event.kind === 'super') this.platform.vibrateSuperWeapon?.()
        const rgb = hexToRgb(event.color)
        this.showMessage(event.text, event.color, 1.4)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, count: 92, minSpeed: 180, maxSpeed: 760, duration: 1.1, width: 4.6 })
        this.effects.spawnFlare(event.x, event.y, 120, event.color, 0.25, 1.35)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 12, speed: 520, life: 0.72, strength: 44, color: event.color, bandWidth: 26 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 340, 740, rgb.r, rgb.g, rgb.b, 0.95)
        this.addShake(15)
        if (event.amount === 2) {
          this.flashIntensity = Math.max(this.flashIntensity, 0.65)
          this.chromaIntensity = Math.max(this.chromaIntensity, 0.022)
        }
        if (event.kind === 'super') this.synth.cue('powerUp')
        else blast = 'supernova'
      }
    }
    if (bossCue === 'exposed' || bossCue === 'victory' || (bossCue === 'phase' && boss?.phase !== 'warning')) {
      this.synth.cancelLock()
    }
    if (bossCue === 'victory' && defeated) this.synth.boss(defeated, 'victory')
    else if (bossCue === 'phase' && boss) this.synth.boss(boss.kind, 'phase')
    else if (bossCue) this.synth.cue(bossCue)
    if (impact >= 0) this.synth.cue('hit', impact, impactPan)
    if (blast) this.synth.cue(blast)
    else if (largestKill && !bossCue) this.synth.explosion(largestKill, blastPan)
    if (streak) this.synth.geomPickup(streak)
  }

  private showMessage(text: string, color: string, duration: number): void {
    const label = this.labelOf('message')
    label.setText(text)
    label.setColor(color)
    label.visible = true
    this.messageTimer = duration
  }

  private updateVisualState(dt: number): void {
    const { state, inDeathPause, player } = this.world
    const frozen = state === 'paused' || state === 'gameover' || inDeathPause || this.leaderboardPanel.visible
    if (!frozen) this.arenaDepth.advance(dt, player.x, player.y)

    // Subtle ambient neon fireworks on the title screen so the warping grid is alive!
    if (this.world.state === 'title' && !this.leaderboardPanel.visible) {
      this.titleFireworkTimer -= dt
      if (this.titleFireworkTimer <= 0) {
        this.titleFireworkTimer = 1.45 + Math.random() * 0.9
        const fx = (Math.random() - 0.5) * this.world.width * 0.75
        const fy = (Math.random() - 0.5) * this.world.height * 0.72
        const color = AMBIENT_COLORS[Math.floor(Math.random() * AMBIENT_COLORS.length)]
        const rgb = hexToRgb(color)
        this.effects.spawnFirework({ x: fx, y: fy, color, count: 48, minSpeed: 120, maxSpeed: 540, duration: 1.05, width: 4.0 })
        this.effects.spawnFlare(fx, fy, 64, color, 0.2, 1.1)
        this.effects.spawnShockwave({ x: fx, y: fy, radius: 10, speed: 340, life: 0.55, strength: 30, color, bandWidth: 20 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, fx, fy, 240, 480, rgb.r, rgb.g, rgb.b, 0.8)
      }
    }

    // Collect active black holes & friendly singularities so sparks swirl and space refracts!
    this.gravitySources.length = 0
    for (const enemy of this.world.enemies) {
      if (!enemy.dead && enemy.kind === 'blackhole' && enemy.awake && enemy.spawnTimer <= 0) {
        this.gravitySources.push(enemy)
      }
    }
    let singIdx = 0
    for (const hole of this.world.singularities) {
      if (hole.dead) continue
      let entry = this.singularityGravityScratch[singIdx]
      if (!entry) {
        entry = { x: hole.x, y: hole.y, mass: 1.55 }
        this.singularityGravityScratch.push(entry)
      } else {
        entry.x = hole.x
        entry.y = hole.y
      }
      singIdx += 1
      this.gravitySources.push(entry)
    }

    this.effects.update(this.world.state === 'paused' ? 0 : dt, this.world.width * 0.5, this.world.height * 0.5, this.gravitySources)

    if (this.world.player.alive && this.world.state === 'playing') {
      if (!this.wasPlayerAlive) {
        this.effects.spawnShockwave({ x: this.world.player.x, y: this.world.player.y, radius: 8, speed: 560, life: 0.75, strength: 42, color: COLORS.cyan, bandWidth: 26 })
        this.effects.spawnFirework({ x: this.world.player.x, y: this.world.player.y, color: COLORS.cyan, secondaryColor: COLORS.white, count: 48, minSpeed: 140, maxSpeed: 460, duration: 0.7, width: 4.0 })
        this.effects.spawnFlare(this.world.player.x, this.world.player.y, 75, COLORS.cyan, 0.22, 1.2)
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, this.world.player.x, this.world.player.y, 260, 560, 66, 239, 255, 0.9)
      }
    }
    this.wasPlayerAlive = this.world.player.alive && this.world.state === 'playing'
    const exhaustDt = this.world.state === 'paused' || this.world.awaitingPilot ? 0 : dt
    const fleet = this.frameOptions.aircraft, frame = this.world.build?.frame
    this.exhaust.update(exhaustDt, this.world.player, this.world.state === 'playing', this.qualityTier,
      this.unitsPerCssPixel, this.world.escapeBoostTimer > 0, fleet?.nozzle(frame), fleet?.nacelle(frame))
    if (!this.world.inDeathPause) this.messageTimer -= dt
    if (this.messageTimer <= 0) this.labelOf('message').visible = false
  }

  private render(): void {
    const renderer = this.renderer
    const deathPaused = this.world.inDeathPause
    const previousEra = this.era
    const expedition = this.world.state === 'title' ? null : this.world.expedition
    this.era = visualEra(expedition, this.eras)
    if (expedition) {
      const sector = visualSector(expedition)
      this.bossEra = this.eras.at(sector + 1)
    }
    this.compactArt = this.qualityTier === 0 || this.world.bullets.length > 72 || this.world.enemies.length > 32
    renderer.begin()
    const inHangar = Boolean(this.world.build && this.world.expedition?.choosing && this.world.state === 'playing')
    const modeled = expedition && (this.sink.prepareAircraft?.(this.fleet.data.byteLength) ?? true)
    this.frameOptions.aircraft = modeled ? this.fleet : undefined
    this.frameOptions.ink = Boolean(modeled && !inHangar && this.era === PAPER && (this.world.state === 'playing' || this.world.state === 'paused') &&
      !this.leaderboardPanel.visible && !deathPaused && this.reviveState === 'inactive')
    // The HUD keeps pulsing while damaged. Only a new hit can flash the screen.
    const { hull, elapsed } = this.world
    const danger = hull > 0 && hull <= 2 && this.world.player.alive && this.world.state === 'playing' &&
      !this.world.expedition?.choosing && !this.leaderboardPanel.visible
    this.hullPulse = danger ? 0.5 + 0.5 * Math.cos(elapsed * Math.PI * (hull === 1 ? 3.2 : 2)) : 0
    if (!inHangar) {
      if (modeled && this.era >= COAST) {
        this.fleet.begin(0, this.era, this.eras.guest, this.compactArt)
        this.fleet.chart(this.world.width, this.world.height, elapsed, unfold(expedition), this.frameOptions.ink)
      }
      this.renderGrid(renderer)
      if (modeled && this.era < COAST) this.fleet.begin(renderer.layerBreak(), this.era, this.eras.guest, this.compactArt)
      this.renderEntities(renderer)
      this.renderEffects(renderer)
    }
    const titleGlow = this.world.state === 'title' && !this.leaderboardPanel.visible ? titleGlowPulse(this.time) : 0
    this.labelOf('title').glow = titleGlow
    if (titleGlow > 0) this.renderTitleHalo(renderer, titleGlow)
    renderer.setBlendMode('alpha')
    this.renderWeaponGauge(renderer)
    this.renderHullGauge(renderer)
    this.renderSalvageGauge(renderer)
    this.renderControls(renderer)
    this.renderModeCards(renderer)
    this.renderHighScoreFlash(renderer)
    if (inHangar) this.renderHangar(renderer)
    if (inHangar && !this.world.expedition?.drafting) {
      this.renderRefitCards(renderer)
    } else if (this.world.expedition?.choosing && this.world.state === 'playing') {
      const run = this.world.expedition
      const ship = this.world.build
      if (modeled) this.fleet.begin(renderer.layerBreak(), this.era, null, true)
      if (ship?.frame && this.world.height >= 1080) {
        const y = 413 + Math.sin(this.time * 1.8) * 5
        renderer.setWidth(2)
        renderer.setColor(ship.core ? CORES[ship.core].color : BUILD_TEAL, 105)
        renderer.ring(0, y, 74, 64)
        for (const sign of [-1, 1]) {
          renderer.segment(sign * 86, y, sign * 174, y)
          renderer.disc(sign * 180, y, 3, 8)
        }
        const angle = Math.PI / 2 + Math.sin(this.time) * 0.13
        if (modeled) this.fleet.preview(0, y, angle, ship.frame, 2.35)
        drawAirframe(renderer, 0, y, angle, 2.35,
          ship.frame, ship.fire, ship.armor, ship.plates, undefined, ship.mod, undefined, !!modeled)
      }
      for (const [index, card] of ROUTE_CARDS.entries()) {
        const left = -ROUTE_WIDTH / 2, bottom = card.y - ROUTE_HEIGHT / 2
        renderer.setColor(index ? '#241f20' : '#0e2a32', 255)
        renderer.rectFill(left, bottom, ROUTE_WIDTH, ROUTE_HEIGHT)
        renderer.setWidth(1.5)
        renderer.setColor(card.color, 155)
        renderer.rectStroke(left, bottom, ROUTE_WIDTH, ROUTE_HEIGHT)
        renderer.rectFill(left, bottom + 16, 4, ROUTE_HEIGHT - 32)
        const next = CORE_FROM_BOSS[run.routeBoss(index === 1)]
        renderer.setColor(CORES[next].color, 90)
        renderer.ring(-249, card.y, 40, 32)
        coreEmblem(renderer, next, -249, card.y, 28, this.time)
      }
      if (run.rerolls) {
        renderer.setColor(COLORS.hud, 150)
        renderer.rectStroke(-224, REROLL_Y - 30, 448, 60)
      }
      const core = this.world.offeredCore
      if (core) {
        const { width, height, y } = CORE_CARD
        const accent = CORES[core].color
        renderer.setColor('#0b2231', 255)
        renderer.rectFill(-width / 2, y - height / 2, width, height)
        renderer.setColor(accent, 218)
        renderer.rectStroke(-width / 2, y - height / 2, width, height)
        renderer.rectFill(-width / 2, y - height / 2 + 16, 4, height - 32)
        renderer.setColor(accent, 90)
        renderer.ring(-249, y, 40, 32)
        coreEmblem(renderer, core, -249, y, 28, this.time)
      }
    }
    if (!inHangar && this.flashIntensity > 0.01) {
      const width = this.world.width
      const height = this.world.height
      renderer.setColor(COLORS.white, Math.floor(this.flashIntensity * 86))
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    this.renderHullWarning(renderer, danger)
    if (deathPaused) {
      const { width, height } = this.world
      renderer.setColor(COLORS.background, 174)
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    const message = this.labelOf('message')
    // Short combat notices sit under the HUD while a boss occupies centre stage.
    message.y = deathPaused ? 0 : LAYOUT.messageY
    if (message.visible && !deathPaused && expedition?.boss) {
      message.y = this.labelOf('hull').y - 124 - (this.labelOf('weapon').visible ? 48 : 0) -
        (this.labelOf('objective').visible ? 79 : 0) - (this.labelOf('challenge').visible ? 44 : 0)
    }
    this.leaderboardPanel.render(renderer)
    const revive = this.reviveState !== 'inactive' ? this.revivePanel : undefined
    revive?.draw(renderer, this.world.width, this.world.height)
    const labels = revive?.labels ?? this.labels
    for (const label of labels) {
      if (label.visible && label.dirty) this.platform.rasterizeLabel(label)
    }
    const shake = revive || this.leaderboardPanel.visible || deathPaused || inHangar ? 0 : this.shakeIntensity
    const jitterX = shake > 0 ? (Math.random() - 0.5) * shake : 0
    const jitterY = shake > 0 ? (Math.random() - 0.5) * shake : 0
    const zoom = this.world.state === 'playing' && !deathPaused && !inHangar ? this.cameraZoom : 1
    const halfW = this.world.width * 0.5 / zoom
    const halfH = this.world.height * 0.5 / zoom
    this.frameOptions.depth = inHangar || this.era !== NEON || this.qualityTier === 0 ? undefined : this.arenaDepth
    this.frameOptions.camera.halfWidth = halfW
    this.frameOptions.camera.halfHeight = halfH
    this.frameOptions.camera.offsetX = -jitterX
    this.frameOptions.camera.offsetY = -jitterY
    const chainBoost = Math.min(0.28, this.world.killChain * 0.025)
    this.frameOptions.bloomIntensity =
      this.qualityTier === 2 ? (this.world.state === 'gameover' ? 0.35 : 1.1 + chainBoost) :
      this.qualityTier === 1 ? (this.world.state === 'gameover' ? 0.25 : 0.72) : 0
    if (this.demoMode === 'showcase') this.frameOptions.bloomIntensity *= 0.45
    this.frameOptions.bloomWide = this.qualityTier === 2
    this.frameOptions.bloomChroma = this.qualityTier === 2 ? this.chromaIntensity : 0
    this.frameOptions.trailDecay = this.world.state === 'paused' ? 0.92 : 0.75
    this.frameOptions.trailStrength = this.demoMode === 'showcase' || this.world.state === 'gameover' ? 0.15 : 0.46

    if (this.world.build && !inHangar) {
      this.frameOptions.bloomIntensity *= 0.78
      this.frameOptions.trailStrength *= 0.75
    }
    if (this.world.build && this.world.bullets.length > 72) {
      this.frameOptions.bloomIntensity *= 0.6
      this.frameOptions.trailStrength *= 0.5
    }
    if (this.world.expedition?.boss) {
      this.frameOptions.bloomIntensity = Math.min(this.frameOptions.bloomIntensity, 0.68)
      this.frameOptions.trailStrength = Math.min(this.frameOptions.trailStrength, 0.28)
    }
    if (!inHangar && this.world.build && (this.era === NEON || this.era === STARDUST)) {
      // Cap persistence in crowded fights. Stars belong to the unlit background.
      const busy = this.compactArt || this.world.incomingShots.length > 8
      this.frameOptions.bloomIntensity = Math.min(this.frameOptions.bloomIntensity, busy ? 0.32 : 0.52)
      this.frameOptions.bloomChroma = Math.min(this.frameOptions.bloomChroma, busy ? 0.002 : 0.005)
      // Neon and stardust can now be adjacent without a direct frame between them.
      this.frameOptions.trailDecay = previousEra !== this.era || elapsed <= this.frameDt ? 0 : busy ? 0.38 : 0.57
      this.frameOptions.trailStrength = Math.min(this.frameOptions.trailStrength, busy ? 0.12 : 0.22)
    }
    // Hard-edged sprites and flat shading go straight to the back buffer.
    if (inHangar || this.era <= FACET || this.era >= COAST) {
      this.frameOptions.bloomIntensity = this.frameOptions.trailStrength = this.frameOptions.trailDecay = 0
    }

    // Populate up to 4 live screen-space UV distortion lenses (shockwaves + black holes).
    let lensCount = 0
    const activeLenses = this.activeLenses
    activeLenses.length = 0
    if (!inHangar && !this.leaderboardPanel.visible) {
      for (let i = this.effects.shockwaves.length - 1; i >= 0 && lensCount < 3; i -= 1) {
        const wave = this.effects.shockwaves[i]
        if (wave.strength < 40) continue
        const lens = this.distortionLenses[lensCount++]
        lens.uvX = (wave.x + jitterX) / (halfW * 2) + 0.5
        lens.uvY = (wave.y + jitterY) / (halfH * 2) + 0.5
        lens.radiusUv = wave.radius / (halfH * 2)
        lens.strength = (wave.life / wave.maxLife) * Math.min(0.032, wave.strength * 0.00048)
        activeLenses.push(lens)
      }
      for (const well of this.gravitySources) {
        if (lensCount >= 4) break
        const lens = this.distortionLenses[lensCount++]
        lens.uvX = (well.x + jitterX) / (halfW * 2) + 0.5
        lens.uvY = (well.y + jitterY) / (halfH * 2) + 0.5
        lens.radiusUv = (55 * well.mass) / (halfH * 2)
        lens.strength = -Math.min(0.028, 0.014 * well.mass)
        activeLenses.push(lens)
      }
    }
    this.frameOptions.lenses = activeLenses
    this.frameOptions.overlays = this.social.overlays()
    this.sink.drawFrame(renderer, labels, this.frameOptions)
  }

  private renderTitleHalo(renderer: VectorRenderer, glow: number): void {
    renderer.setBlendMode('additive')
    const y = this.labelOf('title').y
    renderer.setColor(TITLE_GLOW.cyan, Math.round(48 * glow))
    renderer.glowOrb(0, y, 240, 0.22, 0.35)
    const phase = (this.time % TITLE_HALO.ringSeconds) / TITLE_HALO.ringSeconds
    renderer.setColor(TITLE_GLOW.magenta, Math.round(TITLE_HALO.ringAlpha * (1 - phase) * glow * 1.4))
    renderer.shockRing(0, y, TITLE_HALO.ringStart + (TITLE_HALO.ringEnd - TITLE_HALO.ringStart) * phase, 14, 0.65)
  }

  private renderGrid(renderer: VectorRenderer): void {
    const width = this.world.width
    const height = this.world.height
    const elastic = this.era <= PIXEL || this.era === NEON
    this.gridLattice.setDormant(!elastic)
    if (elastic) this.prepareWarpedGrid(GRID_SPACING)

    const { eyeX, eyeY, time } = this.arenaDepth
    const run = this.world.expedition
    const elapsed = this.world.elapsed
    renderer.setBlendMode('alpha')
    if (this.era <= PIXEL) {
      drawDotField(renderer, this.gridLattice, width, height, elapsed, this.themeStarsPacked,
        this.era === MONO, unfold(run), this.compactArt)
    } else if (this.era === FACET) {
      drawHangarFaces(renderer, width, height, eyeX, eyeY, this.themeStarsPacked, unfold(run))
    } else if (this.era === NEON) {
      this.drawGridLattice(renderer, false)
      if (this.qualityTier >= 1 && this.world.state === 'title') this.drawFineGrid(renderer)
    } else if (run && (this.era === STARDUST || !this.frameOptions.aircraft)) {
      // Route colours already belong to this seed. No random rolls or particle allocations.
      const tint = run.stages[Math.max(0, visualSector(run) - 1)]?.color
      const quality = this.compactArt ? Math.min(1, this.qualityTier) : this.qualityTier
      if (this.world.state === 'playing' && !this.world.inDeathPause) this.dustBeat = this.synth.beatSnapshot()
      drawStardust(renderer, width, height, elapsed, this.dustBeat,
        tint ? parseHexRgb(tint) : this.themeStarsPacked, quality, unfold(run))
    }

    renderer.setBlendMode('additive')
    if (this.era === NEON || this.era === FACET) {
      const stars = this.world.state === 'title' ? this.stars : this.combatStars
      // Relocate stars to the boss chassis within the existing budget.
      const reserved = this.era === NEON && run?.boss ? bossMaterialSlots(this.bossEra, run.boss) : 0
      renderer.emitStars(stars, width, height, eyeX, eyeY, time, this.themeStarsPacked, stars.length - reserved)
    }
    if (this.era === NEON) this.drawGridLattice(renderer, true)

    // 3D extruded stadium neon walls: recessed inner frame + corner depth rails + bright top rim.
    const warning = this.hullPulse
    const edgeR = this.themeEdgeRgb.r + (255 - this.themeEdgeRgb.r) * Math.max(this.borderPulse, warning)
    const edgeG = (this.themeEdgeRgb.g + (255 - this.themeEdgeRgb.g) * this.borderPulse) * (1 - warning) + 52 * warning
    const edgeB = (this.themeEdgeRgb.b + (255 - this.themeEdgeRgb.b) * this.borderPulse) * (1 - warning) + 66 * warning
    const outerLeft = -width * 0.5 + LAYOUT.arenaInset
    const outerBottom = -height * 0.5 + LAYOUT.arenaInset
    const outerW = width - LAYOUT.arenaInset * 2
    const outerH = height - LAYOUT.arenaInset * 2
    if (this.era <= FACET || this.era >= COAST) {
      if (this.era === PAPER && !warning && !this.borderPulse) renderer.setColor(COLORS.white, 135)
      else if (this.era === MONO && !warning && !this.borderPulse) renderer.setColor('#acced6', 144)
      else renderer.setRgb(edgeR, edgeG, edgeB, 224)
      renderer.setWidth(STROKES.gridBoundary + Math.max(this.borderPulse, warning) * 4)
      renderer.rectStroke(outerLeft, outerBottom, outerW, outerH)
      for (let side = -1; side <= 1; side += 2) {
        for (let end = -1; end <= 1; end += 2) {
          const x = side * outerLeft, y = end * outerBottom
          renderer.rectFill(x, y, side * 30, end * 7)
          renderer.rectFill(x, y, side * 7, end * 30)
        }
      }
      return
    }
    // At low quality the recessed frame carries the perspective without a full-screen pass.
    const depth = this.qualityTier === 0 ? 0.34 : 0.045
    const innerX = outerLeft + (eyeX - outerLeft) * depth
    const innerY = outerBottom + (eyeY - outerBottom) * depth
    const innerW = outerW * (1 - depth)
    const innerH = outerH * (1 - depth)
    renderer.setWidth(2.2)
    renderer.setRgb(edgeR, edgeG, edgeB, this.qualityTier === 0 ? 45 : 52)
    renderer.neonRectStroke(innerX, innerY, innerW, innerH, 0.25)
    renderer.neonSegment(outerLeft, outerBottom, innerX, innerY, 0.3)
    renderer.neonSegment(outerLeft + outerW, outerBottom, innerX + innerW, innerY, 0.3)
    renderer.neonSegment(outerLeft + outerW, outerBottom + outerH, innerX + innerW, innerY + innerH, 0.3)
    renderer.neonSegment(outerLeft, outerBottom + outerH, innerX, innerY + innerH, 0.3)
    if (this.qualityTier === 0) {
      renderer.setRgb(edgeR, edgeG, edgeB, 31)
      for (let i = 1; i < 8; i++) {
        const t = i / 8
        renderer.segment(outerLeft, outerBottom + outerH * t, innerX, innerY + innerH * t)
        renderer.segment(outerLeft + outerW, outerBottom + outerH * t, innerX + innerW, innerY + innerH * t)
        if (i % 2 === 0) {
          renderer.segment(outerLeft + outerW * t, outerBottom, innerX + innerW * t, innerY)
          renderer.segment(outerLeft + outerW * t, outerBottom + outerH, innerX + innerW * t, innerY + innerH)
        }
      }
    }
    renderer.setWidth(STROKES.gridBoundary + Math.max(this.borderPulse, warning) * 4)
    renderer.setRgb(edgeR, edgeG, edgeB, 240)
    renderer.neonRectStroke(outerLeft, outerBottom, outerW, outerH, 0.85)
  }

  private prepareWarpedGrid(spacing: number): void {
    const layout = this.gridLayout
    this.gridWells.length = 0
    const enemies = this.world.enemies
    const enemyCount = enemies.length
    for (let i = 0; i < enemyCount; i += 1) {
      const enemy = enemies[i]
      if (enemy.dead) continue
      const grace = enemy.spawnGrace > 0 ? enemy.spawnGrace : 0.45
      const materializing = clamp(enemy.spawnTimer / grace, 0, 1)
      if (materializing >= 1) continue
      const artRadius = ENEMY_ART_RADIUS[enemy.kind] * enemy.childScale
      const bulk = artRadius / GRID_WELL_RADIUS_REFERENCE
      this.gridWells.push(
        enemy.x,
        enemy.y,
        GRID_WELL_REACH_BASE + artRadius * GRID_WELL_REACH_SCALE * Math.sqrt(enemy.mass),
        enemy.mass * bulk * bulk * (1 - materializing) * (enemy.kind === 'blackhole' && enemy.awake ? 2.6 : 1)
      )
    }
    const player = this.world.player
    if (player.alive && this.world.state !== 'title') this.gridWells.push(player.x, player.y, 240, 1.0)
    const boss = this.world.expedition?.boss
    if (boss && boss.health > 0) {
      const bossMass = boss.kind === 'vortex' ? (boss.enraged ? 5.6 : 4.6) : (boss.enraged ? 4.4 : 3.4)
      this.gridWells.push(boss.x, boss.y, boss.kind === 'vortex' ? 380 : 320, bossMass)
      for (const part of boss.parts) {
        if (!part.dead) this.gridWells.push(part.x, part.y, 170, 1.1)
      }
    }
    for (const wing of this.world.wingmen) this.gridWells.push(wing.x, wing.y, 180, 0.55)
    for (const ally of this.world.allies) this.gridWells.push(ally.x, ally.y, 200, 0.6)
    for (const turret of this.world.turrets) if (!turret.dead) this.gridWells.push(turret.x, turret.y, 240, 1.3)
    for (const hole of this.world.singularities) if (!hole.dead) this.gridWells.push(hole.x, hole.y, 300, 3.4)

    this.activeGridRipples.length = 0
    const waves = this.effects.shockwaves
    const firstRipple = Math.max(0, waves.length - MAX_GRID_WARP_RIPPLES)
    for (let index = firstRipple; index < waves.length; index += 1) {
      this.activeGridRipples.push(waves[index])
    }

    const dt = this.world.state === 'paused' || this.world.inDeathPause ? 0 : this.frameDt
    this.gridWellField.build(layout, spacing, this.gridWells)
    this.gridLattice.advanceWithField(
      layout, spacing, dt,
      this.gridWellField, this.activeGridRipples,
      GRID_WELL_CONTRACTION, GRID_WELL_DEPTH, GRID_WARP_CLAMP
    )
    if (dt === 0) return

    // Active black holes & friendly singularities continuously tug & heat the grid rim.
    for (const enemy of this.world.enemies) {
      if (!enemy.dead && enemy.kind === 'blackhole' && enemy.awake && enemy.spawnTimer <= 0) {
        this.gridLattice.applyImplosion(layout, spacing, enemy.x, enemy.y, 220 * enemy.mass, 420 * enemy.mass * dt, 255, 80, 110, 0.8 * dt)
      }
    }
    for (const hole of this.world.singularities) {
      if (!hole.dead) {
        this.gridLattice.applyImplosion(layout, spacing, hole.x, hole.y, 270, 560 * dt, 168, 92, 255, 0.9 * dt)
      }
    }
    // Bullets plough glowing golden furrows across the elastic grid (bounded O(1) wake ceiling!).
    if (this.qualityTier >= 1) {
      const bullets = this.world.bullets
      const maxWakes = this.qualityTier === 2 ? 48 : 24
      const stride = bullets.length > maxWakes ? Math.ceil(bullets.length / maxWakes) : 1
      for (let i = 0; i < bullets.length; i += stride) {
        const bullet = bullets[i]
        if (bullet.life <= 0) continue
        const speedSq = bullet.vx * bullet.vx + bullet.vy * bullet.vy
        if (speedSq < 1) continue
        const speed = Math.sqrt(speedSq)
        const isOverload = bullet.kind === 'overload'
        const isSplit = bullet.kind === 'cluster' || bullet.kind === 'shard'
        const isRicochet = bullet.kind === 'ricochet'
        this.gridLattice.kick(
          layout, spacing, bullet.x, bullet.y, GRID_WAKE_RADIUS, speed * GRID_WAKE_FORCE_SCALE * dt,
          isOverload ? 66 : isRicochet ? 77 : isSplit ? 255 : 255,
          isOverload ? 239 : isRicochet ? 255 : isSplit ? 72 : 210,
          isOverload ? 255 : isRicochet ? 103 : isSplit ? 237 : 90,
          0.13
        )
      }
    }
  }

  private warpTarget(x: number, y: number, output: Vector): void {
    output.x = 0
    output.y = 0
    for (const ripple of this.activeGridRipples) {
      const dx = x - ripple.x
      const dy = y - ripple.y
      const reach = ripple.radius + 95
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue
      const distance = Math.max(1, length(dx, dy))
      const band = Math.abs(distance - ripple.radius)
      if (band < 95) {
        const fade = ripple.life / ripple.maxLife
        const force = Math.sin((1 - band / 95) * Math.PI) * ripple.strength * fade
        output.x += dx / distance * force
        output.y += dy / distance * force
      }
    }
    const index = gridPointIndex(this.gridLayout, x / GRID_SPACING, y / GRID_SPACING)
    const density = this.gridWellField.density[index]
    const pullX = this.gridWellField.pullX[index]
    const pullY = this.gridWellField.pullY[index]
    const compression = 1 / (1 + density)
    output.x += pullX * GRID_WELL_CONTRACTION * compression
    output.y += pullY * GRID_WELL_CONTRACTION * compression - GRID_WELL_DEPTH * density * compression
    const magnitude = length(output.x, output.y)
    if (magnitude > GRID_WARP_CLAMP) {
      const scale = GRID_WARP_CLAMP / magnitude
      output.x *= scale
      output.y *= scale
    }
  }

  private drawGridLattice(renderer: VectorRenderer, heatedPass: boolean): void {
    const layout = this.gridLayout
    const lattice = this.gridLattice
    if (lattice.posX.length === 0) return
    if (!heatedPass) {
      renderer.emitGridBase(
        lattice.posX, lattice.posY, lattice.offsetX, lattice.offsetY, lattice.heat,
        layout.columnCount, layout.rowCount,
        lattice.hasDisplacement, lattice.hasHeat,
        this.world.state === 'title' ? 0.6 : Math.max(0.6, 0.52 * this.unitsPerCssPixel),
        this.themeGridPacked, this.world.state === 'title' ? GRID_LINES.main.alpha : 60 * unfold(this.world.expedition)
      )
      return
    }
    if (!lattice.hasHeat) return
    renderer.emitGridHeated(
      lattice.posX, lattice.posY, lattice.heat, lattice.heatR, lattice.heatG, lattice.heatB,
      layout.columnCount, layout.rowCount,
      this.themeGridRgb.r, this.themeGridRgb.g, this.themeGridRgb.b,
      this.themeEdgeRgb.r, this.themeEdgeRgb.g, this.themeEdgeRgb.b
    )
  }

  private drawFineGrid(renderer: VectorRenderer): void {
    const layout = this.gridLayout
    const lattice = this.gridLattice
    if (lattice.posX.length === 0) return
    renderer.emitGridFine(
      lattice.posX, lattice.posY,
      layout.columnCount, layout.rowCount,
      lattice.hasDisplacement,
      0.425, this.themeGridPacked, GRID_LINES.fine.alpha
    )
  }

  private readonly drawSpecialBullet = (bullet: Bullet): void => this.drawBullet(this.renderer, bullet)

  private renderEffects(renderer: VectorRenderer): void {
    renderer.setBlendMode('additive')
    this.renderExhaust(renderer)
    this.effects.render(renderer, this.time, this.qualityTier)
    const dense = this.world.build && this.world.bullets.length > 72
    const fleet = this.frameOptions.aircraft
    if (fleet) {
      const busy = this.world.incomingShots.length > 0
      for (const bullet of this.world.bullets) {
        if (bullet.kind === 'bullet' && !bullet.drone) fleet.tracer(bullet, Boolean(dense), busy)
        else this.drawBullet(renderer, bullet)
      }
    } else renderer.emitStandardBullets(
      this.world.bullets,
      PROJECTILE_ART.bulletTail * (this.era <= PIXEL ? 0.44 : dense ? 0.65 : 1),
      PROJECTILE_ART.coreWidth * (this.era <= PIXEL ? 1.8 : 1.35),
      PACKED_BULLET_GLOW,
      PACKED_CYAN,
      dense ? 142 : this.world.incomingShots.length ? 180 : 250,
      0.88,
      this.drawSpecialBullet
    )
    this.drawLightningArcs(renderer)
    if (this.world.build && this.world.player.alive) this.highlightContacts(renderer)
    // Keep incoming rounds legible over sparks, pickups and friendly fire.
    drawBossBullets(renderer, this.world.incomingShots, this.world.elapsed)
  }

  private highlightContacts(r: VectorRenderer): void {
    const p = this.world.player
    if (p.invulnerable > 0) return
    // Match the collision circles, including detached serpent segments. Only
    // close threats need the contrasting edge, never a harmless boss turret.
    r.setWidth(1.2 * this.unitsPerCssPixel)
    r.setColor('#ff6659', 220)
    const rangeSq = (76 * this.unitsPerCssPixel) ** 2
    for (const e of this.world.enemies) {
      if (e.dead || e.spawnTimer > 0) continue
      if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < rangeSq) r.ring(e.x, e.y, e.radius * CONTACT_RADIUS_SCALE, 16)
      for (let i = 0; i < e.segments.length; i++) {
        const part = e.segments[i]
        if ((part.x - p.x) ** 2 + (part.y - p.y) ** 2 < rangeSq) r.ring(part.x, part.y, snakeSegmentRadius(e.segments.length, i) * CONTACT_RADIUS_SCALE, 12)
      }
    }
    const boss = this.world.expedition?.boss
    if (boss?.kind === 'lance' && boss.phase === 'strike') r.ring(boss.x, boss.y, boss.radius, 32)
  }

  private renderExhaust(renderer: VectorRenderer): void {
    const exhaust = this.exhaust
    const sparks = exhaust.sparks
    for (let index = 0; index < exhaust.count; index += 1) {
      const spark = sparks[index]
      const life = spark.life / spark.duration
      const tail = 0.032 + life * 0.024
      const packed = life > 0.74 ? PACKED_EXHAUST_HOT : life > 0.35 ? PACKED_EXHAUST_GOLD : PACKED_EXHAUST_EMBER
      if (this.era === PAPER && this.frameOptions.aircraft) {
        if (life > 0.45 && !(index & 1)) {
          renderer.setPackedColor(PACKED_WHITE, life * 86)
          renderer.setWidth(spark.width)
          renderer.segment(spark.x, spark.y, spark.x - spark.vx * 0.024, spark.y - spark.vy * 0.024)
        }
        continue
      }
      renderer.setPackedColor(packed, (life * 240) | 0)
      if (this.era <= PIXEL) {
        const size = spark.width * (1.7 + life * 1.5)
        renderer.rectFill(spark.x - size / 2, spark.y - size / 2, size, size)
      } else {
        renderer.spark(spark.x, spark.y, spark.x - spark.vx * tail, spark.y - spark.vy * tail, spark.width * (2.2 + life * 2.2), 0.72)
      }
    }
    if (exhaust.strength > 0 && (!this.frameOptions.aircraft || this.era < COAST)) {
      const jet = (16 + Math.sin(this.time * 54) * 3) * (1 + exhaust.boost * 1.15) * exhaust.strength * this.unitsPerCssPixel
      renderer.setPackedColor(PACKED_EXHAUST_GOLD, (exhaust.strength * 240) | 0)
      renderer.spark(
        exhaust.x, exhaust.y,
        exhaust.x - exhaust.directionX * jet, exhaust.y - exhaust.directionY * jet,
        (6.4 + exhaust.boost * 3.5) * this.unitsPerCssPixel, 0.92
      )
      renderer.setPackedColor(PACKED_EXHAUST_HOT, (exhaust.strength * 220) | 0)
      renderer.glowOrb(exhaust.x, exhaust.y, (8 + exhaust.boost * 5) * this.unitsPerCssPixel, 0.35, 0.95)
    }
  }

  private drawBullet(renderer: VectorRenderer, bullet: Bullet): void {
    if (bullet.drone) {
      if (this.frameOptions.aircraft) {
        this.fleet.missile(bullet)
        renderer.setColor(CORES.hive.color, 190)
        renderer.spark(bullet.x, bullet.y, bullet.x - 22 * Math.cos(bullet.angle), bullet.y - 22 * Math.sin(bullet.angle), 4, 0.7)
        return
      }
      renderer.setColor(CORES.hive.color, 240)
      renderer.setWidth(2.2)
      renderer.neonPolygon(POLY_3, bullet.x, bullet.y, 9, bullet.angle, 0.84)
      renderer.spark(bullet.x, bullet.y, bullet.x - 22 * Math.cos(bullet.angle), bullet.y - 22 * Math.sin(bullet.angle), 4, 0.7)
      return
    }
    if (bullet.kind === 'aux' || bullet.kind === 'pulse' || bullet.kind === 'echo') {
      const aux = bullet.kind === 'aux'
      const dx = Math.cos(bullet.angle), dy = Math.sin(bullet.angle)
      const heavy = aux && this.world.build?.fire === 3
      const beam = bullet.kind === 'echo' && this.world.build?.frame === 'lance'
      const tail = aux ? (heavy ? 9 : 12) : beam ? Math.min(94, Math.max(12, (1.05 - bullet.life) * 1000)) : 26
      renderer.setColor(bullet.kind === 'pulse' ? BUILD_TEAL : BUILD_GOLD, this.world.bullets.length > 72 ? 150 : 231)
      renderer.spark(bullet.x, bullet.y, bullet.x - dx * tail, bullet.y - dy * tail, heavy ? 5.2 : aux ? 3.5 : 5, 0.84)
      return
    }
    if (bullet.kind === 'missile') {
      this.drawMissile(renderer, bullet)
      return
    }
    if (bullet.kind === 'bullet') {
      // Fast path for standard player/ally shots: derive unit direction from velocity when available, zero Map.get!
      let fx: number
      let fy: number
      const speedSq = bullet.vx * bullet.vx + bullet.vy * bullet.vy
      if (speedSq > 1) {
        const inv = 1 / Math.sqrt(speedSq)
        fx = bullet.vx * inv
        fy = bullet.vy * inv
      } else {
        fx = Math.cos(bullet.angle)
        fy = Math.sin(bullet.angle)
      }
      const tail = PROJECTILE_ART.bulletTail
      renderer.setPackedColor(bullet.source === 'ally' ? PACKED_CYAN : PACKED_BULLET_GLOW, 250)
      renderer.spark(bullet.x + fx * 3, bullet.y + fy * 3, bullet.x - fx * tail, bullet.y - fy * tail, PROJECTILE_ART.coreWidth * 1.35, 0.88)
      return
    }
    const forwardX = Math.cos(bullet.angle)
    const forwardY = Math.sin(bullet.angle)
    if (this.world.incomingShots.length && (bullet.kind === 'shard' || bullet.kind === 'ricochet')) {
      renderer.setColor(COLORS.cyan, 150)
      renderer.spark(bullet.x, bullet.y, bullet.x - forwardX * 14, bullet.y - forwardY * 14, 3.6, 0.82)
      return
    }
    if (bullet.kind === 'cluster') {
      const r = bullet.radius * 1.45
      renderer.setColor(WEAPON_PICKUP_ART.split, 240)
      renderer.setWidth(2.8)
      renderer.neonPolygon(POLY_6, bullet.x, bullet.y, r, this.time * 7 + bullet.angle, 0.9)
      renderer.setPackedColor(PACKED_GOLD, 235)
      renderer.glowOrb(bullet.x, bullet.y, r * 1.35, 0.45, 0.95)
      renderer.spark(bullet.x - forwardX * 4, bullet.y - forwardY * 4, bullet.x - forwardX * 22, bullet.y - forwardY * 22, 6.2, 0.85)
      return
    }
    if (bullet.kind === 'shard') {
      const tailX = bullet.x - forwardX * 19
      const tailY = bullet.y - forwardY * 19
      renderer.setColor(WEAPON_PICKUP_ART.split, 250)
      renderer.spark(bullet.x + forwardX * 4, bullet.y + forwardY * 4, tailX, tailY, 6.8, 0.94)
      if (this.qualityTier >= 1) {
        renderer.setPackedColor(PACKED_GOLD, 235)
        renderer.glowOrb(bullet.x, bullet.y, 6.5, 0.3, 0.95)
      }
      return
    }
    if (bullet.kind === 'ricochet') {
      const tailX = bullet.x - forwardX * 30
      const tailY = bullet.y - forwardY * 30
      renderer.setColor(WEAPON_PICKUP_ART.ricochet, 250)
      renderer.spark(bullet.x + forwardX * 5, bullet.y + forwardY * 5, tailX, tailY, 8.2, 0.94)
      if (this.qualityTier >= 2) {
        renderer.setWidth(2.4)
        renderer.setPackedColor(PACKED_WHITE, 240)
        renderer.neonPolygon(POLY_4, bullet.x, bullet.y, 5.2, bullet.angle, 0.96)
      } else {
        renderer.setPackedColor(PACKED_WHITE, 235)
        renderer.glowOrb(bullet.x, bullet.y, 6.5, 0.25, 0.95)
      }
      return
    }
    const tailX = bullet.x - forwardX * PROJECTILE_ART.overloadTail
    const tailY = bullet.y - forwardY * PROJECTILE_ART.overloadTail
    renderer.setColor(PROJECTILE_ART.overloadGlow, 248)
    renderer.spark(bullet.x + forwardX * 4, bullet.y + forwardY * 4, tailX, tailY, 9.5, 0.92)
    renderer.setColor(PROJECTILE_ART.overloadAccent, 210)
    renderer.glowOrb(bullet.x, bullet.y, 11, 0.5, 0.85)
  }

  private drawMissile(renderer: VectorRenderer, bullet: Bullet): void {
    const forwardX = Math.cos(bullet.angle)
    const forwardY = Math.sin(bullet.angle)
    const x = bullet.x
    const y = bullet.y
    if (this.frameOptions.aircraft) {
      this.fleet.missile(bullet)
      const tail = 14 + 3 * Math.sin(this.time * 46 + x * 0.37 + y * 0.73)
      renderer.setColor(this.era === PAPER ? COLORS.white : MISSILE_ART.flame, 235)
      renderer.spark(x - forwardX * 13, y - forwardY * 13, x - forwardX * (15 + tail), y - forwardY * (15 + tail), 6.8, 0.89)
      if (!this.compactArt) {
        renderer.setAlpha(94)
        renderer.spark(x - forwardX * 21, y - forwardY * 21, x - forwardX * (35 + tail), y - forwardY * (35 + tail), 4, 0.42)
      }
      return
    }
    const phase = (x * 0.37 + y * 0.73) % (Math.PI * 2)
    const flame = MISSILE_ART.flameLength + Math.sin(this.time * 46 + phase) * MISSILE_ART.flameFlicker
    const sideX = -forwardY
    const sideY = forwardX
    const sway = Math.sin(this.time * 31 + phase)
    renderer.setColor(MISSILE_ART.glow)
    const segments = MISSILE_ART.contrailSegments
    for (let index = 0; index < segments; index += 1) {
      const start = MISSILE_ART.contrailStart + MISSILE_ART.contrailSpan * index / segments
      const end = MISSILE_ART.contrailStart + MISSILE_ART.contrailSpan * (index + 1) / segments
      const swayStart = sway * MISSILE_ART.contrailSway * index / segments
      const swayEnd = sway * MISSILE_ART.contrailSway * (index + 1) / segments
      renderer.setAlpha(MISSILE_CONTRAIL_ALPHAS[index])
      renderer.spark(
        x - forwardX * start + sideX * swayStart, y - forwardY * start + sideY * swayStart,
        x - forwardX * end + sideX * swayEnd, y - forwardY * end + sideY * swayEnd,
        MISSILE_ART.contrailWidth * (1.8 - index * 0.35), 0.5
      )
    }
    renderer.setColor(MISSILE_ART.flame, 240)
    renderer.spark(
      x + forwardX * MISSILE_ART.flameBaseForward, y + forwardY * MISSILE_ART.flameBaseForward,
      x + forwardX * (MISSILE_ART.flameBaseForward - flame * 1.3), y + forwardY * (MISSILE_ART.flameBaseForward - flame * 1.3),
      6.8, 0.92
    )
    renderer.setColor(MISSILE_ART.hull, 250)
    renderer.setWidth(MISSILE_ART.hullStroke * 1.45)
    renderer.neonPolygon(MISSILE_HULL_FLAT, x, y, 1, bullet.angle, 0.85)
    renderer.setColor(MISSILE_ART.glow, 225)
    renderer.neonPolygon(MISSILE_FIN_PORT, x, y, 1, bullet.angle, 0.7)
    renderer.neonPolygon(MISSILE_FIN_STARBOARD, x, y, 1, bullet.angle, 0.7)
    renderer.setColor(MISSILE_ART.flameCore, 240)
    renderer.glowOrb(x + forwardX * (MISSILE_ART.noseForward - 1.6), y + forwardY * (MISSILE_ART.noseForward - 1.6), 5.5, 0.4, 0.95)
  }

  private renderEntities(renderer: VectorRenderer): void {
    if (this.world.state === 'title') return

    // 1. Opaque void cores for enemy Gravity Wells, Friendly Singularities & Boss Chassis (single alpha batch!).
    renderer.setBlendMode('alpha')
    const boss = this.world.expedition?.boss
    if (boss && this.frameOptions.aircraft) this.fleet.boss(boss, this.bossEra, this.world.elapsed)
    else if (boss) {
      drawBossOpaqueMasks(renderer, boss)
      drawBossMaterial(renderer, boss, this.bossEra, this.world.elapsed)
    }
    for (const enemy of this.world.enemies) {
      if (enemy.dead || enemy.kind !== 'blackhole') continue
      const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
      const radius = ENEMY_ART_RADIUS.blackhole * COMBAT_ART_SCALE * enemy.mass
      renderer.setColor(COLORS.background, Math.floor(spawnAlpha * 245))
      renderer.disc(enemy.x, enemy.y, radius * 0.74, 24)
    }
    for (const hole of this.world.singularities) {
      if (hole.dead) continue
      renderer.setColor('#070214', 245)
      renderer.disc(hole.x, hole.y, hole.radius * 0.9, 24)
    }
    for (const pickup of this.world.weaponPickups) {
      if (pickup.dead) continue
      this.drawWeaponPickupPlate(renderer, pickup)
    }

    // 2. All luminous vector geometry in additive mode -> crisp hot cores + full dual-level bloom!
    renderer.setBlendMode('additive')
    drawFlightEvent(renderer, this.world)
    if (boss) drawBoss(renderer, boss, this.world.elapsed, this.qualityTier, !!this.frameOptions.aircraft)
    for (const hole of this.world.singularities) if (!hole.dead) this.drawSingularity(renderer, hole)
    for (const mine of this.world.mines) if (!mine.dead) this.drawMine(renderer, mine)
    for (const turret of this.world.turrets) if (!turret.dead) this.drawTurret(renderer, turret)
    for (const enemy of this.world.enemies) {
      if (!enemy.dead && enemy.spawnTimer > 0) this.drawSpawnTelegraph(renderer, enemy)
    }
    for (const enemy of this.world.enemies) {
      if (enemy.dead) continue
      const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
      this.drawEnemy(renderer, enemy, spawnAlpha)
    }
    if (this.world.geoms.length) {
      const repairing = this.world.hullDamaged || !!this.world.build?.fault
      const salvage = !repairing && this.world.hasRefitAhead
      const glow = repairing ? COLORS.green : salvage ? BUILD_GOLD : GEOM_ART.glow
      const core = repairing || salvage ? glow : GEOM_ART.core
      renderer.setWidth(GEOM_ART.coreWidth * 1.35)
      for (const geom of this.world.geoms) if (!geom.dead) this.drawGeom(renderer, geom, glow, core)
    }
    for (const pickup of this.world.weaponPickups) if (!pickup.dead) this.drawWeaponPickup(renderer, pickup)
    for (const supply of this.world.supplies) if (!supply.dead) this.drawSupply(renderer, supply)
    for (const wing of this.world.wingmen) if (wing.life > 0) this.drawWingman(renderer, wing)
    for (const beacon of this.world.rescue) {
      this.drawAlly(renderer, beacon, true)
      renderer.setWidth(2.4)
      renderer.setColor(COLORS.gold, beacon.life < 3 ? 155 + 90 * Math.sin(this.time * 16) : 220)
      renderer.neonPolygon(POLY_6, beacon.x, beacon.y, 34, this.time, 0.9)
      renderer.shockRing(beacon.x, beacon.y, 48 + 8 * Math.sin(this.time * 5), 4, 0.65)
    }
    if (this.world.expedition?.boss && this.world.expedition.upgrades.chrono) {
      renderer.setColor('#77eaff', 85)
      renderer.shockRing(this.world.player.x, this.world.player.y, CHRONO_RADIUS, 2, 0.55)
    }
    for (const ally of this.world.allies) if (ally.life > 0) this.drawAlly(renderer, ally)
    this.drawSupport(renderer)
    if (this.world.player.alive) {
      this.drawPlayerShields(renderer)
      this.drawPlayer(renderer)
      if (this.world.aimTarget) this.drawAimReticle(renderer, this.world.aimTarget)
    }
  }

  private weaponPickupHoverY(pickup: WeaponPickup): number {
    return pickup.y + Math.sin(this.time * 4.5 + pickup.age * 2.2) * 3.5 * this.unitsPerCssPixel
  }

  private drawWeaponPickupPlate(renderer: VectorRenderer, pickup: WeaponPickup): void {
    const blink = pickup.life < 3 ? 0.35 + 0.65 * Math.abs(Math.sin(this.time * 18)) : 1
    const fade = (pickup.spawnTimer > 0 ? 1 - pickup.spawnTimer / 0.3 : 1) * blink
    const y = this.weaponPickupHoverY(pickup)
    const r = pickup.radius * 1.12
    // Solid circular collectible medallion plate so pickups never look like hollow wireframe enemies.
    renderer.setColor(WEAPON_PICKUP_STYLE.plateFill, Math.floor(fade * 238))
    renderer.disc(pickup.x, y, r, 16)
    renderer.setColor(WEAPON_PICKUP_STYLE.plateTint, Math.floor(fade * 215))
    renderer.disc(pickup.x, y, r * 0.82, 14)
  }

  private drawWeaponPickup(renderer: VectorRenderer, pickup: WeaponPickup): void {
    const scale = this.unitsPerCssPixel
    const blink = pickup.life < 3 ? 0.35 + 0.65 * Math.abs(Math.sin(this.time * 18)) : 1
    const fade = (pickup.spawnTimer > 0 ? 1 - pickup.spawnTimer / 0.3 : 1) * blink
    const color = WEAPON_PICKUP_ART[pickup.kind]
    const x = pickup.x
    const y = this.weaponPickupHoverY(pickup)
    const radius = pickup.radius
    const pulse = 1 + Math.sin(this.time * 6.5 + pickup.age * 2.5) * 0.08
    const alpha = Math.floor(fade * 250)

    // 1. Soft vertical golden loot-beacon pillar (immediately distinguishable from every enemy).
    renderer.setColor(WEAPON_PICKUP_STYLE.beaconLight, Math.floor(fade * 115))
    renderer.spark(x, y + radius * 0.55, x, y + radius * 2.55, radius * 0.72, 0.75)

    // 2. Warm pearl-gold circular collectible rim + weapon-tinted inner glow halo.
    renderer.setColor(WEAPON_PICKUP_STYLE.frameGold, Math.floor(fade * 225))
    renderer.shockRing(x, y, radius * 1.12, 4.6 * scale, 0.88)
    renderer.setColor(color, Math.floor(fade * 165))
    renderer.glowOrb(x, y, radius * 1.02, 0.25, 0.78)
    renderer.setColor(color, Math.floor(fade * 220))
    renderer.shockRing(x, y, radius * 0.84, 3.0 * scale, 0.8)

    // 3. Four friendly square corner "[ ]" supply-drop brackets gently breathing around the badge.
    const box = radius * 1.32 * pulse
    const leg = radius * 0.42
    renderer.setWidth(2.4 * scale)
    renderer.setColor(WEAPON_PICKUP_STYLE.bracketColor, Math.floor(fade * 235))
    renderer.neonSegment(x - box, y + box, x - box + leg, y + box, 0.9)
    renderer.neonSegment(x - box, y + box, x - box, y + box - leg, 0.9)
    renderer.neonSegment(x + box, y + box, x + box - leg, y + box, 0.9)
    renderer.neonSegment(x + box, y + box, x + box, y + box - leg, 0.9)
    renderer.neonSegment(x - box, y - box, x - box + leg, y - box, 0.9)
    renderer.neonSegment(x - box, y - box, x - box, y - box + leg, 0.9)
    renderer.neonSegment(x + box, y - box, x + box - leg, y - box, 0.9)
    renderer.neonSegment(x + box, y - box, x + box, y - box + leg, 0.9)

    // 4. Floating golden UPGRADE caret "▲" above the medallion so players spot friendly upgrades instantly.
    const caretY = y + radius * 1.56 + Math.sin(this.time * 8 + pickup.age) * 2.2 * scale
    const caretW = 5.4 * scale
    const caretH = 4.4 * scale
    renderer.setWidth(2.2 * scale)
    renderer.setColor(WEAPON_PICKUP_STYLE.frameGold, Math.floor(fade * 240))
    renderer.neonSegment(x - caretW, caretY, x, caretY + caretH, 0.95)
    renderer.neonSegment(x + caretW, caretY, x, caretY + caretH, 0.95)

    // 5. Crisp bold pure-white weapon emblem inside the solid medallion.
    renderer.setColor(COLORS.white, alpha)
    renderer.setWidth(2.8 * scale)
    if (pickup.kind === 'wingman') {
      renderer.neonPolygon(regularPolygon(3), x - 6.8 * scale, y - 1 * scale, 4.8 * scale, Math.PI * 0.5, 0.96)
      renderer.neonPolygon(regularPolygon(3), x + 6.8 * scale, y - 1 * scale, 4.8 * scale, Math.PI * 0.5, 0.96)
      renderer.glowOrb(x, y + 3.2 * scale, 4.4 * scale, 0.25, 0.98)
    } else if (pickup.kind === 'lightning') {
      renderer.neonPolyline(this.rotateFlat(LIGHTNING_ICON_FLAT, x, y, 0, 1.08 * scale), false, 0.98)
    } else if (pickup.kind === 'homing') {
      renderer.neonPolyline(this.rotateFlat(MISSILE_HULL_FLAT, x, y, Math.PI * 0.5, 0.78 * scale), true, 0.96)
    } else if (pickup.kind === 'split') {
      for (let i = 0; i < 6; i += 1) {
        const a = i * Math.PI / 3 + this.time * 1.4
        renderer.neonSegment(
          x + Math.cos(a) * 3.6 * scale, y + Math.sin(a) * 3.6 * scale,
          x + Math.cos(a) * 10.2 * scale, y + Math.sin(a) * 10.2 * scale,
          0.96
        )
      }
      renderer.glowOrb(x, y, 4.8 * scale, 0.4, 0.98)
    } else if (pickup.kind === 'ricochet') {
      renderer.neonPolyline(this.rotateFlat(RICOCHET_ICON_FLAT, x, y, 0, 1.08 * scale), false, 0.98)
    } else if (pickup.kind === 'shield') {
      renderer.neonPolyline(this.rotateFlat(SHIELD_ICON_FLAT, x, y, 0, scale), true, 0.98)
    } else {
      renderer.neonPolyline(this.rotateFlat(OVERLOAD_ICON_FLAT, x, y, 0, 0.92 * scale), false, 0.98)
    }
  }

  private drawWingman(renderer: VectorRenderer, wing: Wingman): void {
    const scale = this.unitsPerCssPixel
    const fx = Math.cos(wing.angle)
    const fy = Math.sin(wing.angle)
    const sx = -fy
    const sy = fx
    const blink = wing.life < 2 ? 0.45 + 0.55 * Math.abs(Math.sin(this.time * 16)) : 1
    const alpha = Math.floor(blink * 250)
    // The escorts keep the opening livery when the player inherits a boss hull.
    const fleet = this.frameOptions.aircraft
    // Subtle energy formation tether back to the main fighter
    if (this.world.player.alive) {
      renderer.setWidth(1.4 * scale)
      renderer.setColor(WEAPON_PICKUP_ART.wingman, Math.floor(blink * 68))
      renderer.neonSegment(this.world.player.x, this.world.player.y, wing.x, wing.y, 0.5)
    }
    if (fleet) {
      fleet.escort(wing.x, wing.y, wing.angle, this.eras.first, blink, 28 * scale)
      return
    }
    renderer.setColor(WEAPON_PICKUP_ART.wingman, Math.floor(blink * 170))
    renderer.glowOrb(wing.x - fx * 6 * scale, wing.y - fy * 6 * scale, 8 * scale, 0.35, 0.92)
    renderer.setWidth(3.2 * scale)
    renderer.setColor(COLORS.white, alpha)
    const noseX = wing.x + fx * 13 * scale
    const noseY = wing.y + fy * 13 * scale
    for (const side of [-1, 1]) {
      const wX = wing.x + fx * 2 * scale + sx * 8.5 * scale * side
      const wY = wing.y + fy * 2 * scale + sy * 8.5 * scale * side
      const tX = wing.x - fx * 8 * scale + sx * 4.5 * scale * side
      const tY = wing.y - fy * 8 * scale + sy * 4.5 * scale * side
      renderer.neonSegment(noseX, noseY, wX, wY, 0.92)
      renderer.neonSegment(wX, wY, tX, tY, 0.88)
    }
    renderer.setWidth(2.2 * scale)
    renderer.setColor(COLORS.gold, alpha)
    renderer.neonPolygon(regularPolygon(4), wing.x, wing.y, 4.8 * scale, wing.angle, 0.92)
  }

  private drawLightningArcs(renderer: VectorRenderer): void {
    const scale = this.unitsPerCssPixel
    for (const arc of this.world.lightningArcs) {
      const ratio = clamp(arc.life / arc.maxLife, 0, 1)
      const art = arc.primary ? LIGHTNING_ART.primary : LIGHTNING_ART.chain
      const fade = Math.min(1, ratio * 1.35)
      const widthScale = (0.76 + ratio * 0.24) * scale
      if (arc.primary && this.qualityTier >= 1) {
        renderer.setColor(LIGHTNING_ART.halo, Math.floor(fade * 110))
        renderer.setWidth(art.width * 1.8 * widthScale)
        renderer.neonPolyline(arc.points, false, 0.08)
      }
      renderer.setColor(art.color, Math.floor(fade * 230))
      renderer.setWidth(art.width * widthScale)
      renderer.neonPolyline(arc.points, false, 0.22)
      renderer.setColor(art.core, Math.floor(fade * fade * 248))
      renderer.setWidth(art.coreWidth * widthScale)
      renderer.neonPolyline(arc.points, false, 0.9)
      renderer.setColor(art.edge, Math.floor(ratio * 170))
      renderer.setWidth(art.width * 0.24 * scale)
      for (const branch of arc.branches) {
        renderer.neonPolyline(branch, false, 0.5)
      }
      if (arc.primary && ratio > 0.5) {
        const discharge = ratio * 2 - 1
        renderer.setColor(art.edge, Math.floor(discharge * 240))
        renderer.glowOrb(arc.points[0], arc.points[1], (10 + discharge * 8) * scale, discharge * 0.45, 0.98)
      }
    }
  }

  private renderWeaponGauge(renderer: VectorRenderer): void {
    const weapon = this.world.activeWeapon
    const label = this.labelOf('weapon')
    if (!weapon || !label.visible) return
    const scale = this.unitsPerCssPixel
    const color = WEAPON_PICKUP_ART[weapon]
    const ratio = clamp(this.world.weaponTimer / Math.max(0.1, this.world.weaponMaxTimer), 0, 1)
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

  private drawAimReticle(renderer: VectorRenderer, target: Vector): void {
    if (target === this.world.aimedSegment) {
      renderer.setWidth(2.2)
      renderer.setColor(COLORS.white, 245)
      renderer.neonPolygon(POLY_4, target.x, target.y, 13, 0, 0.88)
      return
    }
    const upgrades = this.world.expedition?.upgrades
    const distance = Math.hypot(target.x - this.world.player.x, target.y - this.world.player.y)
    const bonus = upgrades && ((upgrades.close && distance <= CLOSE_DISTANCE) || (upgrades.focus && distance >= FOCUS_DISTANCE))
    const r = (22 + Math.sin(this.time * 12) * 2.5) * this.unitsPerCssPixel
    const len = 7 * this.unitsPerCssPixel
    renderer.setWidth(2.6 * this.unitsPerCssPixel)
    renderer.setColor(bonus ? COLORS.gold : COLORS.cyan, bonus ? 225 : 135)
    for (let corner = 0; corner < 4; corner += 1) {
      const a = corner * Math.PI * 0.5 + this.time * 1.6
      const cx = target.x + Math.cos(a) * r
      const cy = target.y + Math.sin(a) * r
      const tx = -Math.sin(a) * len
      const ty = Math.cos(a) * len
      renderer.neonSegment(cx - tx * 0.5, cy - ty * 0.5, cx + tx * 0.5, cy + ty * 0.5, 0.65)
    }
  }

  private drawGeom(renderer: VectorRenderer, geom: Geom, glow: string, core: string): void {
    const blink = geom.life < 2 ? 0.35 + Math.abs(Math.sin(geom.phase * 2.2)) * 0.65 : 1
    const alpha = (blink * 245) | 0
    renderer.setColor(glow, (blink * 120) | 0)
    renderer.glowOrb(geom.x, geom.y, GEOM_ART.radius * 2.4, 0.35, 0.8)
    renderer.setColor(core, alpha)
    renderer.neonSquare(geom.x, geom.y, GEOM_ART.radius, geom.phase * 0.65, 0.52)
  }

  private renderHullWarning(renderer: VectorRenderer, danger: boolean): void {
    const title = this.labelOf('hullWarning')
    const hint = this.labelOf('repairHint')
    const { width, height, elapsed, hull, player } = this.world
    const age = elapsed - this.hullWarningAt
    title.visible = hint.visible = danger && age >= 0 && age < 2
    if (!title.visible) return

    if (age < 0.42) {
      renderer.setColor('#ff223d', (hull === 1 ? 50 : 38) * (1 - age / 0.42) ** 2)
      renderer.rectFill(-width / 2, -height / 2, width, height)
    }
    // Anchor the warning outside the boss and HUD. Only move it again if
    // the pilot flies underneath or a new obstruction enters its lane.
    const top = this.social.target.y - (this.labelOf('challenge').visible ? 118 : this.social.available ? 82 : 45)
    const boss = this.world.expedition?.boss
    const safeTop = Math.max(290, boss ? boss.y + 166 : 0)
    let y = this.hullWarningY
    if (y === null || Math.abs(player.y - y) < 100 || y > top || (y > 100 && y < safeTop)) {
      const bottom = -height * 0.265
      y = top >= safeTop && Math.abs(player.y - top) > 120 ? top
        : Math.abs(player.y - bottom) > 120 ? bottom : player.y + 135
      this.hullWarningY = y
    }
    const alpha = Math.min(1, (2 - age) / 0.4)
    title.opacity = hint.opacity = alpha
    title.x = hint.x = 26
    title.y = y + 17
    hint.y = y - 19
    title.setText(hull === 1 ? '危急 · 仅剩 1 点血量' : '血量过低 · 剩余 2 点')
    title.setColor('#fff2ef')
    hint.setText(this.world.repairDelay > 0 ? '拾取碎片，避开攻击后回血' : '拾取绿色碎片回血')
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

  private renderHullGauge(renderer: VectorRenderer): void {
    const label = this.labelOf('hull')
    if (!label.visible) return
    const { hull, maxHull, repairFragments } = this.world
    const gap = 4
    const width = (166 + gap) / maxHull - gap
    const x = label.x - label.config.width * 0.5
    const y = label.y - 21
    const filledColor = hull <= 2 ? COLORS.red : COLORS.green
    for (let segment = 0; segment < maxHull; segment++) {
      const left = x + segment * (width + gap)
      const pulse = segment < hull ? this.hullPulse : 0
      renderer.setColor(segment < hull ? filledColor : '#253441', 245)
      renderer.rectFill(left, y - pulse * 5, width, 8 + pulse * 5)
      if (segment === hull && repairFragments > 0 && hull > 0) {
        const waiting = repairFragments === HULL_REPAIR_COST
        renderer.setColor(waiting ? BUILD_GOLD : COLORS.green, 146)
        renderer.rectFill(left, y, width * repairFragments / HULL_REPAIR_COST, waiting ? 4 : 8)
      }
    }
    if (this.hullPulse > 0) {
      const p = this.world.player
      const unit = this.unitsPerCssPixel
      const offset = Math.max(30 * COMBAT_ART_SCALE, 26 * unit) + (1 - this.hullPulse) * 5 * unit
      renderer.setColor(COLORS.red, 90 + this.hullPulse * 165)
      renderer.setWidth(2.3 * unit)
      for (let sign = -1; sign <= 1; sign += 2) {
        const tip = p.x + sign * offset
        const outer = tip + sign * 5 * unit
        renderer.segment(outer, p.y + 7 * unit, tip, p.y)
        renderer.segment(outer, p.y - 7 * unit, tip, p.y)
      }
    }
  }

  private renderSalvageGauge(renderer: VectorRenderer): void {
    const label = this.labelOf('salvage')
    const build = this.world.build
    if (!label.visible || !build || (!build.fault && !this.world.hasRefitAhead)) return
    const width = 146
    const x = label.x + label.config.width * 0.5 - width
    const y = label.y - 20
    renderer.setColor('#554635', 235)
    renderer.rectFill(x, y, width, 4)
    if (build.fault) {
      renderer.setColor(COLORS.green, 245)
      renderer.rectFill(x, y, width * build.fault.collected / FIELD_REPAIR_COST, 4)
    } else if (build.salvage > 0) {
      renderer.setColor(BUILD_GOLD, this.world.hullDamaged ? 110 : 245)
      renderer.rectFill(x, y, width * Math.min(1, build.salvage / build.refitCost), 4)
    }
  }

  private drawPlayer(renderer: VectorRenderer): void {
    const player = this.world.player
    const build = this.world.build
    this.frameOptions.aircraft?.engines(renderer, player, build?.frame, this.world.elapsed)
    if (build?.core || build?.pod || build?.echoes.length) drawEvolution(renderer, this.world, build, this.unitsPerCssPixel)
    if (build?.frame) {
      renderer.setBlendMode('alpha')
      const slide = this.world.awaitingPilot ? -8 * (this.refitTimer / 0.35) ** 2 : 0
      this.flightArt.gunOffset = this.refitSystem === 0 ? slide : 0
      this.flightArt.armorOffset = this.refitSystem === 1 ? slide : 0
      this.flightArt.modOffset = this.refitSystem === 2 ? slide : 0
      if (build.fault) {
        const shift = -4 + 3 * Math.cos(this.world.elapsed * 18) - 20 * Math.max(0, 1 - build.fault.remaining / 0.4) ** 2
        if (build.fault.kind === 'fire') this.flightArt.gunOffset = shift
        if (build.fault.kind === 'armor') this.flightArt.armorOffset = shift
        if (build.fault.kind === 'mod') this.flightArt.modOffset = shift
      }
      this.flightArt.guardReady = build.guardReady
      this.flightArt.bank = build.slipBankTime > 0 ? build.slipSide * Math.sin(Math.PI * build.slipBankTime / SLIP_BANK_TIME) : 0
      this.flightArt.podAway = Boolean(build.pod)
      this.flightArt.muzzleFlash = build.muzzleFlash > 0
      this.frameOptions.aircraft?.player(player, build.frame, this.flightArt.bank)
      drawAirframe(renderer, player.x, player.y, player.angle, COMBAT_ART_SCALE,
        build.frame, build.fire, build.armor, build.plates, this.flightArt, build.mod, this.era, !!this.frameOptions.aircraft)
      renderer.setBlendMode('additive')
      const nearby = player.radius * 5
      if (this.world.incomingShots.some(b => !b.dead && (b.x - player.x) ** 2 + (b.y - player.y) ** 2 < nearby * nearby)) {
        renderer.setColor('#e8fffb', 224)
        renderer.setWidth(1.1 * this.unitsPerCssPixel)
        renderer.ring(player.x, player.y, player.radius)
      }
      return
    }
    if (this.frameOptions.aircraft) {
      this.fleet.player(player, null, 0)
      return
    }
    if (this.era <= PIXEL) {
      drawPixelPilot(renderer, player.x, player.y, player.angle, COMBAT_ART_SCALE, this.era === MONO, false)
      return
    }
    if (this.era === FACET) {
      const hull = this.rotateFlat(FIGHTER_OUTER_FLAT, player.x, player.y, player.angle, COMBAT_ART_SCALE)
      drawPilotFaces(renderer, hull)
      renderer.setColor(FIGHTER_HULL_COLOR, 207)
      renderer.setWidth(COMBAT_ART_SCALE)
      renderer.polyline(hull)
    } else {
      renderer.setColor(this.era === STARDUST ? '#b16aff' : FIGHTER_GLOW_COLOR, 95)
      renderer.glowOrb(player.x, player.y, 28 * COMBAT_ART_SCALE, 0.2, 0.6)
      renderer.setColor(this.era === STARDUST ? '#e4caff' : FIGHTER_HULL_COLOR, 255)
      this.drawPlayerPath(renderer, FIGHTER_OUTER_FLAT, FIGHTER_OUTER_STROKE, player, 0.92)
    }
    renderer.setColor(this.era === STARDUST ? BUILD_GOLD : FIGHTER_GLOW_COLOR, 245)
    this.drawPlayerPath(renderer, FIGHTER_INNER_FLAT, FIGHTER_INNER_STROKE, player, 0.95)
  }

  private drawPlayerPath(renderer: VectorRenderer, flat: readonly number[], stroke: number, player: { x: number; y: number; angle: number }, coreMix: number): void {
    renderer.setWidth(stroke * COMBAT_ART_SCALE)
    renderer.neonPolyline(this.rotateFlat(flat, player.x, player.y, player.angle, COMBAT_ART_SCALE), false, coreMix)
  }

  private rotateFlat(flat: readonly number[], x: number, y: number, angle: number, scale: number): number[] {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const output = this.pathScratch
    output.length = flat.length
    for (let index = 0; index < flat.length; index += 2) {
      const px = flat[index] * scale
      const py = flat[index + 1] * scale
      output[index] = x + px * cos - py * sin
      output[index + 1] = y + px * sin + py * cos
    }
    return output
  }

  private drawAlly(renderer: VectorRenderer, ally: Ally, atBeacon = false): void {
    const forwardX = Math.cos(ally.angle)
    const forwardY = Math.sin(ally.angle)
    const fleet = this.frameOptions.aircraft
    if (fleet) {
      // Rescue beacons count down until pickup. Rescued allies then live to
      // sector end, keeping the same hull even as they leave the beacon.
      const rescued = atBeacon || ally.life === Infinity
      const collecting = ally.role === 'collector'
      fleet.escort(ally.x, ally.y, ally.angle, rescued ? this.eras.first : this.era, 1, rescued ? 46 : 32,
        collecting ? 'relay' : 'starter')
      if (collecting) {
        const pulse = 1 + Math.sin(this.time * 10 + ally.phase) * 0.12
        renderer.setColor(ALLY_ART.collectorGlow, 195)
        renderer.shockRing(ally.x, ally.y, (rescued ? 23 : 16) * pulse, 4, 0.82)
      } else {
        const aft = rescued ? 16 : 11
        renderer.setColor(ALLY_ART.glow, 214)
        renderer.spark(ally.x - forwardX * aft, ally.y - forwardY * aft,
          ally.x - forwardX * (aft + 9), ally.y - forwardY * (aft + 9), 4, 0.78)
      }
      return
    }
    const sideX = -forwardY
    const sideY = forwardX
    if (ally.role === 'collector') {
      // GW3 Collector Drone: neon-lime winged diamond with magnetic vacuum ring.
      const pulse = 1 + Math.sin(this.time * 10 + ally.phase) * 0.14
      renderer.setColor(ALLY_ART.collectorGlow, 155)
      renderer.shockRing(ally.x, ally.y, 13 * pulse, 5, 0.78)
      renderer.setWidth(ALLY_ART.coreWidth * 1.35)
      renderer.setColor(ALLY_ART.collectorCore, 250)
      renderer.neonPolygon(regularPolygon(4), ally.x, ally.y, 10.5, ally.angle, 0.9)
      renderer.setColor(ALLY_ART.collectorGlow, 225)
      renderer.glowOrb(ally.x, ally.y, 8, 0.45, 0.95)
      return
    }
    // Attack drone: electric-cyan escort chevron.
    renderer.setColor(ALLY_ART.glow, 180)
    renderer.shockRing(ally.x, ally.y, ALLY_ART.coreRadius, 5, 0.85)
    renderer.setWidth(ALLY_ART.coreWidth * 1.45)
    renderer.setColor(ALLY_ART.core, 255)
    const noseX = ally.x + forwardX * ALLY_ART.nose
    const noseY = ally.y + forwardY * ALLY_ART.nose
    for (let side = -1; side <= 1; side += 2) {
      const wingX = ally.x + forwardX * ALLY_ART.wingForward + sideX * ALLY_ART.wingSide * side
      const wingY = ally.y + forwardY * ALLY_ART.wingForward + sideY * ALLY_ART.wingSide * side
      const tailX = ally.x + forwardX * ALLY_ART.tailForward + sideX * ALLY_ART.tailSide * side
      const tailY = ally.y + forwardY * ALLY_ART.tailForward + sideY * ALLY_ART.tailSide * side
      renderer.neonSegment(noseX, noseY, wingX, wingY, 0.88)
      renderer.neonSegment(wingX, wingY, tailX, tailY, 0.88)
    }
  }

  private drawTurret(renderer: VectorRenderer, turret: Turret): void {
    const scale = this.unitsPerCssPixel
    const r = SUPPORT_ART.turretRadius * scale
    const fade = turret.life < 1.5 ? 0.45 + 0.55 * Math.abs(Math.sin(this.time * 16)) : 1
    const alpha = Math.floor(fade * 245)
    const fx = Math.cos(turret.angle)
    const fy = Math.sin(turret.angle)
    const sx = -fy
    const sy = fx
    // Pulsing radar field + remaining duration arc.
    const radar = ((this.time * 1.4) % 1)
    renderer.setColor(SUPER_EVENT_ART.turret, Math.floor((1 - radar) * 115 * fade))
    renderer.shockRing(turret.x, turret.y, r * (1.2 + radar * 2.1), 5 * scale, 0.55)
    // Rotating hexagonal turret chassis.
    renderer.setWidth(3.4 * scale)
    renderer.setColor(SUPER_EVENT_ART.turret, alpha)
    renderer.neonPolygon(regularPolygon(6), turret.x, turret.y, r, this.time * 0.7, 0.82)
    renderer.setWidth(2.6 * scale)
    renderer.setColor(COLORS.white, Math.floor(fade * 215))
    renderer.neonArc(turret.x, turret.y, r * 1.24, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 2 * clamp(turret.life / turret.maxLife, 0, 1), 0.88)
    // Twin parallel plasma barrels aimed at turret.angle.
    renderer.setWidth(4.2 * scale)
    renderer.setColor(COLORS.white, alpha)
    for (const side of [-1, 1]) {
      const ox = sx * 5.2 * scale * side
      const oy = sy * 5.2 * scale * side
      renderer.neonSegment(turret.x + ox, turret.y + oy, turret.x + ox + fx * r * 1.38, turret.y + oy + fy * r * 1.38, 0.96)
    }
    renderer.setColor(SUPER_EVENT_ART.turret, alpha)
    renderer.glowOrb(turret.x, turret.y, 9 * scale, 0.4, 0.95)
  }

  private drawMine(renderer: VectorRenderer, mine: Mine): void {
    const scale = this.unitsPerCssPixel
    const armed = mine.armTimer <= 0
    const chaining = mine.chainDelay > 0
    const pulse = 0.75 + 0.25 * Math.sin(mine.phase * 2.2)
    const r = mine.radius * (chaining ? 1.3 : 1)
    const color = chaining ? COLORS.white : SUPER_EVENT_ART.mines
    // Subtle proximity sensor ring.
    if (armed) {
      renderer.setColor(SUPER_EVENT_ART.mines, Math.floor(34 + pulse * 36))
      renderer.shockRing(mine.x, mine.y, mine.triggerRadius, 3.8 * scale, 0.45)
    }
    // 6-spiked geometric star-mine body.
    renderer.setWidth(3.2 * scale)
    renderer.setColor(color, armed ? 245 : 140)
    renderer.neonPolygon(regularPolygon(6), mine.x, mine.y, r * 0.72, mine.phase * 0.35, 0.88)
    for (let i = 0; i < 6; i += 1) {
      const a = mine.phase * 0.35 + i * Math.PI / 3
      renderer.neonSegment(
        mine.x + Math.cos(a) * r * 0.52, mine.y + Math.sin(a) * r * 0.52,
        mine.x + Math.cos(a) * r * 1.32, mine.y + Math.sin(a) * r * 1.32,
        0.92
      )
    }
    renderer.setColor(chaining ? COLORS.white : COLORS.cyan, Math.floor(175 + pulse * 80))
    renderer.glowOrb(mine.x, mine.y, r * 0.85, 0.45, 0.95)
  }

  private drawSingularity(renderer: VectorRenderer, hole: FriendlySingularity): void {
    const scale = this.unitsPerCssPixel
    const fade = Math.min(1, hole.life / 0.45)
    const pulse = Math.sin(this.time * 11) * 3 * scale
    const r = hole.radius
    renderer.setColor(SUPER_EVENT_ART.singularity, Math.floor(fade * 245))
    renderer.shockRing(hole.x, hole.y, r + pulse, 11 * scale, 0.88)
    renderer.setColor(COLORS.cyan, Math.floor(fade * 195))
    renderer.shockRing(hole.x, hole.y, r * 1.38 - pulse * 0.6, 7 * scale, 0.72)
    renderer.setWidth(3.6 * scale)
    renderer.setColor(COLORS.white, Math.floor(fade * 235))
    renderer.neonArc(hole.x, hole.y, r * 0.62, hole.angle, hole.angle + Math.PI * 1.35, 0.92)
    renderer.setColor(COLORS.cyan, Math.floor(fade * 210))
    renderer.neonArc(hole.x, hole.y, r * 0.94, -hole.angle * 1.3, -hole.angle * 1.3 + Math.PI * 1.05, 0.84)
  }

  private drawSupply(renderer: VectorRenderer, supply: Supply): void {
    const alpha = supply.spawnTimer > 0 ? 1 - supply.spawnTimer / 0.6 : 1
    const rotation = this.time * -1.1
    const scale = this.unitsPerCssPixel
    const radius = SUPER_WEAPON_ART.radius * scale
    const color = SUPER_EVENT_ART[supply.effect]
    // Canonical GW3 rotating nested-octagon Prism Core.
    renderer.setColor(color, Math.floor(alpha * 240))
    renderer.shockRing(supply.x, supply.y, radius + SUPER_WEAPON_ART.shellPadding * scale, 8 * scale, 0.82)
    renderer.setWidth(SUPER_WEAPON_ART.coreWidth * 1.45 * scale)
    renderer.neonPolygon(regularPolygon(8), supply.x, supply.y, radius, rotation, 0.84)
    renderer.setWidth(SUPER_WEAPON_ART.coreWidth * 1.05 * scale)
    renderer.neonPolygon(regularPolygon(4), supply.x, supply.y, radius * 0.78, -rotation * 1.35, 0.72)
    renderer.setColor(SUPER_WEAPON_ART.icon, Math.floor(alpha * 255))
    renderer.setWidth(2.8 * scale)
    if (supply.effect === 'turret') {
      renderer.neonPolygon(regularPolygon(6), supply.x, supply.y, 7.5 * scale, 0, 0.9)
      renderer.neonSegment(supply.x - 2.5 * scale, supply.y, supply.x - 2.5 * scale, supply.y + 12 * scale, 0.95)
      renderer.neonSegment(supply.x + 2.5 * scale, supply.y, supply.x + 2.5 * scale, supply.y + 12 * scale, 0.95)
    } else if (supply.effect === 'homing') {
      renderer.neonPolyline(this.rotateFlat(MISSILE_HULL_FLAT, supply.x, supply.y, Math.PI / 2, 0.8 * scale), true, 0.9)
    } else if (supply.effect === 'mines') {
      for (let spoke = 0; spoke < 6; spoke += 1) {
        const spokeAngle = rotation + spoke * Math.PI / 3
        renderer.neonSegment(
          supply.x + Math.cos(spokeAngle) * 3 * scale, supply.y + Math.sin(spokeAngle) * 3 * scale,
          supply.x + Math.cos(spokeAngle) * 11 * scale, supply.y + Math.sin(spokeAngle) * 11 * scale,
          0.92
        )
      }
      renderer.glowOrb(supply.x, supply.y, 5 * scale, 0.4, 0.95)
    } else if (supply.effect === 'singularity') {
      renderer.shockRing(supply.x, supply.y, 8 * scale, 4.5 * scale, 0.92)
      renderer.neonArc(supply.x, supply.y, 11.5 * scale, rotation * 2, rotation * 2 + Math.PI * 1.2, 0.88)
    } else if (supply.effect === 'drone') {
      renderer.neonPolygon(regularPolygon(3), supply.x - 5.5 * scale, supply.y, 5.2 * scale, Math.PI / 2, 0.9)
      renderer.neonPolygon(regularPolygon(4), supply.x + 5.5 * scale, supply.y, 5.2 * scale, 0, 0.9)
    } else if (supply.effect === 'overload') {
      renderer.neonPolyline(this.rotateFlat(OVERLOAD_ICON_FLAT, supply.x, supply.y, 0, scale), false, 0.92)
    } else {
      renderer.neonPolygon(regularPolygon(6), supply.x, supply.y, 10 * scale, Math.PI / 6, 0.9)
    }
    for (let index = 0; index < supply.maxHealth; index += 1) {
      const angle = index / supply.maxHealth * Math.PI * 2 - Math.PI * 0.5
      renderer.setColor(SUPER_WEAPON_ART.icon, index < supply.health ? 255 : 48)
      renderer.glowOrb(
        supply.x + Math.cos(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale),
        supply.y + Math.sin(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale),
        SUPER_WEAPON_ART.durabilityRadius * 2.2 * scale, 0, 0.95
      )
    }
  }

  private drawSupport(renderer: VectorRenderer): void {
    const world = this.world
    if (world.shieldCharges <= 0 || !world.player.alive) return
    const scale = this.unitsPerCssPixel
    const alpha = world.superTimer < 2 ? 155 + Math.sin(this.time * 18) * 65 : 235
    const radius = SUPPORT_ART.shieldRadius * scale
    renderer.setColor(SUPER_EVENT_ART.shield, 130)
    renderer.shockRing(world.player.x, world.player.y, radius, 6 * scale, 0.6)
    for (let arc = 0; arc < 3; arc += 1) {
      const start = this.time * 2.1 + arc * Math.PI * 2 / 3
      const points = this.pathScratch
      points.length = 0
      for (let step = 0; step <= 12; step += 1) {
        const angle = start + step / 12 * 1.6
        const jitter = Math.sin(step * 2.7 + Math.floor(this.time * 24) * 1.9 + arc) * 1.5 * scale
        points.push(world.player.x + Math.cos(angle) * (radius + jitter), world.player.y + Math.sin(angle) * (radius + jitter))
      }
      renderer.setColor('#a8ffdc', Math.floor(alpha))
      renderer.setWidth(SUPPORT_ART.shieldStroke * 1.5 * scale)
      renderer.neonPolyline(points, false, 0.9)
    }
  }

  private drawPlayerShields(renderer: VectorRenderer): void {
    const { player, pickupShieldHits } = this.world
    // Signal hit protection without making the ship disappear between frames.
    if (player.invulnerable > 0 && !this.world.awaitingPilot) {
      renderer.setColor(COLORS.cyan, 90 + 65 * Math.sin(this.world.elapsed * 12))
      renderer.setWidth(1.35 * this.unitsPerCssPixel)
      renderer.ring(player.x, player.y, player.radius * 2.4, 14)
    }
    if (pickupShieldHits === 0) return
    const scale = this.unitsPerCssPixel
    const radius = SUPPORT_ART.shieldRadius * scale
    renderer.setColor(WEAPON_PICKUP_ART.shield, 75)
    renderer.shockRing(player.x, player.y, radius, 4 * scale, 0.7)
    renderer.setColor(WEAPON_PICKUP_ART.shield, 235)
    renderer.setWidth(2.6 * scale)
    for (let index = 0; index < pickupShieldHits; index += 1) {
      const start = this.time * 1.4 + index * Math.PI
      renderer.neonArc(player.x, player.y, radius, start, start + Math.PI * 0.85, 0.94)
    }
  }

  private drawSpawnTelegraph(renderer: VectorRenderer, enemy: Enemy): void {
    const progress = clamp(1 - enemy.spawnTimer / Math.max(0.01, enemy.spawnGrace), 0, 1)
    const color = this.world.enemyColor(enemy.kind)
    // Shrinking wireframe warp-in echo!
    renderer.setColor(color, Math.floor((1 - progress) * 180))
    renderer.shockRing(enemy.x, enemy.y, enemy.radius * (4.8 - progress * 3.5), 6.5, 0.68)
    // Canonical GW2 Rocket Wall Sweep laser warning trajectory!
    if (enemy.kind === 'rocket') {
      const fx = Math.cos(enemy.angle)
      const fy = Math.sin(enemy.angle)
      const beamLen = Math.max(this.world.width, this.world.height) * 0.65
      renderer.setWidth(2.6 * this.unitsPerCssPixel)
      renderer.setColor(COLORS.orange, Math.floor((0.35 + 0.65 * Math.sin(this.time * 36)) * (1 - progress) * 185))
      renderer.neonSegment(enemy.x, enemy.y, enemy.x + fx * beamLen, enemy.y + fy * beamLen, 0.5)
    }
  }

  private drawEnemy(renderer: VectorRenderer, enemy: Enemy, alpha: number): void {
    const flashing = enemy.hitFlash > 0.035
    const packedColor = flashing ? PACKED_WHITE : enemy.mutated ? PACKED_MUTATED : PACKED_ENEMY_COLORS[enemy.kind]
    const radius = ENEMY_ART_RADIUS[enemy.kind] * COMBAT_ART_SCALE * enemy.childScale * (enemy.kind === 'blackhole' ? enemy.mass : 1)
    const alphaValue = (alpha * 252) | 0
    const stroke = (STROKES.enemyMain + enemy.hitFlash * 8) * COMBAT_ART_SCALE
    const coreMix = flashing ? 0.98 : 0.82
    renderer.setWidth(stroke)
    renderer.setPackedColor(packedColor, alphaValue)

    const fleet = this.frameOptions.aircraft
    if (fleet) fleet.enemy(enemy, radius, alpha)
    if (fleet && enemy.kind !== 'snake' && enemy.kind !== 'blackhole' && enemy.kind !== 'proton' && enemy.kind !== 'rocket' && enemy.kind !== 'repulsar') {
      if (enemy.kind === 'pouncer' && enemy.age % 2.4 > 1.25) {
        renderer.neonPolygon(POLY_4, enemy.x, enemy.y, radius * (1.6 + 0.22 * Math.sin(enemy.age * 30)), enemy.angle, 0.84)
      }
    } else if (!fleet && this.era <= PIXEL && drawPixelEnemy(renderer, enemy, radius, packedColor, alphaValue, this.era === MONO, this.compactArt)) {
      // Keep the shared mutation and armor markings below.
    } else if (this.era === FACET && (enemy.kind === 'grunt' || enemy.kind === 'spinner' || enemy.kind === 'weaver')) {
      const angle = enemy.kind === 'grunt' ? 0 : enemy.kind === 'weaver' ? Math.PI / 4 : enemy.angle
      renderer.neonSquare(enemy.x, enemy.y, radius, angle, coreMix)
      gemstone(renderer, enemy.x, enemy.y, radius, angle, 4, packedColor, alphaValue)
      if (enemy.kind === 'spinner') {
        renderer.setPackedColor(packedColor, alphaValue)
        const dx = Math.cos(angle)*radius, dy = Math.sin(angle)*radius
        renderer.setWidth(stroke * 0.65)
        renderer.segment(enemy.x - dx, enemy.y - dy, enemy.x + dx, enemy.y + dy)
        renderer.segment(enemy.x + dy, enemy.y - dx, enemy.x - dy, enemy.y + dx)
      }
    } else if (enemy.kind === 'flanker' || enemy.kind === 'interceptor' || enemy.kind === 'pouncer') {
      const charging = enemy.kind === 'pouncer' && enemy.age % 2.4 > 1.25
      const shape = enemy.kind === 'flanker' ? POLY_6 : enemy.kind === 'interceptor' ? POLY_3 : POLY_4
      renderer.neonPolygon(shape, enemy.x, enemy.y, radius, enemy.angle, 0.94)
      renderer.neonPolygon(POLY_3, enemy.x, enemy.y, radius * 0.55, enemy.angle, 0.92)
      if (charging) renderer.neonPolygon(POLY_4, enemy.x, enemy.y, radius * (1.6 + 0.22 * Math.sin(enemy.age * 30)), enemy.angle, 0.84)
    } else if (enemy.kind === 'wanderer') {
      // Canonical GW Violet 4-Blade Pinwheel (2 trig calls total instead of 32!).
      let cx = Math.cos(enemy.angle)
      let cy = Math.sin(enemy.angle)
      const path = this.pathScratch
      path.length = 8
      for (let arm = 0; arm < 4; arm += 1) {
        // sideAngle = angle - PI/2 -> (cy, -cx)
        const sx = cy
        const sy = -cx
        path[0] = enemy.x + cx * 2
        path[1] = enemy.y + cy * 2
        path[2] = enemy.x + (cx * 0.45 + sx * 0.36) * radius
        path[3] = enemy.y + (cy * 0.45 + sy * 0.36) * radius
        path[4] = enemy.x + (cx * 1.04 + sx * 0.12) * radius
        path[5] = enemy.y + (cy * 1.04 + sy * 0.12) * radius
        path[6] = enemy.x + (cx * 0.58 - sx * 0.22) * radius
        path[7] = enemy.y + (cy * 0.58 - sy * 0.22) * radius
        renderer.neonPolyline(path, false, coreMix)
        const nextCx = -cy
        cy = cx
        cx = nextCx
      }
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.42, 0.35, 0.95)
    } else if (enemy.kind === 'grunt') {
      const squish = Math.sin(this.time * 7.5 + enemy.phase) * 0.14
      const rx = radius * (1 + squish)
      const ry = radius * (1 - squish)
      renderer.neonDiamond(enemy.x, enemy.y, rx, ry, coreMix)
      renderer.setPackedColor(packedColor, (alphaValue * 0.55) | 0)
      renderer.setWidth(stroke * 0.62)
      renderer.neonDiamond(enemy.x, enemy.y, rx * 0.5, ry * 0.5, 0.65)
    } else if (enemy.kind === 'weaver') {
      const rot = Math.PI * 0.25 + Math.sin(enemy.age * 2.4) * 0.14
      renderer.neonSquare(enemy.x, enemy.y, radius, rot, coreMix)
      renderer.setWidth(stroke * 0.68)
      renderer.neonSquare(enemy.x, enemy.y, radius * 0.58, rot + Math.PI * 0.25, 0.78)
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.34, 0.3, 0.92)
    } else if (enemy.kind === 'spinner') {
      renderer.neonSquare(enemy.x, enemy.y, radius, enemy.angle, coreMix)
      const diagonalX = Math.cos(enemy.angle) * radius
      const diagonalY = Math.sin(enemy.angle) * radius
      renderer.setWidth(stroke * 0.76)
      renderer.neonSegment(enemy.x - diagonalX, enemy.y - diagonalY, enemy.x + diagonalX, enemy.y + diagonalY, 0.88)
      renderer.neonSegment(enemy.x + diagonalY, enemy.y - diagonalX, enemy.x - diagonalY, enemy.y + diagonalX, 0.88)
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.36, 0.35, 0.95)
    } else if (enemy.kind === 'snake') {
      const segColor = PACKED_ENEMY_COLORS.snake
      const segLen = enemy.segments.length
      const segStroke = stroke * 0.82
      renderer.setWidth(segStroke)
      for (let index = segLen - 1; index >= 0; index -= 1) {
        const segment = enemy.segments[index]
        const segmentRadius = snakeSegmentRadius(segLen, index)
        renderer.setPackedColor(segColor, (alphaValue * (0.58 + (segLen - index) / segLen * 0.42)) | 0)
        renderer.neonSquare(segment.x, segment.y, segmentRadius, segment.angle + Math.PI * 0.25, 0.76)
      }
      renderer.setWidth(stroke * 1.15)
      renderer.setPackedColor(flashing ? PACKED_WHITE : PACKED_CYAN, alphaValue)
      if (!fleet) renderer.neonTriangle(enemy.x, enemy.y, radius, enemy.angle, 0.94)
    } else if (enemy.kind === 'rocket') {
      const fx = Math.cos(enemy.angle)
      const fy = Math.sin(enemy.angle)
      if (enemy.spawnTimer <= 0) {
        const jet = radius * (1.7 + Math.sin(this.time * 52 + enemy.phase) * 0.45)
        renderer.setPackedColor(PACKED_GOLD, alphaValue)
        renderer.spark(enemy.x - fx * radius * 0.65, enemy.y - fy * radius * 0.65, enemy.x - fx * (radius * 0.65 + jet), enemy.y - fy * (radius * 0.65 + jet), 7.5, 0.94)
      }
      renderer.setPackedColor(packedColor, alphaValue)
      if (!fleet) renderer.neonPolygon(ROCKET_HULL_FLAT, enemy.x, enemy.y, radius, enemy.angle, coreMix)
      renderer.setPackedColor(PACKED_WHITE, (alphaValue * 0.9) | 0)
      renderer.glowOrb(enemy.x + fx * radius * 0.7, enemy.y + fy * radius * 0.7, radius * 0.38, 0.35, 0.96)
    } else if (enemy.kind === 'mutator') {
      // Precomputed 10-gon unit table + angle-addition jitter recurrence (4 trig calls total instead of 30!).
      const points = this.pathScratch
      points.length = 20
      const cosA = Math.cos(enemy.angle)
      const sinA = Math.sin(enemy.angle)
      const jitterTick = (this.time * 18) | 0
      const jPhase = jitterTick * 2.3 + enemy.phase
      let jSin = Math.sin(jPhase)
      let jCos = Math.cos(jPhase)
      for (let i = 0; i < 10; i += 1) {
        const uc = MUTATOR_UNIT_COS[i]
        const us = MUTATOR_UNIT_SIN[i]
        const rx = uc * cosA - us * sinA
        const ry = uc * sinA + us * cosA
        const rr = radius * (((i & 1) === 0 ? 1.16 : 0.52) + jSin * 0.16)
        points[i * 2] = enemy.x + rx * rr
        points[i * 2 + 1] = enemy.y + ry * rr
        const nextSin = jSin * MUTATOR_JITTER_COS_STEP + jCos * MUTATOR_JITTER_SIN_STEP
        jCos = jCos * MUTATOR_JITTER_COS_STEP - jSin * MUTATOR_JITTER_SIN_STEP
        jSin = nextSin
      }
      renderer.neonPolyline(points, true, coreMix)
      renderer.setPackedColor(PACKED_CYAN, (alphaValue * 0.85) | 0)
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.55, 0.6, 0.96)
    } else if (enemy.kind === 'proton') {
      const spin = this.time * 12 + enemy.phase
      renderer.setPackedColor(packedColor, alphaValue)
      renderer.glowOrb(enemy.x, enemy.y, radius * 1.75, 0.75, 0.94)
      renderer.neonSquare(enemy.x, enemy.y, radius, spin, 0.9)
    } else if (enemy.kind === 'repulsar') {
      if (!fleet) {
        renderer.neonPolygon(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, radius, enemy.angle, coreMix)
        renderer.setWidth(stroke * 0.68)
        renderer.neonPolygon(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, radius * 0.56, enemy.angle, 0.65)
      }
      if (enemy.shieldHits > 0) {
        const shieldRadius = radius * 1.18
        const halfArc = REPULSAR_SHIELD_ART.arcHalfAngle
        renderer.setWidth(stroke * 1.25)
        renderer.setPackedColor(PACKED_REPULSAR_SHIELD, alphaValue)
        renderer.neonArc(enemy.x, enemy.y, shieldRadius, enemy.angle - halfArc, enemy.angle + halfArc, 0.95)
        renderer.setWidth(stroke * 0.65)
        renderer.setPackedColor(PACKED_REPULSAR_CORE, (alphaValue * 0.85) | 0)
        renderer.neonArc(enemy.x, enemy.y, shieldRadius * 1.14, enemy.angle - halfArc * 0.78, enemy.angle + halfArc * 0.78, 0.9)
      }
    } else {
      const baseColor = enemy.mutated ? MUTATED_ART.color : this.world.enemyColor(enemy.kind)
      const colorHex = flashing ? COLORS.white : baseColor
      const danger = clamp((enemy.mass - 1) / (BLACKHOLE_ERUPT_MASS - 1), 0, 1)
      const pulse = Math.sin(this.time * (enemy.awake ? 7 + danger * 10 : 3) + enemy.phase) * (2.5 + danger * 4)
      const ringColor = danger > 0.65 ? COLORS.gold : enemy.awake ? colorHex : '#b03055'
      renderer.setColor(ringColor, Math.floor(alpha * (enemy.awake ? 245 : 155)))
      renderer.shockRing(enemy.x, enemy.y, radius + pulse, 10 + danger * 8, 0.72 + danger * 0.25)
      if (enemy.awake) {
        renderer.setColor(COLORS.orange, Math.floor(alpha * (145 + danger * 95)))
        renderer.shockRing(enemy.x, enemy.y, radius * 1.28 + pulse * 0.7, 7 + danger * 5, 0.65)
        renderer.setWidth(stroke * 0.9)
        renderer.setColor(danger > 0.5 ? COLORS.white : colorHex, Math.floor(alpha * 210))
        renderer.neonArc(enemy.x, enemy.y, radius * 0.56, -this.time * 3.4, -this.time * 3.4 + Math.PI * 1.35, 0.85)
        renderer.neonArc(enemy.x, enemy.y, radius * 0.88, this.time * 2.2, this.time * 2.2 + Math.PI * 0.85, 0.75)
      }
    }

    // Mutated Biohazard Aura (pulsing crimson-orange halo + 3 spinning hazard ticks!)
    if (enemy.mutated) {
      const auraR = radius * MUTATED_ART.ringScale * (1 + Math.sin(this.time * 14 + enemy.phase) * 0.08)
      renderer.setColor(MUTATED_ART.accent, Math.floor(alpha * 220))
      renderer.shockRing(enemy.x, enemy.y, auraR, 5.5, 0.85)
      renderer.setWidth(stroke * 0.75)
      for (let tick = 0; tick < 3; tick += 1) {
        const a = this.time * 6 + tick * Math.PI * 2 / 3
        renderer.neonSegment(
          enemy.x + Math.cos(a) * auraR * 0.82, enemy.y + Math.sin(a) * auraR * 0.82,
          enemy.x + Math.cos(a) * auraR * 1.22, enemy.y + Math.sin(a) * auraR * 1.22,
          0.92
        )
      }
    }
    if (enemy.armored) this.drawEnemyArmor(renderer, enemy, radius, alpha)
  }

  private drawEnemyArmor(renderer: VectorRenderer, enemy: Enemy, radius: number, alpha: number): void {
    const art = ENEMY_ARMOR_ART
    const pulse = 1 + Math.sin(enemy.age * art.pulseSpeed + enemy.phase) * art.pulseDepth
    const shieldRadius = radius * art.radiusScale * pulse
    renderer.setColor(enemy.hitFlash > 0.035 ? COLORS.white : art.color, Math.floor(alpha * 195))
    renderer.shockRing(enemy.x, enemy.y, shieldRadius, 6, 0.72)
    renderer.setWidth(art.healthWidth * 1.4)
    const start = Math.PI * 0.5
    renderer.neonArc(enemy.x, enemy.y, shieldRadius + 4, start, start + Math.PI * 2 * clamp(enemy.health / enemy.maxHealth, 0, 1), 0.9)
  }

  private renderControls(renderer: VectorRenderer): void {
    if (this.world.expedition?.choosing) return
    if (this.world.state !== 'playing' || this.world.inDeathPause) return
    const scale = this.touchControls.unitsPerPixel
    const defaultY = -this.world.height * 0.5 + TOUCH.defaultBottom * scale
    const heading = this.world.hasFireHeading ? this.world.fireHeading : null
    this.drawStick(renderer, this.leftStick, 0, defaultY, COLORS.cyan, heading, scale)
  }

  private drawStick(renderer: VectorRenderer, stick: StickState, defaultX: number, defaultY: number, hex: string, heading: number | null, scale: number): void {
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

  private refitCards(build: AirframeBuild) {
    if (!build.frame) return FIRST_REFIT_CARDS
    return this.world.height / 2 - Math.max(this.safeTop, this.menuBottomWorld) < 440
      ? COMPACT_REFIT_CARDS : SYSTEM_REFIT_CARDS
  }

  private renderHangar(r: VectorRenderer): void {
    r.setColor('#081721', 255)
    r.rectFill(-this.world.width/2, -this.world.height/2, this.world.width, this.world.height)
    r.setWidth(1)
    r.setColor('#294653', 98)
    const halfH = this.world.height / 2
    for (let offset = -288; offset <= 288; offset += 96) r.segment(offset, -halfH, offset, halfH)
    for (let y = Math.floor(-halfH / 96) * 96; y < halfH; y += 96) r.segment(-360, y, 360, y)
  }

  private renderRefitCards(r: VectorRenderer): void {
    const b = this.world.build!
    // Three lit tracks show how many stops are left, including this one.
    const trackY = this.labelOf('refitTitle').y + 42
    for (let step = 0; step < 3; step++) {
      r.setColor(step < b.refits ? BUILD_TEAL : step === b.refits ? BUILD_GOLD : '#324954', 245)
      r.rectFill((step - 1) * 56 - 23, trackY, 46, 4)
    }
    const cards = this.refitCards(b)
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
    const fleet = this.frameOptions.aircraft
    if (fleet) fleet.begin(r.layerBreak(), this.era, null, true)
    for (const [i, card] of cards.entries()) {
      previewFrame(r, b, i, -card.width / 2 + 84, card.y, card.height, this.time, fleet)
    }
  }

  private renderModeCards(renderer: VectorRenderer): void {
    if (this.leaderboardPanel.visible || this.world.state !== 'title') return
    for (const card of this.modeCardRects()) {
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
    const ranking = this.rankingButton
    renderer.setColor('#020c18', 236)
    renderer.rectFill(ranking.x - RANKING_BUTTON_WIDTH * 0.5, ranking.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)
    renderer.setColor(COLORS.hud, 165)
    renderer.setWidth(1.5)
    renderer.rectStroke(ranking.x - RANKING_BUTTON_WIDTH * 0.5, ranking.y - RANKING_BUTTON_HEIGHT * 0.5, RANKING_BUTTON_WIDTH, RANKING_BUTTON_HEIGHT)

    const rankBook = this.rankBookButton
    const highest = this.rankCollection.highestRank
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

  private updateInterface(dt: number): void {
    this.hudClock -= dt
    const world = this.world
    const panelVisible = this.leaderboardPanel.visible
    const choosingNow = Boolean(world.expedition?.choosing)
    const awaitingNow = world.awaitingPilot
    if (
      this.hudClock > 0 &&
      world.state === this.hudWorldState &&
      panelVisible === this.hudPanelVisible &&
      choosingNow === this.hudChoosing &&
      Boolean(world.expedition?.drafting) === this.hudDrafting &&
      awaitingNow === this.hudAwaitingPilot &&
      world.width === this.hudWorldWidth &&
      world.height === this.hudWorldHeight
    ) return
    this.hudClock = HUD_REFRESH_INTERVAL
    this.hudWorldState = world.state
    this.hudPanelVisible = panelVisible
    this.hudDrafting = Boolean(world.expedition?.drafting)
    this.hudChoosing = choosingNow
    this.hudAwaitingPilot = awaitingNow
    this.hudWorldWidth = world.width
    this.hudWorldHeight = world.height

    const hud = hudLayout({
      viewport: { width: world.width, height: world.height },
      safeArea: {
        x: this.safeLeft,
        y: this.safeAreaBottomWorld,
        width: world.width - this.safeLeft - this.safeRight,
        height: this.safeAreaHeightWorld
      },
      labelHeight: LAYOUT.scoreHeight,
      obstructionTop: this.menuBottomWorld
    })
    const fighting = world.state === 'playing' || world.state === 'paused'
    const metersY = hud.y - LAYOUT.scoreHeight * 0.5 - 14 * this.unitsPerCssPixel
    const hull = this.labelOf('hull')
    hull.visible = fighting && !panelVisible && !choosingNow
    if (hull.visible) {
      hull.x = hud.leftX + hull.config.width * 0.5
      hull.y = metersY
      hull.setColor(world.hull <= 2 ? COLORS.red : COLORS.white)
      const repair = !world.hullDamaged || !world.player.alive ? ''
        : world.repairDelay > 0 && world.repairFragments === HULL_REPAIR_COST ? ` · 避伤 ${Math.ceil(world.repairDelay)}秒`
        : ` · 修复 ${world.repairFragments}/${HULL_REPAIR_COST}`
      const condition = world.hull === 1 ? '危急' : world.hull === 2 ? '低血量' : '血量'
      hull.setText(`${condition} ${world.hull}/${world.maxHull}${repair}`)
    }
    const weaponLabel = this.labelOf('weapon')
    const activeWeapon = world.activeWeapon
    weaponLabel.visible = fighting && activeWeapon !== null && !world.expedition?.choosing && !this.leaderboardPanel.visible
    if (weaponLabel.visible && activeWeapon) {
      weaponLabel.x = hud.leftX + weaponLabel.config.width * 0.5
      weaponLabel.y = metersY - 48
      weaponLabel.setColor(WEAPON_PICKUP_ART[activeWeapon])
      weaponLabel.setText(`${WEAPON_PICKUP_LABELS[activeWeapon]}  ${world.weaponTimer.toFixed(1)} 秒`)
    }

    const systems = this.labelOf('buildStatus')
    const build = world.expedition?.drafting ? null : world.build
    const salvage = this.labelOf('salvage')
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
      systems.setColor(fault ? COLORS.orange : slipping ? '#c4fff0' : BUILD_TEAL)
      const coaching = build.pod?.away && !build.returns ? '折返增强脉冲' :
        build.maneuvers ? '' : build.frame === 'shear' ? '横切瞄准线' : build.frame === 'lance' ? '稳住瞄准' : '驶离尾梭'
      const slip = slipping ? '擦弹反击' : !world.expedition?.boss ? coaching :
        build.slipCooldown > 0 ? `擦弹冷却 ${Math.ceil(build.slipCooldown)} 秒` :
          world.player.invulnerable > 0 || build.counter ? '' : '擦弹就绪'
      systems.setText(fault
        ? `${fault.name}抢修 · 碎片 ${fault.collected}/${FIELD_REPAIR_COST} · ${Math.ceil(fault.remaining)} 秒后脱落`
        : `火控 ${build.fire}   装甲 ${build.plates}/${build.armor}   ${build.modStatus()}   ${slip}`.trim())
    }
    const coreStatus = this.labelOf('coreStatus')
    coreStatus.visible = !!(fighting && !panelVisible && !choosingNow && build?.core)
    if (coreStatus.visible && build?.core) {
      coreStatus.x = hud.rightX - coreStatus.config.width / 2
      coreStatus.y = metersY - (weaponLabel.visible ? 96 : 48)
      coreStatus.setColor(CORES[build.core].color)
      coreStatus.setText(build.dilation ? '时空减速中' :
        world.expedition?.upgrades[LINKS[build.core].part] ? CORES[build.core].name + ' · 共鸣' :
          build.core === 'clock' && !world.expedition?.boss ? '时空 · 首领战生效' : CORES[build.core].name)
    }
    const score = this.labelOf('score')
    score.x = hud.leftX + score.config.width * 0.5
    score.y = hud.y
    score.setText(`得分  ${scoreText(world.score)}\n最高  ${scoreText(world.highScore)}`)
    const status = this.labelOf('status')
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
        ? victoryCaption(run, this.eras)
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
      const highest = this.rankCollection.highestRank
      const rankLine = highest ? `${highest.grade} · ${highest.title}` : '准备出击'
      status.setText(`首领远征\n${rankLine}`)
    }

    const title = this.labelOf('title')
    const prompt = this.labelOf('prompt')
    title.y = LAYOUT.titleY
    prompt.y = LAYOUT.promptY
    const showTitle = world.state === 'title' && !this.leaderboardPanel.visible
    score.visible = status.visible = showTitle || (fighting && !choosingNow)
    if (showTitle) this.labelOf('message').visible = false
    title.visible = showTitle
    prompt.visible = world.state === 'paused' || showTitle

    for (const card of this.modeCardRects()) {
      const label = this.labelOf(card.mode)
      label.visible = showTitle
      label.x = card.x
      label.y = card.y
      label.setColor(MODE_COPY[card.mode].color)
      label.setText(MODE_COPY.expedition.name)
    }

    const ranking = this.labelOf('ranking')
    ranking.visible = showTitle
    ranking.x = this.rankingButton.x
    ranking.y = this.rankingButton.y
    ranking.setText(this.platform.touchFirst ? '排行榜' : '排行榜 · L')
    ranking.setColor(COLORS.hud)

    const rankBook = this.labelOf('rankBook')
    const rankSnapshot = this.rankCollection.snapshot()
    rankBook.visible = showTitle
    rankBook.x = this.rankBookButton.x + (rankSnapshot.highestRank ? 12 : 0)
    rankBook.y = this.rankBookButton.y
    rankBook.setText(`军衔 ${rankSnapshot.unlockedCount}/${rankSnapshot.totalRanks}${this.platform.touchFirst ? '' : ' · M'}`)
    rankBook.setColor(rankSnapshot.highestRank ? rankSnapshot.highestRank.color : COLORS.gold)

    if (showTitle) {
      title.setText(GAME_NAME)
      title.setColor('#b6f6ff')
      prompt.setText(this.platform.touchFirst ? '点击出击 · 拖动下半屏移动' : '回车出击 · 拖动、方向键或 WASD 移动')
    } else if (world.state === 'paused') {
      prompt.setText(this.platform.touchFirst ? '已暂停 · 点击继续' : '已暂停 · 点击或按 P 继续')
    }
    const choosing = Boolean(run?.choosing && world.state === 'playing')
    const refitCards = choosing && build ? this.refitCards(build) : []
    const compact = refitCards === COMPACT_REFIT_CARDS
    for (const [i, titleName] of REFIT_TITLES.entries()) {
      const title = this.labelOf(titleName)
      const caption = this.labelOf(REFIT_DETAILS[i])
      const card = refitCards[i]
      title.visible = caption.visible = Boolean(card)
      if (!card || !build) continue
      const [name, detail] = build.card(i)
      title.setText(this.platform.touchFirst ? name : `${i + 1}   ${name}`)
      title.setColor(refitColor(build, i))
      caption.setText(detail)
      caption.setColor('#dee9e8')
      title.x = caption.x = 76
      title.y = card.y + (i >= 2 ? (compact ? 34 : 38) : 20)
      caption.y = card.y - (i >= 2 ? 3 : 22)
    }
    for (const [i, name] of REFIT_NOTES.entries()) {
      const note = this.labelOf(name)
      const card = refitCards[i + 2]
      note.visible = Boolean(card)
      if (!card || !build) continue
      note.setText(build.modNote(i + 2, true))
      note.setColor('#bfcecc')
      note.x = 76
      note.y = card.y - (compact ? 36 : 40)
    }
    for (const [i, name] of (['leftUpgrade', 'rightUpgrade'] as const).entries()) {
      const label = this.labelOf(name)
      const route = this.labelOf(i ? 'rightRoute' : 'leftRoute')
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
        const risk = i ? '高危弹幕 · 故障需抢修 · 首领双倍分' : '无故障 · ' + (world.hullDamaged ? '修复 1 点血量' : '机体完好')
        const prefix = this.platform.touchFirst ? '' : (i + 1) + '   '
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
    const reroll = this.labelOf('reroll')
    reroll.visible = !!(choosing && run?.drafting && run.rerolls)
    if (reroll.visible && run) {
      reroll.y = REROLL_Y
      reroll.setColor(COLORS.hud)
      reroll.setText((this.platform.touchFirst ? '' : 'R   ') + '重抽装备 · 剩余 ' + run.rerolls + ' 次')
    }
    const offer = world.offeredCore
    const coreName = this.labelOf('coreName'), coreDetail = this.labelOf('coreDetail')
    coreName.visible = coreDetail.visible = Boolean(choosing && offer)
    if (choosing && offer) {
      const core = CORES[offer]
      coreName.x = coreDetail.x = 48
      coreName.y = CORE_CARD.y + 21
      coreDetail.y = CORE_CARD.y - 21
      coreName.setColor(core.color)
      coreName.setText((this.platform.touchFirst ? '' : '3 · ') + core.name + (world.build?.core ? '   替换' + CORES[world.build.core].name + ' · 放弃升级' : '   装配'))
      coreDetail.setText('巡航 · ' + (run?.upgrades[LINKS[offer].part] ? '共鸣 · ' + LINKS[offer].effect : core.effect))
      coreDetail.setColor('#dbe9f0')
    }
    if (choosing) {
      this.labelOf('message').visible = false
      prompt.visible = !run?.drafting
    }
    const heading = this.labelOf('refitTitle')
    const briefing = this.labelOf('refitHint')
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
      // Text surfaces put the first line at the top of the raster.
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
      const steer = this.platform.touchFirst ? '拖动下半屏出击' : '拖动或按方向键出击'
      const b = world.build
      const tip = b?.frame === 'relay' ? '飞离尾梭，沿金色箭头折返' :
        b?.frame === 'shear' ? '横切瞄准线，触发双翼交火' : '稳住瞄准方向，触发贯穿炮'
      prompt.setText(b?.frame && (b.frame === 'relay' ? !b.returns : !b.maneuvers) ? steer + '\n' + tip : steer)
    }
    const stripY = metersY - (systems.visible || coreStatus.visible ? 86 : 40) - (weaponLabel.visible ? 48 : 0)
    const objective = this.labelOf('objective')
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
    this.social.placeTarget(0, socialY)
    const challenge = this.labelOf('challenge')
    const challenged = this.challenge !== null && this.challenge.mode === world.mode && fighting && !this.challengePassed
    challenge.visible = challenged && !choosingNow
    if (challenged) {
      challenge.x = 0
      challenge.y = socialY - 44
      challenge.setText(`挑战目标 ${scoreText(this.challenge?.score ?? 0)} 分`)
      challenge.setColor(COLORS.hud)
    }
    if (this.leaderboardPanel.visible) {
      for (const label of this.labelsByName.values()) label.visible = false
    }
  }

  private updateHighScoreFlash(dt: number): void {
    if (!this.runTracked || this.world.state !== 'playing') return
    this.highScoreFlash = Math.max(0, this.highScoreFlash - dt)
    if (this.scoreToBeat === null || this.world.score <= this.scoreToBeat) return
    this.scoreToBeat = null
    this.highScoreFlash = HIGH_SCORE_FLASH_SECONDS
    this.hudClock = 0
  }

  private renderHighScoreFlash(renderer: VectorRenderer): void {
    const score = this.labelOf('score')
    if (this.highScoreFlash <= 0 || !score.visible || this.leaderboardPanel.visible || this.world.state === 'title') return
    const alpha = this.highScoreFlash / HIGH_SCORE_FLASH_SECONDS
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

  private persistHighScore(dt: number, flush = false): void {
    if (this.demoMode) return
    this.highScoreClock -= dt
    this.storedHighScore = Math.max(this.storedHighScore, this.world.highScore)
    if (this.storedHighScore <= this.savedHighScore) return
    if (this.highScoreClock > 0 && (!flush || this.highScoreWriteFailed)) return
    try {
      this.platform.storageSet(highScoreKey(this.world.mode), String(this.storedHighScore))
      this.savedHighScore = this.storedHighScore
      this.highScoreWriteFailed = false
    } catch {
      this.highScoreWriteFailed = true
    }
    this.highScoreClock = HIGH_SCORE_WRITE_INTERVAL
  }
}
