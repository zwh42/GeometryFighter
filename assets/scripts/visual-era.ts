// Presentation only. Never roll from the expedition's RNG or mutate a stage.
import {
  CARNIVAL, BELFRY, HIGHLAND, BASALT, HARVEST, WASH, GROVE, DUNES, SILHOUETTE, PRESS,
  PAINTINGS, paintingFor
} from './scenery.ts'
import { drawAcidVanes } from './acid-art.ts'
import { BOSS_CELEBRATION_DURATION, BOSS_WARNING_LEAD, BOSS_WAVE_INTERVAL, RUSH_SECONDS } from './boss-run.ts'
import type { BossFight, BossRun } from './boss-run.ts'
import type { Enemy, GeometryWorld } from './simulation.ts'
import type { ReactiveGridLattice } from './presentation.ts'
import type { BeatState } from './synth.ts'
import { parseHexRgb } from './renderer.ts'
import type { VectorRenderer } from './renderer.ts'

// These IDs are also atlas rows and base-36 digits in the saved opening history. Append only.
export const MONO = 0, PIXEL = 1, FACET = 2, NEON = 3, STARDUST = 4, COAST = 5, PAPER = 6, ACID = 7
export const ERAS = [MONO, PIXEL, FACET, NEON, STARDUST, COAST, PAPER, ACID,
  CARNIVAL, BELFRY, HIGHLAND, BASALT, HARVEST, WASH, GROVE, DUNES, SILHOUETTE, PRESS] as const
export type Era = typeof ERAS[number]
export const OPENING_KEY = 'nova-rift-visual-openings-v1'
const OPENING_DIGITS = ERAS.map(id => id.toString(36)).join('')
const VICTORY = [
  '单色星空', '彩色点阵', '多边形机库', '霓虹网格', '节拍星尘', '赤翼海港', '纸上空战', '酸蚀电波',
  ...PAINTINGS.map(p => p.name)
].map(name => '★ ' + name + ' ★')
const HOLD = 0.68
const SWAP_AT = BOSS_CELEBRATION_DURATION - HOLD
const GUEST_CHANCE = 0.05
const GUEST_SPACING = 8
const GUEST_LIMIT = 2

export interface GuestAircraft {
  readonly enemy: Enemy
  readonly era: Era
}

// Sample the batch, not each member: a large formation gets one chance too.
// Mix the batch number independently of both shuffles and the combat RNG.
function batchSample(seed: number, sequence: number): number {
  let n = seed + Math.imul(sequence, 0x9e3779b9)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return (n ^ (n >>> 16)) >>> 0
}

// Opening history and the in-flight shuffle are separate. Even players who only
// reach the first sector get every look in a cycle. Only the former is saved.
export class EraDeck {
  readonly openings: string
  readonly first: Era
  private readonly cards = [...ERAS]
  private readonly initialSeed: number
  private seed: number
  private base = 0
  private previous: Era = NEON
  private lastGuest: (GuestAircraft & { sector: number; time: number; count: number }) | null = null

  constructor(seed: number, history = '') {
    this.seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b)
    // A complete older cycle can continue with the newly added styles.
    if (typeof history !== 'string' || history.length > ERAS.length ||
        new Set(history).size !== history.length || [...history].some(digit => !OPENING_DIGITS.includes(digit))) history = ''
    const used = history.length === ERAS.length ? '' : history
    const last = history.slice(-1)
    const choices = ERAS.filter(era => !used.includes(OPENING_DIGITS[era]) && OPENING_DIGITS[era] !== last)
    const first = choices[this.roll(choices.length)]
    this.first = first
    this.openings = used + OPENING_DIGITS[first]
    this.initialSeed = this.seed
    this.shuffle(first)
  }

  private roll(count: number): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return Math.floor(this.seed * count / 0x100000000)
  }

  private shuffle(first: Era): void {
    const cards = this.cards
    for (let i = 0; i < ERAS.length; i++) cards[i] = ERAS[i]
    cards[first] = cards[0]
    cards[0] = first
    for (let i = cards.length - 1; i > 1; i--) {
      const j = 1 + this.roll(i)
      const tmp = cards[i]
      cards[i] = cards[j]
      cards[j] = tmp
    }
  }

  get guest(): GuestAircraft | null {
    return this.lastGuest?.enemy.dead ? null : this.lastGuest
  }

  // Keep the opening and the boss warning clear. A visitor is an existing
  // aircraft, identified by reference through turns, hits and array compaction.
  considerBatch(world: Pick<GeometryWorld, 'expedition' | 'elapsed' | 'enemies'>, first: number, sequence: number): void {
    const { expedition: run, enemies, elapsed } = world
    if (!run || run.boss || run.celebrationTimer || run.warningTriggered || first >= enemies.length) return
    const sector = run.cleared
    if (this.lastGuest?.sector !== sector) this.lastGuest = null
    const last = this.lastGuest
    if (last && (last.count >= GUEST_LIMIT || elapsed - last.time < GUEST_SPACING)) return
    if (run.approach > (run.rush ? RUSH_SECONDS : BOSS_WAVE_INTERVAL) - 3 || run.approach <= BOSS_WARNING_LEAD + 1) return
    const sample = batchSample(this.initialSeed, sequence)
    if (sample >= GUEST_CHANCE * 0x100000000) return
    // Cleanup can cull an offscreen aircraft without marking it dead.
    if (last && !last.enemy.dead && enemies.includes(last.enemy)) return
    const size = enemies.length - first
    for (let i = 0; i < size; i++) {
      const enemy = enemies[first + (sample + i) % size]
      const kind = enemy.kind
      if (kind === 'rocket' || kind === 'blackhole' || kind === 'proton' || kind === 'snake' ||
          enemy.dead || run.approach - enemy.spawnGrace <= BOSS_WARNING_LEAD) continue
      const home = this.at(sector), boss = this.at(sector + 1)
      let index = Math.floor(sample / size) % (ERAS.length - (last ? 3 : 2))
      for (const era of ERAS) {
        if (era === home || era === boss || era === last?.era) continue
        if (index-- !== 0) continue
        this.lastGuest = { enemy, era, sector, time: elapsed, count: (last?.count ?? 0) + 1 }
        return
      }
    }
  }

  // The boss previews one card ahead. Keep the previous card through the
  // fireworks when that preview rolls over into the next group.
  at(sector: number): Era {
    if (sector < this.base - 1) {
      this.base = 0
      this.seed = this.initialSeed
      this.shuffle(this.first)
    }
    while (sector >= this.base + this.cards.length) {
      this.previous = this.cards[this.cards.length - 1]
      const first = this.roll(this.cards.length - 1)
      this.shuffle((first < this.previous ? first : first + 1) as Era)
      this.base += this.cards.length
    }
    return sector < this.base ? this.previous : this.cards[sector - this.base]
  }
}

export function victoryCaption(run: BossRun, deck: EraDeck): string {
  return run.celebrationTimer > SWAP_AT ? '★ 首领已击破 ★' : VICTORY[deck.at(run.cleared)]
}

// Negative while gathering the old wings, zero at the exact material swap,
// positive as the new pair unfurls. The expedition clock also freezes on pause.
export function transformationPhase(run: BossRun | null): number | null {
  if (!run?.cleared || !run.celebrationTimer) return null
  const t = SWAP_AT - run.celebrationTimer
  if (t <= -0.44 || t >= 0.8) return null
  return t < 0 ? t / 0.44 : t / 0.8
}

export function unfold(run: BossRun | null): number {
  if (!run || run.celebrationTimer === 0) return 1
  // Retreat with the outgoing wave before the incoming walls unfold.
  if (run.celebrationTimer > SWAP_AT) return (run.celebrationTimer - SWAP_AT) / HOLD
  return Math.min(1, (SWAP_AT - run.celebrationTimer) / 0.8)
}

// Keep the material and the seed-derived palette together through the impact.
export function visualSector(run: BossRun): number {
  return run.cleared - Number(run.celebrationTimer > SWAP_AT)
}

export function visualEra(run: BossRun | null, deck: EraDeck): Era {
  return run ? deck.at(visualSector(run)) : NEON
}

const WHITE = parseHexRgb('#f4ffff')
const ICE = parseHexRgb('#c3e3eb')
const CYAN = parseHexRgb('#45eafa')
const INDIGO = parseHexRgb('#6e89fd')
const GOLD = parseHexRgb('#ffcd70')
const SLATE = parseHexRgb('#346282')
const LILAC = parseHexRgb('#bd90ff')
const STEEL = parseHexRgb('#4160ac')

// One existing line instance per horizontal run of equal pixels. Pixels rotate with
// the craft; world coordinates and hardpoints are never snapped to a screen grid.
function stamp(rows: string[], nose = rows.length / 2 - 0.5): Int8Array {
  const runs: number[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    for (let j = 0; j < row.length;) {
      const start = j, ink = row[j++]
      while (row[j] === ink) j++
      if (ink !== '.') runs.push((nose - i) * 2, start * 2 - row.length, j * 2 - row.length, Number(ink))
    }
  }
  return Int8Array.from(runs)
}

const CLAW = stamp([
  '...1...1...', '..11...11..', '.113...311.', '112.....211', '12.......21', '12...2...21',
  '.12.212.21.', '..12.2.21..', '...12321...', '....222....', '.....3.....'
], 6)
const ARCADE = stamp([
  '...1...1...', '..12...21..', '..12...21..', '.122...221.', '122..1..221', '13..212..31',
  '13321212331', '.122111221.', '..3411143..', '...32123...', '.....4.....'
], 6)
const FUSELAGE = stamp([
  '.....1.1.....', '....11.11....', '...112.211...', '..112232211..', '..123212321..',
  '.12322122321.', '.12321112321.', '..232111232..', '..123212321..', '...3231323...',
  '...2331332...', '...4.333.4...', '.....232.....'
], 7)
const SHIPS = {
  grunt: stamp(['...1...', '..121..', '.12.21.', '12.3.21', '.12.21.', '..121..', '...1...']),
  spinner: stamp(['1111111','13...31','1.1.1.1','1..3..1','1.1.1.1','13...31','1111111']),
  weaver: stamp(['.11111.','1..2..1','1.2.2.1','12.3.21','1.2.2.1','1..2..1','.11111.']),
  wanderer: stamp(['...11..','...12..','12.2...','1123211','...2.21','..21...','..11...']),
  interceptor: stamp(['...1...', '..111..', '..121..', '.12.21.', '.1.3.1.', '111.111', '1.....1']),
  flanker: stamp(['..111..','.12.21.','12...21','1..3..1','12...21','.12.21.','..111..']),
  pouncer: stamp(['...1...', '..121..', '.12121.', '1213121', '.12121.', '..121..', '...1...']),
  mutator: stamp(['...1...', '.1.2.1.', '..121..','1213121','..121..','.1.2.1.','...1...']),
  proton: stamp(['.1.', '131', '.1.'])
}

// Shorter runs for crowded scenes. Keep each silhouette and all attack markers.
const SMALL_SHIPS = {
  grunt: stamp(['..1..', '.1.1.', '1.3.1', '.1.1.', '..1..']),
  spinner: stamp(['11111','11.11','1.3.1','11.11','11111']),
  weaver: stamp(['.111.', '1...1','1.3.1','1...1','.111.']),
  wanderer: stamp(['..11.', '1.1..','11311','..1.1','.11..']),
  interceptor: stamp(['..1..','.111.','.131.','11.11','1...1']),
  flanker: stamp(['.111.','1...1','1.3.1','1...1','.111.']),
  pouncer: stamp(['..1..','.111.','11311','.111.','..1..']),
  mutator: stamp(['1.1.1','.111.','11311','.111.','1.1.1']),
  proton: SHIPS.proton
}

function blit(r: VectorRenderer, sprite: Int8Array, x: number, y: number, angle: number, pitch: number,
  color: number, alpha: number, pilot = false, mono = false): void {
  const c = Math.cos(angle) * pitch * 0.5, s = Math.sin(angle) * pitch * 0.5
  r.setWidth(pitch + 0.08)
  for (let i = 0; i < sprite.length; i += 4) {
    const f = sprite[i], a = sprite[i+1], b = sprite[i+2], ink = sprite[i+3]
    const u = x + f*c, v = y + f*s
    if (pilot) {
      r.setPackedColor(ink === 1 ? WHITE : ink === 2 ? (mono ? ICE : CYAN) : ink === 4 ? GOLD : SLATE, alpha)
    } else {
      r.setPackedColor(ink === 3 ? WHITE : color, ink === 2 ? alpha * 0.52 : alpha)
    }
    r.segment(u - a*s, v + a*c, u - b*s, v + b*c)
  }
}

export function drawPixelPilot(r: VectorRenderer, x: number, y: number, angle: number, scale: number,
  mono: boolean, equipped: boolean): void {
  blit(r, equipped ? FUSELAGE : mono ? CLAW : ARCADE, x, y, angle, (equipped ? 2.55 : 3.1) * scale, WHITE, 255, true, mono)
}

// Five faces per wing, reusing the transformed vertices of FIGHTER_OUTER_PATH.
// The split nose, transparent center and both gun tips stay in their usual places.
const WING_FACES = [0,1,6, 1,2,6, 6,2,5, 2,3,5, 5,3,4]
const PORT_LIGHT = [SLATE, CYAN, STEEL, ICE, WHITE]
const STARBOARD_LIGHT = [STEEL, SLATE, INDIGO, CYAN, ICE]
export function drawPilotFaces(r: VectorRenderer, hull: readonly number[]): void {
  for (let side = 0; side < 2; side++) {
    const first = side ? hull.length - 2 : 0, step = side ? -2 : 2
    const light = side ? STARBOARD_LIGHT : PORT_LIGHT
    for (let i = 0; i < WING_FACES.length; i += 3) {
      const a = first + step*WING_FACES[i], b = first + step*WING_FACES[i+1], c = first + step*WING_FACES[i+2]
      r.setPackedColor(light[i / 3], 238)
      r.triangle(hull[a], hull[a+1], hull[b], hull[b+1], hull[c], hull[c+1])
    }
  }
}

// Let special enemies keep their mechanical tells (snake segments, shield arc,
// rocket jets, gravity well). The surrounding art can change without hiding them.
export function drawPixelEnemy(r: VectorRenderer, enemy: Enemy, radius: number, color: number, alpha: number,
  mono: boolean, compact: boolean): boolean {
  const kind = enemy.kind
  if (kind === 'snake' || kind === 'blackhole' || kind === 'rocket' || kind === 'repulsar') return false
  const ink = !mono || enemy.mutated || enemy.hitFlash > 0.035 ? color : ICE
  const angle = kind === 'grunt' ? 0 : kind === 'weaver' ? Math.PI / 4 : enemy.angle
  const pixels = kind === 'proton' ? 3 : compact ? 5 : 7
  blit(r, compact ? SMALL_SHIPS[kind] : SHIPS[kind], enemy.x, enemy.y, angle, 2 * radius / pixels, ink, alpha)
  if (kind === 'pouncer' && enemy.age % 2.4 > 1.25) {
    r.setPackedColor(color, alpha)
    r.setWidth(radius * 0.18)
    const reach = radius * (1.6 + 0.22 * Math.sin(enemy.age * 30))
    r.neonSquare(enemy.x, enemy.y, reach, angle)
  }
  return true
}

// A split between illuminated and shadowed faces in a single opaque batch.
export function gemstone(r: VectorRenderer, x: number, y: number, radius: number, rotation: number,
  sides: number, ink: number, alpha: number): void {
  let dx = radius * Math.cos(rotation), dy = radius * Math.sin(rotation)
  const cos = sides === 4 ? 0 : sides === 6 ? 0.5 : Math.SQRT1_2
  const sin = sides === 4 ? 1 : sides === 6 ? 0.8660254 : Math.SQRT1_2
  for (let i = 0; i < sides; i++) {
    const nx = dx*cos - dy*sin, ny = dx*sin + dy*cos
    const light = (dy + ny - dx - nx) / radius
    r.setPackedColor(light > 2 ? ICE : ink, alpha * (0.49 + light * 0.135))
    r.triangle(x - radius*0.16, y + radius*0.22, x+dx, y+dy, x+nx, y+ny)
    dx = nx
    dy = ny
  }
}

const BOSS_STARS = 24
// Inset step patterns leave the core and the attack outline clear.
const MONO_PLATES = stamp(['..11.....11..', '.1.........1.', '1...........1',
  '1...........1', '1...........1', '.1.........1.', '..11.....11..'])
const PIXEL_PLATES = stamp(['.33.......33.', '3111.....1113', '.21.......12.',
  '..2.......2..', '.21.......12.', '3111.....1113', '.33.......33.'])

// A triangle and a line each cost one instance. Budget all parts at entry so
// breaking one off doesn't cause a new star to pop into existence mid-fight.
export function bossMaterialSlots(era: Era, boss: BossFight): number {
  if (era === FACET) return 8 + 6 * boss.parts.length
  if (era === STARDUST) return BOSS_STARS
  if (era === ACID || era >= CARNIVAL) return 12
  if (era === NEON) return 0
  return (era === MONO ? MONO_PLATES : PIXEL_PLATES).length / 4
}

export function drawBossMaterial(r: VectorRenderer, boss: BossFight, era: Era, time: number): void {
  if (era === NEON) return // native wire chassis
  const ink = parseHexRgb(boss.color)
  if (era <= PIXEL) {
    blit(r, era === MONO ? MONO_PLATES : PIXEL_PLATES, boss.x, boss.y, Math.PI / 2, boss.radius * 0.12,
      era === MONO ? ICE : ink, boss.phase === 'open' ? 90 : 192)
  } else if (era === FACET) {
    const closed = boss.phase !== 'open'
    if (closed) gemstone(r, boss.x, boss.y, boss.radius * 0.94, time * 0.19, 8, ink, 203)
    for (const p of boss.parts) {
      if (!p.dead) gemstone(r, p.x, p.y, p.radius * 0.78, p.angle, 6, ink, 202)
    }
  } else if (era >= CARNIVAL) {
    // Keep the next palette visible on hardware without the flight texture.
    const scene = paintingFor(era)!
    const radius = boss.radius * (boss.phase === 'open' ? 0.34 : 0.72)
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6 + time * 0.18
      const dx = Math.cos(a) * radius, dy = Math.sin(a) * radius
      r.setColor(i % 2 ? scene.leading : scene.trailing, 185)
      r.triangle(boss.x + 0.52*dx, boss.y + 0.52*dy, boss.x + dx, boss.y + dy,
        boss.x + dx*0.76 - dy*0.32, boss.y + dy*0.76 + dx*0.32)
    }
  } else if (era === ACID) {
    drawAcidVanes(r, boss.x, boss.y, boss.radius, boss.phase === 'open')
  } else if (era === STARDUST) {
    // Pin stars to the inside of the chassis, well inside all hazard radii.
    const a = time * 0.52, b = boss.radius * 0.76
    let dx = Math.cos(a)*b, dy = Math.sin(a)*b
    for (let i = 0; i < BOSS_STARS; i++) {
      const t = (i%3)*0.16 + 0.66
      r.setPackedColor(i%4 === 0 ? ICE : ink, 156)
      r.rectFill(boss.x + t*dx - 1.6, boss.y + t*dy - 1.6, 3.2, 3.2)
      const nx = dx*0.965926 - dy*0.258819
      dy = dx*0.258819 + dy*0.965926
      dx = nx
    }
  }
}

export function drawDotField(r: VectorRenderer, grid: ReactiveGridLattice, width: number, height: number,
  elapsed: number, ink: number, mono: boolean, extension: number, compact: boolean): void {
  for (let i = 0; i < grid.posX.length; i++) {
    const x = grid.posX[i], y = grid.posY[i]
    if (Math.abs(x) > width*0.5 || Math.abs(y) > height*0.5) continue
    const heat = Math.min(1, grid.heat[i])
    const size = (mono ? 2.65 : 3.8) + heat*3
    r.setPackedColor(mono ? ICE : ink, (64 + 75*heat) * extension)
    r.rectFill(x-size*0.5, y-size*0.5, size, size)
    if (!mono && (compact ? i%9 === 0 : i%3 === 0 || heat > 0.1)) {
      r.setPackedColor(i%5 === 0 ? GOLD : i%2 ? CYAN : LILAC, (82 + 75*heat) * extension)
      r.rectFill(x-size*1.6, y-0.7, size*3.2, 1.4)
      r.rectFill(x-0.7, y-size*1.6, 1.4, size*3.2)
    }
    if (!compact && i % 3 !== 0) {
      // A second, scrolling plane of single-pixel stars underneath the lattice.
      const sy = ((i * 0.618034 + elapsed * 0.029) % 1 - 0.5) * height
      const sx = ((i * 0.414214) % 1 - 0.5) * width
      r.setPackedColor(mono ? ICE : i % 5 === 0 ? GOLD : i % 2 ? CYAN : LILAC, (i % 4 === 0 ? 156 : 86) * extension)
      r.rectFill(sx, sy, 2.4, 2.4)
    }
  }
}

const OCT_X = [-0.64, 0.64, 1, 1, 0.64, -0.64, -1, -1]
const OCT_Y = [1, 1, 0.8, -0.8, -1, -1, -0.8, 0.8]

// Two nested octagons, split diagonally like flat-shaded console geometry.
// This replaces both the depth shader and the full grid; no render target.
export function drawHangarFaces(r: VectorRenderer, w: number, h: number, eyeX: number, eyeY: number,
  ink: number, extension: number): void {
  const u = w * 0.49, v = h * 0.495
  r.setWidth(1.8)
  for (let band = 0; band < 2; band++) {
    const a = band ? 0.79 : 1, b = band ? 0.49 : 0.79
    for (let i = 0; i < 8; i++) {
      const j = (i+1)%8
      const x = OCT_X[i]*u - eyeX, y = OCT_Y[i]*v - eyeY
      const dx = OCT_X[j]*u - eyeX, dy = OCT_Y[j]*v - eyeY
      const ax = eyeX+a*x, ay = eyeY+a*y, bx = eyeX+a*dx, by = eyeY+a*dy
      const cx = eyeX+b*dx, cy = eyeY+b*dy, ex = eyeX+b*x, ey = eyeY+b*y
      const shade = (i*5%7)*5 + (band ? 18 : 38)
      r.setPackedColor(band ? STEEL : ink, shade*extension)
      r.triangle(ax,ay,bx,by,cx,cy)
      r.setPackedColor(INDIGO, (shade+12)*extension)
      r.triangle(ax,ay,cx,cy,ex,ey)
      r.setPackedColor(ink, (band ? 58 : 100)*extension)
      r.segment(ex,ey,cx,cy)
      r.segment(ax,ay,ex,ey)
      if (band) {
        r.setPackedColor(ICE, 92*extension)
        const inset = 0.16
        const mx = ex+(ax-ex)*inset, my = ey+(ay-ey)*inset
        r.segment(mx,my,cx+(bx-cx)*inset,cy+(by-cy)*inset)
        r.setPackedColor(ink, 154*extension)
        r.setWidth(4)
        r.segment(ex,ey,ex+(cx-ex)*0.22,ey+(cy-ey)*0.22)
        r.segment(cx,cy,cx+(ex-cx)*0.22,cy+(ey-cy)*0.22)
        r.setWidth(1.8)
      } else {
        r.setPackedColor(ICE, 135*extension)
        for (let k = 1; k <= 5; k++) {
          const t = k/6
          r.segment(ax+(bx-ax)*t,ay+(by-ay)*t,ax+(bx-ax)*t+(ex-ax)*0.46,ay+(by-ay)*t+(ey-ay)*0.46)
        }
      }
    }
  }
}

// Two drifting ribbons. Precompute the transverse scatter and the phase of each
// point once. Any prefix covers the full view, including the low-quality budget.
const DUST = new Float32Array(480 * 4)
for (let i = 0; i < DUST.length; i += 4) {
  const y = (i * 0.154508497) % 1
  const jitter = (i * 0.10355339) % 1 - 0.5
  DUST[i] = y - 0.5
  DUST[i+1] = jitter * Math.abs(jitter) * 0.42
  DUST[i+2] = Math.cos(y * 8)
  DUST[i+3] = Math.sin(y * 8)
}

export function drawStardust(r: VectorRenderer, w: number, h: number, time: number, beat: BeatState | null,
  ink: number, quality: number, extension: number): void {
  const phase = beat && beat.secondsPerBeat > 0 ? Math.max(0, 1 - beat.nextBeatIn / beat.secondsPerBeat) : time * 2 % 1
  const pulse = Math.max(0, 1 - phase * 3) ** 2
  const angle = time * 0.23 + (ink % 13)
  const c = Math.cos(angle), s = Math.sin(angle)
  const count = quality === 2 ? 480 : quality === 1 ? 300 : 144
  const swell = 0.086 + 0.008 * pulse
  for (let n = 0; n < count; n++) {
    const i = n * 4
    const side = n % 2 ? 1 : -1
    const dx = DUST[i+2]*c - side*DUST[i+3]*s
    const dy = DUST[i+3]*c + side*DUST[i+2]*s
    const x = side * w * (0.36 + dx*swell + DUST[i+1] + (1 - extension)*0.21)
    const y = h * DUST[i]
    const bright = n % 13 === 0
    const size = bright ? 4.2 + pulse : 2.1 + (n%5)*0.43
    r.setPackedColor(bright ? ICE : side > 0 ? ink : LILAC, (bright ? 166 : 68 + (n%7)*13) * extension)
    r.rectFill(x - size*0.5, y - size*0.5, size, size)
    // A short tangential thread, never a glowing orb that resembles an incoming shot.
    if (n % 3 === 0 && quality > 0) {
      r.setPackedColor(side > 0 ? ink : INDIGO, (56 + pulse*18)*extension)
      r.setWidth(size * 0.64)
      const span = bright ? 0.035 : 0.014
      r.segment(x, y, x - side*dy*w*8*swell*span, y + h*span)
    }
  }
}
