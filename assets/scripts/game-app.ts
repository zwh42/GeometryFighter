import { flightSignals } from './combat-signals.ts'
import { FOCUS_SPEED } from './combat-drive.ts'
import { CORES } from './flight-core.ts'
import { AirframeBuild, FLIGHT_MODS, FRAME_NAMES } from './airframe.ts'
import { AircraftLayer } from './aircraft.ts'
import {
  ACID, COAST, NEON, PAPER, PIXEL, STARDUST, EraDeck, OPENING_KEY, type Era, unfold, visualEra, visualSector
} from './visual-era.ts'
import { PAINTINGS, paintingFor, type Painting, type SceneryFrame } from './scenery.ts'
import { ArenaDepth } from './arena-depth.ts'
import { GAME_NAME } from './branding.ts'
import { BossFight } from './boss-run.ts'
import type { BossKind } from './boss-run.ts'
// Standalone game shell: simulation, firework VFX, audio, touch logic,
// combat rendering, grid rendering, HUD layout, and world feedback live in
// dedicated layered modules; this class orchestrates lifecycle, input, and meta.

import {
  DEFAULT_MODE,
  GeometryWorld,
  WEAPON_PICKUP_KINDS,
  clamp,
  length
} from './simulation.ts'
import type { ControlState, Enemy, GameMode, Vector, WeaponPickup, WorldEvent } from './simulation.ts'
import {
  DESIGN_WIDTH,
  GRID_SPACING,
  GridWellField,
  MAX_PARTICLES,
  ReactiveGridLattice,
  STAR_COUNT,
  gridBounds,
  selectBackgroundTheme,
  titleGlowPulse
} from './presentation.ts'
import type { GridBounds } from './presentation.ts'
import { FireworkEffects, hexToRgb } from './effects.ts'
import type { GravitySource, Shockwave } from './effects.ts'
import {
  COLORS,
  EXPEDITION_RESULT,
  LAYOUT,
  MODE_COPY,
  TITLE_GLOW,
  TITLE_HALO,
  TYPOGRAPHY
} from './design-tokens.ts'
import { Synth, type BeatState } from './synth.ts'
import { TouchControls } from './touch-controls.ts'
import { VectorRenderer, parseHexRgb } from './renderer.ts'
import { ExhaustEmitter } from './exhaust.ts'
import { TextLabel } from './text-surface.ts'
import { LocalLeaderboard, highScoreKey } from './leaderboard.ts'
import { LeaderboardPanel } from './leaderboard-panel.ts'
import type { PanelAction } from './leaderboard-panel.ts'
import { RankCollection } from './ranks.ts'
import { SocialLink } from './social.ts'
import type { ImageOverlay } from './social.ts'
import type { DistortionLens, FrameOptions } from './gl-surface.ts'
import type { LaunchOptions, PlatformHost, SharePayload, TouchPoint } from './platform.ts'
import { ReviveEligibility } from './revive.ts'
import { RevivePanel } from './revive-panel.ts'
import type { ReviveAction } from './revive-panel.ts'
import { RankingPrivacyPrompt } from './ranking-privacy.ts'
import { dispatchWorldEvents } from './world-feedback.ts'
import { computeWarpTarget, prepareWarpedGridState, renderGridLayer, type GridRenderContext } from './grid-renderer.ts'
import {
  drawSpawnTelegraph,
  drawWeaponPickup,
  renderCombatEffects,
  renderCombatEntities,
  type CombatRenderContext
} from './combat-renderer.ts'
import {
  COMPACT_REFIT_CARDS,
  CORE_CARD,
  FIRST_REFIT_CARDS,
  HIGH_SCORE_FLASH_SECONDS,
  MODE_CARD_HEIGHT,
  MODE_CARD_WIDTH,
  RANKING_BUTTON_GAP,
  RANKING_BUTTON_HEIGHT,
  RANKING_BUTTON_WIDTH,
  REFIT_DETAILS,
  REFIT_NOTES,
  REFIT_TITLES,
  REROLL_Y,
  ROUTE_CARDS,
  ROUTE_HEIGHT,
  ROUTE_WIDTH,
  SYSTEM_REFIT_CARDS,
  flightTextFloor,
  placeFlightMessage,
  pulseButtonX,
  pulseButtonY,
  renderControlsLayer,
  renderFlightStrip,
  renderPauseLayer,
  renderHangarLayer,
  renderHighScoreFlashLayer,
  renderHullGaugeLayer,
  renderHullWarningLayer,
  renderModeCardsLayer,
  renderRefitCardsLayer,
  renderRouteCardsLayer,
  renderSalvageGaugeLayer,
  renderWeaponGaugeLayer,
  syncHudInterface,
  type HudRenderContext,
  type ModeCardRect
} from './hud-renderer.ts'

// Under-damped coupled elastic fabric (zeta ~ 0.36) so waves visibly ring and propagate.
const GRID_SPRING_STIFFNESS = 76
const GRID_SPRING_DAMPING = 6.4
const GRID_SPRING_COUPLING = 36
const QUALITY_PARTICLE_BUDGETS = [Math.floor(MAX_PARTICLES * 0.35), Math.floor(MAX_PARTICLES * 0.65), MAX_PARTICLES]
const QUALITY_DPR_CAPS = [1.0, 1.25, 1.75]
const STARTER_TUTORIAL = 'geometry-fighter-forge-starter-seen'
const HIGH_SCORE_WRITE_INTERVAL = 2
const DEFAULT_SHARE: SharePayload = { title: GAME_NAME, query: '' }
const AMBIENT_COLORS: readonly string[] = [COLORS.cyan, COLORS.magenta, COLORS.orange, COLORS.green, COLORS.violet, COLORS.yellow]

export interface FrameSink {
  readonly available?: boolean
  prepareAircraft?(capacity: number): boolean
  prepareAcid?(): boolean
  prepareScenery?(current?: Painting, next?: Painting): boolean
  drawFrame(renderer: VectorRenderer, labels: readonly TextLabel[], options: FrameOptions): void
}

interface Star extends Vector {
  size: number
  phase: number
  depth: number
}

type DemoMode = 'gates' | 'chase' | 'charge' | 'swap' | 'evolution' | 'cores' | 'play' | 'boss' | 'warning' | 'missile' | 'showcase'

interface LabelSpec {
  readonly name: 'pulse' | 'drillHint' | 'score' | 'status' | 'title' | 'prompt' | 'message' | GameMode | 'ranking' | 'rankBook' | 'challenge' | 'weapon' | 'leftUpgrade' | 'rightUpgrade' | 'leftRoute' | 'rightRoute' | 'reroll' | 'coreName' | 'coreDetail' | 'coreStatus' | 'objective' | 'refitTitle' | 'refitHint' | 'buildStatus' | 'hull' | 'hullWarning' | 'repairHint' | 'salvage' | typeof REFIT_TITLES[number] | typeof REFIT_DETAILS[number] | typeof REFIT_NOTES[number]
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
  ...(['leftUpgrade', 'rightUpgrade'] as const).map(name => ({ name, width: 454, height: 98, fontSize: 24, lineHeight: 32, align: 'left' as const, monospace: false })),
  ...(['leftRoute', 'rightRoute'] as const).map(name => ({ name, width: 454, height: 40, fontSize: 30, lineHeight: 38, align: 'left' as const, monospace: false })),
  { name: 'reroll', width: 438, height: 40, fontSize: 26, lineHeight: 36, align: 'center', monospace: false },
  { name: 'coreName', width: 450, height: 40, fontSize: 26, lineHeight: 34, align: 'left', monospace: false },
  { name: 'coreDetail', width: 450, height: 36, fontSize: 24, lineHeight: 31, align: 'left', monospace: false },
  { name: 'objective', width: 632, height: 72, fontSize: 24, lineHeight: 32, align: 'center', monospace: false },
  { name: 'coreStatus', width: 194, height: 36, fontSize: 20, lineHeight: 28, align: 'right', monospace: false },
  { name: DEFAULT_MODE, width: MODE_CARD_WIDTH, height: 44, fontSize: 33, lineHeight: 44, align: 'center', monospace: false },
  { name: 'ranking', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 24, lineHeight: 30, align: 'center', monospace: false },
  { name: 'rankBook', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 24, lineHeight: 30, align: 'center', monospace: true },
  { name: 'weapon', width: 220, height: 36, fontSize: 19, lineHeight: 26, align: 'left', monospace: true },
  { name: 'refitTitle', width: 462, height: 62, fontSize: 40, lineHeight: 50, align: 'center', monospace: false, display: true },
  { name: 'refitHint', width: 608, height: 42, fontSize: 24, lineHeight: 34, align: 'center', monospace: false },
  ...REFIT_TITLES.map(name => ({ name, width: 384, height: 46, fontSize: 32, lineHeight: 40, align: 'left' as const, monospace: false })),
  ...REFIT_DETAILS.map(name => ({ name, width: 384, height: 38, fontSize: 24, lineHeight: 32, align: 'left' as const, monospace: false })),
  ...REFIT_NOTES.map(name => ({ name, width: 384, height: 30, fontSize: 22, lineHeight: 26, align: 'left' as const, monospace: false })),
  { name: 'buildStatus', width: 460, height: 36, fontSize: 20, lineHeight: 28, align: 'left', monospace: true },
  { name: 'hull', width: 300, height: 36, fontSize: 28, lineHeight: 32, align: 'left', monospace: true },
  { name: 'hullWarning', width: 308, height: 42, fontSize: 29, lineHeight: 42, align: 'center', monospace: false },
  { name: 'repairHint', width: 308, height: 36, fontSize: 25, lineHeight: 36, align: 'center', monospace: false },
  { name: 'salvage', width: 280, height: 36, fontSize: 26, lineHeight: 32, align: 'right', monospace: true },
  { name: 'pulse', width: 114, height: 36, fontSize: 26, lineHeight: 30, align: 'center', monospace: true },
  { name: 'drillHint', width: 432, height: 38, fontSize: 26, lineHeight: 36, align: 'center', monospace: false },
  { name: 'challenge', width: 480, height: 32, fontSize: 20, lineHeight: 32, align: 'center', monospace: true }
]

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
  private readonly touchMove = { x: 0, y: 0 }
  private readonly keys = new Set<string>()
  private readonly effects = new FireworkEffects()
  private readonly exhaust = new ExhaustEmitter()
  private readonly stars: Star[] = []
  private readonly combatStars: Star[] = []
  private readonly backgroundTheme = selectBackgroundTheme()
  private readonly themeGridRgb = hexToRgb(this.backgroundTheme.grid)
  private readonly themeEdgeRgb = hexToRgb(this.backgroundTheme.edge)
  private readonly arenaDepth = new ArenaDepth(this.themeEdgeRgb)
  private readonly acid = { time: 0, fade: 0 }
  private readonly scenery: SceneryFrame = { painting: PAINTINGS[0], time: 0, fade: 0, eyeX: 0, eyeY: 0 }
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
  private victoryBelow = false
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
  private hudVictory = ''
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
    pixelColumns: DESIGN_WIDTH / 2,
    aircraft: undefined as AircraftLayer | undefined,
    ink: false,
    camera: { halfWidth: 360, halfHeight: 640, offsetX: 0, offsetY: 0 },
    background: this.backgroundTheme.background,
    depth: undefined as ArenaDepth | undefined,
    acid: undefined as typeof this.acid | undefined,
    scenery: undefined as SceneryFrame | undefined,
    upcoming: undefined as FrameOptions['upcoming'],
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
        this.onTouchEnd(id, !!release)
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
    this.controls.bomb = this.controls.focus = false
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
    if (metrics.width <= 0 || metrics.height <= 0) return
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
    const drive = this.world.drive
    // Backgrounding cancels the steering finger. A deliberate tap can
    // resume and save a critical ship in one action, even with no stick.
    if (this.world.state === 'paused' && drive.critical) this.world.state = 'playing'
    if (this.world.state === 'playing' && this.world.player.alive && !this.world.awaitingPilot &&
        !this.world.expedition?.celebrationTimer && drive.ready &&
        (drive.critical || (Math.abs(worldPoint.x - pulseButtonX(this.world.width, this.safeRight)) <= 68 &&
          Math.abs(worldPoint.y - pulseButtonY(this.world.height, this.safeAreaBottomWorld)) <= 54))) {
      this.controls.bomb = true
      // A thumb can go straight from the pulse key back into steering.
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

  private onTouchEnd(id: number, released = true): void {
    if (this.leftStick.active && id === this.leftStick.id && this.world.drive.critical) {
      // A system cancellation leaves little time to act. Show the new tap
      // instruction on the next frame, even between normal HUD refreshes.
      this.hudClock = 0
      if (released && this.world.state === 'playing' && this.visible && !this.privacyPrompt?.visible) this.controls.bomb = true
    }
    this.fingers.delete(id)
    this.touchControls.end(id)
    this.syncSticks()
  }

  private syncSticks(): void {
    const vectors = this.touchControls.vectors()
    // Normalize the inner range so the common focus multiplier preserves
    // continuous analog speed on both sides of the precision threshold.
    const inner = vectors.engaged && length(vectors.move.x, vectors.move.y) <= FOCUS_SPEED
    this.touchMove.x = inner ? vectors.move.x / FOCUS_SPEED : vectors.move.x
    this.touchMove.y = inner ? vectors.move.y / FOCUS_SPEED : vectors.move.y
    this.controls.move = this.touchMove
    this.controls.focus = inner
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
    if (!held && this.world.state === 'playing' && key === 'r' && this.rerollDraft()) return
    const run = this.world.expedition
    const canPickRefit = Boolean(run?.choosing && !run.drafting && this.world.build)
    const canPickDraft = Boolean(run?.choosing && run.drafting)
    if (!held && this.world.state === 'playing' && (canPickRefit || canPickDraft) &&
      (key === '1' || key === '2' ||
        (canPickRefit && (key === '3' || key === '4') && this.world.build?.frame) ||
        (canPickDraft && key === '3' && this.world.offeredCore))) {
      if (canPickRefit) this.pickRefit(Number(key) - 1)
      else this.world.chooseUpgrade(Number(key) - 1)
      this.hudClock = 0
      return
    }
    if (!held && (key === ' ' || key === 'x') && !run?.choosing && !run?.celebrationTimer &&
        (this.world.state === 'playing' || (this.world.state === 'paused' && this.world.drive.critical)) &&
        this.world.player.alive && !this.world.awaitingPilot) {
      if (this.world.state === 'paused') this.world.state = 'playing'
      this.controls.bomb = true
      return
    }
    if (key === 'enter') {
      if (this.world.state === 'title' || this.world.state === 'gameover') this.startMode()
      else this.controls.start = true
    }
    if (!held && (key === 'p' || key === 'escape')) this.controls.pause = true
  }

  private static readonly MODE_CARD_RECTS: readonly ModeCardRect[] = [
    { mode: DEFAULT_MODE, x: 0, y: -186, width: MODE_CARD_WIDTH, height: MODE_CARD_HEIGHT }
  ]

  private modeCardRects(): readonly ModeCardRect[] {
    return GameApp.MODE_CARD_RECTS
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
    // Start the local decode before the first animation frame, including retries.
    this.sink.prepareScenery?.(paintingFor(opening))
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
    this.fingers.clear()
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
      this.effects.clear()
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
      this.controls.focus = keys.has('shift')
      const size = length(moveX, moveY)
      this.keyboardMove.x = moveX / size
      this.keyboardMove.y = moveY / size
      this.controls.move = this.keyboardMove
    } else if (this.leftStick.active) {
      if (this.controls.move === this.keyboardMove) this.syncSticks()
    } else {
      this.controls.focus = keys.has('shift')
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
        this.sink.drawFrame(this.renderer, this.privacyPrompt.labels, {
          camera, background: this.backgroundTheme.background, pixelColumns: DESIGN_WIDTH / 2
        })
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
    if (!this.world.inDeathPause && !this.world.drive.critical) this.time += dt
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
    const wasReady = this.world.drive.ready, wasCritical = this.world.drive.critical
    this.world.update(dt, this.controls, this.synth.beatSnapshot(), activeDt)
    this.controls.bomb = false
    if (wasReady !== this.world.drive.ready || wasCritical !== this.world.drive.critical) this.hudClock = 0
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
    if (!this.world.drive.critical && !(this.world.build && this.world.expedition?.choosing)) this.updateVisualState(this.frameDt)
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
    dispatchWorldEvents(this as unknown as import('./world-feedback.ts').FeedbackContext, events)
  }

  private showMessage(text: string, color: string, duration: number): void {
    const label = this.labelOf('message')
    // Choose once, so the victory text never chases a moving pilot.
    if (this.world.expedition?.celebrationTimer) this.victoryBelow = this.world.player.y > 0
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

    const step = state === 'paused' ? 0 : dt
    const scale = state === 'playing' && player.alive ? this.world.drive.scale : 1
    this.effects.update(step * scale, this.world.width * 0.5, this.world.height * 0.5, this.gravitySources, step)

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
    const titleScreen = this.world.state === 'title' && !this.leaderboardPanel.visible
    const modeled = (expedition || titleScreen) && (this.sink.prepareAircraft?.(this.fleet.data.byteLength) ?? true)
    this.frameOptions.aircraft = modeled ? this.fleet : undefined
    this.frameOptions.ink = Boolean(modeled && !inHangar && this.era === PAPER && (this.world.state === 'playing' || this.world.state === 'paused') &&
      !this.leaderboardPanel.visible && !deathPaused && this.reviveState === 'inactive')
    const { hull, elapsed } = this.world
    const active = paintingFor(this.era)
    // Decode the incoming view during its warning and boss fight. Keep both
    // available through the fireworks, including a pause or a late restore.
    const preview = expedition && (expedition.celebrationTimer ? visualSector(expedition) < expedition.cleared :
      expedition.warningTriggered || expedition.boss)
    const next = preview ? paintingFor(this.bossEra) : undefined
    this.frameOptions.upcoming = preview && this.world.state === 'playing' && !inHangar && this.qualityTier > 0
      ? this.bossEra === NEON ? 'neon' : this.bossEra === STARDUST ? 'stardust' : this.bossEra === ACID ? 'acid' : undefined
      : undefined
    this.frameOptions.scenery = undefined
    if (this.sink.prepareScenery?.(active, next) && active && !inHangar) {
      const scene = this.scenery
      scene.painting = active
      scene.fade = unfold(expedition)
      scene.time = elapsed
      scene.eyeX = this.arenaDepth.eyeX
      scene.eyeY = this.arenaDepth.eyeY
      this.frameOptions.scenery = scene
    }
    this.frameOptions.acid = undefined
    if (!inHangar && this.era === ACID && this.qualityTier > 0 && this.sink.prepareAcid?.() !== false) {
      this.acid.time = elapsed
      this.acid.fade = unfold(expedition)
      this.frameOptions.acid = this.acid
    }
    // The HUD keeps pulsing while damaged. Only a new hit can flash the screen.
    const danger = hull > 0 && hull <= 2 && this.world.player.alive && this.world.state === 'playing' &&
      !this.world.expedition?.choosing && !this.leaderboardPanel.visible
    this.hullPulse = danger ? 0.5 + 0.5 * Math.cos(elapsed * Math.PI * (hull === 1 ? 3.2 : 2)) : 0
    const hud = this as unknown as HudRenderContext
    const floor = flightTextFloor(hud)
    placeFlightMessage(hud, floor, this.victoryBelow)
    if (!inHangar) {
      const chart = this.era === COAST || this.era === PAPER
      if (modeled && chart) {
        this.fleet.begin(0, this.era, this.eras.guest, this.compactArt)
        this.fleet.chart(this.world.width, this.world.height, elapsed, unfold(expedition), this.frameOptions.ink)
      }
      this.renderGrid(renderer)
      if (modeled && !chart) {
        this.fleet.begin(renderer.layerBreak(), this.era, this.eras.guest, this.compactArt)
        if (expedition) this.fleet.horizon(this.world.width, this.world.height, elapsed, unfold(expedition))
      }
      this.renderEntities(renderer)
      this.renderEffects(renderer, this.world.drive.critical ? -Infinity : floor)
    }
    const titleGlow = titleScreen ? titleGlowPulse(this.time) : 0
    this.labelOf('title').glow = titleGlow
    if (titleGlow > 0) this.renderTitleHalo(renderer, titleGlow)
    renderer.setBlendMode(this.frameOptions.ink ? 'overlay' : 'alpha')
    renderFlightStrip(hud, renderer)
    this.renderWeaponGauge(renderer)
    this.renderHullGauge(renderer)
    this.renderSalvageGauge(renderer)
    if (!inHangar) flightSignals(renderer, this.world, this.effects.marks, this.unitsPerCssPixel)
    this.renderControls(renderer)
    this.renderModeCards(renderer)
    this.renderHighScoreFlash(renderer)
    if (inHangar) {
      this.renderHangar(renderer)
      if (expedition?.drafting) renderRouteCardsLayer(this as unknown as HudRenderContext, renderer)
      else this.renderRefitCards(renderer)
    }
    if (!inHangar && this.flashIntensity > 0.01) {
      const width = this.world.width
      const height = this.world.height
      renderer.setColor(COLORS.white, Math.floor(this.flashIntensity * (modeled ? 54 : 86)))
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    this.renderHullWarning(renderer, danger)
    if (deathPaused) {
      const { width, height } = this.world
      renderer.setColor(COLORS.background, 174)
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    renderPauseLayer(hud, renderer)
    this.leaderboardPanel.render(renderer)
    const revive = this.reviveState !== 'inactive' ? this.revivePanel : undefined
    revive?.draw(renderer, this.world.width, this.world.height)
    const labels = revive?.labels ?? this.labels
    for (const label of labels) {
      if (!label.visible) continue
      label.paper = this.frameOptions.ink
      if (label.dirty) this.platform.rasterizeLabel(label)
    }
    const shake = revive || this.leaderboardPanel.visible || deathPaused || this.world.drive.critical || inHangar ? 0 : this.shakeIntensity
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
    const luminous = this.era === NEON || this.era === STARDUST
    if (!inHangar && this.world.build && luminous) {
      // Cap persistence in crowded fights. Stars belong to the unlit background.
      const busy = this.compactArt || this.world.incomingShots.length > 8
      this.frameOptions.bloomIntensity = Math.min(this.frameOptions.bloomIntensity, busy ? 0.32 : 0.52)
      this.frameOptions.bloomChroma = Math.min(this.frameOptions.bloomChroma, busy ? 0.0015 : 0.0025)
      // Neon and stardust can now be adjacent without a direct frame between them.
      this.frameOptions.trailDecay = previousEra !== this.era || elapsed <= this.frameDt ? 0 : busy ? 0.38 : 0.57
      this.frameOptions.trailStrength = Math.min(this.frameOptions.trailStrength, busy ? 0.12 : 0.22)
    }
    // Bypass bloom and motion history on stationary interface artwork.
    if (inHangar || titleScreen || this.leaderboardPanel.visible || this.reviveState !== 'inactive' || !luminous) {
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
        // Overlapping rings must not fold the blast centre over the fighter.
        // Limit each wave to two art pixels, even on a very tall viewport.
        lens.strength = (wave.life / wave.maxLife) * Math.min(4, wave.strength * 0.055) / (halfH * 2)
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

  private get hasAircraftLayer(): boolean {
    return Boolean(this.frameOptions.aircraft)
  }

  private renderGrid(renderer: VectorRenderer): void {
    renderGridLayer(this as unknown as GridRenderContext, renderer)
  }

  private prepareWarpedGrid(spacing: number): void {
    prepareWarpedGridState(this as unknown as GridRenderContext, spacing)
  }

  private warpTarget(x: number, y: number, output: Vector): void {
    computeWarpTarget(this as unknown as GridRenderContext, x, y, output)
  }

  private renderEffects(renderer: VectorRenderer, ceiling: number): void {
    renderCombatEffects(this as unknown as CombatRenderContext, renderer, ceiling)
  }

  private renderEntities(renderer: VectorRenderer): void {
    renderCombatEntities(this as unknown as CombatRenderContext, renderer)
  }

  private drawSpawnTelegraph(renderer: VectorRenderer, enemy: Enemy): void {
    drawSpawnTelegraph(this as unknown as CombatRenderContext, renderer, enemy)
  }

  private drawWeaponPickup(renderer: VectorRenderer, pickup: WeaponPickup): void {
    drawWeaponPickup(this as unknown as CombatRenderContext, renderer, pickup)
  }

  private renderWeaponGauge(renderer: VectorRenderer): void {
    renderWeaponGaugeLayer(this as unknown as HudRenderContext, renderer)
  }

  private renderHullWarning(renderer: VectorRenderer, danger: boolean): void {
    renderHullWarningLayer(this as unknown as HudRenderContext, renderer, danger)
  }

  private renderHullGauge(renderer: VectorRenderer): void {
    renderHullGaugeLayer(this as unknown as HudRenderContext, renderer)
  }

  private renderSalvageGauge(renderer: VectorRenderer): void {
    renderSalvageGaugeLayer(this as unknown as HudRenderContext, renderer)
  }

  private renderControls(renderer: VectorRenderer): void {
    renderControlsLayer(this as unknown as HudRenderContext, renderer)
  }

  private refitCards(build: AirframeBuild) {
    if (!build.frame) return FIRST_REFIT_CARDS
    return this.world.height / 2 - Math.max(this.safeTop, this.menuBottomWorld) < 440
      ? COMPACT_REFIT_CARDS : SYSTEM_REFIT_CARDS
  }

  private renderHangar(r: VectorRenderer): void {
    renderHangarLayer(this as unknown as HudRenderContext, r)
  }

  private renderRefitCards(r: VectorRenderer): void {
    renderRefitCardsLayer(this as unknown as HudRenderContext, r)
  }

  private renderModeCards(renderer: VectorRenderer): void {
    renderModeCardsLayer(this as unknown as HudRenderContext, renderer)
  }

  private updateInterface(dt: number): void {
    syncHudInterface(this as unknown as HudRenderContext, dt)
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
    renderHighScoreFlashLayer(this as unknown as HudRenderContext, renderer)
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
