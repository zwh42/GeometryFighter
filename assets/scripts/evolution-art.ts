import { BUILD_GOLD, BUILD_TEAL } from './airframe.ts'
import type { AirframeBuild, FlightMod, FrameKind } from './airframe.ts'
import type { AircraftLayer } from './aircraft.ts'
import { drawAirframe } from './airframe-art.ts'
import { CORES, DILATION_RADIUS, FIELD_RADIUS, RECALL_RANGE, RECALL_TIME, WELL_RADIUS, mirrorPosition } from './flight-core.ts'
import type { CoreKind, FlightPod } from './flight-core.ts'
import type { GeometryWorld } from './simulation.ts'
import type { VectorRenderer } from './renderer.ts'

const DIAMOND = [1, 0, 0, 0.7, -1, 0, 0, -0.7]
const PHANTOM = [1, 0, -0.8, 0.82, -0.4, 0, -0.8, -0.82]
const HEX = [1, 0, 0.5, 0.866, -0.5, 0.866, -1, 0, -0.5, -0.866, 0.5, -0.866]

// Each core has a matching glyph in the hangar and on the aircraft.
export function coreEmblem(r: VectorRenderer, core: CoreKind, x: number, y: number, size: number, t: number): void {
  r.setColor(CORES[core].color, 235)
  r.setWidth(Math.max(1.4, size * (size >= 25 ? 0.14 : 0.08)))
  const turn = t * 1.8
  if (core === 'clock' || core === 'gravity') {
    r.ring(x, y, size * 0.91, 20)
    if (core === 'clock') {
      r.segment(x, y, x + size * 0.72 * Math.sin(turn), y + size * 0.72 * Math.cos(turn))
      r.segment(x, y, x - size * 0.45, y + size * 0.15)
    } else {
      r.neonArc(x, y, size * 0.59, turn, turn + 4.6, 0.6)
      r.disc(x, y, size * 0.22, 10)
    }
  } else if (core === 'mirror') {
    for (const side of [-1, 1]) r.neonPolygon(PHANTOM, x + side * size * 0.53, y, size * 0.56, Math.PI / 2, 0.77)
  } else if (core === 'prism') {
    r.neonPolygon(DIAMOND, x, y, size, Math.PI / 2, 0.84)
    r.neonPolygon(DIAMOND, x, y, size * 0.52, Math.PI / 2 + turn, 0.7)
  } else {
    for (let i = 0; i < 3; i++) {
      const a = turn + i * Math.PI * 2 / 3
      const px = x + Math.cos(a) * size * 0.65, py = y + Math.sin(a) * size * 0.65
      if (core === 'web') {
        r.segment(x, y, px, py)
        r.disc(px, py, size * 0.2, 6)
      } else r.neonPolygon(core === 'hive' ? HEX : DIAMOND, px, py, size * 0.42, a, 0.72)
    }
  }
}

function podMarker(r: VectorRenderer, pod: FlightPod, armed: boolean, life: number, scale: number, guard: boolean): void {
  r.setWidth(1.6 * scale)
  r.setColor(armed ? BUILD_GOLD : BUILD_TEAL, 225)
  r.neonPolygon(DIAMOND, pod.x, pod.y, 8 * scale, Math.PI / 2, 0.8)
  if (armed) {
    r.setWidth(1.15 * scale)
    r.neonArc(pod.x, pod.y, RECALL_RANGE * scale, Math.PI / 2, Math.PI / 2 + Math.PI * 2 * Math.max(0.015, life / RECALL_TIME), 0.65)
  }
  if (guard) {
    r.setColor(BUILD_TEAL, 115)
    r.ring(pod.x, pod.y, FIELD_RADIUS, 28)
  }
}

export function drawEvolution(r: VectorRenderer, world: GeometryWorld, build: AirframeBuild, scale: number): void {
  const p = world.player, t = world.elapsed
  if (build.pod) {
    const pod = build.pod
    podMarker(r, pod, pod.away, pod.life, scale, build.guardReady)
    if (build.secondPod) podMarker(r, build.secondPod, pod.away, pod.life, scale, false)
    if (pod.away) {
      const dx = pod.x - p.x, dy = pod.y - p.y
      const d = Math.hypot(dx, dy)
      if (d > 55 * scale) {
        const a = Math.atan2(dy, dx)
        r.setColor(BUILD_GOLD, 180)
        r.setWidth(1.4 * scale)
        r.neonPolygon(PHANTOM, p.x + dx / d * 32 * scale, p.y + dy / d * 32 * scale, 5 * scale, a, 0.8)
      }
    }
  }
  // Keep the next delayed firing point visible even after the pod retracts.
  if (build.frame !== 'lance' && build.activeMod !== 'hunt' && build.echoes.length) {
    const echo = build.echoes[0]
    r.setColor(BUILD_GOLD, 215)
    r.setWidth(1.6)
    const radius = (4 + echo.delay * 17) * scale
    r.neonPolygon(DIAMOND, echo.x, echo.y, radius, t * 4, 0.68)
    if (echo.second) r.neonPolygon(DIAMOND, echo.second.x, echo.second.y, radius, t * 4, 0.68)
  }
  if (!build.core) return
  const core = build.core
  const radius = 19 * scale
  const a = p.angle + Math.PI
  coreEmblem(r, core, p.x + Math.cos(a) * radius, p.y + Math.sin(a) * radius, 5.5 * scale, t)
  if (core === 'mirror') {
    const image = mirrorPosition(p, world.width, world.height)
    r.setColor(CORES.mirror.color, 155)
    r.setWidth(2)
    r.neonPolygon(PHANTOM, image.x, image.y, 14, p.angle, 0.6)
  }
  const well = build.well
  if (well) {
    r.setColor(CORES.gravity.color, Math.min(160, well.life * 360))
    r.setWidth(2.2)
    for (const side of [0, Math.PI]) {
      const angle = side + t * 6
      r.neonArc(well.x, well.y, 18 + well.life * 55, angle, angle + 2.42, 0.5)
    }
    if (build.frame === 'lance') {
      const dx = WELL_RADIUS * Math.cos(well.angle), dy = WELL_RADIUS * Math.sin(well.angle)
      r.segment(well.x - dx, well.y - dy, well.x + dx, well.y + dy)
    }
  }
  if (build.dilation) {
    r.setColor(CORES.clock.color, Math.min(170, build.dilation * 350))
    r.setWidth(2)
    r.neonArc(p.x, p.y, DILATION_RADIUS, Math.PI / 2, Math.PI / 2 + Math.PI * build.dilation, 0.7)
    r.setColor(CORES.clock.color, 70)
    r.ring(p.x, p.y, DILATION_RADIUS, 48)
  }
}

// A miniature firing cycle in card coordinates. Never advances the world or RNG.
export function previewFrame(r: VectorRenderer, b: AirframeBuild, i: number, x: number, y: number, height: number, t: number,
  fleet?: AircraftLayer): void {
  const frame = b.frame ?? b.starters[i]
  const mod = i >= 2 ? b.offeredMod(i) : b.mod
  const phase = (t % 2.1) / 2.1
  const unit = Math.min(1.14, height / 133)
  const span = unit * 58
  const motion = Math.sin(phase * Math.PI * 2)
  const sx = x + (frame === 'shear' ? motion * span * 0.28 : 0)
  const sy = y - span * (frame === 'relay' ? 0.13 + 0.35 * Math.cos(phase * Math.PI * 2) : 0.26)
  r.setColor('#345968', 150)
  r.setWidth(1.3)
  r.ring(x, y, span, 36)
  fleet?.preview(sx, sy, Math.PI / 2, frame, 1.47 * unit)
  drawAirframe(r, sx, sy, Math.PI / 2, 1.47 * unit, frame, b.fire + Number(i === 0), b.armor + Number(i === 1),
    b.plates + Number(i === 1), undefined, mod, undefined, !!fleet)
  if (frame === 'relay') {
    r.setColor(BUILD_TEAL, 225)
    r.setWidth(2)
    r.neonPolygon(DIAMOND, x, y - span * 0.84, 7 * unit, Math.PI / 2, 0.7)
    if (mod === 'split') r.neonPolygon(DIAMOND, x - 18 * unit, y - span * 0.84, 7 * unit, Math.PI / 2, 0.7)
  }
  if (i === 1 && b.frame) {
    r.setColor(BUILD_TEAL, 180 + 60 * motion)
    r.setWidth(2.8)
    r.neonArc(sx, sy, span * 0.83, 0.45, 2.69, 0.75)
  }
  if (mod === 'guard' || mod === 'phase' || mod === 'recoil') {
    const full = phase < 0.55 || phase > (mod === 'phase' ? 0.67 : 0.91)
    r.setColor(BUILD_TEAL, full ? 215 : 65)
    r.setWidth(2.4)
    r.ring(sx, sy, span * 0.79, 24)
    if (!full && frame === 'shear') {
      for (let n = 0; n < 8; n++) {
        const a = n * Math.PI / 4
        r.segment(sx + 0.6 * span * Math.cos(a), sy + 0.6 * span * Math.sin(a), sx + span * Math.cos(a), sy + span * Math.sin(a))
      }
    }
  }
  if (i === 0) {
    r.setColor(BUILD_GOLD, 224)
    r.setWidth(2)
    for (let n = 0; n <= b.fire; n++) {
      const gun = sx + (n - b.fire / 2) * span * 0.36
      const travel = (phase * 3) % 1
      r.segment(gun, sy + span * (0.48 + travel * 0.54), gun, sy + span * (0.69 + travel * 0.54))
    }
  }
  previewVolley(r, frame, mod, sx, sy, x, y, span, phase)
}

function previewVolley(r: VectorRenderer, frame: FrameKind, mod: FlightMod | null, sx: number, sy: number,
  x: number, y: number, span: number, phase: number): void {
  const echo = mod === 'echo' || mod === 'split' || mod === 'hunt'
  const delayed = echo && phase > 0.55
  const u = delayed ? (phase - 0.55) / 0.33 : (phase - 0.27) / 0.33
  if (u < 0 || u > 1) return
  const dual = frame === 'shear' || (delayed && mod === 'split')
  const targetX = mod === 'hunt' && delayed ? x + span * 0.5 : x
  r.setWidth(2.8)
  r.setColor(delayed ? BUILD_GOLD : BUILD_TEAL, 250)
  for (let side = dual ? -1 : 0; side <= 1; side += 2) {
    const fromX = sx + side * span * (frame === 'shear' ? 0.53 : 0.19)
    const fromY = frame === 'relay' && delayed ? y - span * 0.77 : sy + span * (frame === 'lance' ? 0.55 : 0.15)
    const toX = frame === 'shear' ? targetX - side * span * 0.25 : targetX + side * span * 0.19
    const dx = toX - fromX, dy = y + span * 1.04 - fromY
    const tail = Math.max(0, u - 0.55)
    r.segment(fromX + tail * dx, fromY + tail * dy, fromX + u * dx, fromY + u * dy)
    r.disc(fromX + u * dx, fromY + u * dy, 2.8, 8)
  }
}
