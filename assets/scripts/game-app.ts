// allow: SIZE_OK — one scene-owned state surface keeps the frame loop flat.
// Standalone game shell: simulation, audio, and touch logic stay in their own
// engine-free modules; this class orchestrates them over the batched
// VectorRenderer, HUD text surfaces, and the platform seam. It replaces the
// former Cocos component with a zero-allocation frame loop.

import {
  AIM_ASSIST_HALF_ANGLE,
  GeometryWorld,
  SUPPORT_CHARGE_REQUIRED,
  snakeSegmentRadius,
  clamp,
  length,
  weaponTier
} from './simulation.ts'
import type { Ally, Bullet, ControlState, Enemy, GameMode, Geom, Supply, Vector, WorldEvent } from './simulation.ts'
import {
  DESIGN_WIDTH,
  GRID_SPACING,
  MAX_GRID_WARP_RIPPLES,
  MAX_PARTICLES,
  MAX_RIPPLES,
  ReactiveGridLattice,
  STAR_COUNT,
  gridBounds,
  gridPointIndex,
  hudLayout,
  titleGlowPulse
} from './presentation.ts'
import type { GridBounds } from './presentation.ts'
import { ALLY_ART, COLORS, COMBAT_ART_SCALE, ENEMY_ART_RADIUS, EXHAUST_ART, GEOM_ART, GRID_LINES, LAYOUT, MISSILE_ART, PROJECTILE_ART, STROKES, SUPPORT_ART, SUPER_EVENT_ART, SUPER_LABELS, SUPER_WEAPON_ART, TITLE_GLOW, TITLE_HALO, TOUCH, TYPOGRAPHY } from './design-tokens.ts'
import type { GridLineStyle } from './design-tokens.ts'
import { Synth } from './synth.ts'
import { TouchControls } from './touch-controls.ts'
import type { StickState } from './touch-controls.ts'
import {
  FIGHTER_GLOW_ALPHA,
  FIGHTER_GLOW_COLOR,
  FIGHTER_HULL_COLOR,
  FIGHTER_INNER_PATH,
  FIGHTER_INNER_STROKE,
  FIGHTER_OUTER_GLOW_STROKE,
  FIGHTER_OUTER_PATH,
  FIGHTER_OUTER_STROKE
} from './fighter-shape.ts'
import { VectorRenderer } from './renderer.ts'
import { ExhaustEmitter } from './exhaust.ts'
import { TextLabel } from './text-surface.ts'
import type { FrameOptions } from './gl-surface.ts'
import type { PlatformHost, TouchPoint } from './platform.ts'

const DEATH_SLOW_SECONDS = 0.9
const GRID_SPRING_STIFFNESS = 90
const GRID_SPRING_DAMPING = 7.5
const GRID_WAKE_RADIUS = 80
const GRID_WAKE_FORCE_SCALE = 0.12
// Every live enemy bends the grid toward itself proportional to its bulk:
// strength scales with art radius (squared) and mass, reach with radius and
// sqrt(mass) so a feeding blackhole slowly widens its gravity well.
const GRID_WELL_STRENGTH = 9
const GRID_WELL_REACH_BASE = 110
const GRID_WELL_REACH_SCALE = 6
const GRID_WELL_RADIUS_REFERENCE = 13
// Keeps stacked wells from folding lattice points across cells.
const GRID_WARP_CLAMP = 90
const QUALITY_PARTICLE_BUDGETS = [Math.floor(MAX_PARTICLES * 0.4), Math.floor(MAX_PARTICLES * 0.7), MAX_PARTICLES]
const HIGH_SCORE_KEY = 'geometry-fighter-high-score'
const DEADLINE_HIGH_SCORE_KEY = 'geometry-fighter-deadline-high-score'
const MODE_CARD_WIDTH = 294
const MODE_CARD_HEIGHT = 106
const MODE_CARD_X = 157
const HIGH_SCORE_WRITE_INTERVAL = 2
const HUD_REFRESH_INTERVAL = 0.1
const BACKGROUND_RGB: readonly [number, number, number] = [0, 0, 6 / 255]
const OVERLOAD_ICON_FLAT: readonly number[] = [2, 11, -5, -1, 1, -1, -2, -11, 7, 3, 1, 3]
const REPULSAR_SHELL_FLAT: readonly number[] = [1, 0, 0.15, 0.62, -0.72, 0.42, -0.35, 0, -0.72, -0.42, 0.15, -0.62]
const MISSILE_CONTRAIL_ALPHAS: readonly number[] = [0.35, 0.18, 0.11, 0.08]

export interface FrameSink {
  readonly available?: boolean
  drawFrame(renderer: VectorRenderer, labels: readonly TextLabel[], options: FrameOptions): void
}

interface Particle extends Vector {
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
  drag: number
}

interface Ripple extends Vector {
  radius: number
  speed: number
  life: number
  maxLife: number
  strength: number
  color: string
}

interface Star extends Vector {
  size: number
  phase: number
}

interface Burst {
  readonly x: number
  readonly y: number
  readonly color: string
  readonly count: number
  readonly speed: number
  readonly angle?: number
  readonly duration?: number
}

interface LabelSpec {
  readonly name: 'score' | 'status' | 'title' | 'subtitle' | 'prompt' | 'message' | 'survival' | 'deadline' | 'timer' | 'charge'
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
  { name: 'survival', width: MODE_CARD_WIDTH, height: MODE_CARD_HEIGHT, fontSize: 24, lineHeight: 34, align: 'center', monospace: false },
  { name: 'deadline', width: MODE_CARD_WIDTH, height: MODE_CARD_HEIGHT, fontSize: 24, lineHeight: 34, align: 'center', monospace: false },
  { name: 'timer', width: 210, height: 54, fontSize: 32, lineHeight: 38, align: 'center', monospace: true },
  { name: 'charge', width: 82, height: 60, fontSize: 18, lineHeight: 24, align: 'center', monospace: false }
]

function fighterFlat(points: readonly { forward: number; side: number }[]): number[] {
  const flat: number[] = []
  for (const point of points) flat.push(point.forward, point.side)
  return flat
}

const FIGHTER_OUTER_FLAT = fighterFlat(FIGHTER_OUTER_PATH)
const FIGHTER_INNER_FLAT = fighterFlat(FIGHTER_INNER_PATH)

// Missile silhouette in local frame: +forward is the nose, +side is one wing.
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
  private readonly particles: Particle[] = []
  private readonly particlePool: Particle[] = []
  private readonly ripples: Ripple[] = []
  private readonly exhaust = new ExhaustEmitter()
  private readonly stars: Star[] = []
  private readonly gridWells: number[] = []
  private readonly activeGridRipples: Ripple[] = []
  private readonly gridLattice = new ReactiveGridLattice(GRID_SPRING_STIFFNESS, GRID_SPRING_DAMPING)
  private readonly labels: TextLabel[] = []
  private readonly labelsByName = new Map<string, TextLabel>()
  private readonly pathScratch: number[] = []
  private readonly platform: PlatformHost
  private readonly sink: FrameSink
  private readonly glCanvas: { width: number; height: number; addEventListener?(type: string, handler: () => void): void }
  private gridLayout: GridBounds = gridBounds(DESIGN_WIDTH, 1280, GRID_SPACING)
  private particleReplaceCursor = 0
  private frameDt = 0.016
  private shakeIntensity = 0
  private flashIntensity = 0
  private slowMotion = 0
  private qualityTier = 2
  private qualityHold = 0
  private qualityDirection = 0
  private frameCost = 16.7
  private frameWork = 0
  private particleBudget = MAX_PARTICLES
  private messageTimer = 0
  private time = 0
  private highScoreClock = 0
  private storedHighScore = 0
  private savedHighScore = 0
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
  private readonly frameOptions = {
    camera: { halfWidth: 360, halfHeight: 640, offsetX: 0, offsetY: 0 },
    background: BACKGROUND_RGB,
    bloomIntensity: 0
  }
  private readonly gridTarget = (x: number, y: number, output: Vector): void => this.warpTarget(x, y, output)
  private unitsPerCssPixel = 1
  private metricsWidth = 390
  private metricsHeight = 844
  private safeAreaBottomWorld = 0
  private safeAreaHeightWorld = 0
  private safeLeft = 0
  private safeRight = 0
  private safeTop = 0
  private menuBottomWorld = 0
  private wasPlayerAlive = false
  private demoMode: 'play' | 'missile' | null = null
  private demoElapsed = 0

  constructor(platform: PlatformHost, sink: FrameSink) {
    this.platform = platform
    this.sink = sink
    this.glCanvas = platform.glCanvas as { width: number; height: number }
    for (const spec of LABEL_SPECS) {
      const label = new TextLabel({ ...spec, outlineWidth: TYPOGRAPHY.outlineWidth }, platform.createRaster)
      this.labels.push(label)
      this.labelsByName.set(spec.name, label)
    }
    this.labelOf('message').visible = false
    this.platform.onFontLoaded?.(() => {
      for (const label of this.labels) label.dirty = true
    })
    this.populateStars()
    for (let index = 0; index < MAX_PARTICLES; index += 1) {
      this.particlePool.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 0, color: COLORS.white, drag: 0 })
    }
    this.storedHighScore = Math.max(0, Number(platform.storageGet(HIGH_SCORE_KEY)) || 0)
    this.savedHighScore = this.storedHighScore
    this.modeScores.survival = this.storedHighScore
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

  // Browser-preview art QA hook: a hands-free run that moves and fires on its
  // own so combat frames can be captured without touch input.
  runHandsFreeDemo(missiles: boolean): void {
    this.world.reset()
    this.exhaust.reset()
    this.demoMode = missiles ? 'missile' : 'play'
    if (missiles) this.world.missileTimer = Number.POSITIVE_INFINITY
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
      this.stars.push({ x: rx - 0.5, y: ry - 0.5, size: 0.7 + (index % 4) * 0.35, phase: index * 1.717 })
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
  }

  private resizeWorld(): void {
    const metrics = this.platform.metrics()
    this.metricsWidth = metrics.width
    this.metricsHeight = metrics.height
    this.glCanvas.width = metrics.width
    this.glCanvas.height = metrics.height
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
    this.exhaust.reset()
    this.syncSticks()
  }

  private touchToWorld(point: TouchPoint): TouchPoint {
    return {
      id: point.id,
      x: (point.x - this.metricsWidth * 0.5) * this.unitsPerCssPixel,
      y: -(point.y - this.metricsHeight * 0.5) * this.unitsPerCssPixel
    }
  }

  private onTouchStart(point: TouchPoint): void {
    if (!this.contextReady || this.sink.available === false) return
    this.synth.unlock()
    const worldPoint = this.touchToWorld(point)
    if (this.world.state === 'title' || this.world.state === 'gameover') {
      if (Math.abs(worldPoint.y - this.modeCardY()) <= MODE_CARD_HEIGHT * 0.5) {
        if (Math.abs(worldPoint.x + MODE_CARD_X) <= MODE_CARD_WIDTH * 0.5) {
          this.startMode('survival')
          return
        }
        if (Math.abs(worldPoint.x - MODE_CARD_X) <= MODE_CARD_WIDTH * 0.5) {
          this.startMode('deadline')
          return
        }
      }
      this.startMode(this.world.mode)
    }
    if (this.world.state === 'paused') this.world.state = 'playing'
    this.controls.start = true
    this.touchControls.start(worldPoint)
    this.syncSticks()
  }

  private onTouchMove(point: TouchPoint): void {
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
    const held = this.keys.has(key)
    this.keys.add(key)
    if (!held && (this.world.state === 'title' || this.world.state === 'gameover') && (key === '1' || key === '2')) {
      this.synth.unlock()
      this.startMode(key === '1' ? 'survival' : 'deadline')
    }
    if (key === 'enter') {
      this.synth.unlock()
      this.controls.start = true
    }
    if (!held && (key === 'p' || key === 'escape')) this.controls.pause = true
  }

  private modeCardY(): number {
    return this.world.height < 600 ? -104 + this.compactMenuOffset() : -230
  }

  private compactMenuOffset(): number {
    return Math.max(0, this.world.height - this.safeAreaBottomWorld - 14)
  }

  private startMode(mode: GameMode): void {
    this.persistHighScore(0, true)
    this.modeScores[this.world.mode] = this.storedHighScore
    const key = mode === 'deadline' ? DEADLINE_HIGH_SCORE_KEY : HIGH_SCORE_KEY
    const record = this.modeScores[mode] ?? Math.max(0, Number(this.platform.storageGet(key)) || 0)
    this.modeScores[mode] = record
    this.storedHighScore = this.savedHighScore = record
    this.highScoreClock = 0
    this.world.reset(mode)
    this.world.highScore = record
    this.demoMode = null
    this.slowMotion = this.shakeIntensity = this.flashIntensity = 0
    while (this.particles.length > 0) this.particlePool.push(this.particles.pop() as Particle)
    this.ripples.length = 0
    this.exhaust.reset()
    this.touchControls.end(this.leftStick.id)
    this.touchControls.end(this.rightStick.id)
    this.syncSticks()
    this.controls.start = false
    this.controls.pause = false
    this.hudClock = 0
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
    this.update(dt, activeDt)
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
    this.updateKeyboard()
    if (this.demoMode) {
      this.demoElapsed += dt
      this.keyboardMove.x = Math.cos(this.demoElapsed * 0.6) * 0.5
      this.keyboardMove.y = Math.sin(this.demoElapsed * 0.8) * 0.6
      this.controls.move = this.keyboardMove
      this.keyboardAim.x = Math.cos(this.demoElapsed * 0.8)
      this.keyboardAim.y = Math.sin(this.demoElapsed * 0.8)
      this.controls.aim = this.keyboardAim
      this.controls.engaged = true
      if (this.demoMode === 'missile') this.world.missileTimer = Number.POSITIVE_INFINITY
    }
    this.slowMotion = Math.max(0, this.slowMotion - dt)
    const timeScale = this.slowMotion > 0 ? 0.32 + 0.68 * (1 - this.slowMotion / DEATH_SLOW_SECONDS) : 1
    const scaledDt = dt * timeScale
    // Synth updates first so this frame's world update sees the freshest beat
    // snapshot instead of one lagging a frame behind the audible grid.
    this.synth.setPaused(this.world.state === 'paused')
    this.synth.update(this.time, this.world.state === 'playing')
    this.world.update(scaledDt, this.controls, this.synth.beatSnapshot(), activeDt)
    this.synth.setPaused(this.world.state === 'paused')
    this.controls.start = false
    this.controls.pause = false
    this.processWorldEvents(this.world.consumeEvents())
    this.updateVisualState(Math.min(scaledDt, 0.034))
    this.updateFeedback(dt)
    this.updateInterface(dt)
    this.render()
    this.persistHighScore(dt, this.world.state === 'gameover')
    this.frameWork += (Math.max(0, this.platform.now() - started) - this.frameWork) * 0.08
  }

  private evaluateQuality(dt: number): void {
    const overloaded = this.frameCost > 18.5 && this.qualityTier > 0
    const recovered = this.frameCost < 17.2 && this.frameWork < 10 && this.qualityTier < 2
    const direction = overloaded ? -1 : recovered ? 1 : 0
    this.qualityHold = direction !== 0 && direction === this.qualityDirection ? this.qualityHold + dt : direction === 0 ? 0 : dt
    this.qualityDirection = direction
    if (overloaded && this.qualityHold >= 0.75) {
      this.qualityTier -= 1
      this.particleBudget = QUALITY_PARTICLE_BUDGETS[this.qualityTier]
      while (this.particles.length > this.particleBudget) this.particlePool.push(this.particles.pop() as Particle)
      this.qualityHold = 0
    } else if (recovered && this.qualityHold >= 4) {
      this.qualityTier += 1
      this.particleBudget = QUALITY_PARTICLE_BUDGETS[this.qualityTier]
      this.qualityHold = 0
    }
  }

  private addShake(amount: number): void {
    this.shakeIntensity = Math.min(30, this.shakeIntensity + amount)
  }

  private updateFeedback(dt: number): void {
    this.shakeIntensity *= Math.exp(-14 * dt)
    if (this.shakeIntensity < 0.05) this.shakeIntensity = 0
    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 2.4)
  }

  private processWorldEvents(events: WorldEvent[]): void {
    for (const event of events) {
      if (event.kind === 'shoot') {
        const angle = event.angle ?? this.world.player.angle
        const muzzle = 19 * this.unitsPerCssPixel
        this.spawnBurst({ x: event.x + Math.cos(angle) * muzzle, y: event.y + Math.sin(angle) * muzzle, color: COLORS.yellow, count: 3, speed: 160, angle, duration: 0.075 })
        this.synth.tone(780 + event.amount * 45, 0.045, 0.026, 'square', 0.28)
      } else if (event.kind === 'hit') {
        const blocked = event.amount === 0
        this.spawnBurst({ x: event.x, y: event.y, color: blocked ? event.color : COLORS.white, count: blocked ? 3 : 6, speed: blocked ? 125 : 220, angle: event.angle === undefined ? undefined : event.angle + Math.PI, duration: 0.18 })
        this.synth.tone(blocked ? 260 : 920, blocked ? 0.025 : 0.04, blocked ? 0.014 : 0.025, 'triangle', 0.3)
      } else if (event.kind === 'kill') {
        const count = event.weight > 0 ? event.weight : 26
        this.spawnBurst({ x: event.x, y: event.y, color: event.color, count, speed: 290, angle: event.angle, duration: 0.52 })
        this.spawnBurst({ x: event.x, y: event.y, color: COLORS.white, count: 5, speed: 420, duration: 0.12 })
        this.addRipple({ x: event.x, y: event.y, radius: 5, speed: 240, life: 0.34, maxLife: 0.34, strength: Math.min(40, 14 + count * 0.28), color: event.color })
        this.shakeIntensity = Math.max(this.shakeIntensity, Math.min(4.5, 1.1 + count * 0.04))
        this.synth.tone(180 - Math.min(90, count), 0.085 + count * 0.0006, Math.min(0.048, 0.028 + count * 0.00024), 'sawtooth', 0.25)
        this.synth.tone(1250, 0.025, 0.022, 'triangle', 0.22)
      } else if (event.kind === 'geom') {
        this.spawnBurst({ x: event.x, y: event.y, color: GEOM_ART.core, count: 3, speed: 95 })
        this.synth.tone(860 + event.amount * 18, 0.05, 0.03, 'sine', 1.45)
      } else if (event.kind === 'shield') {
        this.spawnBurst({ x: event.x, y: event.y, color: event.color, count: 32, speed: 260, duration: 0.4 })
        this.addRipple({ x: event.x, y: event.y, radius: 18, speed: 160, life: 0.3, maxLife: 0.3, strength: 22, color: event.color })
        this.showMessage('护盾破裂', event.color, 0.8)
        this.synth.tone(640, 0.15, 0.045, 'triangle', 0.16)
      } else if (event.kind === 'death') {
        this.spawnBurst({ x: event.x, y: event.y, color: COLORS.white, count: 220, speed: 360 })
        this.addRipple({ x: event.x, y: event.y, radius: 15, speed: 560, life: 0.9, maxLife: 0.9, strength: 44, color: COLORS.red })
        this.addRipple({ x: event.x, y: event.y, radius: 8, speed: 300, life: 0.7, maxLife: 0.7, strength: 30, color: COLORS.white })
        this.addShake(18)
        this.flashIntensity = 1
        this.slowMotion = DEATH_SLOW_SECONDS
        this.showMessage(event.text, COLORS.red, 1)
        this.synth.tone(210, 0.42, 0.1, 'sawtooth', 0.08)
      } else if (event.kind === 'reward' || event.kind === 'wave') {
        this.showMessage(event.text, event.color, 1.1)
        this.synth.tone(event.kind === 'reward' ? 760 : 430, 0.18, 0.05, 'sine', 1.7)
      } else if (event.kind === 'blackhole') {
        this.spawnBurst({ x: event.x, y: event.y, color: COLORS.magenta, count: 4, speed: 100 })
      } else if (event.kind === 'supply') {
        if (event.text) this.showMessage(event.text, event.color, 1.15)
        this.spawnBurst({ x: event.x, y: event.y, color: event.color, count: event.text ? 18 : 6, speed: event.text ? 160 : 90 })
      } else if (event.kind === 'super') {
        this.showMessage(event.text, event.color, 1.4)
        this.spawnBurst({ x: event.x, y: event.y, color: event.color, count: 56, speed: 310 })
        this.addRipple({ x: event.x, y: event.y, radius: 10, speed: 360, life: 0.75, maxLife: 0.75, strength: 30, color: event.color })
        this.addShake(13)
        if (event.amount === 2) this.flashIntensity = Math.max(this.flashIntensity, 0.7)
        this.synth.tone(620, 0.24, 0.06, 'square', 1.85)
      }
    }
  }

  private addRipple(ripple: Ripple): void {
    if (this.ripples.length >= MAX_RIPPLES) this.ripples.shift()
    this.ripples.push(ripple)
  }

  private spawnBurst(burst: Burst): void {
    for (let index = 0; index < burst.count; index += 1) {
      const angle = burst.angle !== undefined && index % 4 !== 0 ? burst.angle + (Math.random() - 0.5) * 2.2 : Math.random() * Math.PI * 2
      const velocity = burst.speed * (0.25 + Math.random() * 0.75)
      const life = burst.duration === undefined ? 0.25 + Math.random() * 0.75 : burst.duration * (0.4 + Math.random() * 0.6)
      const color = index % 3 === 2 ? COLORS.white : burst.color
      let particle: Particle
      if (this.particles.length < this.particleBudget) {
        particle = this.particlePool.pop() as Particle
        this.particles.push(particle)
      } else {
        if (this.particles.length === 0) return
        particle = this.particles[this.particleReplaceCursor % this.particles.length]
        this.particleReplaceCursor = (this.particleReplaceCursor + 1) % this.particles.length
      }
      particle.x = burst.x
      particle.y = burst.y
      particle.vx = Math.cos(angle) * velocity
      particle.vy = Math.sin(angle) * velocity
      particle.life = life
      particle.maxLife = life
      particle.size = 0.65 + Math.random() * 1.65
      particle.color = color
      particle.drag = 1.5 + Math.random() * 3
    }
  }

  private showMessage(text: string, color: string, duration: number): void {
    const label = this.labelOf('message')
    label.setText(text)
    label.setColor(color)
    label.visible = true
    this.messageTimer = duration
  }

  private updateVisualState(dt: number): void {
    let particleCount = 0
    for (const particle of this.particles) {
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
      const drag = Math.exp(-particle.drag * dt)
      particle.vx *= drag
      particle.vy *= drag
      particle.life -= dt
      if (particle.life <= 0) {
        this.particlePool.push(particle)
        continue
      }
      this.particles[particleCount] = particle
      particleCount += 1
    }
    this.particles.length = particleCount

    let rippleCount = 0
    for (const ripple of this.ripples) {
      ripple.radius += ripple.speed * dt
      ripple.life -= dt
      if (ripple.life <= 0) continue
      this.ripples[rippleCount] = ripple
      rippleCount += 1
    }
    this.ripples.length = rippleCount

    if (this.world.player.alive && this.world.state === 'playing') {
      if (!this.wasPlayerAlive) {
        this.addRipple({ x: this.world.player.x, y: this.world.player.y, radius: 6, speed: 480, life: 0.8, maxLife: 0.8, strength: 34, color: COLORS.cyan })
        this.spawnBurst({ x: this.world.player.x, y: this.world.player.y, color: COLORS.cyan, count: 24, speed: 260 })
        this.synth.tone(520, 0.2, 0.05, 'triangle', 1.2)
      }
    }
    this.wasPlayerAlive = this.world.player.alive && this.world.state === 'playing'
    this.exhaust.update(this.world.state === 'paused' ? 0 : dt, this.world.player, this.world.state === 'playing', this.qualityTier, this.unitsPerCssPixel)
    this.messageTimer -= dt
    if (this.messageTimer <= 0) this.labelOf('message').visible = false
  }

  private render(): void {
    const renderer = this.renderer
    renderer.begin()
    this.renderGrid(renderer)
    this.renderEffects(renderer)
    this.renderEntities(renderer)
    this.renderCharge(renderer)
    this.renderControls(renderer)
    this.renderModeCards(renderer)
    const titleGlow = this.world.state === 'title' ? titleGlowPulse(this.time) : 0
    this.labelOf('title').glow = titleGlow
    if (titleGlow > 0) this.renderTitleHalo(renderer, titleGlow)
    if (this.flashIntensity > 0.01) {
      const width = this.world.width
      const height = this.world.height
      renderer.setColor(COLORS.white, Math.floor(this.flashIntensity * 80))
      renderer.rectFill(-width * 0.5, -height * 0.5, width, height)
    }
    for (const label of this.labels) {
      if (label.dirty) this.platform.rasterizeLabel(label)
    }
    const jitterX = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0
    const jitterY = this.shakeIntensity > 0 ? (Math.random() - 0.5) * this.shakeIntensity : 0
    this.frameOptions.camera.halfWidth = this.world.width * 0.5
    this.frameOptions.camera.halfHeight = this.world.height * 0.5
    this.frameOptions.camera.offsetX = -jitterX
    this.frameOptions.camera.offsetY = -jitterY
    this.frameOptions.bloomIntensity = this.qualityTier === 2 ? (this.world.state === 'gameover' ? 0.18 : 0.85) : 0
    this.sink.drawFrame(renderer, this.labels, this.frameOptions)
  }

  // Fluorescent backdrop for the title sign: stacked flat discs fake a radial
  // falloff and one magenta ring keeps blooming outward in cycles, all riding
  // the same titleGlowPulse flicker as the additive glyph bloom.
  private renderTitleHalo(renderer: VectorRenderer, glow: number): void {
    const y = this.labelOf('title').y
    for (const disc of TITLE_HALO.discs) {
      renderer.setColor(TITLE_GLOW.cyan, Math.round(disc.alpha * glow))
      renderer.disc(0, y, disc.radius, 26)
    }
    const phase = (this.time % TITLE_HALO.ringSeconds) / TITLE_HALO.ringSeconds
    renderer.setWidth(TITLE_HALO.ringWidth)
    renderer.setColor(TITLE_GLOW.magenta, Math.round(TITLE_HALO.ringAlpha * (1 - phase) * glow))
    renderer.ring(0, y, TITLE_HALO.ringStart + (TITLE_HALO.ringEnd - TITLE_HALO.ringStart) * phase)
  }

  private renderGrid(renderer: VectorRenderer): void {
    const width = this.world.width
    const height = this.world.height
    this.prepareWarpedGrid(GRID_SPACING)
    if (this.qualityTier === 2) this.drawGridLines(renderer, GRID_LINES.glow)
    renderer.setWidth(STROKES.gridBoundaryGlow)
    renderer.setColor(COLORS.gridHot, 44)
    renderer.rectStroke(-width * 0.5 + LAYOUT.arenaInset, -height * 0.5 + LAYOUT.arenaInset, width - LAYOUT.arenaInset * 2, height - LAYOUT.arenaInset * 2)
    for (const star of this.stars) {
      const alpha = 32 + Math.floor((Math.sin(this.time * 1.8 + star.phase) * 0.5 + 0.5) * 70)
      renderer.setColor(COLORS.grid, alpha)
      renderer.disc(star.x * width, star.y * height, star.size, 8)
    }
    this.drawGridLines(renderer, GRID_LINES.main)
    if (this.qualityTier >= 1) this.drawFineGrid(renderer)
    renderer.setWidth(STROKES.gridBoundary)
    renderer.setColor(COLORS.white, 230)
    renderer.rectStroke(-width * 0.5 + LAYOUT.arenaInset, -height * 0.5 + LAYOUT.arenaInset, width - LAYOUT.arenaInset * 2, height - LAYOUT.arenaInset * 2)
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
        GRID_WELL_STRENGTH * enemy.mass * bulk * bulk * (1 - materializing)
      )
    }
    this.activeGridRipples.length = 0
    const firstRipple = Math.max(0, this.ripples.length - MAX_GRID_WARP_RIPPLES)
    for (let index = firstRipple; index < this.ripples.length; index += 1) {
      this.activeGridRipples.push(this.ripples[index])
    }

    const dt = this.frameDt
    this.gridLattice.advance(layout, spacing, dt, this.gridTarget)
    for (const bullet of this.world.bullets) {
      if (bullet.life <= 0) continue
      const speed = length(bullet.vx, bullet.vy)
      if (speed < 1) continue
      this.gridLattice.kick(layout, spacing, bullet.x, bullet.y, GRID_WAKE_RADIUS, speed * GRID_WAKE_FORCE_SCALE * dt)
    }
  }

  private warpTarget(x: number, y: number, output: Vector): void {
    output.x = 0
    output.y = 0
    for (const ripple of this.activeGridRipples) {
      const dx = x - ripple.x
      const dy = y - ripple.y
      const reach = ripple.radius + 90
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue
      const distance = Math.max(1, length(dx, dy))
      const band = Math.abs(distance - ripple.radius)
      if (band < 90) {
        const fade = ripple.life / ripple.maxLife
        const force = Math.sin((1 - band / 90) * Math.PI) * ripple.strength * fade
        output.x += dx / distance * force
        output.y += dy / distance * force
      }
    }
    for (let index = 0; index < this.gridWells.length; index += 4) {
      const dx = this.gridWells[index] - x
      const dy = this.gridWells[index + 1] - y
      const reach = this.gridWells[index + 2]
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue
      const distance = Math.max(20, length(dx, dy))
      if (distance < reach) {
        const force = (1 - distance / reach) * this.gridWells[index + 3]
        output.x += dx / distance * force
        output.y += dy / distance * force
      }
    }
    const player = this.world.player
    if (player.alive) {
      const dx = x - player.x
      const dy = y - player.y
      if (Math.abs(dx) < 180 && Math.abs(dy) < 180) {
        const distance = Math.max(1, length(dx, dy))
        if (distance < 180) {
          const speed = length(player.vx, player.vy)
          const force = (1 - distance / 180) * (7 + Math.min(1, speed / 320) * 9)
          output.x += dx / distance * force
          output.y += dy / distance * force
        }
      }
    }
    const magnitude = length(output.x, output.y)
    if (magnitude > GRID_WARP_CLAMP) {
      const scale = GRID_WARP_CLAMP / magnitude
      output.x *= scale
      output.y *= scale
    }
  }

  private drawGridLines(renderer: VectorRenderer, style: GridLineStyle): void {
    const layout = this.gridLayout
    const points = this.gridLattice.points
    const minimumRow = layout.minimumRow
    renderer.setWidth(style.lineWidth)
    renderer.setColor(style.color, style.alpha)
    for (let column = layout.minimumColumn; column <= layout.maximumColumn; column += 1) {
      const base = (column - layout.minimumColumn) * layout.rowCount
      for (let row = 0; row < layout.rowCount - 1; row += 1) {
        const current = points[base + row]
        const next = points[base + row + 1]
        renderer.segment(current.x, current.y, next.x, next.y)
      }
    }
    for (let row = minimumRow; row <= layout.maximumRow; row += 1) {
      for (let column = layout.minimumColumn; column < layout.maximumColumn; column += 1) {
        const current = points[gridPointIndex(layout, column, row)]
        const next = points[gridPointIndex(layout, column + 1, row)]
        renderer.segment(current.x, current.y, next.x, next.y)
      }
    }
    const halfWidth = this.world.width * 0.5
    const halfHeight = this.world.height * 0.5
    renderer.setWidth(style.lineWidth * 0.8)
    renderer.setColor(style.color, Math.min(255, Math.floor(style.alpha * 1.35)))
    renderer.rectStroke(-halfWidth, -halfHeight, this.world.width, this.world.height)
  }

  private drawFineGrid(renderer: VectorRenderer): void {
    const layout = this.gridLayout
    const points = this.gridLattice.points
    renderer.setWidth(GRID_LINES.fine.lineWidth)
    renderer.setColor(GRID_LINES.fine.color, GRID_LINES.fine.alpha)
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
    const tailScale = 0.035
    if (this.qualityTier === 2) {
      for (const particle of this.particles) {
        const alpha = clamp(particle.life / particle.maxLife, 0, 1)
        renderer.setWidth(particle.size * STROKES.particleGlow)
        renderer.setColor(particle.color, Math.floor(alpha * 42))
        renderer.segment(particle.x, particle.y, particle.x - particle.vx * tailScale, particle.y - particle.vy * tailScale)
      }
    }
    if (this.qualityTier === 2) {
      for (const ripple of this.ripples) {
        const alpha = clamp(ripple.life / ripple.maxLife, 0, 1)
        renderer.setWidth(STROKES.rippleGlow * alpha)
        renderer.setColor(ripple.color, Math.floor(alpha * 70))
        renderer.ring(ripple.x, ripple.y, ripple.radius)
      }
    }
    if (this.qualityTier >= 1) for (const bullet of this.world.bullets) this.drawBullet(renderer, bullet, true)
    for (const particle of this.particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1)
      const speed = length(particle.vx, particle.vy)
      const brightness = Math.min(1, 0.35 + speed / 420)
      renderer.setWidth(Math.max(1, particle.size * alpha))
      renderer.setColor(particle.color, Math.floor(alpha * brightness * 235))
      renderer.segment(particle.x, particle.y, particle.x - particle.vx * tailScale, particle.y - particle.vy * tailScale)
    }
    for (const ripple of this.ripples) {
      const alpha = clamp(ripple.life / ripple.maxLife, 0, 1)
      renderer.setWidth(STROKES.rippleMain)
      renderer.setColor(ripple.color, Math.floor(alpha * (ripple.strength >= 40 ? 190 : 100)))
      renderer.ring(ripple.x, ripple.y, ripple.radius)
    }
    for (const bullet of this.world.bullets) this.drawBullet(renderer, bullet, false)
    renderer.setBlendMode('alpha')
  }

  private renderExhaust(renderer: VectorRenderer): void {
    const exhaust = this.exhaust
    for (let index = 0; index < exhaust.count; index += 1) {
      const spark = exhaust.sparks[index]
      const life = spark.life / spark.duration
      const tail = 0.024 + life * 0.018
      if (this.qualityTier === 2) {
        renderer.setColor(EXHAUST_ART.glow, Math.floor(life * 42))
        renderer.setWidth(spark.width * 4)
        renderer.segment(spark.x, spark.y, spark.x - spark.vx * tail, spark.y - spark.vy * tail)
      }
      renderer.setColor(life > 0.78 ? EXHAUST_ART.hot : life > 0.35 ? EXHAUST_ART.gold : EXHAUST_ART.ember, Math.floor(life * 225))
      renderer.setWidth(spark.width * Math.min(1, life * 3))
      renderer.segment(spark.x, spark.y, spark.x - spark.vx * tail, spark.y - spark.vy * tail)
    }
    if (exhaust.strength > 0) {
      const jet = (10 + Math.sin(this.time * 51) * 2) * exhaust.strength * this.unitsPerCssPixel
      renderer.setColor(EXHAUST_ART.gold, Math.floor(exhaust.strength * 190))
      renderer.setWidth(2.8 * this.unitsPerCssPixel)
      renderer.segment(exhaust.x, exhaust.y, exhaust.x - exhaust.directionX * jet, exhaust.y - exhaust.directionY * jet)
      renderer.setColor(EXHAUST_ART.hot, Math.floor(exhaust.strength * 240))
      renderer.setWidth(1.1 * this.unitsPerCssPixel)
      renderer.segment(exhaust.x, exhaust.y, exhaust.x - exhaust.directionX * jet * 0.6, exhaust.y - exhaust.directionY * jet * 0.6)
    }
  }

  private drawBullet(renderer: VectorRenderer, bullet: Bullet, glow: boolean): void {
    if (bullet.kind === 'missile') {
      this.drawMissile(renderer, bullet, glow)
      return
    }
    if (bullet.kind === 'overload') {
      const forwardX = Math.cos(bullet.angle)
      const forwardY = Math.sin(bullet.angle)
      const sideX = -forwardY
      const sideY = forwardX
      const tailX = bullet.x - forwardX * PROJECTILE_ART.overloadTail
      const tailY = bullet.y - forwardY * PROJECTILE_ART.overloadTail
      if (glow) {
        renderer.setWidth(PROJECTILE_ART.overloadGlowWidth)
        renderer.setColor(PROJECTILE_ART.overloadGlow, 62)
        renderer.segment(tailX, tailY, bullet.x, bullet.y)
        renderer.setColor(PROJECTILE_ART.overloadGlow, 52)
        renderer.disc(bullet.x, bullet.y, PROJECTILE_ART.overloadRingRadius)
        return
      }
      const railEndX = bullet.x - forwardX * PROJECTILE_ART.overloadCoreRadius
      const railEndY = bullet.y - forwardY * PROJECTILE_ART.overloadCoreRadius
      const railStartX = bullet.x - forwardX * PROJECTILE_ART.overloadRailLength
      const railStartY = bullet.y - forwardY * PROJECTILE_ART.overloadRailLength
      renderer.setWidth(PROJECTILE_ART.overloadRailWidth)
      renderer.setColor(PROJECTILE_ART.overloadAccent)
      renderer.segment(railStartX + sideX * PROJECTILE_ART.overloadRailOffset, railStartY + sideY * PROJECTILE_ART.overloadRailOffset, railEndX + sideX * PROJECTILE_ART.overloadRailOffset, railEndY + sideY * PROJECTILE_ART.overloadRailOffset)
      renderer.segment(railStartX - sideX * PROJECTILE_ART.overloadRailOffset, railStartY - sideY * PROJECTILE_ART.overloadRailOffset, railEndX - sideX * PROJECTILE_ART.overloadRailOffset, railEndY - sideY * PROJECTILE_ART.overloadRailOffset)
      renderer.setWidth(PROJECTILE_ART.coreWidth)
      renderer.setColor(PROJECTILE_ART.overloadGlow)
      renderer.ring(bullet.x, bullet.y, PROJECTILE_ART.overloadRingRadius, 12)
      renderer.setColor(PROJECTILE_ART.overloadCore)
      renderer.disc(bullet.x, bullet.y, PROJECTILE_ART.overloadCoreRadius, 10)
      return
    }
    const tail = PROJECTILE_ART.bulletTail
    const x2 = bullet.x - Math.cos(bullet.angle) * tail
    const y2 = bullet.y - Math.sin(bullet.angle) * tail
    renderer.setWidth(glow ? PROJECTILE_ART.glowWidth : PROJECTILE_ART.coreWidth)
    if (glow) renderer.setColor(PROJECTILE_ART.bulletGlow, 55)
    else renderer.setColor(PROJECTILE_ART.core)
    renderer.segment(bullet.x, bullet.y, x2, y2)
    if (!glow) {
      renderer.setColor(PROJECTILE_ART.core)
      renderer.disc(bullet.x, bullet.y, PROJECTILE_ART.coreWidth * 0.6, 6)
    }
  }

  // A homing missile drawn as a real missile: fading smoke contrail,
  // flickering exhaust flame, swept fins, and a slender hull with a rounded
  // nose — an unmistakable missile silhouette rather than an arrow.
  private drawMissile(renderer: VectorRenderer, bullet: Bullet, glow: boolean): void {
    const forwardX = Math.cos(bullet.angle)
    const forwardY = Math.sin(bullet.angle)
    const x = bullet.x
    const y = bullet.y
    const phase = (x * 0.37 + y * 0.73) % (Math.PI * 2)
    const flame = MISSILE_ART.flameLength + Math.sin(this.time * 46 + phase) * MISSILE_ART.flameFlicker
    if (glow) {
      renderer.setWidth(MISSILE_ART.glowStroke)
      renderer.setColor(MISSILE_ART.glow, 70)
      renderer.segment(x - forwardX * MISSILE_ART.flameBaseForward, y - forwardY * MISSILE_ART.flameBaseForward, x + forwardX * MISSILE_ART.noseForward, y + forwardY * MISSILE_ART.noseForward)
      renderer.setColor(MISSILE_ART.glow, 62)
      renderer.disc(x - forwardX * (MISSILE_ART.flameBaseForward + flame * 0.45), y - forwardY * (MISSILE_ART.flameBaseForward + flame * 0.45), 4.6, 10)
      return
    }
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
      renderer.setWidth(MISSILE_ART.contrailWidth * (1 - index / segments))
      renderer.setAlpha(MISSILE_CONTRAIL_ALPHAS[index])
      renderer.segment(x - forwardX * start + sideX * swayStart, y - forwardY * start + sideY * swayStart, x - forwardX * end + sideX * swayEnd, y - forwardY * end + sideY * swayEnd)
    }
    renderer.setAlpha(1)

    const flameScratch = this.pathScratch
    flameScratch.length = 0
    flameScratch.push(
      MISSILE_ART.flameBaseForward, MISSILE_ART.flameBaseSide,
      MISSILE_ART.flameBaseForward - flame, 0,
      MISSILE_ART.flameBaseForward, -MISSILE_ART.flameBaseSide
    )
    renderer.setColor(MISSILE_ART.flame, 205)
    renderer.polygon(flameScratch, x, y, 1, bullet.angle, true, false)
    flameScratch.length = 0
    flameScratch.push(
      MISSILE_ART.flameBaseForward, MISSILE_ART.flameCoreSide,
      MISSILE_ART.flameBaseForward - flame * MISSILE_ART.flameCoreLength / MISSILE_ART.flameLength, 0,
      MISSILE_ART.flameBaseForward, -MISSILE_ART.flameCoreSide
    )
    renderer.setColor(MISSILE_ART.flameCore, 235)
    renderer.polygon(flameScratch, x, y, 1, bullet.angle, true, false)

    renderer.setColor(MISSILE_ART.glow, 235)
    renderer.setWidth(2.4)
    renderer.segment(
      x + forwardX * MISSILE_ART.nozzleForward + sideX * MISSILE_ART.nozzleSide,
      y + forwardY * MISSILE_ART.nozzleForward + sideY * MISSILE_ART.nozzleSide,
      x + forwardX * MISSILE_ART.nozzleForward - sideX * MISSILE_ART.nozzleSide,
      y + forwardY * MISSILE_ART.nozzleForward - sideY * MISSILE_ART.nozzleSide
    )

    renderer.setColor(MISSILE_ART.hull, 60)
    renderer.polygon(MISSILE_HULL_FLAT, x, y, 1, bullet.angle, true, false)
    renderer.setColor(MISSILE_ART.hull)
    renderer.setWidth(MISSILE_ART.hullStroke)
    renderer.polygon(MISSILE_HULL_FLAT, x, y, 1, bullet.angle, false, true)
    renderer.setColor(MISSILE_ART.hull, 150)
    renderer.polygon(MISSILE_FIN_PORT, x, y, 1, bullet.angle, true, true)
    renderer.polygon(MISSILE_FIN_STARBOARD, x, y, 1, bullet.angle, true, true)
    renderer.setColor(MISSILE_ART.flameCore)
    renderer.disc(x + forwardX * (MISSILE_ART.noseForward - 1.6), y + forwardY * (MISSILE_ART.noseForward - 1.6), 1.15, 6)
  }

  private renderEntities(renderer: VectorRenderer): void {
    if (this.world.state === 'title') return
    renderer.setBlendMode('additive')
    this.drawCarrier(renderer, true)
    renderer.setBlendMode('alpha')
    this.drawCarrier(renderer, false)
    for (const enemy of this.world.enemies) {
      if (!enemy.dead && enemy.spawnTimer > 0 && (enemy.spawnGrace > 0.6 || enemy.splitGeneration > 0)) this.drawSpawnTelegraph(renderer, enemy)
    }
    renderer.setBlendMode('additive')
    if (this.qualityTier >= 1) {
      for (const enemy of this.world.enemies) {
        if (enemy.dead) continue
        const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
        this.drawEnemy(renderer, enemy, true, spawnAlpha)
      }
      for (const geom of this.world.geoms) if (!geom.dead) this.drawGeom(renderer, geom, true)
    }
    for (const supply of this.world.supplies) if (!supply.dead) this.drawSupply(renderer, supply, true)
    for (const ally of this.world.allies) if (ally.life > 0) this.drawAlly(renderer, ally, true)
    this.drawSupport(renderer, true)
    if (this.world.player.alive) {
      const flicker = this.world.player.invulnerable > 0 && Math.floor(this.time * 14) % 2 === 0
      if (!flicker) this.drawPlayer(renderer, true)
    }
    renderer.setBlendMode('alpha')
    for (const enemy of this.world.enemies) {
      if (enemy.dead) continue
      const spawnAlpha = enemy.spawnTimer > 0 ? 1 - enemy.spawnTimer / enemy.spawnGrace : 1
      this.drawEnemy(renderer, enemy, false, spawnAlpha)
    }
    for (const geom of this.world.geoms) if (!geom.dead) this.drawGeom(renderer, geom, false)
    for (const supply of this.world.supplies) if (!supply.dead) this.drawSupply(renderer, supply, false)
    for (const ally of this.world.allies) if (ally.life > 0) this.drawAlly(renderer, ally, false)
    this.drawSupport(renderer, false)
    if (this.world.player.alive) {
      const flicker = this.world.player.invulnerable > 0 && Math.floor(this.time * 14) % 2 === 0
      if (!flicker) this.drawPlayer(renderer, false)
    }
  }

  private drawGeom(renderer: VectorRenderer, geom: Geom, glow: boolean): void {
    const blink = geom.life < 2 ? 0.35 + Math.abs(Math.sin(geom.phase * 2.2)) * 0.65 : 1
    const hex = glow ? GEOM_ART.glow : GEOM_ART.core
    const alpha = Math.floor(blink * (glow ? GEOM_ART.glowAlpha : 240))
    renderer.setWidth(glow ? GEOM_ART.glowWidth : GEOM_ART.coreWidth)
    this.polygonPath(renderer, geom.x, geom.y, GEOM_ART.radius, 4, geom.phase * 0.6, true, hex, alpha)
  }

  private drawPlayer(renderer: VectorRenderer, glow: boolean): void {
    const player = this.world.player
    renderer.setColor(glow ? FIGHTER_GLOW_COLOR : FIGHTER_HULL_COLOR, glow ? FIGHTER_GLOW_ALPHA : 255)
    this.drawPlayerPath(renderer, FIGHTER_OUTER_FLAT, glow ? FIGHTER_OUTER_GLOW_STROKE : FIGHTER_OUTER_STROKE, player)
    if (!glow) this.drawPlayerPath(renderer, FIGHTER_INNER_FLAT, FIGHTER_INNER_STROKE, player)
  }

  private drawPlayerPath(renderer: VectorRenderer, flat: readonly number[], stroke: number, player: { x: number; y: number; angle: number }): void {
    renderer.setWidth(stroke * COMBAT_ART_SCALE)
    renderer.polyline(this.rotateFlat(flat, player.x, player.y, player.angle, COMBAT_ART_SCALE), true)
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

  private drawAlly(renderer: VectorRenderer, ally: Ally, glow: boolean): void {
    const forwardX = Math.cos(ally.angle)
    const forwardY = Math.sin(ally.angle)
    const sideX = -forwardY
    const sideY = forwardX
    renderer.setWidth(glow ? ALLY_ART.glowWidth : ALLY_ART.coreWidth)
    renderer.setColor(glow ? ALLY_ART.glow : ALLY_ART.core, glow ? ALLY_ART.glowAlpha : 255)
    renderer.ring(ally.x, ally.y, ALLY_ART.coreRadius, 12)
    const noseX = ally.x + forwardX * ALLY_ART.nose
    const noseY = ally.y + forwardY * ALLY_ART.nose
    for (let side = -1; side <= 1; side += 2) {
      const wingX = ally.x + forwardX * ALLY_ART.wingForward + sideX * ALLY_ART.wingSide * side
      const wingY = ally.y + forwardY * ALLY_ART.wingForward + sideY * ALLY_ART.wingSide * side
      const tailX = ally.x + forwardX * ALLY_ART.tailForward + sideX * ALLY_ART.tailSide * side
      const tailY = ally.y + forwardY * ALLY_ART.tailForward + sideY * ALLY_ART.tailSide * side
      renderer.segment(noseX, noseY, wingX, wingY)
      renderer.segment(wingX, wingY, tailX, tailY)
    }
  }

  private drawSupply(renderer: VectorRenderer, supply: Supply, glow: boolean): void {
    const alpha = supply.spawnTimer > 0 ? 1 - supply.spawnTimer / 0.6 : 1
    const rotation = this.time * (glow ? 0.65 : -0.85)
    const scale = this.unitsPerCssPixel
    const radius = SUPER_WEAPON_ART.radius * scale
    renderer.setWidth((glow ? SUPER_WEAPON_ART.glowWidth : SUPER_WEAPON_ART.coreWidth) * scale)
    renderer.setColor(SUPER_EVENT_ART[supply.effect], Math.floor(alpha * (glow ? SUPER_WEAPON_ART.glowAlpha : 255)))
    renderer.ring(supply.x, supply.y, radius + SUPER_WEAPON_ART.shellPadding * scale)
    if (glow) return
    for (let orbit = 0; orbit < 1; orbit += 1) {
      const orbitRadius = radius - SUPER_WEAPON_ART.orbitInset * scale - orbit * SUPER_WEAPON_ART.orbitGap * scale
      const orbitStart = rotation * (orbit === 0 ? -1.8 : 2.1) + orbit * Math.PI * 0.5
      renderer.arc(supply.x, supply.y, orbitRadius, orbitStart, orbitStart + Math.PI * 1.25)
    }
    for (let ray = 0; ray < 4; ray += 1) {
      const rayAngle = ray * Math.PI * 0.5 - rotation * 0.4
      renderer.segment(
        supply.x + Math.cos(rayAngle) * (radius + SUPER_WEAPON_ART.rayStart * scale),
        supply.y + Math.sin(rayAngle) * (radius + SUPER_WEAPON_ART.rayStart * scale),
        supply.x + Math.cos(rayAngle) * (radius + SUPER_WEAPON_ART.rayEnd * scale),
        supply.y + Math.sin(rayAngle) * (radius + SUPER_WEAPON_ART.rayEnd * scale)
      )
    }
    renderer.setColor(SUPER_WEAPON_ART.icon, Math.floor(alpha * (glow ? SUPER_WEAPON_ART.iconGlowAlpha : 255)))
    if (supply.effect === 'detonation') {
      for (let spoke = 0; spoke < SUPER_WEAPON_ART.detonationSpokes; spoke += 1) {
        const spokeAngle = rotation + spoke / SUPER_WEAPON_ART.detonationSpokes * Math.PI * 2
        renderer.segment(
          supply.x + Math.cos(spokeAngle) * SUPER_WEAPON_ART.detonationInner * scale,
          supply.y + Math.sin(spokeAngle) * SUPER_WEAPON_ART.detonationInner * scale,
          supply.x + Math.cos(spokeAngle) * SUPER_WEAPON_ART.detonationOuter * scale,
          supply.y + Math.sin(spokeAngle) * SUPER_WEAPON_ART.detonationOuter * scale
        )
      }
    } else if (supply.effect === 'overload') {
      renderer.polyline(this.rotateFlat(OVERLOAD_ICON_FLAT, supply.x, supply.y, 0, scale))
    } else if (supply.effect === 'shield') {
      this.polygonPath(renderer, supply.x, supply.y, 10 * scale, 6, Math.PI / 6, false, SUPER_EVENT_ART.shield, Math.floor(alpha * 255))
    } else if (supply.effect === 'mothership') {
      renderer.polyline(this.rotateFlat(SUPPORT_ART.carrierHull, supply.x, supply.y, Math.PI / 2, 0.33 * scale), true)
    } else if (supply.effect === 'missiles') {
      renderer.polyline(this.rotateFlat(MISSILE_HULL_FLAT, supply.x, supply.y, Math.PI / 2, 0.8 * scale), true)
    } else {
      for (let side = -1; side <= 1; side += 2) this.polygonPath(renderer, supply.x + side * 6 * scale, supply.y, 5 * scale, 3, Math.PI / 2, false, SUPER_WEAPON_ART.icon, Math.floor(alpha * (glow ? SUPER_WEAPON_ART.iconGlowAlpha : 255)))
    }
    for (let index = 0; index < supply.maxHealth; index += 1) {
      const angle = index / supply.maxHealth * Math.PI * 2 - Math.PI * 0.5
      renderer.setColor(SUPER_WEAPON_ART.icon, index < supply.health ? 255 : 50)
      renderer.disc(supply.x + Math.cos(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale), supply.y + Math.sin(angle) * (radius + SUPER_WEAPON_ART.durabilityOrbit * scale), SUPER_WEAPON_ART.durabilityRadius * scale, 6)
    }
  }

  private drawSupport(renderer: VectorRenderer, glow: boolean): void {
    const world = this.world
    if (world.shieldCharges <= 0 || !world.player.alive) return
    const scale = this.unitsPerCssPixel
    const alpha = world.superTimer < 2 ? 155 + Math.sin(this.time * 18) * 65 : 235
    const radius = SUPPORT_ART.shieldRadius * scale
    renderer.setColor(SUPER_EVENT_ART.shield, glow ? 35 : 75)
    renderer.setWidth((glow ? 4 : 0.7) * scale)
    renderer.ring(world.player.x, world.player.y, radius, 48)
    for (let arc = 0; arc < 3; arc += 1) {
      const start = this.time * 1.8 + arc * Math.PI * 2 / 3
      const points = this.pathScratch
      points.length = 0
      for (let step = 0; step <= 12; step += 1) {
        const angle = start + step / 12 * 1.6
        const jitter = Math.sin(step * 2.7 + Math.floor(this.time * 24) * 1.9 + arc) * 1.3 * scale
        points.push(world.player.x + Math.cos(angle) * (radius + jitter), world.player.y + Math.sin(angle) * (radius + jitter))
      }
      renderer.setColor(glow ? SUPER_EVENT_ART.shield : '#caffed', glow ? 45 : alpha)
      renderer.setWidth((glow ? 4 : SUPPORT_ART.shieldStroke) * scale)
      renderer.polyline(points)
    }
  }

  private drawCarrier(renderer: VectorRenderer, glow: boolean): void {
    const ship = this.world.mothership
    if (!ship) return
    const age = 3 - this.world.superTimer
    const fade = Math.min(1, age / 0.12, this.world.superTimer / 0.18)
    const scale = this.unitsPerCssPixel
    const points = this.pathScratch
    points.length = 0
    for (let index = 0; index < SUPPORT_ART.carrierHull.length; index += 2) {
      points.push(ship.x + SUPPORT_ART.carrierHull[index + 1] / 50 * ship.width, ship.y + SUPPORT_ART.carrierHull[index] / 63 * ship.height)
    }
    renderer.setColor(SUPER_EVENT_ART.mothership, Math.floor(fade * (glow ? 34 : 225)))
    renderer.setWidth((glow ? 5 : SUPPORT_ART.carrierStroke) * scale)
    renderer.polyline(points, true)
    if (!glow) {
      for (let side = -1; side <= 1; side += 2) {
        points.length = 0
        for (let index = 0; index < SUPPORT_ART.carrierPanel.length; index += 2) {
          points.push(ship.x + side * SUPPORT_ART.carrierPanel[index + 1] / 50 * ship.width, ship.y + SUPPORT_ART.carrierPanel[index] / 63 * ship.height)
        }
        renderer.setColor(SUPER_EVENT_ART.mothership, Math.floor(fade * 135))
        renderer.polyline(points, true)
      }
      renderer.setColor(COLORS.white, Math.floor(fade * 225))
      renderer.segment(ship.x, ship.y - ship.height * 0.32, ship.x, ship.y + ship.height * 0.42)
      renderer.ring(ship.x, ship.y + ship.height * 0.09, 12 * scale, 8)
      for (let lane = 0; lane < 10; lane += 1) {
        const x = ship.x + (lane / 9 - 0.5) * ship.width * 0.82
        const y = ship.y - ship.height * 0.26
        renderer.setColor(COLORS.white, Math.floor(fade * 230))
        renderer.segment(x, y + 7 * scale, x, y - 7 * scale)
        renderer.setColor(SUPER_EVENT_ART.mothership, Math.floor(fade * 200))
        renderer.ring(x, y, 4 * scale, 6)
      }
    }
    for (const beam of ship.beams) {
      if (beam.life <= 0) continue
      const power = beam.life / 0.17
      renderer.setColor(glow ? SUPER_EVENT_ART.mothership : COLORS.white, Math.floor(power * (glow ? 65 : 200)))
      renderer.setWidth((glow ? 6 : 1.1) * scale)
      renderer.segment(beam.x, beam.y, beam.targetX, beam.targetY)
      if (!glow) renderer.disc(beam.x, beam.y, 2.5 * scale, 6)
    }
  }

  private renderCharge(renderer: VectorRenderer): void {
    if (this.world.state !== 'playing' && this.world.state !== 'paused') return
    const scale = this.unitsPerCssPixel
    const x = -this.world.width * 0.5 + this.safeLeft + 14 * scale
    const height = Math.min(130 * scale, this.world.height * 0.3)
    const bottom = -height * 0.5
    const fraction = this.world.supportCharge / SUPPORT_CHARGE_REQUIRED
    renderer.setBlendMode('alpha')
    renderer.setColor('#050e17', 235)
    renderer.rectFill(x - 5 * scale, bottom - 5 * scale, 10 * scale, height + 10 * scale)
    renderer.setColor(GEOM_ART.core, 85)
    renderer.setWidth(0.8 * scale)
    renderer.rectStroke(x - 5 * scale, bottom - 5 * scale, 10 * scale, height + 10 * scale)
    for (let index = 0; index < 24; index += 1) {
      const filled = fraction * 24 - index
      renderer.setColor(fraction === 1 ? COLORS.cyan : GEOM_ART.core, filled > 0 ? 230 : 30)
      renderer.rectFill(x - 2 * scale, bottom + index * height / 24, 4 * scale, height / 24 - scale)
    }
  }

  // Slow arena manifests announce themselves with a shrinking halo so the
  // player can read where pressure is about to appear.
  private drawSpawnTelegraph(renderer: VectorRenderer, enemy: Enemy): void {
    const progress = 1 - enemy.spawnTimer / enemy.spawnGrace
    renderer.setColor(this.world.enemyColor(enemy.kind), Math.floor((1 - progress) * 90))
    renderer.setWidth(1.6)
    renderer.ring(enemy.x, enemy.y, enemy.radius * (5.5 - progress * 3.9))
  }

  private drawEnemy(renderer: VectorRenderer, enemy: Enemy, glow: boolean, alpha: number): void {
    const flashing = !glow && enemy.hitFlash > 0.035
    const colorHex = flashing ? COLORS.white : this.world.enemyColor(enemy.kind)
    const radius = ENEMY_ART_RADIUS[enemy.kind] * COMBAT_ART_SCALE * enemy.childScale * (enemy.kind === 'blackhole' ? enemy.mass : 1)
    const alphaValue = Math.floor(alpha * (glow ? 70 : 245))
    renderer.setWidth((glow ? STROKES.enemyGlow : STROKES.enemyMain + enemy.hitFlash * 6) * COMBAT_ART_SCALE)
    if (enemy.kind === 'wanderer') {
      renderer.setColor(colorHex, alphaValue)
      for (let arm = 0; arm < 4; arm += 1) {
        const angle = enemy.angle + arm * Math.PI * 0.5
        const sideAngle = angle - Math.PI * 0.5
        const path = this.pathScratch
        path.length = 0
        path.push(
          enemy.x + Math.cos(angle) * 2, enemy.y + Math.sin(angle) * 2,
          enemy.x + Math.cos(angle) * radius * 0.42 + Math.cos(sideAngle) * radius * 0.32,
          enemy.y + Math.sin(angle) * radius * 0.42 + Math.sin(sideAngle) * radius * 0.32,
          enemy.x + Math.cos(angle) * radius + Math.cos(sideAngle) * radius * 0.08,
          enemy.y + Math.sin(angle) * radius + Math.sin(sideAngle) * radius * 0.08,
          enemy.x + Math.cos(angle) * radius * 0.58 - Math.cos(sideAngle) * radius * 0.2,
          enemy.y + Math.sin(angle) * radius * 0.58 - Math.sin(sideAngle) * radius * 0.2
        )
        renderer.polyline(path)
      }
    } else if (enemy.kind === 'grunt') {
      this.polygonPath(renderer, enemy.x, enemy.y, radius, 4, 0, false, colorHex, alphaValue)
    } else if (enemy.kind === 'weaver') {
      this.polygonPath(renderer, enemy.x, enemy.y, radius, 4, Math.PI * 0.25 + Math.sin(enemy.age * 2) * 0.12, false, colorHex, alphaValue)
    } else if (enemy.kind === 'spinner') {
      this.polygonPath(renderer, enemy.x, enemy.y, radius, 4, enemy.angle, false, colorHex, alphaValue)
      if (!glow) {
        const diagonalX = Math.cos(enemy.angle)
        const diagonalY = Math.sin(enemy.angle)
        const crossX = -diagonalY
        const crossY = diagonalX
        renderer.setColor(colorHex, alphaValue)
        renderer.segment(enemy.x - diagonalX * radius, enemy.y - diagonalY * radius, enemy.x + diagonalX * radius, enemy.y + diagonalY * radius)
        renderer.segment(enemy.x - crossX * radius, enemy.y - crossY * radius, enemy.x + crossX * radius, enemy.y + crossY * radius)
      }
    } else if (enemy.kind === 'snake') {
      this.polygonPath(renderer, enemy.x, enemy.y, radius, 3, enemy.angle, false, flashing ? COLORS.white : COLORS.cyan, alphaValue)
      for (let index = enemy.segments.length - 1; index >= 0; index -= 1) {
        const segment = enemy.segments[index]
        const segmentRadius = snakeSegmentRadius(enemy.segments.length, index)
        this.polygonPath(renderer, segment.x, segment.y, segmentRadius, 4, segment.angle + Math.PI * 0.25, false, this.world.enemyColor(enemy.kind), alphaValue)
      }
    } else if (enemy.kind === 'repulsar') {
      renderer.setColor(colorHex, alphaValue)
      renderer.polyline(this.rotateFlat(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, enemy.angle, radius), false)
      if (!glow) renderer.polyline(this.rotateFlat(REPULSAR_SHELL_FLAT, enemy.x, enemy.y, enemy.angle, radius * 0.66), false)
    } else {
      const pulse = Math.sin(this.time * 4 + enemy.phase) * 3
      renderer.setColor(colorHex, alphaValue)
      renderer.ring(enemy.x, enemy.y, radius + pulse)
      if (!glow) {
        renderer.setColor(COLORS.background, 235)
        renderer.disc(enemy.x, enemy.y, radius * 0.63)
        renderer.setColor(COLORS.orange, 120)
        renderer.ring(enemy.x, enemy.y, radius * 1.22 + pulse)
        renderer.setColor(colorHex, 130)
        renderer.arc(enemy.x, enemy.y, radius * 0.48, -this.time * 1.7, -this.time * 1.7 + Math.PI * 1.35)
      }
    }
  }

  private polygonPath(renderer: VectorRenderer, x: number, y: number, radius: number, sides: number, rotation: number, fill: boolean, hex: string, alpha: number): void {
    const path = this.pathScratch
    path.length = sides * 2
    for (let index = 0; index < sides; index += 1) {
      const angle = rotation + index / sides * Math.PI * 2
      path[index * 2] = Math.cos(angle)
      path[index * 2 + 1] = Math.sin(angle)
    }
    this.polygonLocal(renderer, path, x, y, 0, hex, alpha, radius, fill)
  }

  private polygonLocal(renderer: VectorRenderer, flat: readonly number[], x: number, y: number, rotation: number, hex: string, alpha: number, scale = 1, fill = true): void {
    if (fill) {
      renderer.setColor(hex, Math.floor(alpha * 0.16))
      renderer.polygon(flat, x, y, scale, rotation, true, false)
    }
    renderer.setColor(hex, alpha)
    renderer.polygon(flat, x, y, scale, rotation, false, true)
  }

  private renderControls(renderer: VectorRenderer): void {
    if (this.world.state !== 'playing') return
    const scale = this.touchControls.unitsPerPixel
    const defaultY = -this.world.height * 0.5 + TOUCH.defaultBottom * scale
    const defaultX = this.world.width * 0.5 - TOUCH.defaultSide * scale
    const heading = this.touchControls.singleHanded && this.world.hasFireHeading ? this.world.fireHeading : null
    this.drawStick(renderer, this.leftStick, this.touchControls.singleHanded ? 0 : -defaultX, defaultY, COLORS.cyan, heading, scale)
    if (!this.touchControls.singleHanded) this.drawStick(renderer, this.rightStick, defaultX, defaultY, COLORS.magenta, null, scale)
  }

  private drawStick(renderer: VectorRenderer, stick: StickState, defaultX: number, defaultY: number, hex: string, heading: number | null, scale: number): void {
    const baseX = stick.active ? stick.base.x : defaultX
    const baseY = stick.active ? stick.base.y : defaultY
    const knobX = stick.active ? stick.knob.x : baseX
    const knobY = stick.active ? stick.knob.y : baseY
    if (stick.active && heading !== null) {
      const sectorRadius = TOUCH.sectorRadius * scale
      renderer.setWidth(STROKES.control * scale)
      renderer.setColor(hex, 88)
      renderer.segment(baseX, baseY, baseX + Math.cos(heading - AIM_ASSIST_HALF_ANGLE) * sectorRadius, baseY + Math.sin(heading - AIM_ASSIST_HALF_ANGLE) * sectorRadius)
      renderer.segment(baseX, baseY, baseX + Math.cos(heading + AIM_ASSIST_HALF_ANGLE) * sectorRadius, baseY + Math.sin(heading + AIM_ASSIST_HALF_ANGLE) * sectorRadius)
      renderer.arc(baseX, baseY, sectorRadius, heading - AIM_ASSIST_HALF_ANGLE, heading + AIM_ASSIST_HALF_ANGLE)
      renderer.setColor(hex, 142)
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
    if (this.world.state !== 'title' && this.world.state !== 'gameover') return
    const y = this.modeCardY()
    if (this.world.state === 'gameover') {
      renderer.setColor(COLORS.background, 172)
      renderer.rectFill(-this.world.width * 0.5, -this.world.height * 0.5, this.world.width, this.world.height)
    }
    for (let index = 0; index < 2; index += 1) {
      const x = index === 0 ? -MODE_CARD_X : MODE_CARD_X
      renderer.setColor('#020c18', 238)
      renderer.rectFill(x - MODE_CARD_WIDTH * 0.5, y - MODE_CARD_HEIGHT * 0.5, MODE_CARD_WIDTH, MODE_CARD_HEIGHT)
      renderer.setColor(index === 0 ? COLORS.cyan : COLORS.magenta, 180)
      renderer.setWidth(1.5)
      renderer.segment(x - MODE_CARD_WIDTH * 0.5, y + MODE_CARD_HEIGHT * 0.5, x + MODE_CARD_WIDTH * 0.5, y + MODE_CARD_HEIGHT * 0.5)
    }
  }

  private updateInterface(dt: number): void {
    this.hudClock -= dt
    const state = `${this.world.state}:${this.world.mode}:${this.touchControls.singleHanded ? 1 : 0}:${this.world.width}x${this.world.height}`
    if (this.hudClock > 0 && state === this.hudState) return
    this.hudClock = HUD_REFRESH_INTERVAL
    this.hudState = state

    const hud = hudLayout({
      viewport: { width: this.world.width, height: this.world.height },
      safeArea: {
        x: this.safeLeft,
        y: this.safeAreaBottomWorld,
        width: this.world.width - this.safeLeft - this.safeRight,
        height: this.safeAreaHeightWorld
      },
      labelHeight: LAYOUT.scoreHeight,
      obstructionTop: this.menuBottomWorld
    })
    const charge = this.labelOf('charge')
    charge.visible = this.world.state === 'playing' || this.world.state === 'paused'
    charge.x = -this.world.width * 0.5 + this.safeLeft + 24 * this.unitsPerCssPixel
    charge.y = -Math.min(130 * this.unitsPerCssPixel, this.world.height * 0.3) * 0.5 - 24 * this.unitsPerCssPixel
    charge.setColor(this.world.supportCharge >= SUPPORT_CHARGE_REQUIRED ? COLORS.cyan : GEOM_ART.core)
    charge.setText(this.world.supportCharge >= SUPPORT_CHARGE_REQUIRED ? `待命\n${Math.ceil(this.world.supportCooldown)}s` : `充能\n${this.world.supportCharge}/${SUPPORT_CHARGE_REQUIRED}`)
    const score = this.labelOf('score')
    score.x = hud.leftX + score.config.width * 0.5
    score.y = hud.y
    score.setText(`SCORE  ${scoreText(this.world.score)}\nHIGH   ${scoreText(this.world.highScore)}`)
    const status = this.labelOf('status')
    status.x = hud.rightX - status.config.width * 0.5
    status.y = hud.y
    const specialStatus: string[] = []
    if (this.world.missileTimer > 0) specialStatus.push(`导弹 ${Number.isFinite(this.world.missileTimer) ? Math.ceil(this.world.missileTimer) : '∞'}s`)
    if (this.world.overloadTimer > 0) specialStatus.push(`过载 ${Math.ceil(this.world.overloadTimer)}s`)
    if (this.world.allies.length > 0) specialStatus.push(`双僚机 ${Math.ceil(this.world.superTimer)}s`)
    if (this.world.mothership) specialStatus.push(`母舰 ${Math.ceil(this.world.superTimer)}s`)
    if (this.world.shieldCharges > 0) specialStatus.push(`护盾·1次 ${Math.ceil(this.world.superTimer)}s`)
    if (this.world.activeSuper === 'detonation') specialStatus.push('连锁爆破')
    const specialLine = specialStatus.length > 0 ? `\n${specialStatus.join('  ')}` : ''
    const supply = this.world.supplies.find((supply) => !supply.dead)
    const pressure = this.world.difficulty.phase === 'surge' ? '突袭' : this.world.difficulty.phase === 'breather' ? '喘息' : `威胁 ${this.world.wave}`
    const supplyLine = supply ? `${SUPER_LABELS[supply.effect]} ${Math.ceil(supply.life)}s` : `${pressure} · 补给 ${Math.max(0, Math.ceil(this.world.supplyClock))}s`
    status.setText(`×${this.world.multiplier}   ◇ ${this.world.mode === 'deadline' ? '∞' : this.world.lives}   W${weaponTier(this.world.score)}${specialLine}\n${supplyLine}`)
    const compact = this.world.height < 600
    this.labelOf('title').y = compact ? 48 + this.compactMenuOffset() : LAYOUT.titleY
    this.labelOf('subtitle').y = compact ? -82 + this.compactMenuOffset() : LAYOUT.subtitleY
    this.labelOf('prompt').y = LAYOUT.promptY
    this.labelOf('message').y = LAYOUT.messageY
    const showTitle = this.world.state === 'title'
    const showGameOver = this.world.state === 'gameover'
    score.visible = status.visible = !(compact && (showTitle || showGameOver))
    if (showTitle || showGameOver) this.labelOf('message').visible = false
    this.labelOf('title').visible = showTitle || showGameOver
    this.labelOf('subtitle').visible = showTitle || showGameOver
    this.labelOf('prompt').visible = (!compact && (showTitle || showGameOver)) || this.world.state === 'paused'
    const survival = this.labelOf('survival')
    const deadline = this.labelOf('deadline')
    survival.visible = deadline.visible = showTitle || showGameOver
    survival.x = -MODE_CARD_X
    deadline.x = MODE_CARD_X
    survival.y = deadline.y = this.modeCardY()
    survival.setText('经典生存\n3 条命 · 挑战极限')
    deadline.setText('限时冲分\n3 分钟 · 无限复活')
    survival.setColor(COLORS.cyan)
    deadline.setColor(COLORS.magenta)
    const timer = this.labelOf('timer')
    timer.visible = this.world.mode === 'deadline' && (this.world.state === 'playing' || this.world.state === 'paused')
    timer.x = 0
    timer.y = hud.y - (compact ? 48 : 86)
    const seconds = Math.ceil(this.world.remainingTime)
    timer.setText(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`)
    timer.setColor(seconds <= 15 ? COLORS.red : COLORS.cyan)
    if (showTitle) {
      const title = this.labelOf('title')
      title.setText('几何空战')
      title.setColor(COLORS.white)
      this.labelOf('subtitle').setText(this.touchControls.singleHanded ? '单指拖动自动射击 · 收集能量充能召援' : '左侧移动 · 右侧瞄准射击 · 收集能量提高倍率')
      this.labelOf('prompt').setText('选择模式开始  /  键盘 1 · 2')
    } else if (showGameOver) {
      const title = this.labelOf('title')
      title.setText(this.world.mode === 'deadline' ? '挑战完成' : '网格崩塌')
      title.setColor(this.world.mode === 'deadline' ? COLORS.cyan : COLORS.red)
      this.labelOf('subtitle').setText(`${this.world.mode === 'deadline' ? '限时' : '生存'}成绩  ${scoreText(this.world.score)}`)
      this.labelOf('prompt').setText('再来一局，刷新纪录  /  键盘 1 · 2')
    } else if (this.world.state === 'paused') {
      this.labelOf('prompt').setText('已暂停 · 触摸继续  /  P TO RESUME')
    }
  }

  private persistHighScore(dt: number, flush = false): void {
    this.highScoreClock -= dt
    this.storedHighScore = Math.max(this.storedHighScore, this.world.highScore)
    if (this.storedHighScore <= this.savedHighScore) return
    if (this.highScoreClock > 0 && !flush) return
    this.platform.storageSet(this.world.mode === 'deadline' ? DEADLINE_HIGH_SCORE_KEY : HIGH_SCORE_KEY, String(this.storedHighScore))
    this.savedHighScore = this.storedHighScore
    this.highScoreClock = HIGH_SCORE_WRITE_INTERVAL
  }
}
