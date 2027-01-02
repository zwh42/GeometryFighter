import { BUILD_GOLD, BUILD_TEAL, ECHO_PORT, GUN_SIDE, LANCE_TIP, RELAY_PORT, WING_PORT, gunForward } from './airframe.ts'
import type { FlightMod, FrameKind } from './airframe.ts'
import { paintingFor } from './scenery.ts'
import { ACID_LIME } from './acid-art.ts'
import { ACID, MONO, NEON, PIXEL, STARDUST, drawPixelPilot, type Era } from './visual-era.ts'
import type { VectorRenderer } from './renderer.ts'

// Local points are (forward, starboard). Shape layers share their hardpoints
// with the simulation, including the wing tip, rifle rails and pod socket.
// Each plate is a convex facet. The two-tone metal and broad wing roots
// stay legible at flight scale, where the fine outlines approach one pixel.
const BODY = [-13, 0, -10, 4.8, 1, 7.3, 12, 4.2, 22, 0]
const CHINE = [-8, 4.7, 1, 11.5, 10, 12, 22, 3.5, 7.5, 6.3]
const BEVEL = [1, 11.5, 10, 12, 22, 3.5, 10, 8.2]
const SPINE = [-10, 0, -5, -3.5, 10, -2.9, 21, 0, 10, 2.9, -5, 3.5]
const CANOPY = [-4, 0, 0.5, -2.2, 8, 0, 0.5, 2.2]
const EXHAUST = [-6, 4.9, -7.5, 8.6, -13.5, 7.4, -14.5, 5.1]
const NOZZLE = [-12.6, 5.3, -12, 7.3, -14.2, 7.1, -14.6, 5.4]
const FOIL = [8, 7, WING_PORT.forward, WING_PORT.side, -5.5, 22, -12, 9]
const WING_BEVEL = [8, 7, WING_PORT.forward, WING_PORT.side, 0.9, 20.7]
const FOLDED_FOIL = [-8, 10, -6, 18, -2, 24, -8, 21, -14, 11]
const FORK = [4, 6, 13, 8.2, LANCE_TIP, 3.2, 17, 3.6, 9, 5.1]
const NACELLE = [8, 6.6, 0, 10.7, -10, 9, -16, 4.6, -5, 4.4]
const POD = [0, 0, -4, 3.5, -10, 4, -16, 0, -10, -4, -4, -3.5]
const ECHO_VANE = [1, 7, ECHO_PORT.forward, ECHO_PORT.side, -19, 17, -10, 8]
const ECHO_EDGE = [-4, 12, ECHO_PORT.forward, ECHO_PORT.side, -19, 17]
const SPLIT_PRONG = [-9, 12, -13, 21, -24, 24, -17, 14]
// Forward-swept gold pincers frame the new lock. Split's forks trail aft.
const HUNT_ROOT = [1, 7, ECHO_PORT.forward, ECHO_PORT.side, -15, 14, -9, 7]
const HUNT_BLADE = [-5, 23, 20, 14, -15, 14]
const HUNT_BEVEL = [-5, 23, 20, 14, -2, 18]
const GUARD_FIN = [0, 7, -5, 16, -13, 15, -20, 8, -12, 9]
const GUARD_EDGE = [-5, 16, -13, 15, -20, 8, -12, 12]
const RECOIL_SPUR = [-4, 14, 5, 20, 12, 18, 5, 14]
const PHASE_FIN = [0, 8, -5, 17, -11, 20, -19, 16, -16, 9]
const PHASE_CRYSTAL = [-5, 14, -10, 18, -16, 15, -11, 12]
const PHASE_RIM = [-10, 25, -21, 18, -11, 22, -3, 18]
const PLATES = [
  [2, -4.6, -1.5, -9.5, -7, -9, -9, -5, -4, -3.4],
  [2, 4.6, -1.5, 9.5, -7, 9, -9, 5, -4, 3.4],
  [-7, 0, -10, -4.6, -15, -3.6, -18, 0, -15, 3.6, -10, 4.6]
]
const RAILS = [1, 3].map(level => [2, 6.8, 10, 10.3, gunForward(level), GUN_SIDE, gunForward(level)-3, 7.6, 8, 7.2])
// Outer vanes open in two stages, beyond the module silhouette. They
// deliberately leave the canopy, plate indicators and weapon tips exposed.
const OUTER = {
  lance: [10, 9, 26, 12, 1, 16, -13, 10],
  shear: [3, 18, -2, 30, -11, 24, -13, 12],
  relay: [0, 9, -5, 15, -22, 15, -15, 8]
}
const TIP = {
  lance: [9, 14, 25, 15, -9, 20, -15, 16],
  shear: [-4, 24, -8, 32, -21, 24, -11, 21],
  relay: [-9, 14, -14, 21, -28, 17, -23, 12]
}
const transformed: number[] = []

export interface AirframeTravelArt {
  podAway: boolean
  muzzleFlash: boolean
  gunOffset: number
  armorOffset: number
  modOffset?: number
  guardReady?: boolean
  bank?: number
}

export function drawAirframe(r: VectorRenderer, x: number, y: number, angle: number, scale: number,
  frame: FrameKind, fire: number, armor: number, plates: number, flight?: AirframeTravelArt, mod?: FlightMod | null,
  era?: Era, modeled = false): void {
  const pixels = era !== undefined && era <= PIXEL
  const luminous = era !== undefined && era >= NEON
  const trimLight = (era !== undefined && paintingFor(era)?.leading) ||
    (era === ACID ? ACID_LIME : era === STARDUST ? '#d1adff' : '#51ffec')
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale
  const bank = flight?.bank ?? 0
  // Foreshorten just the near outer wing. The cockpit and main gun stay on axis.
  function projectedSide(w: number): number {
    return w * bank > 0 ? w - Math.sign(w) * Math.max(0, Math.abs(w) - GUN_SIDE) * 0.44 * Math.abs(bank) : w
  }
  function facet(path: readonly number[], side: number, fill: string, edge: string, width: number, offset = 0): void {
    const n = path.length
    transformed.length = n + 2
    for (let i = 0; i < n; i += 2) {
      const f = path[i] + offset, w = projectedSide(path[i + 1] * side)
      transformed[i] = x + c * f - s * w
      transformed[i + 1] = y + s * f + c * w
    }
    transformed[n] = transformed[0]
    transformed[n + 1] = transformed[1]
    r.setColor(fill, 255)
    for (let i = 2; i < n - 2; i += 2) {
      r.triangle(transformed[0], transformed[1], transformed[i], transformed[i+1], transformed[i+2], transformed[i+3])
    }
    r.setColor(edge, 255)
    r.setWidth(Math.max(0.85, width * scale))
    r.polyline(transformed)
  }
  if (bank) {
    const side = Math.sign(bank)
    const tip = mod === 'phase' ? PHASE_RIM : mod === 'hunt' ? HUNT_BLADE : null
    const span = tip ? tip[1] : frame === 'shear' ? WING_PORT.side : mod ? 15 : 11
    const w = projectedSide(side * span)
    const f = tip ? tip[0] : frame === 'shear' ? -3 : -8
    const travel = 24 * Math.abs(bank)
    r.setColor('#bffff2', Math.round(235 * Math.abs(bank)))
    r.spark(x + c * f - s * w, y + s * f + c * w,
      x + c * (f - travel) - s * (w + side * 3), y + s * (f - travel) + c * (w + side * 3), 2.0 * scale)
  }
  for (let sign = -1; sign <= 1; sign += 2) {
    const offset = flight?.modOffset ?? 0
    const stage = fire + armor + (mod ? (mod === 'echo' || mod === 'guard' ? 1 : 2) : 0)
    const trim = mod === 'echo' || mod === 'hunt' || mod === 'split' || (!mod && fire > armor) ? BUILD_GOLD : BUILD_TEAL
    if (!modeled && stage >= 3) facet(TIP[frame], sign, '#315062', trim, 0.85, offset)
    if (!modeled && stage >= 2) facet(OUTER[frame], sign, '#1c3747', '#87a9c0', 0.64, offset)
    if (mod === 'echo' || mod === 'split') {
      if (mod === 'split') facet(SPLIT_PRONG, sign, '#58453b', '#e4b980', 0.6, offset)
      facet(ECHO_VANE, sign, '#665048', '#c6a589', 0.68, offset)
      facet(ECHO_EDGE, sign, '#f1bd7d', BUILD_GOLD, 0.42, offset)
    } else if (mod === 'hunt') {
      facet(HUNT_ROOT, sign, '#664335', '#bc8d68', 0.58, offset)
      facet(HUNT_BLADE, sign, '#995637', BUILD_GOLD, 0.68, offset)
      facet(HUNT_BEVEL, sign, '#ffbb58', '#ffedb3', 0.52, offset)
    } else if (mod === 'phase') {
      const charged = flight?.guardReady ?? true
      facet(PHASE_FIN, sign, '#224354', '#78afbd', 0.62, offset)
      facet(PHASE_CRYSTAL, sign, charged ? BUILD_TEAL : '#193342', charged ? '#d0fff6' : '#55828e', 0.55, offset)
      facet(PHASE_RIM, sign, charged ? '#5adfd1' : '#344b60', charged ? '#b6fff6' : '#6c929a', 0.7, offset)
    } else if (mod === 'guard' || mod === 'recoil') {
      if (mod === 'recoil') facet(RECOIL_SPUR, sign, '#396368', BUILD_TEAL, 0.7, offset)
      facet(GUARD_FIN, sign, '#31545c', '#80b3b7', 0.62, offset)
      const charged = flight?.guardReady ?? true
      facet(GUARD_EDGE, sign, charged ? '#7bd9ca' : '#44686e', charged ? '#c7fff0' : '#6c929a', 0.55, offset)
    }
    if (modeled) continue
    if (frame === 'shear') {
      if (fire === 3) facet(FOLDED_FOIL, sign, '#18343d', '#7fa8b6', 0.65)
      facet(FOIL, sign, sign > 0 ? '#2a5864' : '#48787e', '#9be4da', 0.55)
      facet(WING_BEVEL, sign, '#9edcd2', '#aee4d7', 0.25)
    } else if (frame === 'relay') facet(NACELLE, sign, '#183641', BUILD_TEAL, 0.95)
    if (!pixels) {
      facet(EXHAUST, sign, '#293d46', '#648b92', 0.45)
      facet(NOZZLE, sign, '#ffb76d', '#ffe3a8', 0.34)
      facet(BODY, sign, luminous ? '#0b2439' : sign > 0 ? '#35515b' : '#65818a', luminous ? trimLight : '#9bb0b1', luminous ? 1 : 0.4)
      facet(CHINE, sign, luminous ? '#123656' : sign > 0 ? '#385663' : '#63838e', '#d2e5e1', 0.62)
      facet(BEVEL, sign, luminous ? trimLight : sign > 0 ? '#72979e' : '#acccc8', '#c5dbd7', 0.26)
    }
    if (frame === 'lance') facet(FORK, sign, '#4c7c82', '#acdcd6', 0.55)
  }
  if (!modeled && pixels) drawPixelPilot(r, x, y, angle, scale, era === MONO, true)
  else if (!modeled) facet(SPINE, 1, '#233944', luminous ? trimLight : '#778f96', luminous ? 1 : 0.48)
  if (frame === 'relay' && !flight?.podAway) facet(POD, 1, '#23484b', BUILD_TEAL, 0.85, RELAY_PORT + 4)
  for (let i = 0; i < fire && i < 2; i++) {
    const side = i ? 1 : -1
    const movingRail = fire === 3 || i === fire - 1
    facet(RAILS[Number(fire === 3)], side, '#493a2d', BUILD_GOLD, fire === 3 ? 1.15 : 0.95,
      movingRail ? flight?.gunOffset ?? 0 : 0)
    if (flight?.muzzleFlash) {
      const forward = gunForward(fire)
      r.setColor('#fff3d3', 245)
      r.disc(x + c * forward - s * side * GUN_SIDE, y + s * forward + c * side * GUN_SIDE, 1.9 * scale, 6)
    }
  }
  for (let i = 0; i < armor; i++) {
    const intact = i < plates
    facet(PLATES[i], 1, intact ? '#26736e' : '#0a1720', intact ? '#b9ffdc' : '#496674', intact ? 1 : 0.55, i === armor - 1 ? flight?.armorOffset ?? 0 : 0)
  }
  if (modeled) return
  facet(CANOPY, 1, '#b8ffff', '#effffc', 0.65)
  r.setColor('#fffdf0', 246)
  r.disc(x, y, 1.9 * scale, 8)
}
