export const COLORS = {
  background: '#000006',
  grid: '#2a7190',
  gridDeep: '#1e28a8',
  gridHot: '#15d8ff',
  white: '#ffffff',
  hud: '#b9ff36',
  cyan: '#42efff',
  green: '#4dff67',
  magenta: '#ff48ed',
  violet: '#9d61ff',
  yellow: '#ffe45c',
  orange: '#ff9f2f',
  red: '#ff554d',
  gold: '#ffd34e'
} as const

export interface BackgroundTheme {
  readonly name: string
  readonly background: readonly [number, number, number]
  readonly grid: string
  readonly stars: string
  readonly edge: string
}

export const BACKGROUND_THEMES = [
  { name: 'ion-blue', background: [0, 0, 8 / 255], grid: '#1e2aa8', stars: '#3888b8', edge: '#15d8ff' },
  { name: 'ultraviolet', background: [5 / 255, 0, 10 / 255], grid: '#582094', stars: '#9872b8', edge: '#c484ff' },
  { name: 'lagoon', background: [0, 6 / 255, 7 / 255], grid: '#115a5c', stars: '#42a89c', edge: '#52f0d8' },
  { name: 'amber', background: [7 / 255, 3 / 255, 0], grid: '#6e4515', stars: '#a68452', edge: '#ffc46b' },
  { name: 'rose', background: [7 / 255, 0, 4 / 255], grid: '#782254', stars: '#b05c8c', edge: '#ff7ec4' },
  { name: 'glacier', background: [0, 4 / 255, 9 / 255], grid: '#225272', stars: '#62a0b8', edge: '#8ce0ff' }
] as const satisfies readonly BackgroundTheme[]

export const TYPOGRAPHY = {
  display: 92,
  displayLineHeight: 160,
  hudPrimary: 23,
  hudSecondary: 18,
  subtitle: 22,
  prompt: 20,
  message: 32,
  lineHeightExtra: 4,
  outlineWidth: 2
} as const

export const TITLE_GLOW = {
  cyan: COLORS.cyan,
  magenta: COLORS.magenta,
  cyanSpread: 1.09,
  magentaSpread: 1.22,
  cyanOffsetX: -5,
  magentaOffsetX: 5,
  cyanAlpha: 64,
  magentaAlpha: 42
} as const

export const TITLE_HALO = {
  discs: [
    { radius: 238, alpha: 9 },
    { radius: 188, alpha: 12 },
    { radius: 143, alpha: 16 },
    { radius: 104, alpha: 18 }
  ],
  ringStart: 70,
  ringEnd: 336,
  ringSeconds: 2.4,
  ringWidth: 2.8,
  ringAlpha: 38
} as const

export const TOUCH = {
  travel: 34,
  ringRadius: 42,
  knobRadius: 15,
  deadZone: 2.5,
  responseSpan: 22,
  sectorRadius: 62,
  headingRay: 54,
  defaultBottom: 78,
  defaultSide: 90
} as const

export const LAYOUT = {
  arenaInset: 8,
  scoreEdge: 28,
  hudMinimumTop: 24,
  hudSafePadding: 12,
  hudColumnGap: 16,
  titleY: 112,
  subtitleY: -22,
  promptY: -82,
  messageY: 152,
  scoreWidth: 260,
  scoreHeight: 80,
  labelWidth: 900,
  labelHeight: 160
} as const

export const COMBAT_ART_SCALE = 1.6

export const ENEMY_ARMOR_ART = {
  color: '#ffd96b',
  radiusScale: 1.55,
  glowWidth: 7,
  ringWidth: 2.2,
  healthWidth: 3.4,
  pulseSpeed: 3,
  pulseDepth: 0.04
} as const

export const STROKES = {
  gridGlow: 7,
  gridBoundaryGlow: 14,
  gridMain: 2.4,
  gridBoundary: 5.2,
  particleGlow: 3.2,
  rippleGlow: 16,
  rippleMain: 2.8,
  bulletGlow: 12,
  bulletMain: 3.2,
  enemyGlow: 7,
  enemyMain: 3.4,
  control: 1.8,
  controlRing: 2.4,
  fighterGlowAlpha: 42,
  fighterOuterGlow: 5.5,
  fighterOuter: 3.6,
  fighterInnerGlow: 0,
  fighterInner: 2.6
} as const

export interface GridLineStyle {
  readonly lineWidth: number
  readonly color: string
  readonly alpha: number
}

export const GRID_LINES = {
  glow: { lineWidth: STROKES.gridGlow, color: COLORS.gridDeep, alpha: 34 },
  main: { lineWidth: STROKES.gridMain, color: COLORS.gridDeep, alpha: 118 },
  fine: { lineWidth: 1.4, color: COLORS.gridDeep, alpha: 76 }
} as const satisfies Record<string, GridLineStyle>

export const FIGHTER_ART = {
  hull: '#ffffff',
  glow: '#5cebff'
} as const

export const EXHAUST_ART = {
  capacity: 256,
  rates: [85, 160, 240],
  nozzleOffset: 13,
  hot: '#fffce0',
  gold: '#ffc954',
  ember: '#ff6e2b',
  glow: '#ffad42'
} as const

export const PROJECTILE_ART = {
  bulletTail: 28,
  glowWidth: 10,
  coreWidth: 5.6,
  overloadTail: 26,
  overloadGlowWidth: 16,
  overloadRailWidth: 3.2,
  overloadCoreRadius: 5.2,
  overloadRingRadius: 8.5,
  overloadRailOffset: 4.2,
  overloadRailLength: 14,
  bulletGlow: '#ffe24a',
  missileGlow: '#ff892a',
  overloadGlow: COLORS.cyan,
  overloadCore: COLORS.white,
  overloadAccent: COLORS.magenta,
  core: '#fff8c2'
} as const

export const MISSILE_ART = {
  hull: '#fff3df',
  glow: PROJECTILE_ART.missileGlow,
  flame: '#ff7a1f',
  flameCore: '#ffe9a8',
  hullStroke: 2.6,
  glowStroke: 11,
  noseForward: 11,
  noseShoulderForward: 8.4,
  noseShoulderSide: 1.5,
  bodyForward: 5.2,
  bodySide: 2.4,
  tailForward: -8.2,
  tailSide: 2.4,
  capForward: -9.4,
  capSide: 1.3,
  finRootForward: -4.6,
  finRootSide: 2.3,
  finTipForward: -10.2,
  finTipSide: 5.4,
  finTrailForward: -8.4,
  finTrailSide: 2.1,
  nozzleForward: -8.6,
  nozzleSide: 1.9,
  flameBaseForward: -9.8,
  flameBaseSide: 1.8,
  flameCoreSide: 0.9,
  flameLength: 8.5,
  flameFlicker: 3.6,
  flameCoreLength: 4.8,
  contrailStart: 14,
  contrailSpan: 26,
  contrailSegments: 4,
  contrailWidth: 3.2,
  contrailSway: 1.8
} as const

export const ALLY_ART = {
  glow: '#43f6ff',
  glowAlpha: 45,
  core: '#b0ffff',
  collectorGlow: '#7cff4d',
  collectorCore: '#e2ffad',
  glowWidth: 5.5,
  coreWidth: 3.2,
  coreRadius: 6,
  nose: 12,
  wingForward: 3,
  wingSide: 7,
  tailForward: -7,
  tailSide: 4
} as const

export const SUPER_WEAPON_ART = {
  glow: '#bcff49',
  glowAlpha: 55,
  core: '#dbff95',
  icon: '#f5ffe0',
  iconGlowAlpha: 72,
  radius: 22,
  glowWidth: 6.5,
  coreWidth: 2.8,
  shellPadding: 4,
  orbitInset: 3,
  orbitGap: 6,
  rayStart: 8,
  rayEnd: 16,
  durabilityOrbit: 8,
  durabilityRadius: 2.4,
  detonationSpokes: 6,
  detonationInner: 3,
  detonationOuter: 11,
  alliesRadius: 9,
  iconRadius: 2.8
} as const

export const ENEMY_ART_RADIUS = {
  wanderer: 11,
  grunt: 13,
  weaver: 14,
  spinner: 14.5,
  snake: 15,
  rocket: 15.5,
  repulsar: 17.5,
  blackhole: 25,
  mutator: 15,
  proton: 7.5
} as const

export const ENEMY_ART_COLOR = {
  wanderer: '#b25cff',
  grunt: '#3df6ff',
  weaver: '#4dff67',
  spinner: '#ff44ec',
  snake: '#ffd84d',
  rocket: '#ff8e2b',
  repulsar: '#ff3b4e',
  blackhole: '#ff3666',
  mutator: '#4a8cff',
  proton: '#ff6e1f'
} as const

export const MUTATED_ART = {
  color: '#ff2b4a',
  accent: '#ff962e',
  ringScale: 1.38
} as const

export const REPULSAR_SHIELD_ART = {
  color: '#7ef8ff',
  core: '#ffffff',
  arcHalfAngle: 1.15
} as const

export const GATE_ART = {
  beam: '#ffba42',
  beamHot: '#fff3b8',
  post: '#ff4a3d',
  postCore: '#ffd285',
  blast: '#ff962e'
} as const

export const WEAPON_PICKUP_ART = {
  wingman: '#42efff',
  lightning: '#a87dff',
  homing: '#ff962a',
  split: '#ff48ed',
  ricochet: '#4dff67',
  overload: '#ffe45c'
} as const

export const WEAPON_PICKUP_LABELS = {
  wingman: '双翼僚机',
  lightning: '闪电死光',
  homing: '追踪导弹',
  split: '末端分裂弹',
  ricochet: '折射棱弹',
  overload: '超频散射'
} as const

export const WEAPON_PICKUP_ENGLISH = {
  wingman: 'WINGMAN SQUAD',
  lightning: 'ARC DEATH RAY',
  homing: 'HOMING SALVO',
  split: 'CLUSTER SPLIT',
  ricochet: 'PRISM RICOCHET',
  overload: 'OVERDRIVE FAN'
} as const

export const SUPER_EVENT_ART = {
  turret: '#3ff5ff',
  homing: '#ff962a',
  mines: '#ff48ed',
  singularity: '#a85cff',
  drone: '#6cff5e',
  overload: '#ffe84d',
  shield: '#5effa8'
} as const

export const SUPER_LABELS = {
  turret: '自动炮塔',
  homing: '蜂群导弹',
  mines: '感应雷阵',
  singularity: '友方奇点',
  drone: '双无人机',
  overload: '超频弹幕',
  shield: '电弧护盾'
} as const

export const DEATH_COPY = {
  respawn: ['SHIP LOST', 'REBUILDING'],
  final: ['GAME OVER', 'SIGNAL LOST']
} as const

export const SUPPORT_ART = {
  shieldRadius: 28,
  shieldStroke: 2.6,
  turretRadius: 19,
  mineRadius: 12,
  singularityRadius: 28
} as const

export const GEOM_ART = {
  core: '#d8ff7a',
  glow: '#7eff3d',
  radius: 6.2,
  glowWidth: 9,
  coreWidth: 3.2,
  glowAlpha: 72
} as const

export type ModeName = 'expedition' | 'survival'

export const MODE_COPY: Readonly<Record<ModeName, { readonly name: string; readonly color: string; readonly english: string }>> = {
  expedition: { name: '首领远征', color: COLORS.violet, english: 'BOSS EXPEDITION' },
  survival: { name: '经典进化', color: COLORS.cyan, english: 'EVOLVED' }
} as const

export const BOMB_ART = {
  core: COLORS.cyan,
  spent: '#33586a',
  flash: COLORS.white,
  radius: 27,
  ringGap: 4.5
} as const
