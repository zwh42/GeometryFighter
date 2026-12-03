import { drawBoss, drawBossOpaqueMasks } from './boss-art.ts'
import { BOSS_NAMES, BOSS_WARNING_LEAD, BossFight, UPGRADES } from './boss-run.ts'
// allow: SIZE_OK — one scene-owned state surface keeps the frame loop flat.
// Standalone game shell: simulation, firework VFX, audio, and touch logic stay
// in their own engine-free modules; this class orchestrates them over the
// GPU-instanced VectorRenderer, dual-pyramid Bloom, and platform seam.

import {
  AIM_ASSIST_HALF_ANGLE,
  BLACKHOLE_ERUPT_MASS,
  DEFAULT_MODE,
  GAME_MODES,
  GeometryWorld,
  MAX_BOMBS,
  SUPPORT_CHARGE_REQUIRED,
  VISIBLE_MODES,
  WEAPON_PICKUP_KINDS,
  snakeSegmentRadius,
  clamp,
  length,
  weaponTier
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
  BOMB_ART,
  COLORS,
  COMBAT_ART_SCALE,
  DEATH_COPY,
  ENEMY_ARMOR_ART,
  ENEMY_ART_RADIUS,
  EXHAUST_ART,
  GEOM_ART,
  GRID_LINES,
  LAYOUT,
  MISSILE_ART,
  MODE_COPY,
  MUTATED_ART,
  PROJECTILE_ART,
  REPULSAR_SHIELD_ART,
  STROKES,
  SUPPORT_ART,
  SUPER_EVENT_ART,
  SUPER_LABELS,
  SUPER_WEAPON_ART,
  TITLE_GLOW,
  TITLE_HALO,
  TOUCH,
  TYPOGRAPHY,
  WEAPON_PICKUP_ART,
  WEAPON_PICKUP_LABELS
} from './design-tokens.ts'
import { Synth } from './synth.ts'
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
import { VectorRenderer } from './renderer.ts'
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

const DEATH_SLOW_SECONDS = 0.9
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
const MODE_CARD_HEIGHT = 104
const COMPACT_CARD_WIDTH = 348
const COMPACT_CARD_HEIGHT = 82
const RANKING_BUTTON_WIDTH = 202
const RANKING_BUTTON_GAP = 16
const RANKING_BUTTON_HEIGHT = 44
const HIGH_SCORE_WRITE_INTERVAL = 2
const BOMB_KEYS: readonly string[] = [' ', 'b', 'shift']
const MODE_KEYS: Readonly<Record<string, GameMode>> = { '1': 'expedition' }
const MAX_REVIVES_PER_RUN = 1
const INTERSTITIAL_EVERY_RUNS = 3
const INTERSTITIAL_GAP_MS = 120000
const DEFAULT_SHARE: SharePayload = { title: '几何空战 · 几何首领激战与多变武器，来挑战最高分', query: '' }
const HUD_REFRESH_INTERVAL = 0.1
const OVERLOAD_ICON_FLAT: readonly number[] = [2, 11, -5, -1, 1, -1, -2, -11, 7, 3, 1, 3]
const LIGHTNING_ICON_FLAT: readonly number[] = [3, 10, -4, 1, 2, 1, -4, -10]
const RICOCHET_ICON_FLAT: readonly number[] = [-8, -6, 6, -1, -6, 4, 8, 8]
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

export interface FrameSink {
  readonly available?: boolean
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

interface LabelSpec {
  readonly name: 'score' | 'status' | 'title' | 'subtitle' | 'prompt' | 'message' | GameMode | 'ranking' | 'rankBook' | 'bomb' | 'challenge' | 'weapon' | 'charge' | 'leftUpgrade' | 'rightUpgrade'
  readonly width: number
  readonly height: number
  readonly fontSize: number
  readonly lineHeight: number
  readonly align: 'left' | 'center' | 'right'
  readonly monospace: boolean
  readonly display?: boolean
}

const LABEL_SPECS: readonly LabelSpec[] = [
  { name: 'score', width: LAYOUT.scoreWidth, height: LAYOUT.scoreHeight, fontSize: TYPOGRAPHY.hudPrimary, lineHeight: TYPOGRAPHY.hudPrimary + TYPOGRAPHY.lineHeightExtra, align: 'left', monospace: true },
  { name: 'status', width: 420, height: LAYOUT.scoreHeight, fontSize: TYPOGRAPHY.hudSecondary, lineHeight: TYPOGRAPHY.hudSecondary + TYPOGRAPHY.lineHeightExtra, align: 'right', monospace: true },
  { name: 'title', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.display, lineHeight: TYPOGRAPHY.displayLineHeight, align: 'center', monospace: false, display: true },
  { name: 'subtitle', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.subtitle, lineHeight: TYPOGRAPHY.subtitle + TYPOGRAPHY.lineHeightExtra, align: 'center', monospace: false },
  { name: 'prompt', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.prompt, lineHeight: TYPOGRAPHY.prompt + TYPOGRAPHY.lineHeightExtra, align: 'center', monospace: false },
  { name: 'message', width: LAYOUT.labelWidth, height: LAYOUT.labelHeight, fontSize: TYPOGRAPHY.message, lineHeight: TYPOGRAPHY.message + TYPOGRAPHY.lineHeightExtra, align: 'center', monospace: true },
  ...(['leftUpgrade', 'rightUpgrade'] as const).map(name => ({ name, width: 264, height: 80, fontSize: 24, lineHeight: 34, align: 'center' as const, monospace: false })),
  ...GAME_MODES.map((mode) => ({ name: mode, width: MODE_CARD_WIDTH, height: 68, fontSize: 22, lineHeight: 32, align: 'center' as const, monospace: false })),
  { name: 'ranking', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 20, lineHeight: 30, align: 'center', monospace: false },
  { name: 'rankBook', width: RANKING_BUTTON_WIDTH, height: 32, fontSize: 20, lineHeight: 30, align: 'center', monospace: false },
  { name: 'weapon', width: 220, height: 36, fontSize: 19, lineHeight: 26, align: 'left', monospace: false },
  { name: 'charge', width: 82, height: 60, fontSize: 18, lineHeight: 24, align: 'center', monospace: false },
  { name: 'bomb', width: 150, height: 30, fontSize: 18, lineHeight: 30, align: 'center', monospace: false },
  { name: 'challenge', width: 480, height: 32, fontSize: 20, lineHeight: 32, align: 'center', monospace: false }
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
  return (`00000000${Math.floor(value)}`).slice(-8)
}

function isGameMode(value: string): value is GameMode {
  return value === 'expedition' || value === 'survival'
}

export class GameApp {
  readonly renderer = new VectorRenderer()
  private readonly world = new GeometryWorld()
  private readonly synth = new Synth()
  private readonly controls: ControlState = {
    move: { x: 0, y: 0 },
    aim: { x: 0, y: 0 },
    engaged: false,
    start: false,
    pause: false
  }

  private readonly touchControls = new TouchControls()
  private readonly leftStick = this.touchControls.left
  private readonly rightStick = this.touchControls.right
  private readonly keys = new Set<string>()
  private readonly effects = new FireworkEffects()
  private readonly exhaust = new ExhaustEmitter()
  private readonly stars: Star[] = []
  private readonly backgroundTheme = selectBackgroundTheme()
  private readonly themeGridRgb = hexToRgb(this.backgroundTheme.grid)
  private readonly themeEdgeRgb = hexToRgb(this.backgroundTheme.edge)
  private readonly gridWells: number[] = []
  private readonly gridWellField = new GridWellField()
  private readonly activeGridRipples: Shockwave[] = []
  private readonly gravitySources: GravitySource[] = []
  private readonly gridLattice = new ReactiveGridLattice(GRID_SPRING_STIFFNESS, GRID_SPRING_DAMPING, GRID_SPRING_COUPLING)
  private readonly labels: TextLabel[] = []
  private readonly labelsByName = new Map<string, TextLabel>()
  private readonly leaderboard: LocalLeaderboard
  readonly rankCollection: RankCollection
  private readonly leaderboardPanel: LeaderboardPanel
  private readonly social: SocialLink
  private challenge: { mode: GameMode; score: number } | null = null
  private challengePassed = false
  private runTracked = false
  private leaderboardInputDelay = 0
  private leaderboardAudioTail = 0
  private interstitialAttempted = false
  private interstitialPending = false
  private adPending = false
  private revivesUsed = 0
  private finishedRuns = 0
  private lastInterstitialAt = Number.NEGATIVE_INFINITY
  private readonly bombButton: Vector = { x: 0, y: 0 }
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
  private cameraZoom = 1
  private slowMotion = 0
  private qualityTier = 2
  private qualityHold = 0
  private qualityDirection = 0
  private frameCost = 16.7
  private frameWork = 0
  private messageTimer = 0
  private time = 0
  private titleFireworkTimer = 0.5
  private highScoreClock = 0
  private storedHighScore = 0
  private savedHighScore = 0
  private highScoreWriteFailed = false
  private readonly modeScores: Partial<Record<GameMode, number>> = {}
  private hudClock = 0
  private hudState = ''
  private lastFrameAt = 0
  private running = false
  private visible = true
  private contextReady = true
  private framePending = false
  private frameGeneration = 0
  private frame = this.makeFrame()
  private readonly keyboardMove: Vector = { x: 0, y: 0 }
  private readonly keyboardAim: Vector = { x: 0, y: 0 }
  private readonly distortionLenses: DistortionLens[] = Array.from({ length: 4 }, () => ({ uvX: 0.5, uvY: 0.5, radiusUv: 0.1, strength: 0 }))
  private readonly frameOptions = {
    camera: { halfWidth: 360, halfHeight: 640, offsetX: 0, offsetY: 0 },
    background: this.backgroundTheme.background,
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
  private chargeDisplay = 0
  private demoMode: 'play' | 'boss' | 'missile' | 'showcase' | null = null
  private demoElapsed = 0

  constructor(platform: PlatformHost, sink: FrameSink) {
    this.platform = platform
    this.sink = sink
    this.glCanvas = platform.glCanvas as { width: number; height: number }
    this.leaderboard = new LocalLeaderboard(platform)
    this.rankCollection = new RankCollection(platform)
    this.leaderboardPanel = new LeaderboardPanel(platform.createRaster)
    this.social = new SocialLink(platform)
    this.leaderboardPanel.setFriendsAvailable(this.social.available)
    this.platform.setDefaultShare?.(DEFAULT_SHARE)
    this.acceptLaunchOptions(this.platform.launchOptions?.() ?? null)
    this.platform.onLaunchOptions?.((options) => this.acceptLaunchOptions(options))
    for (const spec of LABEL_SPECS) {
      const label = new TextLabel({ ...spec, outlineWidth: TYPOGRAPHY.outlineWidth }, platform.createRaster)
      this.labels.push(label)
      this.labelsByName.set(spec.name, label)
    }
    this.labelOf('message').visible = false
    this.labelOf('weapon').visible = false
    this.labels.push(...this.leaderboardPanel.labels)
    this.platform.onFontLoaded?.(() => {
      for (const label of this.labels) label.dirty = true
    })
    this.populateStars()
    for (const mode of GAME_MODES) {
      let legacy = 0
      try {
        const value = Number(platform.storageGet(highScoreKey(mode)))
        legacy = Number.isSafeInteger(value) && value >= 0 ? value : 0
        this.leaderboard.importLegacy(mode, legacy)
      } catch {}
      this.modeScores[mode] = Math.max(legacy, this.leaderboard.snapshot(mode).entries[0]?.score ?? 0)
    }
    this.storedHighScore = this.modeScores[DEFAULT_MODE] ?? 0
    this.savedHighScore = this.storedHighScore
    this.modeScores[DEFAULT_MODE] = this.storedHighScore
    this.world.highScore = this.storedHighScore
    this.resizeWorld()
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.bindInput()
    this.lastFrameAt = this.platform.now()
    this.requestNextFrame()
  }

  runHandsFreeDemo(kind: 'play' | 'boss' | 'missile' | 'showcase' | boolean): void {
    this.leaderboardPanel.hide()
    this.runTracked = false
    const mode: 'play' | 'boss' | 'missile' | 'showcase' = kind === true ? 'missile' : kind === false ? 'play' : kind
    this.world.reset(mode === 'boss' || mode === 'play' || mode === 'showcase' ? 'expedition' : 'survival', 7)
    this.exhaust.reset()
    this.effects.clear()
    this.demoMode = mode
    if (mode === 'missile') this.world.missileTimer = Number.POSITIVE_INFINITY
    if (mode === 'boss' && this.world.expedition) {
      const stage = this.world.expedition.stages[0]
      this.world.expedition.approach = 0
      this.world.expedition.boss = new BossFight(stage.kind, stage.color, 0)
      this.world.expedition.boss.layout(this.world.width, this.world.height, this.unitsPerCssPixel)
      this.world.expedition.boss.phase = 'warning'
      this.world.expedition.boss.timer = 0.8
      this.world.player.x = 0
      this.world.player.y = -210
      this.world.activateWeapon('lightning')
      this.world.spawnWeaponPickup(-160, -140, 'wingman')
      this.world.spawnWeaponPickup(160, -140, 'split')
    }
    if (mode === 'showcase' && this.world.expedition) {
      // Arrange geometric Boss, all 6 weapon pickups, active wingmen, and jagged lightning for visual QA!
      this.world.player.invulnerable = 1e9
      this.world.player.x = 0
      this.world.player.y = -180
      const boss = new BossFight('rift', COLORS.magenta, 1)
      boss.layout(this.world.width, this.world.height, this.unitsPerCssPixel)
      boss.x = 0
      boss.y = 210
      boss.phase = 'open'
      boss.update(0.016, this.world.player, this.world.width, this.world.height)
      this.world.expedition.boss = boss
      this.world.activateWeapon('wingman')
      this.world.lightningArcs.push({
        points: [0, -155, -24, -60, 18, 35, -14, 125, 0, 210],
        branches: [[18, 35, 58, 65, 86, 98], [-24, -60, -68, -22, -92, 12]],
        color: WEAPON_PICKUP_ART.lightning,
        life: 99,
        maxLife: 99,
        width: 4.8
      })
      for (let i = 0; i < WEAPON_PICKUP_KINDS.length; i += 1) {
        const col = i % 3
        const row = Math.floor(i / 3)
        const pickup = this.world.spawnWeaponPickup((col - 1) * 155, -15 - row * 95, WEAPON_PICKUP_KINDS[i])
        pickup.vx = pickup.vy = pickup.spawnTimer = 0
      }
      this.world.spawnGeoms(95, -240, 8)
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
      this.stars.push({
        x: rx - 0.5,
        y: ry - 0.5,
        size: (1.6 + layer * 1.1) + (index % 4) * 0.4,
        phase: index * 1.717,
        depth
      })
    }
  }

  private bindInput(): void {
    this.platform.onTouch({
      start: (point) => this.onTouchStart(point),
      move: (point) => this.onTouchMove(point),
      end: (id) => this.onTouchEnd(id)
    })
    this.platform.onKey({
      down: (event) => this.onKeyDown(event.key.toLowerCase()),
      up: (event) => this.keys.delete(event.key.toLowerCase())
    })
    this.platform.onVisibility((visible) => {
      this.visible = visible
      if (!visible) {
        this.suspendRun()
      } else {
        this.lastFrameAt = this.platform.now()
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
    this.leaderboardAudioTail = 0
    this.frameGeneration += 1
    this.frame = this.makeFrame()
    this.framePending = false
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.controls.start = false
    this.controls.pause = false
    if (this.world.state === 'playing') this.world.state = 'paused'
    this.synth.setPaused(true)
    this.persistHighScore(0, true)
    if (this.runTracked) this.social.publishScore(this.world.mode, this.world.score, true)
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

  private openStandings(mode: GameMode): void {
    if (!this.leaderboardPanel.showsFriendArea) return
    this.social.showStandings(mode, this.challenge?.mode === mode ? this.challenge.score : 0)
  }

  private shareChallenge(): void {
    if (!this.platform.share) return
    this.platform.share({
      title: `我在几何空战·${MODE_COPY[this.world.mode].name}拿下 ${Math.floor(this.world.score)} 分，来超越我！`,
      query: `challenge=${this.world.mode}&score=${Math.max(1, Math.floor(this.world.score))}`
    })
  }

  private applyCanvasResolution(): void {
    const dpr = clamp(this.devicePixelRatio, 1, QUALITY_DPR_CAPS[this.qualityTier])
    this.glCanvas.width = Math.max(1, Math.round(this.metricsWidth * dpr))
    this.glCanvas.height = Math.max(1, Math.round(this.metricsHeight * dpr))
  }

  private resizeWorld(): void {
    const metrics = this.platform.metrics()
    this.metricsWidth = metrics.width
    this.metricsHeight = metrics.height
    this.devicePixelRatio = metrics.pixelRatio ?? 1
    this.applyCanvasResolution()
    this.unitsPerCssPixel = DESIGN_WIDTH / metrics.width
    const worldHeight = Math.max(360, DESIGN_WIDTH * metrics.height / metrics.width)
    this.touchControls.resize(DESIGN_WIDTH, worldHeight, this.unitsPerCssPixel)
    this.world.resize(DESIGN_WIDTH, worldHeight, this.unitsPerCssPixel)
    this.safeLeft = metrics.safeLeft * this.unitsPerCssPixel
    this.safeRight = metrics.safeRight * this.unitsPerCssPixel
    this.safeTop = metrics.safeTop * this.unitsPerCssPixel
    this.safeAreaBottomWorld = worldHeight - metrics.safeBottom * this.unitsPerCssPixel
    this.safeAreaHeightWorld = Math.max(0, (metrics.height - metrics.safeTop - metrics.safeBottom) * this.unitsPerCssPixel)
    this.menuBottomWorld = metrics.menuBottom * this.unitsPerCssPixel
    this.gridLayout = gridBounds(this.world.width, this.world.height, GRID_SPACING)
    this.bombButton.x = DESIGN_WIDTH * 0.5 - this.safeRight - (BOMB_ART.radius + 22) * this.unitsPerCssPixel
    this.bombButton.y = -worldHeight * 0.5 + Math.max(metrics.safeBottom * this.unitsPerCssPixel, 18 * this.unitsPerCssPixel) + (BOMB_ART.radius + 14) * this.unitsPerCssPixel
    const cards = this.modeCardRects()
    const lowestCard = cards.reduce((minY, card) => Math.min(minY, card.y - card.height * 0.5), 0)
    const cardGap = worldHeight < 600 ? 12 : 16
    const subOffset = (RANKING_BUTTON_WIDTH + RANKING_BUTTON_GAP) * 0.5
    const subY = lowestCard - cardGap - RANKING_BUTTON_HEIGHT * 0.5
    this.rankingButton.x = -subOffset
    this.rankingButton.y = subY
    this.rankBookButton.x = subOffset
    this.rankBookButton.y = subY
    this.exhaust.reset()
    this.syncSticks()
    if (this.leaderboardPanel.visible) {
      this.layoutLeaderboard()
      if (this.leaderboardPanel.showsFriendArea && !this.social.standingsShown) {
        this.openStandings(this.leaderboardPanel.selectedMode)
      }
    }
  }

  private touchToWorld(point: TouchPoint): TouchPoint {
    return {
      id: point.id,
      x: (point.x - this.metricsWidth * 0.5) * this.unitsPerCssPixel,
      y: -(point.y - this.metricsHeight * 0.5) * this.unitsPerCssPixel
    }
  }

  private onTouchStart(point: TouchPoint): void {
    if (this.interstitialPending || !this.contextReady || this.sink.available === false) return
    this.synth.unlock()
    const worldPoint = this.touchToWorld(point)
    if (this.leaderboardPanel.visible) {
      const action = this.leaderboardPanel.actionAt(worldPoint.x, worldPoint.y)
      if (action) this.handleLeaderboardAction(action)
      return
    }
    if (this.world.state === 'title') {
      const mode = this.modeCardAt(worldPoint.x, worldPoint.y)
      if (mode) {
        this.startMode(mode)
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
      else if (this.world.state === 'playing' && Math.abs(worldPoint.y + 48) <= 54) {
        if (Math.abs(worldPoint.x + 154) <= 138) this.world.chooseUpgrade(0)
        if (Math.abs(worldPoint.x - 154) <= 138) this.world.chooseUpgrade(1)
      }
      this.hudClock = 0
      return
    }
    if (this.world.state === 'playing' && this.isBombTap(worldPoint)) {
      this.world.useBomb()
      return
    }
    if (this.world.state === 'paused') this.world.state = 'playing'
    this.controls.start = true
    this.touchControls.start(worldPoint)
    this.syncSticks()
  }

  private isBombTap(point: TouchPoint): boolean {
    if ((this.leftStick.active && this.leftStick.id === point.id) || (this.rightStick.active && this.rightStick.id === point.id)) return false
    if (this.world.bombs <= 0 || !this.world.player.alive) return false
    const held = Number(this.leftStick.active) + Number(this.rightStick.active)
    const fingers = this.touchControls.singleHanded ? 1 : 2
    if (held >= fingers) return true
    return Math.hypot(point.x - this.bombButton.x, point.y - this.bombButton.y) <= BOMB_ART.radius * this.touchControls.unitsPerPixel
  }

  private onTouchMove(point: TouchPoint): void {
    if (this.leaderboardPanel.visible) return
    this.touchControls.move(this.touchToWorld(point))
    this.syncSticks()
  }

  private onTouchEnd(id: number): void {
    this.touchControls.end(id)
    this.syncSticks()
  }

  private syncSticks(): void {
    const vectors = this.touchControls.vectors()
    this.controls.move = vectors.move
    this.controls.aim = vectors.aim
    this.controls.engaged = vectors.engaged
    this.controls.independentAim = !this.touchControls.singleHanded
  }

  private onKeyDown(key: string): void {
    if (this.interstitialPending) return
    const held = this.keys.has(key)
    this.keys.add(key)
    if (this.leaderboardPanel.visible) {
      if (held) return
      const action = this.leaderboardPanel.keyAction(key)
      if (action) this.handleLeaderboardAction(action)
      return
    }
    if (!held && (this.world.state === 'title' || this.world.state === 'gameover')) {
      if (isGameMode(MODE_KEYS[key])) {
        this.synth.unlock()
        this.startMode(MODE_KEYS[key])
        return
      }
      if (key === 'l' || key === 'r') {
        this.synth.unlock()
        this.showRanking()
        return
      }
      if (key === 'm') {
        this.synth.unlock()
        this.showRankCollection()
        return
      }
    }
    if (!held && this.world.expedition?.choosing && (key === '1' || key === '2')) {
      this.world.chooseUpgrade(Number(key) - 1)
      this.hudClock = 0
      return
    }
    if (key === 'enter') {
      this.synth.unlock()
      if (this.world.state === 'title' || this.world.state === 'gameover') this.startMode(this.world.mode)
      else this.controls.start = true
    }
    if (!held && BOMB_KEYS.includes(key)) this.world.useBomb()
    if (!held && (key === 'p' || key === 'escape')) this.controls.pause = true
  }

  private modeCardRects(): readonly ModeCardRect[] {
    if (this.world.height < 600) {
      const y = -74 + this.compactMenuOffset()
      return VISIBLE_MODES.map((mode, i) => ({
        mode,
        x: (i - (VISIBLE_MODES.length - 1) * 0.5) * (COMPACT_CARD_WIDTH + 16),
        y,
        width: COMPACT_CARD_WIDTH,
        height: COMPACT_CARD_HEIGHT
      }))
    }
    return VISIBLE_MODES.map((mode, i) => ({
      mode,
      x: 0,
      y: -186 - i * (MODE_CARD_HEIGHT + 16),
      width: MODE_CARD_WIDTH,
      height: MODE_CARD_HEIGHT
    }))
  }

  private modeCardAt(x: number, y: number): GameMode | null {
    for (const card of this.modeCardRects()) {
      if (Math.abs(x - card.x) <= card.width * 0.5 && Math.abs(y - card.y) <= card.height * 0.5) return card.mode
    }
    return null
  }

  private compactMenuOffset(): number {
    return Math.max(0, this.world.height - this.safeAreaBottomWorld - 14)
  }

  private startMode(mode: GameMode): void {
    this.persistHighScore(0, true)
    this.modeScores[this.world.mode] = this.storedHighScore
    const record = this.modeScores[mode] ?? 0
    this.modeScores[mode] = record
    this.storedHighScore = this.savedHighScore = record
    this.highScoreClock = 0
    this.highScoreWriteFailed = false
    this.world.reset(mode)
    this.leaderboard.beginRun(mode)
    this.social.beginRun(mode)
    this.social.publishScore(mode, record, true)
    this.challengePassed = false
    this.runTracked = true
    this.interstitialAttempted = false
    this.revivesUsed = 0
    this.leaderboardPanel.hide()
    this.leaderboardAudioTail = this.leaderboardInputDelay = 0
    this.synth.setPaused(false)
    this.chargeDisplay = 0
    this.world.highScore = record
    this.demoMode = null
    this.slowMotion = this.shakeIntensity = this.flashIntensity = this.chromaIntensity = this.borderPulse = 0
    this.effects.clear()
    this.exhaust.reset()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.controls.start = false
    this.controls.pause = false
    this.hudClock = 0
    this.labelOf('message').visible = false
    this.messageTimer = 0
  }

  private showResults(): void {
    if (!this.runTracked || this.demoMode) return
    const rankAward = this.rankCollection.recordRun(this.world.score, this.platform.now())
    this.leaderboardPanel.show(this.leaderboard.record(this.world.score), this.world.mode, {
      message: this.resultMessage(),
      revive: this.canRevive(),
      share: Boolean(this.platform.share),
      rankAward,
      rankCollection: this.rankCollection.snapshot()
    })
    this.world.state = 'gameover'
    this.synth.setPaused(true)
    this.leaderboardInputDelay = 0.3
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.controls.start = this.controls.pause = false
    this.hudClock = 0
    this.layoutLeaderboard()
    this.persistHighScore(0, true)
    this.social.publishScore(this.world.mode, this.world.score, true)
    this.openStandings(this.world.mode)
    if (!this.canRevive()) void this.showSettlementAd()
  }

  private resultMessage(): string {
    if (this.world.expedition?.cleared === 3) return '远征凯旋\nEXPEDITION CLEAR'
    if (this.world.expedition) return '远征结束\n首领击破 ' + this.world.expedition.cleared + ' / 3'
    return DEATH_COPY.final.join('\n')
  }

  private showRanking(mode: GameMode = this.world.mode): void {
    this.leaderboardPanel.browse(this.leaderboard.snapshot(mode), mode, this.rankCollection.snapshot())
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.hudClock = 0
    this.layoutLeaderboard()
    this.openStandings(mode)
  }

  private showRankCollection(mode: GameMode = this.world.mode): void {
    this.leaderboardPanel.browseRanks(this.rankCollection.snapshot(), this.leaderboard.snapshot(mode), mode)
    this.keys.clear()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.hudClock = 0
    this.layoutLeaderboard()
  }

  private canRevive(): boolean {
    return !this.world.expedition && this.runTracked && !this.demoMode && this.revivesUsed < MAX_REVIVES_PER_RUN && Boolean(this.platform.showRewardedAd)
  }

  private async reviveWithAd(): Promise<void> {
    if (this.adPending || !this.canRevive()) return
    this.adPending = true
    this.leaderboardAudioTail = 0
    this.synth.setPaused(true)
    try {
      const result = await this.platform.showRewardedAd?.()
      if (result?.ended && this.world.state === 'gameover' && this.leaderboardPanel.visible) this.reviveRun()
    } catch (error) {
      console.error('激励视频显示失败', error)
    } finally {
      this.adPending = false
      this.leaderboardInputDelay = 0.3
      this.keys.clear()
      this.lastFrameAt = this.platform.now()
    }
  }

  private reviveRun(): void {
    const world = this.world
    this.revivesUsed += 1
    world.lives = Math.max(1, world.lives + 2)
    world.bombs = Math.max(world.bombs, 1)
    world.state = 'playing'
    world.player.alive = true
    world.player.invulnerable = 2.5
    world.player.respawnTimer = 0
    world.player.x = world.player.y = world.player.vx = world.player.vy = 0
    this.leaderboardPanel.hide()
    this.slowMotion = this.leaderboardAudioTail = 0
    this.messageTimer = 0
    this.labelOf('message').visible = false
    this.synth.setPaused(false)
    this.keys.clear()
    this.lastFrameAt = this.platform.now()
    this.hudClock = 0
    this.showMessage('SHIP RESTORED', COLORS.green, 1.4)
  }

  private async showSettlementAd(): Promise<void> {
    if (this.interstitialAttempted || this.adPending || !this.platform.showInterstitialAd || !this.visible || !this.contextReady || this.sink.available === false) return
    this.interstitialAttempted = true
    if (this.platform.showRewardedAd) {
      this.finishedRuns += 1
      const now = this.platform.now()
      if (this.finishedRuns % INTERSTITIAL_EVERY_RUNS !== 0 || now - this.lastInterstitialAt < INTERSTITIAL_GAP_MS) return
      this.lastInterstitialAt = now
    }
    this.interstitialPending = true
    this.leaderboardAudioTail = 0
    this.synth.setPaused(true)
    try {
      await this.platform.showInterstitialAd()
    } catch (error) {
      console.error('插屏广告显示失败', error)
    } finally {
      this.interstitialPending = false
      this.leaderboardInputDelay = 0.3
      this.keys.clear()
      this.lastFrameAt = this.platform.now()
    }
  }

  private handleLeaderboardAction(action: PanelAction): void {
    if (this.adPending || this.interstitialPending || this.leaderboardInputDelay > 0) return
    this.synth.unlock()
    if (action === 'revive') {
      void this.reviveWithAd()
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
      if (isGameMode(action)) this.showRanking(action)
      else if (action === 'close') this.leaderboardPanel.hide()
      return
    }
    if (action === 'menu') {
      this.leaderboardPanel.hide()
      this.world.state = 'title'
      this.persistHighScore(0, true)
      this.hudClock = 0
      return
    }
    this.startMode(isGameMode(action) ? action : this.world.mode)
  }

  private layoutLeaderboard(): void {
    this.leaderboardPanel.layout(this.world.width, this.world.height, this.safeLeft, this.safeRight,
      this.safeTop, this.world.height - this.safeAreaBottomWorld, this.menuBottomWorld)
    const { x, y, width, height } = this.leaderboardPanel.friendArea
    Object.assign(this.social.standings, { x, y, width, height })
    if (!this.leaderboardPanel.showsFriendArea) this.social.hideStandings()
  }

  private updateKeyboard(): void {
    const keys = this.keys
    const moveX = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
    const moveY = Number(keys.has('w') || keys.has('arrowup')) - Number(keys.has('s') || keys.has('arrowdown'))
    const aimX = Number(keys.has('l')) - Number(keys.has('j'))
    const aimY = Number(keys.has('i')) - Number(keys.has('k'))
    if (moveX || moveY) {
      const size = length(moveX, moveY)
      this.keyboardMove.x = moveX / size
      this.keyboardMove.y = moveY / size
      this.controls.move = this.keyboardMove
    } else if (!this.leftStick.active) {
      this.keyboardMove.x = this.keyboardMove.y = 0
      this.controls.move = this.keyboardMove
    }
    if (aimX || aimY) {
      const size = length(aimX, aimY)
      this.keyboardAim.x = aimX / size
      this.keyboardAim.y = aimY / size
      this.controls.aim = this.keyboardAim
    } else if (!this.rightStick.active && !(this.touchControls.singleHanded && this.leftStick.active)) {
      this.keyboardAim.x = this.keyboardAim.y = 0
      this.controls.aim = this.keyboardAim
    }
    this.controls.engaged = this.leftStick.active || (this.touchControls.singleHanded && Boolean(moveX || moveY))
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
    const started = this.platform.now()
    if (this.sink.available === false && this.world.state === 'playing') this.suspendRun()
    const frameMs = Math.min(50, dt * 1000)
    this.frameCost += (frameMs - this.frameCost) * 0.08
    this.frameDt = Math.min(dt, 0.034)
    this.evaluateQuality(dt)
    this.time += dt
    this.leaderboardInputDelay = Math.max(0, this.leaderboardInputDelay - dt)
    this.leaderboardAudioTail = Math.max(0, this.leaderboardAudioTail - dt)
    this.updateKeyboard()
    if (this.demoMode) {
      this.demoElapsed += dt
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
      this.controls.move = this.keyboardMove
      this.keyboardAim.x = Math.cos(this.demoElapsed * 1.1)
      this.keyboardAim.y = Math.sin(this.demoElapsed * 1.1)
      this.controls.aim = this.keyboardAim
      this.controls.engaged = true
      if (this.demoMode === 'missile') this.world.missileTimer = Number.POSITIVE_INFINITY
    }
    this.slowMotion = Math.max(0, this.slowMotion - dt)
    const timeScale = this.slowMotion > 0 ? 0.3 + 0.7 * (1 - this.slowMotion / DEATH_SLOW_SECONDS) : 1
    const scaledDt = dt * timeScale
    this.synth.setPaused((this.world.state === 'paused' || this.leaderboardPanel.visible) && this.leaderboardAudioTail === 0)
    this.synth.update(this.time, this.world.state === 'playing')
    this.world.update(scaledDt, this.controls, this.synth.beatSnapshot(), activeDt)
    this.synth.setPaused((this.world.state === 'paused' || this.leaderboardPanel.visible) && this.leaderboardAudioTail === 0)
    this.controls.start = false
    this.controls.pause = false
    if (!this.leaderboardPanel.visible && this.social.standingsShown) this.social.hideStandings()
    this.social.advance()
    const playing = this.world.state === 'playing'
    this.social.setPlaying(playing)
    if (playing) {
      this.social.refreshTarget(this.world.score)
      if (this.runTracked) this.social.publishScore(this.world.mode, this.world.score)
      if (!this.challengePassed && this.challenge?.mode === this.world.mode && this.runTracked && this.world.score >= this.challenge.score) {
        this.challengePassed = true
        this.showMessage('CHALLENGE CLEARED', COLORS.hud, 1.6)
        this.synth.tone(880, 0.3, 0.06, 'sine', 1.5)
      }
    }
    this.processWorldEvents(this.world.consumeEvents())
    if (this.world.state === 'gameover' && !this.leaderboardPanel.visible && !this.demoMode) this.showResults()
    this.updateVisualState(Math.min(scaledDt, 0.034))
    this.updateFeedback(dt)
    this.updateInterface(dt)
    this.render()
    this.persistHighScore(dt, this.world.state === 'gameover')
    this.frameWork += (Math.max(0, this.platform.now() - started) - this.frameWork) * 0.08
  }

  private evaluateQuality(dt: number): void {
    if (this.world.state !== 'playing' || this.leaderboardPanel.visible) {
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
    this.shakeIntensity *= Math.exp(-13 * dt)
    if (this.shakeIntensity < 0.05) this.shakeIntensity = 0
    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 2.5)
    this.chromaIntensity = Math.max(0, this.chromaIntensity - dt * 0.055)
    this.borderPulse = Math.max(0, this.borderPulse - dt * 2.8)
    this.cameraZoom += (1 - this.cameraZoom) * (1 - Math.exp(-8 * dt))
  }

  private processWorldEvents(events: WorldEvent[]): void {
    for (const event of events) {
      if (event.kind === 'shoot') {
        const angle = event.angle ?? this.world.player.angle
        const muzzle = 18 * this.unitsPerCssPixel
        const mx = event.x + Math.cos(angle) * muzzle
        const my = event.y + Math.sin(angle) * muzzle
        this.effects.spawnFirework({
          x: mx, y: my, color: COLORS.yellow, secondaryColor: COLORS.orange,
          count: 4, minSpeed: 90, maxSpeed: 230, duration: 0.09, width: 2.8, angle, spread: 1.1, bounce: false
        })
        this.effects.spawnFlare(mx, my, 14, COLORS.yellow, 0.05, 0.45)
        this.synth.shoot(event.amount)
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
        this.synth.tone(blocked ? 260 : 940, blocked ? 0.025 : 0.04, blocked ? 0.014 : 0.025, 'triangle', 0.3)
      } else if (event.kind === 'kill') {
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
        if (event.amount >= 500 || this.world.killChain >= 8) {
          this.effects.spawnPopup(event.x, event.y + 8, `+${event.amount}`, event.color, event.amount >= 5000 ? 1.18 : 0.92, 0.72)
        }
        this.shakeIntensity = Math.max(this.shakeIntensity, Math.min(6.5, 1.8 + count * 0.045))
        this.chromaIntensity = Math.max(this.chromaIntensity, count >= 80 ? 0.012 : 0.004)
        this.synth.explosion(count)
      } else if (event.kind === 'supernova') {
        const rgb = hexToRgb(COLORS.orange)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.orange, secondaryColor: COLORS.magenta, count: 190, minSpeed: 160, maxSpeed: 1080, duration: 1.55, width: 4.4 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 80, minSpeed: 280, maxSpeed: 940, duration: 0.95, width: 3.4 })
        this.effects.spawnFlare(event.x, event.y, 145, COLORS.white, 0.28, 1.65)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 960, life: 0.72, strength: 64, color: COLORS.white, bandWidth: 13 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 660, life: 0.82, strength: 48, color: COLORS.orange, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 440, 1050, rgb.r, rgb.g, rgb.b, 0.95)
        this.effects.spawnPopup(event.x, event.y + 16, 'SUPERNOVA!', COLORS.gold, 1.35, 1.05)
        this.showMessage(event.text, COLORS.gold, 1.35)
        this.addShake(20)
        this.cameraZoom = 0.965
        this.flashIntensity = Math.max(this.flashIntensity, 0.6)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.026)
        this.borderPulse = 1
        this.synth.supernova()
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
        this.synth.tone(720, 0.18, 0.05, 'triangle', 1.65)
      } else if (event.kind === 'lightning') {
        const primary = event.amount <= 1
        if (primary || this.qualityTier >= 1) {
          this.effects.spawnFirework({
            x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
            count: Math.max(4, Math.floor(event.weight * (this.qualityTier === 2 ? 1 : 0.6))),
            minSpeed: 110, maxSpeed: 390, duration: 0.22, width: 3.0, bounce: false
          })
          this.effects.spawnFlare(event.x, event.y, primary ? 24 : 16, COLORS.cyan, 0.07, 0.85)
        }
        if (primary && this.qualityTier >= 1) {
          const rgb = hexToRgb(event.color)
          this.gridLattice.kick(this.gridLayout, GRID_SPACING, event.x, event.y, 95, 130, rgb.r, rgb.g, rgb.b, 0.42)
        }
        if (primary) this.synth.tone(1180, 0.048, 0.022, 'sawtooth', 0.42)
      } else if (event.kind === 'split') {
        const sparkCount = this.qualityTier === 2 ? 18 : this.qualityTier === 1 ? 10 : 6
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: sparkCount, minSpeed: 160, maxSpeed: 480, duration: 0.34, width: 3.2 })
        this.effects.spawnFlare(event.x, event.y, 32, COLORS.gold, 0.09, 1.0)
        if (this.qualityTier >= 1) {
          const rgb = hexToRgb(event.color)
          this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 320, life: 0.24, strength: 18, color: event.color, bandWidth: 6 })
          this.gridLattice.kick(this.gridLayout, GRID_SPACING, event.x, event.y, 110, 180, rgb.r, rgb.g, rgb.b, 0.45)
        }
        this.synth.tone(980, 0.055, 0.024, 'triangle', 1.35)
      } else if (event.kind === 'boss_part') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: 96, minSpeed: 160, maxSpeed: 840, duration: 1.15, width: 4.0 })
        this.effects.spawnShatter(event.x, event.y, 26, COLORS.gold, 8, 340)
        this.effects.spawnFlare(event.x, event.y, 110, COLORS.white, 0.22, 1.45)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 740, life: 0.54, strength: 48, color: COLORS.gold, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 320, 780, rgb.r, rgb.g, rgb.b, 0.9)
        if (event.text) this.effects.spawnPopup(event.x, event.y + 16, event.text, COLORS.gold, 1.15, 0.95)
        this.addShake(15)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.018)
        this.synth.explosion(85)
      } else if (event.kind === 'boss_warning') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnShockwave({ x: 0, y: 0, radius: 24, speed: 920, life: 0.65, strength: 44, color: event.color, bandWidth: 16 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, 0, 0, 360, 720, rgb.r, rgb.g, rgb.b, 0.85)
        if (event.text) this.showMessage(event.text, event.color, 1.85)
        this.addShake(9)
        this.borderPulse = 1
        this.synth.tone(520, 0.28, 0.06, 'sawtooth', 1.45)
      } else if (event.kind === 'boss_phase') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 120, minSpeed: 180, maxSpeed: 960, duration: 1.25, width: 4.2 })
        this.effects.spawnFlare(event.x, event.y, 130, COLORS.white, 0.24, 1.55)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 860, life: 0.62, strength: 56, color: event.color, bandWidth: 13 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 380, 920, rgb.r, rgb.g, rgb.b, 0.95)
        if (event.text) this.showMessage(event.text, event.color, 1.35)
        this.addShake(18)
        this.cameraZoom = Math.min(this.cameraZoom, 0.968)
        this.flashIntensity = Math.max(this.flashIntensity, 0.35)
        this.borderPulse = Math.max(this.borderPulse, 0.85)
        this.synth.supernova()
      } else if (event.kind === 'geom') {
        this.effects.spawnFirework({ x: event.x, y: event.y, color: GEOM_ART.core, secondaryColor: COLORS.cyan, count: 5, minSpeed: 70, maxSpeed: 190, duration: 0.28, width: 3.0, bounce: false })
        this.synth.geomPickup(event.amount)
      } else if (event.kind === 'milestone') {
        const rgb = hexToRgb(COLORS.hud)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 16, speed: 540, life: 0.55, strength: 28, color: COLORS.hud, bandWidth: 20 })
        this.effects.spawnPopup(event.x, event.y + 20, `X${event.amount}!`, COLORS.hud, 1.35, 1.05)
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 260, 420, rgb.r, rgb.g, rgb.b, 0.65)
        this.showMessage(event.text, COLORS.hud, 1.05)
        this.synth.tone(880, 0.22, 0.055, 'triangle', 1.5)
      } else if (event.kind === 'shield') {
        const rgb = hexToRgb(event.color)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 56, minSpeed: 160, maxSpeed: 540, duration: 0.65, width: 4.0 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 18, speed: 340, life: 0.4, strength: 30, color: event.color, bandWidth: 22 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 240, 520, rgb.r, rgb.g, rgb.b, 0.85)
        this.showMessage('SHIELD BREAK', event.color, 0.8)
        this.synth.tone(640, 0.15, 0.045, 'triangle', 0.16)
      } else if (event.kind === 'death') {
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 180, minSpeed: 140, maxSpeed: 880, duration: 1.45, width: 4.8 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.red, secondaryColor: COLORS.orange, count: 140, minSpeed: 120, maxSpeed: 720, duration: 1.25, width: 4.4 })
        this.effects.spawnFlare(event.x, event.y, 160, COLORS.white, 0.34, 1.65)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 15, speed: 780, life: 0.9, strength: 58, color: COLORS.red, bandWidth: 32 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 460, life: 0.78, strength: 42, color: COLORS.white, bandWidth: 24 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 460, 1100, 255, 85, 77, 1.0)
        this.addShake(24)
        this.flashIntensity = 1
        this.chromaIntensity = 0.036
        this.borderPulse = 1
        this.slowMotion = DEATH_SLOW_SECONDS
        this.showDeathMessage()
        this.synth.tone(210, 0.42, 0.1, 'sawtooth', 0.08)
        this.leaderboardAudioTail = 0
      } else if (event.kind === 'reward' || event.kind === 'award' || event.kind === 'wave') {
        this.showMessage(event.text, event.color, 1.1)
        this.synth.tone(event.kind === 'reward' || event.kind === 'award' ? 760 : 430, 0.18, 0.05, 'sine', 1.7)
      } else if (event.kind === 'bomb') {
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.cyan, secondaryColor: COLORS.magenta, count: 190, minSpeed: 280, maxSpeed: 1220, duration: 1.35, width: 4.8 })
        this.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.yellow, count: 120, minSpeed: 320, maxSpeed: 1060, duration: 1.0, width: 3.8 })
        this.effects.spawnFlare(event.x, event.y, 185, COLORS.white, 0.35, 1.8)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 22, speed: 1550, life: 0.85, strength: 74, color: COLORS.white, bandWidth: 16 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 12, speed: 1080, life: 0.95, strength: 54, color: COLORS.cyan, bandWidth: 13 })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 700, life: 1.05, strength: 42, color: COLORS.magenta, bandWidth: 11 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 640, 1380, 66, 239, 255, 1.0)
        this.addShake(26)
        this.cameraZoom = 0.955
        this.flashIntensity = Math.max(this.flashIntensity, 0.78)
        this.chromaIntensity = Math.max(this.chromaIntensity, 0.034)
        this.borderPulse = 1
        this.synth.tone(96, 0.7, 0.14, 'sawtooth', 0.35)
        this.synth.explosion(100)
      } else if (event.kind === 'deflect') {
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: REPULSAR_SHIELD_ART.color, secondaryColor: COLORS.white,
          count: 10, minSpeed: 180, maxSpeed: 420, duration: 0.24, width: 3.2,
          angle: event.angle, spread: 1.35, bounce: false
        })
        this.effects.spawnFlare(event.x, event.y, 24, REPULSAR_SHIELD_ART.color, 0.08, 0.9)
        this.synth.tone(1320, 0.035, 0.02, 'triangle', 1.4)
      } else if (event.kind === 'mutate') {
        const rgb = hexToRgb(MUTATED_ART.color)
        this.effects.spawnFirework({
          x: event.x, y: event.y, color: MUTATED_ART.color, secondaryColor: COLORS.cyan,
          count: 28, minSpeed: 110, maxSpeed: 420, duration: 0.55, width: 3.4
        })
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 340, life: 0.32, strength: 22, color: MUTATED_ART.color, bandWidth: 8 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 170, 320, rgb.r, rgb.g, rgb.b, 0.65)
        this.synth.tone(360, 0.14, 0.04, 'sawtooth', 2.1)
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
        this.synth.explosion(90)
      } else if (event.kind === 'singularity') {
        const rgb = hexToRgb(SUPER_EVENT_ART.singularity)
        this.effects.spawnFirework({ x: event.x, y: event.y, color: SUPER_EVENT_ART.singularity, secondaryColor: COLORS.cyan, count: 145, minSpeed: 150, maxSpeed: 960, duration: 1.35, width: 4.2 })
        this.effects.spawnFlare(event.x, event.y, 130, COLORS.white, 0.24, 1.55)
        this.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 840, life: 0.62, strength: 58, color: SUPER_EVENT_ART.singularity, bandWidth: 12 })
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, event.x, event.y, 390, 920, rgb.r, rgb.g, rgb.b, 0.95)
        if (event.text) this.effects.spawnPopup(event.x, event.y + 14, event.text, COLORS.cyan, 1.25, 0.95)
        this.addShake(16)
        this.cameraZoom = Math.min(this.cameraZoom, 0.968)
        this.synth.supernova()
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
        this.synth.tone(620, 0.24, 0.06, 'square', 1.85)
      }
    }
  }

  private showMessage(text: string, color: string, duration: number): void {
    const label = this.labelOf('message')
    label.setText(text)
    label.setColor(color)
    label.visible = true
    this.messageTimer = duration
  }

  private showDeathMessage(): void {
    const kind = this.world.lives > 0 ? 'respawn' : 'final'
    this.showMessage(DEATH_COPY[kind].join('\n'), COLORS.red, 1.2)
  }

  private updateVisualState(dt: number): void {
    const targetCharge = clamp(this.world.supportCharge / SUPPORT_CHARGE_REQUIRED, 0, 1)
    if (targetCharge < this.chargeDisplay || this.world.state === 'title') this.chargeDisplay = targetCharge
    else if (this.world.state !== 'paused') {
      this.chargeDisplay += (targetCharge - this.chargeDisplay) * (1 - Math.exp(-14 * dt))
    }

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
    for (const hole of this.world.singularities) {
      if (!hole.dead) this.gravitySources.push({ x: hole.x, y: hole.y, mass: 1.55 })
    }

    this.effects.update(this.world.state === 'paused' ? 0 : dt, this.world.width * 0.5, this.world.height * 0.5, this.gravitySources)

    if (this.world.player.alive && this.world.state === 'playing') {
      if (!this.wasPlayerAlive) {
        this.effects.spawnShockwave({ x: this.world.player.x, y: this.world.player.y, radius: 8, speed: 560, life: 0.75, strength: 42, color: COLORS.cyan, bandWidth: 26 })
        this.effects.spawnFirework({ x: this.world.player.x, y: this.world.player.y, color: COLORS.cyan, secondaryColor: COLORS.white, count: 48, minSpeed: 140, maxSpeed: 460, duration: 0.7, width: 4.0 })
        this.effects.spawnFlare(this.world.player.x, this.world.player.y, 75, COLORS.cyan, 0.22, 1.2)
        this.gridLattice.applyExplosion(this.gridLayout, GRID_SPACING, this.world.player.x, this.world.player.y, 260, 560, 66, 239, 255, 0.9)
        this.synth.tone(520, 0.2, 0.05, 'triangle', 1.2)
      }
    }
    this.wasPlayerAlive = this.world.player.alive && this.world.state === 'playing'
    this.exhaust.update(this.world.state === 'paused' ? 0 : dt, this.world.player, this.world.state === 'playing', this.qualityTier, this.unitsPerCssPixel, this.world.escapeBoostTimer > 0)
    this.messageTimer -= dt
    if (this.messageTimer <= 0) this.labelOf('message').visible = false
  }

  private render(): void {
    const renderer = this.renderer
    renderer.begin()
    this.renderGrid(renderer)
    this.renderEntities(renderer)
    this.renderEffects(renderer)
    const titleGlow = this.world.state === 'title' && !this.leaderboardPanel.visible ? titleGlowPulse(this.time) : 0
    this.labelOf('title').glow = titleGlow
    if (titleGlow > 0) this.renderTitleHalo(renderer, titleGlow)
    renderer.setBlendMode('alpha')
    this.renderCharge(renderer)
    this.renderWeaponGauge(renderer)
    this.renderControls(renderer)
    this.renderModeCards(renderer)
    if (this.world.expedition?.choosing && this.world.state === 'playing') {
      renderer.setColor(COLORS.background, 168)
      renderer.rectFill(-this.world.width / 2, -this.world.height / 2, this.world.width, this.world.height)
      for (const x of [-154, 154]) {
        renderer.setColor('#020c18', 244)
        renderer.rectFill(x - 138, -102, 276, 108)
        renderer.setWidth(2)
        renderer.setColor(x < 0 ? COLORS.cyan : COLORS.violet, 208)
        renderer.rectStroke(x - 138, -102, 276, 108)
      }
    }
    if (this.flashIntensity > 0.01) {
      const width = this.world.width
      const height = this.world.height
      renderer.setColor(COLORS.white, Math.floor(this.flashIntensity * 86))
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    this.leaderboardPanel.render(renderer)
    for (const label of this.labels) {
      if (label.visible && label.dirty) this.platform.rasterizeLabel(label)
    }
    const shake = this.leaderboardPanel.visible ? 0 : this.shakeIntensity
    const jitterX = shake > 0 ? (Math.random() - 0.5) * shake : 0
    const jitterY = shake > 0 ? (Math.random() - 0.5) * shake : 0
    const zoom = this.world.state === 'playing' ? this.cameraZoom : 1
    const halfW = this.world.width * 0.5 / zoom
    const halfH = this.world.height * 0.5 / zoom
    this.frameOptions.camera.halfWidth = halfW
    this.frameOptions.camera.halfHeight = halfH
    this.frameOptions.camera.offsetX = -jitterX
    this.frameOptions.camera.offsetY = -jitterY
    const chainBoost = Math.min(0.28, this.world.killChain * 0.025)
    this.frameOptions.bloomIntensity =
      this.qualityTier === 2 ? (this.world.state === 'gameover' ? 0.35 : 1.1 + chainBoost) :
      this.qualityTier === 1 ? (this.world.state === 'gameover' ? 0.25 : 0.72) : 0
    this.frameOptions.bloomWide = this.qualityTier === 2
    this.frameOptions.bloomChroma = this.qualityTier === 2 ? this.chromaIntensity : 0
    this.frameOptions.trailDecay = this.world.state === 'paused' ? 0.92 : 0.75
    this.frameOptions.trailStrength = this.world.state === 'gameover' ? 0.15 : 0.46

    // Populate up to 4 live screen-space UV distortion lenses (shockwaves + black holes).
    let lensCount = 0
    const activeLenses: DistortionLens[] = []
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
    this.frameOptions.lenses = activeLenses
    this.frameOptions.overlays = this.social.overlays()
    this.sink.drawFrame(renderer, this.labels, this.frameOptions)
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
    this.prepareWarpedGrid(GRID_SPACING)

    // 1. Quiet resting grid lattice in alpha mode (high contrast backdrop).
    renderer.setBlendMode('alpha')
    this.drawGridLattice(renderer, false)
    if (this.qualityTier >= 1) this.drawFineGrid(renderer)

    // 2. Additive cosmic parallax starfield, heated grid energy waves, and neon arena border.
    renderer.setBlendMode('additive')
    const px = this.world.player.x
    const py = this.world.player.y
    for (const star of this.stars) {
      const twinkle = 0.45 + 0.55 * Math.sin(this.time * (1.8 + star.depth) + star.phase)
      const alpha = Math.floor((38 + star.depth * 62) * twinkle)
      let sx = star.x * width - px * star.depth * 0.045
      let sy = star.y * height - py * star.depth * 0.045
      const hw = width * 0.5
      const hh = height * 0.5
      if (sx < -hw) sx += width
      else if (sx > hw) sx -= width
      if (sy < -hh) sy += height
      else if (sy > hh) sy -= height
      renderer.setColor(this.backgroundTheme.stars, alpha)
      renderer.glowOrb(sx, sy, star.size * 2.2, star.depth > 0.7 ? 0.3 : 0, 0.85)
    }

    // Draw only heated/warped grid lines additively so ripples literally glow & bloom!
    this.drawGridLattice(renderer, true)

    // 3D extruded stadium neon walls: recessed inner frame + corner depth rails + bright top rim.
    const edgeR = this.themeEdgeRgb.r + (255 - this.themeEdgeRgb.r) * this.borderPulse
    const edgeG = this.themeEdgeRgb.g + (255 - this.themeEdgeRgb.g) * this.borderPulse
    const edgeB = this.themeEdgeRgb.b + (255 - this.themeEdgeRgb.b) * this.borderPulse
    const outerLeft = -width * 0.5 + LAYOUT.arenaInset
    const outerBottom = -height * 0.5 + LAYOUT.arenaInset
    const outerW = width - LAYOUT.arenaInset * 2
    const outerH = height - LAYOUT.arenaInset * 2
    const depthInset = 20
    renderer.setWidth(2.2)
    renderer.setRgb(edgeR, edgeG, edgeB, 68)
    renderer.neonRectStroke(outerLeft + depthInset, outerBottom + depthInset, outerW - depthInset * 2, outerH - depthInset * 2, 0.25)
    renderer.neonSegment(outerLeft, outerBottom, outerLeft + depthInset, outerBottom + depthInset, 0.3)
    renderer.neonSegment(outerLeft + outerW, outerBottom, outerLeft + outerW - depthInset, outerBottom + depthInset, 0.3)
    renderer.neonSegment(outerLeft + outerW, outerBottom + outerH, outerLeft + outerW - depthInset, outerBottom + outerH - depthInset, 0.3)
    renderer.neonSegment(outerLeft, outerBottom + outerH, outerLeft + depthInset, outerBottom + outerH - depthInset, 0.3)
    renderer.setWidth(STROKES.gridBoundary + this.borderPulse * 4)
    renderer.setRgb(edgeR, edgeG, edgeB, 240)
    renderer.neonRectStroke(outerLeft, outerBottom, outerW, outerH, 0.85)
  }

  private prepareWarpedGrid(spacing: number): void {
    const layout = this.gridLayout
    this.gridWells.length = 0
    for (const enemy of this.world.enemies) {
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
      this.gridWells.push(boss.x, boss.y, 320, boss.enraged ? 4.4 : 3.4)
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

    const dt = this.world.state === 'paused' ? 0 : this.frameDt
    this.gridWellField.build(layout, spacing, this.gridWells)
    this.gridLattice.advance(layout, spacing, dt, this.gridTarget)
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
    const points = this.gridLattice.points
    const heat = this.gridLattice.heat
    const heatR = this.gridLattice.heatR
    const heatG = this.gridLattice.heatG
    const heatB = this.gridLattice.heatB
    const baseR = this.themeGridRgb.r
    const baseG = this.themeGridRgb.g
    const baseB = this.themeGridRgb.b
    const rows = layout.rowCount
    const cols = layout.columnCount

    if (!heatedPass) {
      renderer.setWidth(1.2)
      renderer.setRgb(baseR, baseG, baseB, GRID_LINES.main.alpha)
    }

    const emitSegment = (idxA: number, idxB: number): void => {
      const h = heat[idxA] > heat[idxB] ? heat[idxA] : heat[idxB]
      const a = points[idxA]
      const b = points[idxB]
      if (!heatedPass) {
        if (h < 0.22) renderer.segment(a.x, a.y, b.x, b.y)
        return
      }
      if (h < 0.08) return
      const hr = (heatR[idxA] + heatR[idxB]) * 0.5
      const hg = (heatG[idxA] + heatG[idxB]) * 0.5
      const hb = (heatB[idxA] + heatB[idxB]) * 0.5
      const hasColor = hr + hg + hb > 12
      const targetR = hasColor ? hr : this.themeEdgeRgb.r
      const targetG = hasColor ? hg : this.themeEdgeRgb.g
      const targetB = hasColor ? hb : this.themeEdgeRgb.b
      const blend = Math.min(1, h * 1.05)
      renderer.setWidth(1.9 + blend * 2.3)
      renderer.setRgb(
        baseR + (targetR - baseR) * blend,
        baseG + (targetG - baseG) * blend,
        baseB + (targetB - baseB) * blend,
        Math.floor(42 + blend * 126)
      )
      renderer.neonSegment(a.x, a.y, b.x, b.y, 0.12 + blend * 0.28)
    }

    for (let c = 0; c < cols; c += 1) {
      const base = c * rows
      for (let r = 0; r < rows - 1; r += 1) emitSegment(base + r, base + r + 1)
    }
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols - 1; c += 1) emitSegment(c * rows + r, (c + 1) * rows + r)
    }
  }

  private drawFineGrid(renderer: VectorRenderer): void {
    const layout = this.gridLayout
    const points = this.gridLattice.points
    renderer.setWidth(0.85)
    renderer.setRgb(this.themeGridRgb.r, this.themeGridRgb.g, this.themeGridRgb.b, GRID_LINES.fine.alpha)
    for (let column = 0; column < layout.columnCount - 1; column += 1) {
      for (let row = 0; row < layout.rowCount - 1; row += 1) {
        const index = column * layout.rowCount + row
        const a = points[index]
        const b = points[index + 1]
        const c = points[index + layout.rowCount]
        const d = points[index + layout.rowCount + 1]
        renderer.segment((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (c.x + d.x) * 0.5, (c.y + d.y) * 0.5)
        renderer.segment((a.x + c.x) * 0.5, (a.y + c.y) * 0.5, (b.x + d.x) * 0.5, (b.y + d.y) * 0.5)
      }
    }
  }

  private renderEffects(renderer: VectorRenderer): void {
    renderer.setBlendMode('additive')
    this.renderExhaust(renderer)
    this.effects.render(renderer, this.time, this.qualityTier)
    for (const bullet of this.world.bullets) this.drawBullet(renderer, bullet)
    this.drawLightningArcs(renderer)
  }

  private renderExhaust(renderer: VectorRenderer): void {
    const exhaust = this.exhaust
    for (let index = 0; index < exhaust.count; index += 1) {
      const spark = exhaust.sparks[index]
      const life = spark.life / spark.duration
      const tail = 0.032 + life * 0.024
      const color = life > 0.74 ? EXHAUST_ART.hot : life > 0.35 ? EXHAUST_ART.gold : EXHAUST_ART.ember
      renderer.setColor(color, Math.floor(life * 240))
      renderer.spark(spark.x, spark.y, spark.x - spark.vx * tail, spark.y - spark.vy * tail, spark.width * (2.2 + life * 2.2), 0.72)
    }
    if (exhaust.strength > 0) {
      const jet = (16 + Math.sin(this.time * 54) * 3) * (1 + exhaust.boost * 1.15) * exhaust.strength * this.unitsPerCssPixel
      renderer.setColor(EXHAUST_ART.gold, Math.floor(exhaust.strength * 240))
      renderer.spark(
        exhaust.x, exhaust.y,
        exhaust.x - exhaust.directionX * jet, exhaust.y - exhaust.directionY * jet,
        (6.4 + exhaust.boost * 3.5) * this.unitsPerCssPixel, 0.92
      )
      renderer.setColor(EXHAUST_ART.hot, Math.floor(exhaust.strength * 220))
      renderer.glowOrb(exhaust.x, exhaust.y, (8 + exhaust.boost * 5) * this.unitsPerCssPixel, 0.35, 0.95)
    }
  }

  private drawBullet(renderer: VectorRenderer, bullet: Bullet): void {
    if (bullet.kind === 'missile') {
      this.drawMissile(renderer, bullet)
      return
    }
    const forwardX = Math.cos(bullet.angle)
    const forwardY = Math.sin(bullet.angle)
    if (bullet.kind === 'cluster') {
      // Heavy glowing magenta-gold geometric prism shell that splits at end-of-range!
      const r = bullet.radius * 1.45
      renderer.setColor(WEAPON_PICKUP_ART.split, 240)
      renderer.setWidth(2.8)
      renderer.neonPolygon(regularPolygon(6), bullet.x, bullet.y, r, this.time * 7 + bullet.angle, 0.9)
      renderer.setColor(COLORS.gold, 235)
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
        renderer.setColor(COLORS.gold, 235)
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
        renderer.setColor(COLORS.white, 240)
        renderer.neonPolygon(regularPolygon(4), bullet.x, bullet.y, 5.2, bullet.angle, 0.96)
      } else {
        renderer.setColor(COLORS.white, 235)
        renderer.glowOrb(bullet.x, bullet.y, 6.5, 0.25, 0.95)
      }
      return
    }
    if (bullet.kind === 'overload') {
      const tailX = bullet.x - forwardX * PROJECTILE_ART.overloadTail
      const tailY = bullet.y - forwardY * PROJECTILE_ART.overloadTail
      renderer.setColor(PROJECTILE_ART.overloadGlow, 248)
      renderer.spark(bullet.x + forwardX * 4, bullet.y + forwardY * 4, tailX, tailY, 9.5, 0.92)
      renderer.setColor(PROJECTILE_ART.overloadAccent, 210)
      renderer.glowOrb(bullet.x, bullet.y, 11, 0.5, 0.85)
      return
    }
    const tail = PROJECTILE_ART.bulletTail
    const x2 = bullet.x - forwardX * tail
    const y2 = bullet.y - forwardY * tail
    const color = bullet.source === 'ally' ? COLORS.cyan : PROJECTILE_ART.bulletGlow
    renderer.setColor(color, 250)
    renderer.spark(bullet.x + forwardX * 3, bullet.y + forwardY * 3, x2, y2, PROJECTILE_ART.coreWidth * 1.35, 0.88)
  }

  private drawMissile(renderer: VectorRenderer, bullet: Bullet): void {
    const forwardX = Math.cos(bullet.angle)
    const forwardY = Math.sin(bullet.angle)
    const x = bullet.x
    const y = bullet.y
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
    if (this.world.expedition?.boss) drawBossOpaqueMasks(renderer, this.world.expedition.boss)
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

    // 2. All luminous vector geometry in additive mode -> crisp hot cores + full dual-level bloom!
    renderer.setBlendMode('additive')
    if (this.world.expedition?.boss) drawBoss(renderer, this.world.expedition.boss, this.world.elapsed, this.qualityTier)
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
    for (const geom of this.world.geoms) if (!geom.dead) this.drawGeom(renderer, geom)
    for (const pickup of this.world.weaponPickups) if (!pickup.dead) this.drawWeaponPickup(renderer, pickup)
    for (const supply of this.world.supplies) if (!supply.dead) this.drawSupply(renderer, supply)
    for (const wing of this.world.wingmen) if (wing.life > 0) this.drawWingman(renderer, wing)
    for (const ally of this.world.allies) if (ally.life > 0) this.drawAlly(renderer, ally)
    this.drawSupport(renderer)
    if (this.world.player.alive) {
      const flicker = this.world.player.invulnerable > 0 && Math.floor(this.time * 14) % 2 === 0
      if (!flicker) this.drawPlayer(renderer)
      if (this.world.aimTarget && this.touchControls.singleHanded) this.drawAimReticle(renderer, this.world.aimTarget)
    }
  }

  private drawWeaponPickup(renderer: VectorRenderer, pickup: WeaponPickup): void {
    const scale = this.unitsPerCssPixel
    const blink = pickup.life < 3 ? 0.35 + 0.65 * Math.abs(Math.sin(this.time * 18)) : 1
    const fade = (pickup.spawnTimer > 0 ? 1 - pickup.spawnTimer / 0.3 : 1) * blink
    const color = WEAPON_PICKUP_ART[pickup.kind]
    const radius = pickup.radius
    const pulse = 1 + Math.sin(this.time * 7 + pickup.age * 3) * 0.08
    const alpha = Math.floor(fade * 245)

    // Pulsing outer geometric halo + rotating hexagonal capsule
    renderer.setColor(color, Math.floor(fade * 145))
    renderer.shockRing(pickup.x, pickup.y, radius * 1.28 * pulse, 5.5 * scale, 0.72)
    renderer.setWidth(2.8 * scale)
    renderer.setColor(color, alpha)
    renderer.neonPolygon(regularPolygon(6), pickup.x, pickup.y, radius, this.time * 1.2, 0.88)
    renderer.setWidth(1.6 * scale)
    renderer.setColor(COLORS.white, Math.floor(fade * 155))
    renderer.neonPolygon(regularPolygon(3), pickup.x, pickup.y, radius * 0.76, -this.time * 1.6, 0.7)

    // Distinct crisp geometric icon inside the pickup capsule
    renderer.setColor(COLORS.white, alpha)
    renderer.setWidth(2.4 * scale)
    if (pickup.kind === 'wingman') {
      // Twin flanking wingmen chevrons + center core
      renderer.neonPolygon(regularPolygon(3), pickup.x - 6.5 * scale, pickup.y - 1 * scale, 4.4 * scale, Math.PI * 0.5, 0.92)
      renderer.neonPolygon(regularPolygon(3), pickup.x + 6.5 * scale, pickup.y - 1 * scale, 4.4 * scale, Math.PI * 0.5, 0.92)
      renderer.glowOrb(pickup.x, pickup.y + 3 * scale, 4 * scale, 0.25, 0.95)
    } else if (pickup.kind === 'lightning') {
      renderer.neonPolyline(this.rotateFlat(LIGHTNING_ICON_FLAT, pickup.x, pickup.y, 0, scale), false, 0.96)
    } else if (pickup.kind === 'homing') {
      renderer.neonPolyline(this.rotateFlat(MISSILE_HULL_FLAT, pickup.x, pickup.y, Math.PI * 0.5, 0.72 * scale), true, 0.92)
    } else if (pickup.kind === 'split') {
      for (let i = 0; i < 6; i += 1) {
        const a = i * Math.PI / 3 + this.time * 1.4
        renderer.neonSegment(
          pickup.x + Math.cos(a) * 3.5 * scale, pickup.y + Math.sin(a) * 3.5 * scale,
          pickup.x + Math.cos(a) * 9.8 * scale, pickup.y + Math.sin(a) * 9.8 * scale,
          0.95
        )
      }
      renderer.glowOrb(pickup.x, pickup.y, 4.5 * scale, 0.4, 0.96)
    } else if (pickup.kind === 'ricochet') {
      renderer.neonPolyline(this.rotateFlat(RICOCHET_ICON_FLAT, pickup.x, pickup.y, 0, scale), false, 0.95)
    } else {
      renderer.neonPolyline(this.rotateFlat(OVERLOAD_ICON_FLAT, pickup.x, pickup.y, 0, 0.85 * scale), false, 0.95)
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
    // Subtle energy formation tether back to the main fighter
    if (this.world.player.alive) {
      renderer.setWidth(1.4 * scale)
      renderer.setColor(WEAPON_PICKUP_ART.wingman, Math.floor(blink * 68))
      renderer.neonSegment(this.world.player.x, this.world.player.y, wing.x, wing.y, 0.5)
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
    const highDetail = this.qualityTier >= 1
    for (const arc of this.world.lightningArcs) {
      const ratio = clamp(arc.life / arc.maxLife, 0, 1)
      if (highDetail) {
        renderer.setColor(arc.color, Math.floor(ratio * 225))
        renderer.setWidth(arc.width * 1.9 * scale)
        renderer.neonPolyline(arc.points, false, 0.62)
      }
      renderer.setColor(COLORS.white, Math.floor(ratio * 255))
      renderer.setWidth(arc.width * (highDetail ? 0.78 : 1.1) * scale)
      renderer.neonPolyline(arc.points, false, 0.98)
      renderer.setColor(COLORS.cyan, Math.floor(ratio * 210))
      renderer.setWidth(arc.width * 0.55 * scale)
      for (const branch of arc.branches) {
        renderer.neonPolyline(branch, false, 0.9)
      }
      if (highDetail && arc.points.length >= 2) {
        const ex = arc.points[arc.points.length - 2]
        const ey = arc.points[arc.points.length - 1]
        renderer.setColor(COLORS.white, Math.floor(ratio * 240))
        renderer.glowOrb(ex, ey, 18 * scale * ratio, 0.6, 0.98)
      }
    }
  }

  private renderWeaponGauge(renderer: VectorRenderer): void {
    const weapon = this.world.activeWeapon
    if (!weapon || (this.world.state !== 'playing' && this.world.state !== 'paused') || this.world.expedition?.choosing) return
    const scale = this.unitsPerCssPixel
    const color = WEAPON_PICKUP_ART[weapon]
    const ratio = clamp(this.world.weaponTimer / Math.max(0.1, this.world.weaponMaxTimer), 0, 1)
    const x = -this.world.width * 0.5 + this.safeLeft + 18 * scale
    const y = this.world.height * 0.5 - Math.max(LAYOUT.hudMinimumTop, this.safeTop + LAYOUT.hudSafePadding, this.menuBottomWorld + LAYOUT.hudSafePadding) - LAYOUT.scoreHeight - 36 * scale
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
    const r = (22 + Math.sin(this.time * 12) * 2.5) * this.unitsPerCssPixel
    const len = 7 * this.unitsPerCssPixel
    renderer.setWidth(2.6 * this.unitsPerCssPixel)
    renderer.setColor(COLORS.cyan, 135)
    for (let corner = 0; corner < 4; corner += 1) {
      const a = corner * Math.PI * 0.5 + this.time * 1.6
      const cx = target.x + Math.cos(a) * r
      const cy = target.y + Math.sin(a) * r
      const tx = -Math.sin(a) * len
      const ty = Math.cos(a) * len
      renderer.neonSegment(cx - tx * 0.5, cy - ty * 0.5, cx + tx * 0.5, cy + ty * 0.5, 0.65)
    }
  }

  private drawGeom(renderer: VectorRenderer, geom: Geom): void {
    const blink = geom.life < 2 ? 0.35 + Math.abs(Math.sin(geom.phase * 2.2)) * 0.65 : 1
    const alpha = Math.floor(blink * 245)
    renderer.setColor(GEOM_ART.glow, Math.floor(blink * 120))
    renderer.glowOrb(geom.x, geom.y, GEOM_ART.radius * 2.4, 0.35, 0.8)
    renderer.setWidth(GEOM_ART.coreWidth * 1.35)
    renderer.setColor(GEOM_ART.core, alpha)
    renderer.neonPolygon(regularPolygon(4), geom.x, geom.y, GEOM_ART.radius, geom.phase * 0.65, 0.88)
  }

  private drawPlayer(renderer: VectorRenderer): void {
    const player = this.world.player
    renderer.setColor(FIGHTER_GLOW_COLOR, 95)
    renderer.glowOrb(player.x, player.y, 28 * COMBAT_ART_SCALE, 0.2, 0.6)
    renderer.setColor(FIGHTER_HULL_COLOR, 255)
    this.drawPlayerPath(renderer, FIGHTER_OUTER_FLAT, FIGHTER_OUTER_STROKE, player, 0.92)
    renderer.setColor(FIGHTER_GLOW_COLOR, 245)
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

  private drawAlly(renderer: VectorRenderer, ally: Ally): void {
    const forwardX = Math.cos(ally.angle)
    const forwardY = Math.sin(ally.angle)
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
    // GW3 Attack Drone: sleek electric-cyan twin-wing escort chevron.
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

  private renderCharge(renderer: VectorRenderer): void {
    if ((this.world.state !== 'playing' && this.world.state !== 'paused') || this.world.expedition?.choosing) return
    const scale = this.unitsPerCssPixel
    const x = -this.world.width * 0.5 + this.safeLeft + 14 * scale
    const height = Math.min(130 * scale, this.world.height * 0.3)
    const bottom = -height * 0.5
    const fraction = this.chargeDisplay
    const ready = this.world.supportCharge >= SUPPORT_CHARGE_REQUIRED
    const color = ready ? COLORS.cyan : GEOM_ART.core
    renderer.setColor('#050e17', 235)
    renderer.rectFill(x - 5 * scale, bottom - 5 * scale, 10 * scale, height + 10 * scale)
    renderer.setColor(GEOM_ART.core, 95)
    renderer.setWidth(0.9 * scale)
    renderer.rectStroke(x - 5 * scale, bottom - 5 * scale, 10 * scale, height + 10 * scale)
    renderer.setColor(GEOM_ART.core, 26)
    renderer.rectFill(x - 2 * scale, bottom, 4 * scale, height)
    if (fraction > 0) {
      renderer.setColor(color, 225)
      renderer.rectFill(x - 2 * scale, bottom, 4 * scale, height * fraction)
      renderer.setColor(COLORS.white, ready ? 245 : 175)
      renderer.rectFill(x - 2 * scale, bottom + height * fraction - Math.min(scale, height * fraction), 4 * scale, Math.min(scale, height * fraction))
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
    const baseColor = enemy.mutated ? MUTATED_ART.color : this.world.enemyColor(enemy.kind)
    const colorHex = flashing ? COLORS.white : baseColor
    const radius = ENEMY_ART_RADIUS[enemy.kind] * COMBAT_ART_SCALE * enemy.childScale * (enemy.kind === 'blackhole' ? enemy.mass : 1)
    const alphaValue = Math.floor(alpha * 252)
    const stroke = (STROKES.enemyMain + enemy.hitFlash * 8) * COMBAT_ART_SCALE
    const coreMix = flashing ? 0.98 : 0.82
    renderer.setWidth(stroke)
    renderer.setColor(colorHex, alphaValue)

    if (enemy.kind === 'wanderer') {
      // Canonical GW Violet 4-Blade Pinwheel + glowing center hub!
      for (let arm = 0; arm < 4; arm += 1) {
        const angle = enemy.angle + arm * Math.PI * 0.5
        const sideAngle = angle - Math.PI * 0.5
        const path = this.pathScratch
        path.length = 0
        path.push(
          enemy.x + Math.cos(angle) * 2, enemy.y + Math.sin(angle) * 2,
          enemy.x + Math.cos(angle) * radius * 0.45 + Math.cos(sideAngle) * radius * 0.36,
          enemy.y + Math.sin(angle) * radius * 0.45 + Math.sin(sideAngle) * radius * 0.36,
          enemy.x + Math.cos(angle) * radius * 1.04 + Math.cos(sideAngle) * radius * 0.12,
          enemy.y + Math.sin(angle) * radius * 1.04 + Math.sin(sideAngle) * radius * 0.12,
          enemy.x + Math.cos(angle) * radius * 0.58 - Math.cos(sideAngle) * radius * 0.22,
          enemy.y + Math.sin(angle) * radius * 0.58 - Math.sin(sideAngle) * radius * 0.22
        )
        renderer.neonPolyline(path, false, coreMix)
      }
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.42, 0.35, 0.95)
    } else if (enemy.kind === 'grunt') {
      // Canonical GW Electric Cyan Diamond with breathing squish-stretch animation!
      const squish = Math.sin(this.time * 7.5 + enemy.phase) * 0.14
      const rx = radius * (1 + squish)
      const ry = radius * (1 - squish)
      const outer = this.pathScratch
      outer.length = 0
      outer.push(enemy.x, enemy.y + ry, enemy.x + rx, enemy.y, enemy.x, enemy.y - ry, enemy.x - rx, enemy.y)
      renderer.neonPolyline(outer, true, coreMix)
      renderer.setColor(colorHex, Math.floor(alphaValue * 0.55))
      renderer.setWidth(stroke * 0.62)
      outer.length = 0
      outer.push(enemy.x, enemy.y + ry * 0.5, enemy.x + rx * 0.5, enemy.y, enemy.x, enemy.y - ry * 0.5, enemy.x - rx * 0.5, enemy.y)
      renderer.neonPolyline(outer, true, 0.65)
    } else if (enemy.kind === 'weaver') {
      // Canonical GW Neon Green Square-in-Square Jewel!
      const rot = Math.PI * 0.25 + Math.sin(enemy.age * 2.4) * 0.14
      renderer.neonPolygon(regularPolygon(4), enemy.x, enemy.y, radius, rot, coreMix)
      renderer.setWidth(stroke * 0.68)
      renderer.neonPolygon(regularPolygon(4), enemy.x, enemy.y, radius * 0.58, rot + Math.PI * 0.25, 0.78)
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.34, 0.3, 0.92)
    } else if (enemy.kind === 'spinner') {
      // Canonical GW Hot Pink Square with full vertex-to-vertex X diagonals + hot node!
      renderer.neonPolygon(regularPolygon(4), enemy.x, enemy.y, radius, enemy.angle, coreMix)
      const diagonalX = Math.cos(enemy.angle)
      const diagonalY = Math.sin(enemy.angle)
      const crossX = -diagonalY
      const crossY = diagonalX
      renderer.setWidth(stroke * 0.76)
      renderer.neonSegment(enemy.x - diagonalX * radius, enemy.y - diagonalY * radius, enemy.x + diagonalX * radius, enemy.y + diagonalY * radius, 0.88)
      renderer.neonSegment(enemy.x - crossX * radius, enemy.y - crossY * radius, enemy.x + crossX * radius, enemy.y + crossY * radius, 0.88)
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.36, 0.35, 0.95)
    } else if (enemy.kind === 'snake') {
      // Canonical GW Golden-Orange Undulating Snake + Electric Cyan Sharp Arrowhead!
      for (let index = enemy.segments.length - 1; index >= 0; index -= 1) {
        const segment = enemy.segments[index]
        const segmentRadius = snakeSegmentRadius(enemy.segments.length, index)
        renderer.setColor(this.world.enemyColor(enemy.kind), Math.floor(alphaValue * (0.58 + (enemy.segments.length - index) / enemy.segments.length * 0.42)))
        renderer.setWidth(stroke * 0.82)
        renderer.neonPolygon(regularPolygon(4), segment.x, segment.y, segmentRadius, segment.angle + Math.PI * 0.25, 0.76)
      }
      renderer.setWidth(stroke * 1.15)
      renderer.setColor(flashing ? COLORS.white : COLORS.cyan, alphaValue)
      renderer.neonPolygon(regularPolygon(3), enemy.x, enemy.y, radius, enemy.angle, 0.94)
    } else if (enemy.kind === 'rocket') {
      // Canonical GW2 Waves Orange Swept-Fin Rocket Arrow + blazing exhaust streak!
      const fx = Math.cos(enemy.angle)
      const fy = Math.sin(enemy.angle)
      if (enemy.spawnTimer <= 0) {
        const jet = radius * (1.7 + Math.sin(this.time * 52 + enemy.phase) * 0.45)
        renderer.setColor(COLORS.gold, alphaValue)
        renderer.spark(enemy.x - fx * radius * 0.65, enemy.y - fy * radius * 0.65, enemy.x - fx * (radius * 0.65 + jet), enemy.y - fy * (radius * 0.65 + jet), 7.5, 0.94)
      }
      renderer.setColor(colorHex, alphaValue)
      renderer.neonPolyline(this.rotateFlat(ROCKET_HULL_FLAT, enemy.x, enemy.y, enemy.angle, radius), true, coreMix)
      renderer.setColor(COLORS.white, Math.floor(alphaValue * 0.9))
      renderer.glowOrb(enemy.x + fx * radius * 0.7, enemy.y + fy * radius * 0.7, radius * 0.38, 0.35, 0.96)
    } else if (enemy.kind === 'mutator') {
      // Canonical GW2/3 Electric Blue Crackling Jagged Star!
      const points = this.pathScratch
      points.length = 0
      const spikes = 10
      const jitterTick = Math.floor(this.time * 18)
      for (let i = 0; i < spikes; i += 1) {
        const a = enemy.angle + i * Math.PI * 2 / spikes
        const isTip = i % 2 === 0
        const jitter = Math.sin(i * 4.7 + jitterTick * 2.3 + enemy.phase) * 0.16
        const rr = radius * ((isTip ? 1.16 : 0.52) + jitter)
        points.push(enemy.x + Math.cos(a) * rr, enemy.y + Math.sin(a) * rr)
      }
      renderer.neonPolyline(points, true, coreMix)
      renderer.setColor(COLORS.cyan, Math.floor(alphaValue * 0.85))
      renderer.glowOrb(enemy.x, enemy.y, radius * 0.55, 0.6, 0.96)
    } else if (enemy.kind === 'proton') {
      const spin = this.time * 12 + enemy.phase
      renderer.setColor(flashing ? COLORS.white : colorHex, alphaValue)
      renderer.glowOrb(enemy.x, enemy.y, radius * 1.75, 0.75, 0.94)
      renderer.neonPolygon(regularPolygon(4), enemy.x, enemy.y, radius, spin, 0.9)
    } else if (enemy.kind === 'repulsar') {
      // Canonical GW Crimson Repulsor + blazing Electric Cyan-White Curved FRONT SHIELD ARC!
      renderer.neonPolyline(this.rotateFlat(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, enemy.angle, radius), true, coreMix)
      renderer.setWidth(stroke * 0.68)
      renderer.neonPolyline(this.rotateFlat(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, enemy.angle, radius * 0.56), true, 0.65)
      // Unmistakable glowing frontal force shield!
      const shieldRadius = radius * 1.18
      const halfArc = REPULSAR_SHIELD_ART.arcHalfAngle
      renderer.setWidth(stroke * 1.25)
      renderer.setColor(REPULSAR_SHIELD_ART.color, alphaValue)
      renderer.neonArc(enemy.x, enemy.y, shieldRadius, enemy.angle - halfArc, enemy.angle + halfArc, 0.95)
      renderer.setWidth(stroke * 0.65)
      renderer.setColor(REPULSAR_SHIELD_ART.core, Math.floor(alphaValue * 0.85))
      renderer.neonArc(enemy.x, enemy.y, shieldRadius * 1.14, enemy.angle - halfArc * 0.78, enemy.angle + halfArc * 0.78, 0.9)
    } else {
      // Geometry Wars 2 Gravity Well (Black Hole) with swelling danger glow!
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
    if (this.world.state !== 'playing') return
    const scale = this.touchControls.unitsPerPixel
    const defaultY = -this.world.height * 0.5 + TOUCH.defaultBottom * scale
    const defaultX = this.world.width * 0.5 - TOUCH.defaultSide * scale
    const heading = this.touchControls.singleHanded && this.world.hasFireHeading ? this.world.fireHeading : null
    this.drawStick(renderer, this.leftStick, this.touchControls.singleHanded ? 0 : -defaultX, defaultY, COLORS.cyan, heading, scale)
    if (!this.touchControls.singleHanded) this.drawStick(renderer, this.rightStick, defaultX, defaultY, COLORS.magenta, null, scale)
    this.drawBombControl(renderer, scale)
  }

  private drawBombControl(renderer: VectorRenderer, scale: number): void {
    const bombs = this.world.bombs
    const x = this.bombButton.x
    const y = this.bombButton.y
    renderer.setColor(COLORS.background, 214)
    renderer.disc(x, y, BOMB_ART.radius * scale, 24)
    for (let index = 0; index < MAX_BOMBS; index += 1) {
      const radius = (BOMB_ART.radius - index * BOMB_ART.ringGap) * scale
      if (index < bombs) {
        renderer.setColor(BOMB_ART.core, index === 0 ? 235 : 190)
        renderer.setWidth((index === 0 ? 2.4 : 1.5) * scale)
      } else {
        renderer.setColor(BOMB_ART.spent, index === 0 ? 200 : 70)
        renderer.setWidth((index === 0 ? 2 : 1) * scale)
      }
      renderer.ring(x, y, radius, 24)
    }
    const label = this.labelOf('bomb')
    label.x = x
    label.y = y
    label.setText(bombs > 0 ? `炸弹 ${bombs}` : '炸弹 0')
    label.setColor(bombs > 0 ? BOMB_ART.core : BOMB_ART.spent)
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
    const compact = world.height < 600
    const state = `${world.state}:${world.mode}:${this.leaderboardPanel.visible ? 1 : 0}:${this.leaderboardPanel.reviveOffered ? 1 : 0}:${this.touchControls.singleHanded ? 1 : 0}:${world.width}x${world.height}`
    if (this.hudClock > 0 && state === this.hudState) return
    this.hudClock = HUD_REFRESH_INTERVAL
    this.hudState = state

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
    const charge = this.labelOf('charge')
    charge.visible = fighting && !world.expedition?.choosing && !this.leaderboardPanel.visible
    charge.x = -world.width * 0.5 + this.safeLeft + 24 * this.unitsPerCssPixel
    charge.y = -Math.min(130 * this.unitsPerCssPixel, world.height * 0.3) * 0.5 - 24 * this.unitsPerCssPixel
    charge.setColor(world.supportCharge >= SUPPORT_CHARGE_REQUIRED ? COLORS.cyan : GEOM_ART.core)
    charge.setText(world.supportCharge >= SUPPORT_CHARGE_REQUIRED ? '待命' : '充能')

    const weaponLabel = this.labelOf('weapon')
    const activeWeapon = world.activeWeapon
    weaponLabel.visible = fighting && activeWeapon !== null && !world.expedition?.choosing && !this.leaderboardPanel.visible
    if (activeWeapon) {
      weaponLabel.x = -world.width * 0.5 + this.safeLeft + 18 * this.unitsPerCssPixel + weaponLabel.config.width * 0.5
      weaponLabel.y = hud.y - LAYOUT.scoreHeight * 0.5 - 14 * this.unitsPerCssPixel
      weaponLabel.setColor(WEAPON_PICKUP_ART[activeWeapon])
      weaponLabel.setText(`${WEAPON_PICKUP_LABELS[activeWeapon]}  ${world.weaponTimer.toFixed(1)}s`)
    }

    const score = this.labelOf('score')
    score.x = hud.leftX + score.config.width * 0.5
    score.y = hud.y
    score.setText(`SCORE  ${scoreText(world.score)}\nHIGH   ${scoreText(world.highScore)}`)
    const status = this.labelOf('status')
    status.x = hud.rightX - status.config.width * 0.5
    status.y = hud.y
    const run = world.expedition
    if (run && world.state !== 'title') {
      const boss = run.boss
      const bossState = boss
        ? boss.phase === 'open'
          ? ' · 核心开放'
          : boss.livingParts > 0
            ? ` · 部件 ${boss.livingParts}`
            : boss.enraged
              ? ' · 暴走'
              : ''
        : ''
      const countdown = Math.ceil(Math.max(0, run.approach))
      const phase = boss
        ? BOSS_NAMES[boss.kind] + bossState
        : run.approach <= BOSS_WARNING_LEAD
          ? `⚠ 首领降临 ${countdown}s`
          : `清理敌群 · 首领 ${countdown}s`
      status.setText('第 ' + Math.min(run.cleared + Number(!run.choosing), 3) + ' / 3 波   ×' + world.multiplier + '   ◇ ' + world.lives + '   ● ' + world.bombs + '\n' + (run.choosing ? '首领击破 · 选择改装' : phase))
    } else if (world.mode === 'expedition') {
      const highest = this.rankCollection.highestRank
      const rankLine = highest ? `最高军衔 · ${highest.grade} ${highest.title}` : '波次清怪 · 准备就绪'
      status.setText(`第 1 / 3 波   ◇ ${world.lives}   ● ${world.bombs}\n${rankLine}`)
    } else {
      const vitals = [`×${world.multiplier}`, `◇ ${world.lives}`, `● ${world.bombs}`, `W${weaponTier(world.score)}`]
      const specialStatus: string[] = []
      if (world.turrets.length > 0) specialStatus.push(`炮塔 ${Math.ceil(world.superTimer)}s`)
      if (world.missileTimer > 0) specialStatus.push(`蜂群导弹 ${Number.isFinite(world.missileTimer) ? Math.ceil(world.missileTimer) : '∞'}s`)
      if (world.mines.length > 0) specialStatus.push(`感应雷 ×${world.mines.length}`)
      if (world.singularities.length > 0) specialStatus.push(`友方奇点 ${Math.ceil(world.superTimer)}s`)
      if (world.allies.length > 0) specialStatus.push(`双无人机 ${Math.ceil(world.superTimer)}s`)
      if (world.overloadTimer > 0) specialStatus.push(`超频弹幕 ${Math.ceil(world.overloadTimer)}s`)
      if (world.shieldCharges > 0) specialStatus.push(`电弧护盾 ${Math.ceil(world.superTimer)}s`)
      const supply = world.supplies.find((candidate) => !candidate.dead)
      const pressure = world.difficulty.phase === 'surge' ? '突袭' : world.difficulty.phase === 'breather' ? '喘息' : `威胁 ${world.wave}`
      const supplyLine = supply ? `${SUPER_LABELS[supply.effect]} ${Math.ceil(supply.life)}s` : `${pressure} · 补给 ${Math.max(0, Math.ceil(world.supplyClock))}s`
      const secondLine = (specialStatus.length > 0 ? `${specialStatus.join('  ')}\n` : '') + supplyLine
      status.setText(`${vitals.join('   ')}\n${secondLine}`)
    }

    const title = this.labelOf('title')
    const subtitle = this.labelOf('subtitle')
    const prompt = this.labelOf('prompt')
    title.y = compact ? 66 + this.compactMenuOffset() : LAYOUT.titleY
    subtitle.y = compact ? -14 + this.compactMenuOffset() : LAYOUT.subtitleY
    prompt.y = LAYOUT.promptY
    this.labelOf('message').y = LAYOUT.messageY
    const showTitle = world.state === 'title' && !this.leaderboardPanel.visible
    score.visible = status.visible = (!compact && world.state === 'title') || fighting
    if (showTitle) this.labelOf('message').visible = false
    title.visible = subtitle.visible = showTitle
    prompt.visible = world.state === 'paused' || (showTitle && !compact)

    for (const mode of GAME_MODES) this.labelOf(mode).visible = false
    const cards = this.modeCardRects()
    const captions: Readonly<Record<GameMode, string>> = {
      expedition: compact ? '开始出击 · 首领远征\n清怪节奏 · 30秒首领' : '开始出击 · 首领远征\n波次清怪 · 30秒首领 · 道具武器',
      survival: compact ? '经典进化\n3条命 · 炸弹' : '经典进化\n3 条命 · 弹幕升级 · 黑洞超新星'
    }
    for (const card of cards) {
      const label = this.labelOf(card.mode)
      label.visible = showTitle
      label.x = card.x
      label.y = card.y
      label.setText(captions[card.mode])
      label.setColor(MODE_COPY[card.mode].color)
    }

    const ranking = this.labelOf('ranking')
    ranking.visible = showTitle
    ranking.x = this.rankingButton.x
    ranking.y = this.rankingButton.y
    ranking.setText('排行榜 · L')
    ranking.setColor(COLORS.hud)

    const rankBook = this.labelOf('rankBook')
    const rankSnapshot = this.rankCollection.snapshot()
    rankBook.visible = showTitle
    rankBook.x = this.rankBookButton.x + (rankSnapshot.highestRank ? 12 : 0)
    rankBook.y = this.rankBookButton.y
    rankBook.setText(`军衔册 ${rankSnapshot.unlockedCount}/${rankSnapshot.totalRanks} · M`)
    rankBook.setColor(rankSnapshot.highestRank ? rankSnapshot.highestRank.color : COLORS.gold)

    this.labelOf('bomb').visible = fighting && !run?.choosing && !this.leaderboardPanel.visible
    if (showTitle) {
      title.setText('几何空战')
      title.setColor(COLORS.white)
      subtitle.setText(this.touchControls.singleHanded ? '单指走位智能锁敌 · 拾取僚机/闪电死光/追踪弹/分裂弹' : '左侧移动 · 右侧瞄准射击 · 拾取限定武器击破几何首领')
      prompt.setText('点击开始出击 · 1/Enter 开战 · L 排行 · M 军衔册')
    } else if (world.state === 'paused') {
      prompt.setText('已暂停 · 触摸继续  /  P TO RESUME')
    }
    const choosing = Boolean(run?.choosing && world.state === 'playing')
    for (const [i, name] of (['leftUpgrade', 'rightUpgrade'] as const).entries()) {
      const label = this.labelOf(name)
      label.visible = choosing
      if (choosing && run) {
        const [upgrade, detail] = UPGRADES[run.stages[run.cleared - 1].choices[i]]
        label.setText((i + 1) + ' · ' + upgrade + '\n' + detail)
        label.setColor(i === 0 ? COLORS.cyan : COLORS.violet)
        label.x = i === 0 ? -154 : 154
        label.y = -48
      }
    }
    if (choosing) {
      this.labelOf('message').visible = false
      prompt.visible = true
      prompt.y = 54
      prompt.setText('选择本局改装')
    }
    const stripY = hud.y - 84
    this.social.placeTarget(0, stripY)
    const challenge = this.labelOf('challenge')
    const challenged = this.challenge !== null && this.challenge.mode === world.mode && fighting && !this.challengePassed
    challenge.visible = challenged
    if (challenged) {
      challenge.x = 0
      challenge.y = stripY - 44
      challenge.setText(`挑战目标 ${scoreText(this.challenge?.score ?? 0)}`)
      challenge.setColor(COLORS.hud)
    }
    if (this.leaderboardPanel.visible) {
      for (const label of this.labelsByName.values()) label.visible = false
    }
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
