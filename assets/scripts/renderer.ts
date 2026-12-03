// Engine-free batched vector renderer. Two backends share one drawing API:
//
//  - direct: every primitive is tessellated on the CPU into one preallocated
//    interleaved vertex buffer (Float32 x/y, RGB bytes + padding, Float32
//    alpha). Universal, and what `expand()` falls back to.
//  - instanced: one compact 40-byte record is written per primitive and
//    expanded by the GPU vertex + fragment shader into crisp flat quads,
//    Gaussian neon filaments, tapered firework sparks, radial starburst orbs,
//    or analytic shockwave rings. Requires ANGLE_instanced_arrays; `expand()`
//    rebuilds the direct layout from the same records.
//
// The WebGL surface only pipes the buffers to the GPU; this module stays pure
// so budgets and geometry can be unit-tested.

export interface VertexStats {
  vertices: number
  triangles: number
  segments: number
  fills: number
  grows: number
}

export const VERTEX_WORDS = 4
export const VERTEX_STRIDE_BYTES = VERTEX_WORDS * 4
// Instanced record, in Float32 words:
//   words 0-3 (aGeom), words 4-7 (aExtra), word 8 (packed RGBA where A encodes
//   the primitive mode), word 9 (alpha).
export const INSTANCE_WORDS = 10
export const INSTANCE_STRIDE_BYTES = INSTANCE_WORDS * 4
export const INSTANCE_QUAD_MODE = 0x00000000
export const INSTANCE_LINE_MODE = 0x40000000
export const INSTANCE_NEON_MODE = 0x80000000
export const INSTANCE_SPARK_MODE = 0xc0000000
export const INSTANCE_ORB_MODE = 0xe0000000
export const INSTANCE_RING_MODE = 0xff000000
export const INSTANCE_CORNER_VERTICES: readonly number[] = [-1, -1, 1, -1, 1, 1, -1, 1]
export const INSTANCE_CORNER_INDICES: readonly number[] = [0, 1, 2, 0, 2, 3]

export type BlendMode = 'alpha' | 'additive'

export interface DrawBatch {
  blendMode: BlendMode
  first: number
  count: number
}

const rgbCache = new Map<string, number>()
const colorBytes = new Uint8Array(4)
const colorWord = new Uint32Array(colorBytes.buffer)
const circleCache = new Map<number, Float64Array>()
const MIN_SEGMENT_LENGTH_SQUARED = 0.0001 * 0.0001

function circlePoints(quality: number): Float64Array {
  const cached = circleCache.get(quality)
  if (cached) return cached
  const count = Math.ceil(quality)
  const points = new Float64Array((count + 1) * 2)
  for (let index = 0; index <= count; index += 1) {
    const angle = index / quality * Math.PI * 2
    points[index * 2] = Math.cos(angle)
    points[index * 2 + 1] = Math.sin(angle)
  }
  circleCache.set(quality, points)
  return points
}

export function packRgb(r: number, g: number, b: number): number {
  colorBytes[0] = r < 0 ? 0 : r > 255 ? 255 : r | 0
  colorBytes[1] = g < 0 ? 0 : g > 255 ? 255 : g | 0
  colorBytes[2] = b < 0 ? 0 : b > 255 ? 255 : b | 0
  colorBytes[3] = 0
  return colorWord[0]
}

export function parseHexRgb(hex: string): number {
  const cached = rgbCache.get(hex)
  if (cached !== undefined) return cached
  const number = Number.parseInt(hex.startsWith('#') ? hex.slice(1) : hex, 16)
  const packed = packRgb((number >> 16) & 255, (number >> 8) & 255, number & 255)
  rgbCache.set(hex, packed)
  return packed
}

export class VectorRenderer {
  data: Float32Array
  vertexCount = 0
  readonly stats: VertexStats = { vertices: 0, triangles: 0, segments: 0, fills: 0, grows: 0 }
  instances: Float32Array
  instanceCount = 0

  private words: Uint32Array
  private instanceWords: Uint32Array
  private vertexCapacity: number
  private instanceCapacity: number
  private color = parseHexRgb('#ffffff')
  private alpha = 1
  private lineWidth = 1
  private blendMode: BlendMode = 'alpha'
  private batchStart = 0
  private readonly drawBatches: DrawBatch[] = []
  private readonly batchPool: DrawBatch[] = []
  private scratchPolyX = new Float64Array(32)
  private scratchPolyY = new Float64Array(32)
  private instanced = false

  constructor(initialVertices = 1 << 17, instanced = false) {
    this.data = new Float32Array(initialVertices * VERTEX_WORDS)
    this.words = new Uint32Array(this.data.buffer)
    this.vertexCapacity = initialVertices
    this.instanceCapacity = Math.max(256, Math.ceil(initialVertices / 6))
    this.instances = new Float32Array(this.instanceCapacity * INSTANCE_WORDS)
    this.instanceWords = new Uint32Array(this.instances.buffer)
    this.instanced = instanced
  }

  get capacity(): number {
    return this.vertexCapacity
  }

  get instanceLimit(): number {
    return this.instanceCapacity
  }

  get isInstanced(): boolean {
    return this.instanced
  }

  get batches(): readonly Readonly<DrawBatch>[] {
    this.finishBatch()
    return this.drawBatches
  }

  setInstanced(instanced: boolean): void {
    this.instanced = instanced
  }

  begin(): void {
    this.vertexCount = 0
    this.instanceCount = 0
    this.blendMode = 'alpha'
    this.batchStart = 0
    this.drawBatches.length = 0
    this.stats.vertices = 0
    this.stats.triangles = 0
    this.stats.segments = 0
    this.stats.fills = 0
  }

  setBlendMode(mode: BlendMode): void {
    if (mode === this.blendMode) return
    this.finishBatch()
    this.blendMode = mode
  }

  private finishBatch(): void {
    const cursor = this.instanced ? this.instanceCount : this.vertexCount
    const count = cursor - this.batchStart
    if (count === 0) return
    let batch = this.drawBatches[this.drawBatches.length - 1]
    if (!batch || batch.blendMode !== this.blendMode) {
      const index = this.drawBatches.length
      batch = this.batchPool[index]
      if (!batch) {
        batch = { blendMode: this.blendMode, first: this.batchStart, count: 0 }
        this.batchPool.push(batch)
      } else {
        batch.blendMode = this.blendMode
        batch.first = this.batchStart
        batch.count = 0
      }
      this.drawBatches.push(batch)
    }
    batch.count += count
    this.batchStart = cursor
  }

  setColor(hex: string, alpha = 255): void {
    this.color = parseHexRgb(hex)
    this.alpha = alpha / 255
  }

  setRgb(r: number, g: number, b: number, alpha = 255): void {
    this.color = packRgb(r, g, b)
    this.alpha = alpha / 255
  }

  setPackedColor(packedRgb: number, alpha = 255): void {
    this.color = packedRgb & 0xffffff
    this.alpha = alpha / 255
  }

  setAlpha(alpha: number): void {
    this.alpha = alpha
  }

  setWidth(width: number): void {
    this.lineWidth = Math.max(0.05, width)
  }

  segment(x1: number, y1: number, x2: number, y2: number): void {
    const dx = x2 - x1
    const dy = y2 - y1
    if (this.instanced) {
      if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
      this.stats.segments += 1
      this.pushRecord(x1, y1, x2, y2, this.lineWidth * 0.5, 0, 0, 0, this.color | INSTANCE_LINE_MODE)
      this.countExpanded(6, 2)
      return
    }
    const length = Math.sqrt(dx * dx + dy * dy)
    if (length < 0.0001) return
    const half = this.lineWidth * 0.5
    const offsetX = -dy / length * half
    const offsetY = dx / length * half
    this.stats.segments += 1
    this.triangle(x1 + offsetX, y1 + offsetY, x2 + offsetX, y2 + offsetY, x2 - offsetX, y2 - offsetY)
    this.triangle(x1 + offsetX, y1 + offsetY, x2 - offsetX, y2 - offsetY, x1 - offsetX, y1 - offsetY)
  }

  // Single-record Gaussian neon filament capsule with incandescent core and
  // rounded glowing caps. Falls back to crisp segment on direct contexts.
  neonSegment(x1: number, y1: number, x2: number, y2: number, coreMix = 0.72): void {
    const dx = x2 - x1
    const dy = y2 - y1
    if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
    if (this.instanced) {
      this.stats.segments += 1
      this.pushRecord(x1, y1, x2, y2, this.lineWidth * 0.5, coreMix, 0, 0, this.color | INSTANCE_NEON_MODE)
      this.countExpanded(6, 2)
      return
    }
    const previousWidth = this.lineWidth
    this.lineWidth = Math.max(1, previousWidth * 0.34)
    this.segment(x1, y1, x2, y2)
    this.lineWidth = previousWidth
  }

  // Tapered firework spark / plasma bolt: bright rounded head at (headX, headY)
  // tapering smoothly to a sharp neon tail at (tailX, tailY).
  spark(headX: number, headY: number, tailX: number, tailY: number, width = this.lineWidth, coreMix = 0.85): void {
    const dx = tailX - headX
    const dy = tailY - headY
    if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
    if (this.instanced) {
      this.stats.segments += 1
      this.pushRecord(headX, headY, tailX, tailY, Math.max(0.5, width * 0.5), coreMix, 0, 0, this.color | INSTANCE_SPARK_MODE)
      this.countExpanded(6, 2)
      return
    }
    const previousWidth = this.lineWidth
    this.lineWidth = Math.max(0.8, width * 0.35)
    this.segment(headX, headY, tailX, tailY)
    this.lineWidth = previousWidth
  }

  // Soft radial Gaussian glow orb with optional 4-point arcade starburst spikes.
  glowOrb(x: number, y: number, radius: number, flare = 0, coreMix = 0.92): void {
    if (radius <= 0.1) return
    if (this.instanced) {
      this.stats.fills += 1
      this.pushRecord(x, y, radius, flare, coreMix, 0, 0, 0, this.color | INSTANCE_ORB_MODE)
      this.countExpanded(6, 2)
      return
    }
    this.disc(x, y, radius * 0.45, 10)
  }

  // Analytic smooth neon shockwave ring rendered in a single instanced quad.
  shockRing(x: number, y: number, radius: number, bandWidth: number, coreMix = 0.78): void {
    if (radius <= 0.1 || bandWidth <= 0.1) return
    if (this.instanced) {
      this.stats.segments += 1
      const outer = radius + bandWidth
      const centerNorm = radius / outer
      const bandNorm = bandWidth / outer
      this.pushRecord(x, y, outer, centerNorm, bandNorm, coreMix, 0, 0, this.color | INSTANCE_RING_MODE)
      this.countExpanded(6, 2)
      return
    }
    const previousWidth = this.lineWidth
    this.lineWidth = Math.max(1.2, bandWidth * 0.35)
    this.ring(x, y, radius)
    this.lineWidth = previousWidth
  }

  neonPolyline(points: readonly number[], closed = false, coreMix = 0.72): void {
    const count = points.length / 2
    if (count < 2) return
    for (let index = 0; index + 1 < count; index += 1) {
      this.neonSegment(points[index * 2], points[index * 2 + 1], points[index * 2 + 2], points[index * 2 + 3], coreMix)
    }
    if (closed && count >= 3) {
      const last = (count - 1) * 2
      this.neonSegment(points[last], points[last + 1], points[0], points[1], coreMix)
    }
  }

  neonPolygon(points: readonly number[], x = 0, y = 0, scale = 1, rotation = 0, coreMix = 0.72): void {
    const count = points.length / 2
    if (count < 2) return
    const cos = Math.cos(rotation)
    const sin = Math.sin(rotation)
    let polyX = this.scratchPolyX
    let polyY = this.scratchPolyY
    if (polyX.length < count) {
      polyX = this.scratchPolyX = new Float64Array(Math.max(count, polyX.length * 2))
      polyY = this.scratchPolyY = new Float64Array(polyX.length)
    }
    for (let index = 0; index < count; index += 1) {
      const px = points[index * 2] * scale
      const py = points[index * 2 + 1] * scale
      polyX[index] = x + px * cos - py * sin
      polyY[index] = y + px * sin + py * cos
    }
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count
      this.neonSegment(polyX[index], polyY[index], polyX[next], polyY[next], coreMix)
    }
  }

  disc(x: number, y: number, radius: number, quality = 10): void {
    this.stats.fills += 1
    if (!(quality > 0)) return
    const points = circlePoints(quality)
    if (this.instanced) {
      this.pushFan(x, y, radius, points, Math.ceil(quality))
      return
    }
    for (let index = 0; index < quality; index += 1) {
      const offset = index * 2
      this.triangle(
        x, y,
        x + points[offset] * radius, y + points[offset + 1] * radius,
        x + points[offset + 2] * radius, y + points[offset + 3] * radius
      )
    }
  }

  ring(x: number, y: number, radius: number, quality = 0): void {
    const segments = quality > 0 ? quality : this.circleQuality(radius)
    const points = circlePoints(segments)
    for (let index = 0; index < segments; index += 1) {
      const offset = index * 2
      this.segment(x + points[offset] * radius, y + points[offset + 1] * radius, x + points[offset + 2] * radius, y + points[offset + 3] * radius)
    }
  }

  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void {
    const span = Math.abs(endAngle - startAngle)
    if (span < 0.0001) return
    const segments = Math.max(2, Math.min(this.circleQuality(radius), Math.ceil(span / (Math.PI * 2) * 32)))
    const step = (endAngle - startAngle) / segments
    const cosStep = Math.cos(step)
    const sinStep = Math.sin(step)
    let cos = Math.cos(startAngle)
    let sin = Math.sin(startAngle)
    for (let index = 0; index < segments; index += 1) {
      const nextCos = cos * cosStep - sin * sinStep
      const nextSin = sin * cosStep + cos * sinStep
      this.segment(x + cos * radius, y + sin * radius, x + nextCos * radius, y + nextSin * radius)
      cos = nextCos
      sin = nextSin
    }
  }

  neonArc(x: number, y: number, radius: number, startAngle: number, endAngle: number, coreMix = 0.72): void {
    const span = Math.abs(endAngle - startAngle)
    if (span < 0.0001) return
    const segments = Math.max(2, Math.min(this.circleQuality(radius), Math.ceil(span / (Math.PI * 2) * 28)))
    const step = (endAngle - startAngle) / segments
    const cosStep = Math.cos(step)
    const sinStep = Math.sin(step)
    let cos = Math.cos(startAngle)
    let sin = Math.sin(startAngle)
    for (let index = 0; index < segments; index += 1) {
      const nextCos = cos * cosStep - sin * sinStep
      const nextSin = sin * cosStep + cos * sinStep
      this.neonSegment(x + cos * radius, y + sin * radius, x + nextCos * radius, y + nextSin * radius, coreMix)
      cos = nextCos
      sin = nextSin
    }
  }

  polygon(points: readonly number[], x = 0, y = 0, scale = 1, rotation = 0, fill = true, stroke = true): void {
    const count = points.length / 2
    if (count < 2) return
    const cos = Math.cos(rotation)
    const sin = Math.sin(rotation)
    let polyX = this.scratchPolyX
    let polyY = this.scratchPolyY
    if (polyX.length < count) {
      polyX = this.scratchPolyX = new Float64Array(Math.max(count, polyX.length * 2))
      polyY = this.scratchPolyY = new Float64Array(polyX.length)
    }
    for (let index = 0; index < count; index += 1) {
      const px = points[index * 2] * scale
      const py = points[index * 2 + 1] * scale
      polyX[index] = x + px * cos - py * sin
      polyY[index] = y + px * sin + py * cos
    }
    if (fill && count >= 3) {
      this.stats.fills += 1
      let centerX = 0
      let centerY = 0
      for (let index = 0; index < count; index += 1) {
        centerX += polyX[index]
        centerY += polyY[index]
      }
      centerX /= count
      centerY /= count
      if (this.instanced) {
        this.pushClosedFan(centerX, centerY, polyX, polyY, count)
      } else {
        for (let index = 0; index < count; index += 1) {
          const next = (index + 1) % count
          this.triangle(centerX, centerY, polyX[index], polyY[index], polyX[next], polyY[next])
        }
      }
    }
    if (stroke) {
      for (let index = 0; index < count; index += 1) {
        const next = (index + 1) % count
        this.segment(polyX[index], polyY[index], polyX[next], polyY[next])
      }
    }
  }

  polyline(points: readonly number[], joints = false): void {
    const count = points.length / 2
    if (count < 2) return
    for (let index = 0; index + 1 < count; index += 1) {
      this.segment(points[index * 2], points[index * 2 + 1], points[index * 2 + 2], points[index * 2 + 3])
    }
    if (joints) for (let index = 0; index < count; index += 1) this.disc(points[index * 2], points[index * 2 + 1], this.lineWidth * 0.5, 6)
  }

  rectStroke(x: number, y: number, width: number, height: number): void {
    this.segment(x, y, x + width, y)
    this.segment(x + width, y, x + width, y + height)
    this.segment(x + width, y + height, x, y + height)
    this.segment(x, y + height, x, y)
  }

  neonRectStroke(x: number, y: number, width: number, height: number, coreMix = 0.72): void {
    this.neonSegment(x, y, x + width, y, coreMix)
    this.neonSegment(x + width, y, x + width, y + height, coreMix)
    this.neonSegment(x + width, y + height, x, y + height, coreMix)
    this.neonSegment(x, y + height, x, y, coreMix)
  }

  rectFill(x: number, y: number, width: number, height: number): void {
    this.stats.fills += 1
    const right = x + width
    const bottom = y + height
    if (this.instanced) {
      this.pushRecord(x, y, right, y, right, bottom, x, bottom, this.color | INSTANCE_QUAD_MODE)
      this.countExpanded(6, 2)
      return
    }
    this.triangle(x, y, right, y, right, bottom)
    this.triangle(x, y, right, bottom, x, bottom)
  }

  triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
    if (this.instanced) {
      this.pushRecord(x1, y1, x2, y2, x3, y3, x3, y3, this.color | INSTANCE_QUAD_MODE)
      this.countExpanded(3, 1)
      return
    }
    if (this.vertexCount + 3 > this.vertexCapacity) this.grow()
    let cursor = this.vertexCount * VERTEX_WORDS
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    data[cursor] = x1
    data[cursor + 1] = y1
    words[cursor + 2] = color
    data[cursor + 3] = alpha
    cursor += VERTEX_WORDS
    data[cursor] = x2
    data[cursor + 1] = y2
    words[cursor + 2] = color
    data[cursor + 3] = alpha
    cursor += VERTEX_WORDS
    data[cursor] = x3
    data[cursor + 1] = y3
    words[cursor + 2] = color
    data[cursor + 3] = alpha
    this.vertexCount += 3
    this.stats.vertices += 3
    this.stats.triangles += 1
  }

  // Converts the current frame's instanced records into the direct vertex
  // layout so contexts without ANGLE_instanced_arrays draw the same frame.
  expand(): number {
    if (!this.instanced) return this.vertexCount
    const records = this.instanceCount
    this.finishBatch()
    const needed = records * 6
    if (needed > this.vertexCapacity) {
      this.data = new Float32Array(Math.max(needed, this.vertexCapacity) * 2 * VERTEX_WORDS)
      this.words = new Uint32Array(this.data.buffer)
      this.vertexCapacity = this.data.length / VERTEX_WORDS
      this.stats.grows += 1
    }
    const data = this.data
    const words = this.words
    const instances = this.instances
    const instanceWords = this.instanceWords
    let cursor = 0
    for (let record = 0; record < records; record += 1) {
      const base = record * INSTANCE_WORDS
      const packed = instanceWords[base + 8]
      const mode = packed >>> 24
      const color = packed & 0xffffff
      const alpha = instances[base + 9]
      const x1 = instances[base]
      const y1 = instances[base + 1]
      const x2 = instances[base + 2]
      const y2 = instances[base + 3]
      if (mode === 64 || mode === 128 || mode === 192) {
        const dx = x2 - x1
        const dy = y2 - y1
        const length = Math.sqrt(dx * dx + dy * dy) || 1
        const half = instances[base + 4] * (mode === 64 ? 1 : 0.45)
        const offsetX = -dy / length * half
        const offsetY = dx / length * half
        cursor = this.writeVertex(data, words, cursor, x1 + offsetX, y1 + offsetY, color, alpha)
        cursor = this.writeVertex(data, words, cursor, x2 + offsetX, y2 + offsetY, color, alpha)
        cursor = this.writeVertex(data, words, cursor, x2 - offsetX, y2 - offsetY, color, alpha)
        cursor = this.writeVertex(data, words, cursor, x1 + offsetX, y1 + offsetY, color, alpha)
        cursor = this.writeVertex(data, words, cursor, x2 - offsetX, y2 - offsetY, color, alpha)
        cursor = this.writeVertex(data, words, cursor, x1 - offsetX, y1 - offsetY, color, alpha)
        continue
      }
      if (mode === 224 || mode === 255) {
        const r = x2 * (mode === 224 ? 0.5 : 1)
        const a = mode === 255 ? alpha * 0.35 : alpha * 0.5
        cursor = this.writeVertex(data, words, cursor, x1 - r, y1 - r, color, a)
        cursor = this.writeVertex(data, words, cursor, x1 + r, y1 - r, color, a)
        cursor = this.writeVertex(data, words, cursor, x1 + r, y1 + r, color, a)
        cursor = this.writeVertex(data, words, cursor, x1 - r, y1 - r, color, a)
        cursor = this.writeVertex(data, words, cursor, x1 + r, y1 + r, color, a)
        cursor = this.writeVertex(data, words, cursor, x1 - r, y1 + r, color, a)
        continue
      }
      cursor = this.writeVertex(data, words, cursor, x1, y1, color, alpha)
      cursor = this.writeVertex(data, words, cursor, x2, y2, color, alpha)
      cursor = this.writeVertex(data, words, cursor, instances[base + 4], instances[base + 5], color, alpha)
      cursor = this.writeVertex(data, words, cursor, x1, y1, color, alpha)
      cursor = this.writeVertex(data, words, cursor, instances[base + 4], instances[base + 5], color, alpha)
      cursor = this.writeVertex(data, words, cursor, instances[base + 6], instances[base + 7], color, alpha)
    }
    this.vertexCount = cursor / VERTEX_WORDS
    this.batchStart = this.vertexCount
    for (const batch of this.drawBatches) {
      batch.first *= 6
      batch.count *= 6
    }
    this.instanced = false
    return this.vertexCount
  }

  private writeVertex(data: Float32Array, words: Uint32Array, cursor: number, x: number, y: number, color: number, alpha: number): number {
    data[cursor] = x
    data[cursor + 1] = y
    words[cursor + 2] = color
    data[cursor + 3] = alpha
    return cursor + VERTEX_WORDS
  }

  private pushRecord(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number, packed: number): void {
    if (this.instanceCount >= this.instanceCapacity) this.growInstances()
    const instances = this.instances
    const cursor = this.instanceCount * INSTANCE_WORDS
    instances[cursor] = x1
    instances[cursor + 1] = y1
    instances[cursor + 2] = x2
    instances[cursor + 3] = y2
    instances[cursor + 4] = x3
    instances[cursor + 5] = y3
    instances[cursor + 6] = x4
    instances[cursor + 7] = y4
    this.instanceWords[cursor + 8] = packed
    instances[cursor + 9] = this.alpha
    this.instanceCount += 1
  }

  private countExpanded(vertices: number, triangles: number): void {
    this.vertexCount += vertices
    this.stats.vertices += vertices
    this.stats.triangles += triangles
  }

  private pushFan(x: number, y: number, radius: number, points: Float64Array, count: number): void {
    for (let index = 0; index < count; index += 2) {
      const paired = index + 2 <= count
      this.pushRecord(
        x, y,
        x + points[index * 2] * radius, y + points[index * 2 + 1] * radius,
        x + points[(index + 1) * 2] * radius, y + points[(index + 1) * 2 + 1] * radius,
        x + points[(paired ? index + 2 : index + 1) * 2] * radius, y + points[(paired ? index + 2 : index + 1) * 2 + 1] * radius,
        this.color | INSTANCE_QUAD_MODE
      )
    }
    this.countExpanded(count * 3, count)
  }

  private pushClosedFan(centerX: number, centerY: number, polyX: Float64Array, polyY: Float64Array, count: number): void {
    for (let index = 0; index < count; index += 2) {
      const next = (index + 1) % count
      const paired = index + 2 < count
      const third = paired ? index + 2 : next
      this.pushRecord(centerX, centerY, polyX[index], polyY[index], polyX[next], polyY[next], polyX[third], polyY[third], this.color | INSTANCE_QUAD_MODE)
    }
    this.countExpanded(count * 3, count)
  }

  private grow(): void {
    this.stats.grows += 1
    const next = new Float32Array(Math.max(this.data.length * 2, (this.vertexCount + 3) * VERTEX_WORDS))
    new Uint32Array(next.buffer).set(this.words)
    this.data = next
    this.words = new Uint32Array(next.buffer)
    this.vertexCapacity = next.length / VERTEX_WORDS
  }

  private growInstances(): void {
    this.stats.grows += 1
    const next = new Float32Array(Math.max(this.instances.length * 2, (this.instanceCount + 1) * INSTANCE_WORDS))
    next.set(this.instances.subarray(0, this.instanceCount * INSTANCE_WORDS))
    this.instances = next
    this.instanceWords = new Uint32Array(next.buffer)
    this.instanceCapacity = next.length / INSTANCE_WORDS
  }

  private circleQuality(radius: number): number {
    return Math.max(10, Math.min(30, Math.round(radius * 0.9)))
  }
}
