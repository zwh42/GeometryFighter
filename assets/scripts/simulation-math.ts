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
