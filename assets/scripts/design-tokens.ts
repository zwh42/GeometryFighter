export const COLORS = {
  background: '#000006',
  grid: '#2a7190',
  // Classic warping-grid blue (RGB 30, 30, 139) from the original-school
  // vector shooters: interior lattice lines sit deep and quiet so the cyan
  // boundary and combat feedback stay the loudest layer.
  gridDeep: '#1e1e8b',
  gridHot: '#15d8ff',
  white: '#ffffff',
  hud: '#b9ff36',
  cyan: '#42efff',
  green: '#4dff67',
  magenta: '#ff48ed',
  violet: '#9d61ff',
  yellow: '#ffe45c',
  orange: '#ff9f2f',
  red: '#ff554d'
} as const

export const TYPOGRAPHY = {
  // displayLineHeight must equal LAYOUT.labelHeight: the title is one line and
  // the rasterizer centers line k at (k + 0.5) * lineHeight, so only a full
  // height lineHeight puts that line at the label quad's center.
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

// Neon signage for the title screen: two additive bloom copies of the title
// raster spread past the glyphs (cyan tighter, magenta wider and offset for a
// chromatic edge), all scaled every frame by the titleGlowPulse flicker.
export const TITLE_GLOW = {
  cyan: COLORS.cyan,
  magenta: COLORS.magenta,
  cyanSpread: 1.09,
  magentaSpread: 1.22,
  cyanOffsetX: -5,
  magentaOffsetX: 5,
  cyanAlpha: 52,
  magentaAlpha: 34
} as const

// The fluorescent backdrop behind the title: stacked flat discs fake a radial
// falloff in the world pass, and one ring keeps blooming outward in cycles so
// the sign reads as powered, breathing light.
export const TITLE_HALO = {
  discs: [
    { radius: 238, alpha: 7 },
    { radius: 188, alpha: 10 },
    { radius: 143, alpha: 13 },
    { radius: 104, alpha: 15 }
  ],
  ringStart: 70,
  ringEnd: 336,
  ringSeconds: 2.4,
  ringWidth: 2.4,
  ringAlpha: 30
} as const

export const TOUCH = {
  travel: 48,
  ringRadius: 48,
  knobRadius: 17,
  deadZone: 7,
  responseSpan: 35,
  sectorRadius: 66,
  headingRay: 58,
  defaultBottom: 78,
  defaultSide: 90
} as const

export const LAYOUT = {
  arenaInset: 8,
  scoreEdge: 28,
  hudMinimumTop: 24,
  hudSafePadding: 12,
  hudColumnGap: 16,
  titleY: 82,
  subtitleY: -42,
  promptY: -116,
  messageY: 142,
  scoreWidth: 260,
  scoreHeight: 80,
  labelWidth: 900,
  labelHeight: 160
} as const

export const COMBAT_ART_SCALE = 1.6

export const STROKES = {
  gridGlow: 7,
  gridBoundaryGlow: 14,
  gridMain: 1.15,
  gridBoundary: 2.2,
  particleGlow: 3.2,
  rippleGlow: 16,
  rippleMain: 2.4,
  bulletGlow: 12,
  bulletMain: 2.8,
  enemyGlow: 7,
  enemyMain: 1.5,
  control: 1.4,
  controlRing: 2,
  fighterGlowAlpha: 24,
  fighterOuterGlow: 3.6,
  fighterOuter: 1.8,
  fighterInnerGlow: 0,
  fighterInner: 1.4
} as const

export interface GridLineStyle {
  readonly lineWidth: number
  readonly color: string
  readonly alpha: number
}

export const GRID_LINES = {
  glow: { lineWidth: STROKES.gridGlow, color: COLORS.gridDeep, alpha: 28 },
  main: { lineWidth: STROKES.gridMain, color: COLORS.gridDeep, alpha: 88 },
  fine: { lineWidth: 0.8, color: COLORS.gridDeep, alpha: 70 }
} as const satisfies Record<string, GridLineStyle>

export const FIGHTER_ART = {
  hull: '#ffffff',
  glow: '#5cebff'
} as const

export const EXHAUST_ART = {
  capacity: 192,
  rates: [65, 120, 190],
  nozzleOffset: 13,
  hot: '#fff8d4',
  gold: '#ffc75c',
  ember: '#ec7837',
  glow: '#ffad42'
} as const

export const PROJECTILE_ART = {
  bulletTail: 20,
  glowWidth: 12,
  coreWidth: 2.8,
  overloadTail: 16,
  overloadGlowWidth: 18,
  overloadRailWidth: 2.2,
  overloadCoreRadius: 4.8,
  overloadRingRadius: 7.2,
  overloadRailOffset: 3.8,
  overloadRailLength: 12,
  bulletGlow: '#ffef49',
  missileGlow: '#ff892a',
  overloadGlow: COLORS.cyan,
  overloadCore: COLORS.white,
  overloadAccent: COLORS.magenta,
  core: '#fffdd7'
} as const

// The homing missile reads as a real missile: slender fuselage with a rounded
// nose cone, swept tail fins, a flickering exhaust flame, and a fading smoke
// contrail — never as an arrow shaft with a head.
export const MISSILE_ART = {
  hull: '#fff3df',
  glow: PROJECTILE_ART.missileGlow,
  flame: '#ff7a1f',
  flameCore: '#ffe9a8',
  hullStroke: 1.8,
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
  flameLength: 7.5,
  flameFlicker: 3.2,
  flameCoreLength: 4.4,
  contrailStart: 14,
  contrailSpan: 22,
  contrailSegments: 4,
  contrailWidth: 2.4,
  contrailSway: 1.6
} as const

export const ALLY_ART = {
  glow: '#43f6ff',
  glowAlpha: 30,
  core: '#b0ffff',
  glowWidth: 4,
  coreWidth: 1.8,
  coreRadius: 5.5,
  nose: 12,
  wingForward: 3,
  wingSide: 7,
  tailForward: -7,
  tailSide: 4
} as const

export const SUPER_WEAPON_ART = {
  glow: '#bcff49',
  glowAlpha: 38,
  core: '#dbff95',
  icon: '#f5ffe0',
  iconGlowAlpha: 62,
  radius: 22,
  glowWidth: 5,
  coreWidth: 1.4,
  shellPadding: 4,
  orbitInset: 3,
  orbitGap: 6,
  rayStart: 8,
  rayEnd: 16,
  durabilityOrbit: 8,
  durabilityRadius: 2,
  detonationSpokes: 6,
  detonationInner: 3,
  detonationOuter: 11,
  alliesRadius: 9,
  iconRadius: 2.6
} as const

export const ENEMY_ART_RADIUS = {
  wanderer: 9,
  grunt: 13,
  weaver: 14,
  spinner: 15,
  snake: 15,
  repulsar: 18,
  blackhole: 26
} as const

export const ENEMY_ART_COLOR = {
  wanderer: '#9d61ff',
  grunt: '#43f6ff',
  weaver: '#73ff80',
  spinner: '#ff48ed',
  snake: '#ffe45c',
  repulsar: '#ff6658',
  blackhole: '#ff506d'
} as const

export const SUPER_EVENT_ART = {
  detonation: '#ff6d77',
  overload: '#fff36a',
  allies: '#43f6ff',
  missiles: '#ff9f2f',
  mothership: '#ae97ff',
  shield: '#73ff80'
} as const

export const SUPER_LABELS = {
  detonation: '连锁爆破', overload: '定向过载', allies: '双僚机',
  missiles: '追踪导弹', mothership: '压制母舰', shield: '能量护盾'
} as const

export const SUPPORT_ART = {
  shieldRadius: 28,
  shieldStroke: 1.4,
  carrierStroke: 1.5,
  carrierHull: [34, 0, 12, 12, 2, 25, -24, 25, -15, 9, -29, 0, -15, -9, -24, -25, 2, -25, 12, -12, 34, 0],
  carrierPanel: [-19, 20, 0, 20, 13, 8, -10, 8, -19, 20]
} as const

export const GEOM_ART = {
  core: '#d8ff7a',
  glow: '#a6ff4d',
  radius: 5.4,
  glowWidth: 9,
  coreWidth: 1.6,
  glowAlpha: 55
} as const
