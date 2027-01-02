// Pure geometry and math helpers for the simulation and rendering layers.
// Kept in a zero-runtime-dependency leaf module so both simulation and
// presentation modules can share them without pulling in GeometryWorld.

import type { Vector } from './core-types.ts'

export function snakeSegmentRadius(segmentCount: number, index: number): number {
  return 7 + (segmentCount - index) * 0.35
}

export function segmentCircleEntry(
  startX: number,
  startY: number,
  travelX: number,
  travelY: number,
  centerX: number,
  centerY: number,
  radius: number
): number {
  const offsetX = startX - centerX
  const offsetY = startY - centerY
  const outside = offsetX * offsetX + offsetY * offsetY - radius * radius
  if (outside <= 0) return 0
  const travelSquared = travelX * travelX + travelY * travelY
  if (travelSquared === 0) return Number.POSITIVE_INFINITY
  const projection = offsetX * travelX + offsetY * travelY
  if (projection >= 0) return Number.POSITIVE_INFINITY
  const discriminant = projection * projection - travelSquared * outside
  if (discriminant < 0) return Number.POSITIVE_INFINITY
  const entry = (-projection - Math.sqrt(discriminant)) / travelSquared
  return entry <= 1 ? entry : Number.POSITIVE_INFINITY
}

export function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

// The signed squared distance to a growing circle is a quadratic. A
// minimum inside the time interval matters when both endpoints are safe.
export function expandingCircleTouches(x: number, y: number, dx: number, dy: number, r: number, dr: number): boolean {
  if (x * x + y * y <= r * r || (x + dx) ** 2 + (y + dy) ** 2 <= (r + dr) ** 2) return true
  const square = dx * dx + dy * dy - dr * dr
  const t = square > 0 ? (r * dr - x * dx - y * dy) / square : 0
  return t > 0 && t < 1 && (x + dx * t) ** 2 + (y + dy * t) ** 2 <= (r + dr * t) ** 2
}

// Relative motion keeps a crossing target hittable even when the two final
// positions are far apart. A ricochet or pierce reuses only its fraction of
// the target's path, never its whole movement a second time.
export interface MovingPoint extends Vector {
  previousX?: number
  previousY?: number
}

export function movingCircleEntry(x: number, y: number, dx: number, dy: number, point: MovingPoint,
  radius: number, from: number, until: number): number {
  const mx = point.x - (point.previousX ?? point.x)
  const my = point.y - (point.previousY ?? point.y)
  return segmentCircleEntry(x, y, dx - mx * (until - from), dy - my * (until - from),
    point.x - mx * (1 - from), point.y - my * (1 - from), radius)
}

export function length(x: number, y: number): number {
  return Math.sqrt(x * x + y * y)
}

export function angleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

export function normalized(x: number, y: number): Vector {
  return normalizeInto(x, y, { x: 0, y: 0 })
}

export function normalizeInto(x: number, y: number, output: Vector): Vector {
  const size = length(x, y)
  output.x = size < 0.0001 ? 0 : x / size
  output.y = size < 0.0001 ? 0 : y / size
  return output
}
