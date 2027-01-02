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

// Overlay uses normal alpha while keeping the original signal colors on
// paper. The layer still shares the world geometry upload and camera.
export type BlendMode = 'alpha' | 'additive' | 'overlay'

export interface DrawBatch {
  blendMode: BlendMode
  first: number
  count: number
}

import { IS_LITTLE_ENDIAN, packRgb, parseHexRgb } from './color.ts'
export { packRgb, parseHexRgb } from './color.ts'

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
  private layerBoundary = -1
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
    this.layerBoundary = -1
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

  // Leave an insertion point for the textured flight layer between the grid
  // and the threat markers, even if both use the same blend mode.
  layerBreak(): number {
    this.finishBatch()
    this.layerBoundary = this.drawBatches.length
    return this.layerBoundary
  }

  private finishBatch(): void {
    const cursor = this.instanced ? this.instanceCount : this.vertexCount
    const count = cursor - this.batchStart
    if (count === 0) return
    let batch = this.drawBatches[this.drawBatches.length - 1]
    if (!batch || batch.blendMode !== this.blendMode || this.drawBatches.length === this.layerBoundary) {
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
    this.alpha = alpha * (1 / 255)
  }

  setRgb(r: number, g: number, b: number, alpha = 255): void {
    this.color = packRgb(r, g, b)
    this.alpha = alpha * (1 / 255)
  }

  setPackedColor(packedRgb: number, alpha = 255): void {
    this.color = packedRgb & 0xffffff
    this.alpha = alpha * (1 / 255)
  }

  setAlpha(alpha: number): void {
    this.alpha = alpha
  }

  setWidth(width: number): void {
    this.lineWidth = width > 0.05 ? width : 0.05
  }

  ensureVertexCapacity(extraVertices: number): void {
    if (this.vertexCount + extraVertices > this.vertexCapacity) this.growTo(this.vertexCount + extraVertices)
  }

  ensureInstanceCapacity(extraInstances: number): void {
    if (this.instanceCount + extraInstances > this.instanceCapacity) this.growInstancesTo(this.instanceCount + extraInstances)
  }

  private writeSegmentDirect(x1: number, y1: number, x2: number, y2: number, half: number): void {
    const dx = x2 - x1
    const dy = y2 - y1
    const lenSq = dx * dx + dy * dy
    if (lenSq < MIN_SEGMENT_LENGTH_SQUARED) return
    const invLen = half / Math.sqrt(lenSq)
    const offsetX = -dy * invLen
    const offsetY = dx * invLen
    if (this.vertexCount + 6 > this.vertexCapacity) this.growTo(this.vertexCount + 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let c = this.vertexCount * VERTEX_WORDS
    const ax = x1 + offsetX
    const ay = y1 + offsetY
    const bx = x2 + offsetX
    const by = y2 + offsetY
    const cx = x2 - offsetX
    const cy = y2 - offsetY
    const ex = x1 - offsetX
    const ey = y1 - offsetY
    data[c] = ax; data[c + 1] = ay; words[c + 2] = color; data[c + 3] = alpha
    data[c + 4] = bx; data[c + 5] = by; words[c + 6] = color; data[c + 7] = alpha
    data[c + 8] = cx; data[c + 9] = cy; words[c + 10] = color; data[c + 11] = alpha
    data[c + 12] = ax; data[c + 13] = ay; words[c + 14] = color; data[c + 15] = alpha
    data[c + 16] = cx; data[c + 17] = cy; words[c + 18] = color; data[c + 19] = alpha
    data[c + 20] = ex; data[c + 21] = ey; words[c + 22] = color; data[c + 23] = alpha
    this.vertexCount += 6
    this.stats.vertices += 6
    this.stats.triangles += 2
    this.stats.segments += 1
  }

  segment(x1: number, y1: number, x2: number, y2: number): void {
    if (this.instanced) {
      const dx = x2 - x1
      const dy = y2 - y1
      if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
      this.stats.segments += 1
      this.pushRecord(x1, y1, x2, y2, this.lineWidth * 0.5, 0, 0, 0, this.color | INSTANCE_LINE_MODE)
      this.countExpanded(6, 2)
      return
    }
    this.writeSegmentDirect(x1, y1, x2, y2, this.lineWidth * 0.5)
  }

  // Fast axis-aligned or general segment writer used by grid passes (no Math.sqrt when horizontal/vertical).
  fastGridSegment(x1: number, y1: number, x2: number, y2: number): void {
    const dx = x2 - x1
    const dy = y2 - y1
    const half = this.lineWidth * 0.5
    if (this.instanced) {
      if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
      if (this.instanceCount >= this.instanceCapacity) this.growInstancesTo(this.instanceCount + 1)
      const instances = this.instances
      const cursor = this.instanceCount * INSTANCE_WORDS
      instances[cursor] = x1
      instances[cursor + 1] = y1
      instances[cursor + 2] = x2
      instances[cursor + 3] = y2
      instances[cursor + 4] = half
      instances[cursor + 5] = 0
      instances[cursor + 6] = 0
      instances[cursor + 7] = 0
      this.instanceWords[cursor + 8] = this.color | INSTANCE_LINE_MODE
      instances[cursor + 9] = this.alpha
      this.instanceCount += 1
      this.vertexCount += 6
      this.stats.vertices += 6
      this.stats.triangles += 2
      this.stats.segments += 1
      return
    }
    let offsetX: number
    let offsetY: number
    if (dx === 0) {
      if (dy === 0) return
      offsetX = dy > 0 ? -half : half
      offsetY = 0
    } else if (dy === 0) {
      offsetX = 0
      offsetY = dx > 0 ? half : -half
    } else {
      const lenSq = dx * dx + dy * dy
      if (lenSq < MIN_SEGMENT_LENGTH_SQUARED) return
      const invLen = half / Math.sqrt(lenSq)
      offsetX = -dy * invLen
      offsetY = dx * invLen
    }
    if (this.vertexCount + 6 > this.vertexCapacity) this.growTo(this.vertexCount + 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    const c = this.vertexCount * VERTEX_WORDS
    const ax = x1 + offsetX
    const ay = y1 + offsetY
    const bx = x2 + offsetX
    const by = y2 + offsetY
    const cx = x2 - offsetX
    const cy = y2 - offsetY
    const ex = x1 - offsetX
    const ey = y1 - offsetY
    data[c] = ax; data[c + 1] = ay; words[c + 2] = color; data[c + 3] = alpha
    data[c + 4] = bx; data[c + 5] = by; words[c + 6] = color; data[c + 7] = alpha
    data[c + 8] = cx; data[c + 9] = cy; words[c + 10] = color; data[c + 11] = alpha
    data[c + 12] = ax; data[c + 13] = ay; words[c + 14] = color; data[c + 15] = alpha
    data[c + 16] = cx; data[c + 17] = cy; words[c + 18] = color; data[c + 19] = alpha
    data[c + 20] = ex; data[c + 21] = ey; words[c + 22] = color; data[c + 23] = alpha
    this.vertexCount += 6
    this.stats.vertices += 6
    this.stats.triangles += 2
    this.stats.segments += 1
  }

  // Single-record Gaussian neon filament capsule with incandescent core and
  // rounded glowing caps. Falls back to crisp segment on direct contexts.
  neonSegment(x1: number, y1: number, x2: number, y2: number, coreMix = 0.72): void {
    if (this.instanced) {
      const dx = x2 - x1
      const dy = y2 - y1
      if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
      this.stats.segments += 1
      this.pushRecord(x1, y1, x2, y2, this.lineWidth * 0.5, coreMix, 0, 0, this.color | INSTANCE_NEON_MODE)
      this.countExpanded(6, 2)
      return
    }
    const w = this.lineWidth * 0.34
    this.writeSegmentDirect(x1, y1, x2, y2, (w > 1 ? w : 1) * 0.5)
  }

  // Tapered firework spark / plasma bolt: bright rounded head at (headX, headY)
  // tapering smoothly to a sharp neon tail at (tailX, tailY).
  spark(headX: number, headY: number, tailX: number, tailY: number, width = this.lineWidth, coreMix = 0.85): void {
    if (this.instanced) {
      const dx = tailX - headX
      const dy = tailY - headY
      if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) return
      this.stats.segments += 1
      const hw = width * 0.5
      this.pushRecord(headX, headY, tailX, tailY, hw > 0.5 ? hw : 0.5, coreMix, 0, 0, this.color | INSTANCE_SPARK_MODE)
      this.countExpanded(6, 2)
      return
    }
    const w = width * 0.35
    this.writeSegmentDirect(headX, headY, tailX, tailY, (w > 0.8 ? w : 0.8) * 0.5)
  }

  // Zero-overhead bulk spark emitter for FireworkEffects SoA particles.
  // Avoids per-spark method dispatch, redundant Math.sqrt, and repeated capacity checks.
  emitFireworkSparks(
    count: number,
    px: Float32Array,
    py: Float32Array,
    pvx: Float32Array,
    pvy: Float32Array,
    plife: Float32Array,
    pmaxLife: Float32Array,
    pwidth: Float32Array,
    pr1: Uint8Array,
    pg1: Uint8Array,
    pb1: Uint8Array,
    pr2: Uint8Array,
    pg2: Uint8Array,
    pb2: Uint8Array,
    time: number,
    tailFactor: number,
    brightness = 1
  ): void {
    if (count <= 0) return
    const twBase = time * 6.047887837492023 // 38 / (2 * PI)
    const littleEndian = IS_LITTLE_ENDIAN
    if (this.instanced) {
      this.ensureInstanceCapacity(count)
      const instances = this.instances
      const instanceWords = this.instanceWords
      let idx = this.instanceCount
      for (let i = 0; i < count; i += 1) {
        const ratio = plife[i] / pmaxLife[i]
        const vx = pvx[i]
        const vy = pvy[i]
        const speed = Math.sqrt(vx * vx + vy * vy)
        const colorMix = 1 - ratio
        const r1 = pr1[i]
        const g1 = pg1[i]
        const b1 = pb1[i]
        const cr = (r1 + (pr2[i] - r1) * colorMix) | 0
        const cg = (g1 + (pg2[i] - g1) * colorMix) | 0
        const cb = (b1 + (pb2[i] - b1) * colorMix) | 0
        const packed = littleEndian
          ? ((cr | (cg << 8) | (cb << 16)) >>> 0) | INSTANCE_SPARK_MODE
          : packRgb(cr, cg, cb) | INSTANCE_SPARK_MODE
        let twinkle = 1
        if (ratio < 0.35) {
          const phVal = twBase + i * 0.302394
          const ph = phVal - (phVal | 0)
          twinkle = 0.65 + 0.35 * (ph < 0.5 ? ph * 2 : 2 - ph * 2)
        }
        const speedBoost = speed < 197.2 ? 0.42 + speed * (1 / 340) : 1
        const lifeBoost = ratio < 0.689655 ? ratio * 1.45 : 1
        const alpha = ((lifeBoost * speedBoost * twinkle * 245 * brightness) | 0) * (1 / 255)
        const x = px[i]
        const y = py[i]
        let stretch = speed * tailFactor
        if (stretch < 3.5) stretch = 3.5
        else if (stretch > 58) stretch = 58
        let tailX: number
        let tailY: number
        if (speed > 0.01) {
          const invSpeed = stretch / speed
          tailX = x - vx * invSpeed
          tailY = y - vy * invSpeed
        } else {
          tailX = x - stretch
          tailY = y
        }
        let halfW = pwidth[i] * (0.4 + ratio * 0.75) * 0.5
        if (halfW < 0.75) halfW = 0.75
        const cursor = idx * INSTANCE_WORDS
        instances[cursor] = x
        instances[cursor + 1] = y
        instances[cursor + 2] = tailX
        instances[cursor + 3] = tailY
        instances[cursor + 4] = halfW
        instances[cursor + 5] = 0.65 + ratio * 0.3
        instances[cursor + 6] = 0
        instances[cursor + 7] = 0
        instanceWords[cursor + 8] = packed
        instances[cursor + 9] = alpha
        idx += 1
      }
      this.instanceCount = idx
      this.stats.segments += count
      const verts = count * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += count * 2
      return
    }

    // Direct mode bulk path: single capacity check, single sqrt per spark, zero modulo!
    this.ensureVertexCapacity(count * 6)
    const data = this.data
    const words = this.words
    let c = this.vertexCount * VERTEX_WORDS
    for (let i = 0; i < count; i += 1) {
      const ratio = plife[i] / pmaxLife[i]
      const vx = pvx[i]
      const vy = pvy[i]
      const speed = Math.sqrt(vx * vx + vy * vy)
      const colorMix = 1 - ratio
      const r1 = pr1[i]
      const g1 = pg1[i]
      const b1 = pb1[i]
      const cr = (r1 + (pr2[i] - r1) * colorMix) | 0
      const cg = (g1 + (pg2[i] - g1) * colorMix) | 0
      const cb = (b1 + (pb2[i] - b1) * colorMix) | 0
      const packed = littleEndian ? ((cr | (cg << 8) | (cb << 16)) >>> 0) : packRgb(cr, cg, cb)
      let twinkle = 1
      if (ratio < 0.35) {
        const phVal = twBase + i * 0.302394
        const ph = phVal - (phVal | 0)
        twinkle = 0.65 + 0.35 * (ph < 0.5 ? ph * 2 : 2 - ph * 2)
      }
      const speedBoost = speed < 197.2 ? 0.42 + speed * (1 / 340) : 1
      const lifeBoost = ratio < 0.689655 ? ratio * 1.45 : 1
      const alpha = ((lifeBoost * speedBoost * twinkle * 245 * brightness) | 0) * (1 / 255)
      const x = px[i]
      const y = py[i]
      let stretch = speed * tailFactor
      if (stretch < 3.5) stretch = 3.5
      else if (stretch > 58) stretch = 58
      const invSpeed = speed > 0.01 ? 1 / speed : 0
      const ux = speed > 0.01 ? vx * invSpeed : 1
      const uy = speed > 0.01 ? vy * invSpeed : 0
      const tailX = x - ux * stretch
      const tailY = y - uy * stretch
      let w = pwidth[i] * (0.4 + ratio * 0.75) * 0.35
      if (w < 0.8) w = 0.8
      const half = w * 0.5
      const offsetX = uy * half
      const offsetY = -ux * half
      const ax = x + offsetX
      const ay = y + offsetY
      const bx = tailX + offsetX
      const by = tailY + offsetY
      const cx = tailX - offsetX
      const cy = tailY - offsetY
      const ex = x - offsetX
      const ey = y - offsetY
      data[c] = ax; data[c + 1] = ay; words[c + 2] = packed; data[c + 3] = alpha
      data[c + 4] = bx; data[c + 5] = by; words[c + 6] = packed; data[c + 7] = alpha
      data[c + 8] = cx; data[c + 9] = cy; words[c + 10] = packed; data[c + 11] = alpha
      data[c + 12] = ax; data[c + 13] = ay; words[c + 14] = packed; data[c + 15] = alpha
      data[c + 16] = cx; data[c + 17] = cy; words[c + 18] = packed; data[c + 19] = alpha
      data[c + 20] = ex; data[c + 21] = ey; words[c + 22] = packed; data[c + 23] = alpha
      c += 24
    }
    const verts = count * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += count * 2
    this.stats.segments += count
  }

  // Axis-aligned symmetric neon diamond (1 sqrt total instead of 4, zero scratch array writes!).
  neonDiamond(x: number, y: number, rx: number, ry: number, coreMix = 0.72): void {
    const x0 = x, y0 = y + ry
    const x1 = x + rx, y1 = y
    const x2 = x, y2 = y - ry
    const x3 = x - rx, y3 = y
    if (this.instanced) {
      this.ensureInstanceCapacity(4)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let cur = this.instanceCount * INSTANCE_WORDS
      instances[cur] = x0; instances[cur + 1] = y0; instances[cur + 2] = x1; instances[cur + 3] = y1
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x1; instances[cur + 1] = y1; instances[cur + 2] = x2; instances[cur + 3] = y2
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x2; instances[cur + 1] = y2; instances[cur + 2] = x3; instances[cur + 3] = y3
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x3; instances[cur + 1] = y3; instances[cur + 2] = x0; instances[cur + 3] = y0
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
      this.instanceCount += 4
      this.vertexCount += 24
      this.stats.vertices += 24
      this.stats.triangles += 8
      this.stats.segments += 4
      return
    }
    const lenSq = rx * rx + ry * ry
    if (lenSq < MIN_SEGMENT_LENGTH_SQUARED) return
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    const inv = half / Math.sqrt(lenSq)
    const ox = ry * inv
    const oy = rx * inv
    this.ensureVertexCapacity(24)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let cur = this.vertexCount * VERTEX_WORDS
    // Edge 0: (x0,y0)->(x1,y1), dx=+rx, dy=-ry -> normal (+ry, +rx)*inv = (+ox, +oy)
    data[cur] = x0 + ox; data[cur + 1] = y0 + oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x1 + ox; data[cur + 5] = y1 + oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x1 - ox; data[cur + 9] = y1 - oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x0 + ox; data[cur + 13] = y0 + oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x1 - ox; data[cur + 17] = y1 - oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x0 - ox; data[cur + 21] = y0 - oy; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 1: (x1,y1)->(x2,y2), dx=-rx, dy=-ry -> normal (+ox, -oy)
    data[cur] = x1 + ox; data[cur + 1] = y1 - oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x2 + ox; data[cur + 5] = y2 - oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x2 - ox; data[cur + 9] = y2 + oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x1 + ox; data[cur + 13] = y1 - oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x2 - ox; data[cur + 17] = y2 + oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x1 - ox; data[cur + 21] = y1 + oy; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 2: (x2,y2)->(x3,y3), dx=-rx, dy=+ry -> normal (-ox, -oy)
    data[cur] = x2 - ox; data[cur + 1] = y2 - oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x3 - ox; data[cur + 5] = y3 - oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x3 + ox; data[cur + 9] = y3 + oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x2 - ox; data[cur + 13] = y2 - oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x3 + ox; data[cur + 17] = y3 + oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x2 + ox; data[cur + 21] = y2 + oy; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 3: (x3,y3)->(x0,y0), dx=+rx, dy=+ry -> normal (-ox, +oy)
    data[cur] = x3 - ox; data[cur + 1] = y3 + oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x0 - ox; data[cur + 5] = y0 + oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x0 + ox; data[cur + 9] = y0 - oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x3 - ox; data[cur + 13] = y3 + oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x0 + ox; data[cur + 17] = y0 - oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x3 + ox; data[cur + 21] = y3 - oy; words[cur + 22] = color; data[cur + 23] = alpha
    this.vertexCount += 24
    this.stats.vertices += 24
    this.stats.triangles += 8
    this.stats.segments += 4
  }

  // Zero-sqrt regular neon square (4 edges, 1 capacity check, zero scratch array writes).
  neonSquare(x: number, y: number, radius: number, rotation = 0, coreMix = 0.72): void {
    if (radius <= 0.05) return
    const c = Math.cos(rotation) * radius
    const s = Math.sin(rotation) * radius
    const x0 = x + c, y0 = y + s
    const x1 = x - s, y1 = y + c
    const x2 = x - c, y2 = y - s
    const x3 = x + s, y3 = y - c
    if (this.instanced) {
      this.ensureInstanceCapacity(4)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let cur = this.instanceCount * INSTANCE_WORDS
      instances[cur] = x0; instances[cur + 1] = y0; instances[cur + 2] = x1; instances[cur + 3] = y1
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x1; instances[cur + 1] = y1; instances[cur + 2] = x2; instances[cur + 3] = y2
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x2; instances[cur + 1] = y2; instances[cur + 2] = x3; instances[cur + 3] = y3
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x3; instances[cur + 1] = y3; instances[cur + 2] = x0; instances[cur + 3] = y0
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
      this.instanceCount += 4
      this.vertexCount += 24
      this.stats.vertices += 24
      this.stats.triangles += 8
      this.stats.segments += 4
      return
    }
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    // Exact edge length of regular square with circumradius r is r * sqrt(2) -> zero Math.sqrt!
    const invLen = half / (radius * 1.4142135623730951)
    const ox0 = -(c - s) * invLen, oy0 = -(s + c) * invLen
    const ox1 = (c + s) * invLen, oy1 = (s - c) * invLen
    this.ensureVertexCapacity(24)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let cur = this.vertexCount * VERTEX_WORDS
    // Edge 0: (x0,y0)->(x1,y1), normal (ox0, oy0)
    data[cur] = x0 + ox0; data[cur + 1] = y0 + oy0; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x1 + ox0; data[cur + 5] = y1 + oy0; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x1 - ox0; data[cur + 9] = y1 - oy0; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x0 + ox0; data[cur + 13] = y0 + oy0; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x1 - ox0; data[cur + 17] = y1 - oy0; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x0 - ox0; data[cur + 21] = y0 - oy0; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 1: (x1,y1)->(x2,y2), normal (ox1, oy1)
    data[cur] = x1 + ox1; data[cur + 1] = y1 + oy1; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x2 + ox1; data[cur + 5] = y2 + oy1; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x2 - ox1; data[cur + 9] = y2 - oy1; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x1 + ox1; data[cur + 13] = y1 + oy1; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x2 - ox1; data[cur + 17] = y2 - oy1; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x1 - ox1; data[cur + 21] = y1 - oy1; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 2: (x2,y2)->(x3,y3), normal (-ox0, -oy0)
    data[cur] = x2 - ox0; data[cur + 1] = y2 - oy0; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x3 - ox0; data[cur + 5] = y3 - oy0; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x3 + ox0; data[cur + 9] = y3 + oy0; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x2 - ox0; data[cur + 13] = y2 - oy0; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x3 + ox0; data[cur + 17] = y3 + oy0; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x2 + ox0; data[cur + 21] = y2 + oy0; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    // Edge 3: (x3,y3)->(x0,y0), normal (-ox1, -oy1)
    data[cur] = x3 - ox1; data[cur + 1] = y3 - oy1; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x0 - ox1; data[cur + 5] = y0 - oy1; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x0 + ox1; data[cur + 9] = y0 + oy1; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x3 - ox1; data[cur + 13] = y3 - oy1; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x0 + ox1; data[cur + 17] = y0 + oy1; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x3 + ox1; data[cur + 21] = y3 + oy1; words[cur + 22] = color; data[cur + 23] = alpha
    this.vertexCount += 24
    this.stats.vertices += 24
    this.stats.triangles += 8
    this.stats.segments += 4
  }

  // Zero-sqrt regular neon triangle (3 edges, 1 capacity check).
  neonTriangle(x: number, y: number, radius: number, rotation = 0, coreMix = 0.72): void {
    if (radius <= 0.05) return
    const c = Math.cos(rotation) * radius
    const s = Math.sin(rotation) * radius
    const k = 0.8660254037844386
    const x0 = x + c, y0 = y + s
    const x1 = x - 0.5 * c - k * s, y1 = y - 0.5 * s + k * c
    const x2 = x - 0.5 * c + k * s, y2 = y - 0.5 * s - k * c
    if (this.instanced) {
      this.ensureInstanceCapacity(3)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let cur = this.instanceCount * INSTANCE_WORDS
      instances[cur] = x0; instances[cur + 1] = y0; instances[cur + 2] = x1; instances[cur + 3] = y1
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x1; instances[cur + 1] = y1; instances[cur + 2] = x2; instances[cur + 3] = y2
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha; cur += INSTANCE_WORDS
      instances[cur] = x2; instances[cur + 1] = y2; instances[cur + 2] = x0; instances[cur + 3] = y0
      instances[cur + 4] = hw; instances[cur + 5] = coreMix; instances[cur + 6] = 0; instances[cur + 7] = 0
      instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
      this.instanceCount += 3
      this.vertexCount += 18
      this.stats.vertices += 18
      this.stats.triangles += 6
      this.stats.segments += 3
      return
    }
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    const invLen = half / (radius * 1.7320508075688772)
    this.ensureVertexCapacity(18)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let cur = this.vertexCount * VERTEX_WORDS
    let ox = -(y1 - y0) * invLen, oy = (x1 - x0) * invLen
    data[cur] = x0 + ox; data[cur + 1] = y0 + oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x1 + ox; data[cur + 5] = y1 + oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x1 - ox; data[cur + 9] = y1 - oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x0 + ox; data[cur + 13] = y0 + oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x1 - ox; data[cur + 17] = y1 - oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x0 - ox; data[cur + 21] = y0 - oy; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    ox = -(y2 - y1) * invLen; oy = (x2 - x1) * invLen
    data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
    cur += 24
    ox = -(y0 - y2) * invLen; oy = (x0 - x2) * invLen
    data[cur] = x2 + ox; data[cur + 1] = y2 + oy; words[cur + 2] = color; data[cur + 3] = alpha
    data[cur + 4] = x0 + ox; data[cur + 5] = y0 + oy; words[cur + 6] = color; data[cur + 7] = alpha
    data[cur + 8] = x0 - ox; data[cur + 9] = y0 - oy; words[cur + 10] = color; data[cur + 11] = alpha
    data[cur + 12] = x2 + ox; data[cur + 13] = y2 + oy; words[cur + 14] = color; data[cur + 15] = alpha
    data[cur + 16] = x0 - ox; data[cur + 17] = y0 - oy; words[cur + 18] = color; data[cur + 19] = alpha
    data[cur + 20] = x2 - ox; data[cur + 21] = y2 - oy; words[cur + 22] = color; data[cur + 23] = alpha
    this.vertexCount += 18
    this.stats.vertices += 18
    this.stats.triangles += 6
    this.stats.segments += 3
  }

  // Bulk direct-buffer emitter for the background grid base lattice (zero per-segment calls!).
  emitGridBase(
    posX: Float32Array,
    posY: Float32Array,
    offX: Float32Array,
    offY: Float32Array,
    heat: Float32Array,
    cols: number,
    rows: number,
    hasDisplacement: boolean,
    hasHeat: boolean,
    halfWidth: number,
    packedColor: number,
    alphaByte: number
  ): void {
    const maxSegs = cols * (rows - 1) + rows * (cols - 1)
    const alpha = alphaByte * (1 / 255)
    if (this.instanced) {
      this.ensureInstanceCapacity(maxSegs)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const packed = (packedColor & 0xffffff) | INSTANCE_LINE_MODE
      let idx = this.instanceCount
      let written = 0
      if (!hasDisplacement && !hasHeat) {
        for (let c = 0; c < cols; c += 1) {
          const base = c * rows
          const cur = idx * INSTANCE_WORDS
          instances[cur] = posX[base]; instances[cur + 1] = posY[base]
          instances[cur + 2] = posX[base + rows - 1]; instances[cur + 3] = posY[base + rows - 1]
          instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
          idx += 1; written += 1
        }
        const lastCol = (cols - 1) * rows
        for (let r = 0; r < rows; r += 1) {
          const cur = idx * INSTANCE_WORDS
          instances[cur] = posX[r]; instances[cur + 1] = posY[r]
          instances[cur + 2] = posX[lastCol + r]; instances[cur + 3] = posY[lastCol + r]
          instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
          idx += 1; written += 1
        }
      } else {
        for (let c = 0; c < cols; c += 1) {
          const base = c * rows
          for (let r = 0; r < rows - 1; r += 1) {
            const a = base + r
            const b = a + 1
            if (heat[a] >= 0.22 || heat[b] >= 0.22) continue
            const cur = idx * INSTANCE_WORDS
            instances[cur] = posX[a]; instances[cur + 1] = posY[a]
            instances[cur + 2] = posX[b]; instances[cur + 3] = posY[b]
            instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
            instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
            idx += 1; written += 1
          }
        }
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols - 1; c += 1) {
            const a = c * rows + r
            const b = a + rows
            if (heat[a] >= 0.22 || heat[b] >= 0.22) continue
            const cur = idx * INSTANCE_WORDS
            instances[cur] = posX[a]; instances[cur + 1] = posY[a]
            instances[cur + 2] = posX[b]; instances[cur + 3] = posY[b]
            instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
            instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
            idx += 1; written += 1
          }
        }
      }
      this.instanceCount = idx
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      this.stats.segments += written
      return
    }

    this.ensureVertexCapacity(maxSegs * 6)
    const data = this.data
    const words = this.words
    const color = packedColor & 0xffffff
    let cur = this.vertexCount * VERTEX_WORDS
    let written = 0
    if (!hasDisplacement && !hasHeat) {
      for (let c = 0; c < cols; c += 1) {
        const base = c * rows
        const x1 = posX[base], y1 = posY[base]
        const x2 = posX[base + rows - 1], y2 = posY[base + rows - 1]
        data[cur] = x1 - halfWidth; data[cur + 1] = y1; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = x2 - halfWidth; data[cur + 5] = y2; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = x2 + halfWidth; data[cur + 9] = y2; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = x1 - halfWidth; data[cur + 13] = y1; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = x2 + halfWidth; data[cur + 17] = y2; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = x1 + halfWidth; data[cur + 21] = y1; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
      const lastCol = (cols - 1) * rows
      for (let r = 0; r < rows; r += 1) {
        const x1 = posX[r], y1 = posY[r]
        const x2 = posX[lastCol + r], y2 = posY[lastCol + r]
        data[cur] = x1; data[cur + 1] = y1 + halfWidth; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = x2; data[cur + 5] = y2 + halfWidth; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = x2; data[cur + 9] = y2 - halfWidth; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = x1; data[cur + 13] = y1 + halfWidth; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = x2; data[cur + 17] = y2 - halfWidth; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = x1; data[cur + 21] = y1 - halfWidth; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
    } else {
      for (let c = 0; c < cols; c += 1) {
        const base = c * rows
        for (let r = 0; r < rows - 1; r += 1) {
          const a = base + r
          const b = a + 1
          if (heat[a] >= 0.22 || heat[b] >= 0.22) continue
          const x1 = posX[a], y1 = posY[a], x2 = posX[b], y2 = posY[b]
          const dx = x2 - x1, dy = y2 - y1
          let ox = -halfWidth, oy = 0
          if (dx !== 0) {
            const inv = halfWidth / Math.sqrt(dx * dx + dy * dy)
            ox = -dy * inv
            oy = dx * inv
          }
          data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
          data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
          data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
          data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
          data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
          data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
          cur += 24; written += 1
        }
      }
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols - 1; c += 1) {
          const a = c * rows + r
          const b = a + rows
          if (heat[a] >= 0.22 || heat[b] >= 0.22) continue
          const x1 = posX[a], y1 = posY[a], x2 = posX[b], y2 = posY[b]
          const dx = x2 - x1, dy = y2 - y1
          let ox = 0, oy = halfWidth
          if (dy !== 0) {
            const inv = halfWidth / Math.sqrt(dx * dx + dy * dy)
            ox = -dy * inv
            oy = dx * inv
          }
          data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
          data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
          data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
          data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
          data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
          data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
          cur += 24; written += 1
        }
      }
    }
    void offX; void offY
    const verts = written * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += written * 2
    this.stats.segments += written
  }

  // Bulk direct-buffer emitter for the fine sub-grid (zero per-segment calls, zero sqrt!).
  emitGridFine(
    posX: Float32Array,
    posY: Float32Array,
    cols: number,
    rows: number,
    hasDisplacement: boolean,
    halfWidth: number,
    packedColor: number,
    alphaByte: number
  ): void {
    const maxSegs = hasDisplacement ? (cols - 1) * (rows - 1) * 2 : (cols - 1) + (rows - 1)
    const alpha = alphaByte * (1 / 255)
    if (this.instanced) {
      this.ensureInstanceCapacity(maxSegs)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const packed = (packedColor & 0xffffff) | INSTANCE_LINE_MODE
      let idx = this.instanceCount
      let written = 0
      if (!hasDisplacement) {
        const lastCol = (cols - 1) * rows
        for (let r = 0; r < rows - 1; r += 1) {
          const my = (posY[r] + posY[r + 1]) * 0.5
          const cur = idx * INSTANCE_WORDS
          instances[cur] = posX[r]; instances[cur + 1] = my
          instances[cur + 2] = posX[lastCol + r]; instances[cur + 3] = my
          instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
          idx += 1; written += 1
        }
        for (let c = 0; c < cols - 1; c += 1) {
          const base = c * rows
          const mx = (posX[base] + posX[base + rows]) * 0.5
          const cur = idx * INSTANCE_WORDS
          instances[cur] = mx; instances[cur + 1] = posY[base]
          instances[cur + 2] = mx; instances[cur + 3] = posY[base + rows - 1]
          instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
          idx += 1; written += 1
        }
      } else {
        for (let c = 0; c < cols - 1; c += 1) {
          const base = c * rows
          for (let r = 0; r < rows - 1; r += 1) {
            const i0 = base + r
            const i1 = i0 + 1
            const i2 = i0 + rows
            const i3 = i2 + 1
            let cur = idx * INSTANCE_WORDS
            instances[cur] = (posX[i0] + posX[i1]) * 0.5; instances[cur + 1] = (posY[i0] + posY[i1]) * 0.5
            instances[cur + 2] = (posX[i2] + posX[i3]) * 0.5; instances[cur + 3] = (posY[i2] + posY[i3]) * 0.5
            instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
            instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
            cur += INSTANCE_WORDS
            instances[cur] = (posX[i0] + posX[i2]) * 0.5; instances[cur + 1] = (posY[i0] + posY[i2]) * 0.5
            instances[cur + 2] = (posX[i1] + posX[i3]) * 0.5; instances[cur + 3] = (posY[i1] + posY[i3]) * 0.5
            instances[cur + 4] = halfWidth; instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
            instanceWords[cur + 8] = packed; instances[cur + 9] = alpha
            idx += 2; written += 2
          }
        }
      }
      this.instanceCount = idx
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      this.stats.segments += written
      return
    }

    this.ensureVertexCapacity(maxSegs * 6)
    const data = this.data
    const words = this.words
    const color = packedColor & 0xffffff
    let cur = this.vertexCount * VERTEX_WORDS
    let written = 0
    if (!hasDisplacement) {
      const lastCol = (cols - 1) * rows
      for (let r = 0; r < rows - 1; r += 1) {
        const my = (posY[r] + posY[r + 1]) * 0.5
        const x1 = posX[r], x2 = posX[lastCol + r]
        data[cur] = x1; data[cur + 1] = my + halfWidth; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = x2; data[cur + 5] = my + halfWidth; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = x2; data[cur + 9] = my - halfWidth; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = x1; data[cur + 13] = my + halfWidth; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = x2; data[cur + 17] = my - halfWidth; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = x1; data[cur + 21] = my - halfWidth; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
      for (let c = 0; c < cols - 1; c += 1) {
        const base = c * rows
        const mx = (posX[base] + posX[base + rows]) * 0.5
        const y1 = posY[base], y2 = posY[base + rows - 1]
        data[cur] = mx - halfWidth; data[cur + 1] = y1; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = mx - halfWidth; data[cur + 5] = y2; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = mx + halfWidth; data[cur + 9] = y2; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = mx - halfWidth; data[cur + 13] = y1; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = mx + halfWidth; data[cur + 17] = y2; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = mx + halfWidth; data[cur + 21] = y1; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
    } else {
      // Exact perpendicular normal on displaced fine sub-grid segments (fast axis shortcut when aligned).
      for (let c = 0; c < cols - 1; c += 1) {
        const base = c * rows
        for (let r = 0; r < rows - 1; r += 1) {
          const i0 = base + r
          const i1 = i0 + 1
          const i2 = i0 + rows
          const i3 = i2 + 1
          const hx1 = (posX[i0] + posX[i1]) * 0.5, hy1 = (posY[i0] + posY[i1]) * 0.5
          const hx2 = (posX[i2] + posX[i3]) * 0.5, hy2 = (posY[i2] + posY[i3]) * 0.5
          const hdx = hx2 - hx1, hdy = hy2 - hy1
          let hox = 0, hoy = halfWidth
          if (hdy !== 0) {
            const inv = halfWidth / Math.sqrt(hdx * hdx + hdy * hdy)
            hox = -hdy * inv
            hoy = hdx * inv
          }
          data[cur] = hx1 + hox; data[cur + 1] = hy1 + hoy; words[cur + 2] = color; data[cur + 3] = alpha
          data[cur + 4] = hx2 + hox; data[cur + 5] = hy2 + hoy; words[cur + 6] = color; data[cur + 7] = alpha
          data[cur + 8] = hx2 - hox; data[cur + 9] = hy2 - hoy; words[cur + 10] = color; data[cur + 11] = alpha
          data[cur + 12] = hx1 + hox; data[cur + 13] = hy1 + hoy; words[cur + 14] = color; data[cur + 15] = alpha
          data[cur + 16] = hx2 - hox; data[cur + 17] = hy2 - hoy; words[cur + 18] = color; data[cur + 19] = alpha
          data[cur + 20] = hx1 - hox; data[cur + 21] = hy1 - hoy; words[cur + 22] = color; data[cur + 23] = alpha
          cur += 24
          const vx1 = (posX[i0] + posX[i2]) * 0.5, vy1 = (posY[i0] + posY[i2]) * 0.5
          const vx2 = (posX[i1] + posX[i3]) * 0.5, vy2 = (posY[i1] + posY[i3]) * 0.5
          const vdx = vx2 - vx1, vdy = vy2 - vy1
          let vox = -halfWidth, voy = 0
          if (vdx !== 0) {
            const inv = halfWidth / Math.sqrt(vdx * vdx + vdy * vdy)
            vox = -vdy * inv
            voy = vdx * inv
          }
          data[cur] = vx1 + vox; data[cur + 1] = vy1 + voy; words[cur + 2] = color; data[cur + 3] = alpha
          data[cur + 4] = vx2 + vox; data[cur + 5] = vy2 + voy; words[cur + 6] = color; data[cur + 7] = alpha
          data[cur + 8] = vx2 - vox; data[cur + 9] = vy2 - voy; words[cur + 10] = color; data[cur + 11] = alpha
          data[cur + 12] = vx1 + vox; data[cur + 13] = vy1 + voy; words[cur + 14] = color; data[cur + 15] = alpha
          data[cur + 16] = vx2 - vox; data[cur + 17] = vy2 - voy; words[cur + 18] = color; data[cur + 19] = alpha
          data[cur + 20] = vx1 - vox; data[cur + 21] = vy1 - voy; words[cur + 22] = color; data[cur + 23] = alpha
          cur += 24
          written += 2
        }
      }
    }
    const verts = written * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += written * 2
    this.stats.segments += written
  }

  // Bulk direct-buffer emitter for heated neon grid energy waves (zero per-segment dispatch!).
  emitGridHeated(
    posX: Float32Array,
    posY: Float32Array,
    heat: Float32Array,
    heatR: Float32Array,
    heatG: Float32Array,
    heatB: Float32Array,
    cols: number,
    rows: number,
    baseR: number,
    baseG: number,
    baseB: number,
    edgeR: number,
    edgeG: number,
    edgeB: number
  ): void {
    const maxSegs = cols * (rows - 1) + rows * (cols - 1)
    const littleEndian = IS_LITTLE_ENDIAN
    if (this.instanced) {
      this.ensureInstanceCapacity(maxSegs)
      const instances = this.instances
      const instanceWords = this.instanceWords
      let idx = this.instanceCount
      let written = 0
      for (let c = 0; c < cols; c += 1) {
        const base = c * rows
        for (let r = 0; r < rows - 1; r += 1) {
          const a = base + r
          const b = a + 1
          const h = heat[a] > heat[b] ? heat[a] : heat[b]
          if (h < 0.08) continue
          const hr = (heatR[a] + heatR[b]) * 0.5
          const hg = (heatG[a] + heatG[b]) * 0.5
          const hb = (heatB[a] + heatB[b]) * 0.5
          const hasCol = hr + hg + hb > 12
          const blend = h * 1.05 > 1 ? 1 : h * 1.05
          const cr = (baseR + ((hasCol ? hr : edgeR) - baseR) * blend) | 0
          const cg = (baseG + ((hasCol ? hg : edgeG) - baseG) * blend) | 0
          const cb = (baseB + ((hasCol ? hb : edgeB) - baseB) * blend) | 0
          const cur = idx * INSTANCE_WORDS
          instances[cur] = posX[a]; instances[cur + 1] = posY[a]
          instances[cur + 2] = posX[b]; instances[cur + 3] = posY[b]
          instances[cur + 4] = (1.9 + blend * 2.3) * 0.5
          instances[cur + 5] = 0.12 + blend * 0.28
          instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = (littleEndian ? ((cr | (cg << 8) | (cb << 16)) >>> 0) : packRgb(cr, cg, cb)) | INSTANCE_NEON_MODE
          instances[cur + 9] = ((42 + blend * 126) | 0) * (1 / 255)
          idx += 1; written += 1
        }
      }
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols - 1; c += 1) {
          const a = c * rows + r
          const b = a + rows
          const h = heat[a] > heat[b] ? heat[a] : heat[b]
          if (h < 0.08) continue
          const hr = (heatR[a] + heatR[b]) * 0.5
          const hg = (heatG[a] + heatG[b]) * 0.5
          const hb = (heatB[a] + heatB[b]) * 0.5
          const hasCol = hr + hg + hb > 12
          const blend = h * 1.05 > 1 ? 1 : h * 1.05
          const cr = (baseR + ((hasCol ? hr : edgeR) - baseR) * blend) | 0
          const cg = (baseG + ((hasCol ? hg : edgeG) - baseG) * blend) | 0
          const cb = (baseB + ((hasCol ? hb : edgeB) - baseB) * blend) | 0
          const cur = idx * INSTANCE_WORDS
          instances[cur] = posX[a]; instances[cur + 1] = posY[a]
          instances[cur + 2] = posX[b]; instances[cur + 3] = posY[b]
          instances[cur + 4] = (1.9 + blend * 2.3) * 0.5
          instances[cur + 5] = 0.12 + blend * 0.28
          instances[cur + 6] = 0; instances[cur + 7] = 0
          instanceWords[cur + 8] = (littleEndian ? ((cr | (cg << 8) | (cb << 16)) >>> 0) : packRgb(cr, cg, cb)) | INSTANCE_NEON_MODE
          instances[cur + 9] = ((42 + blend * 126) | 0) * (1 / 255)
          idx += 1; written += 1
        }
      }
      this.instanceCount = idx
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      this.stats.segments += written
      return
    }

    this.ensureVertexCapacity(maxSegs * 6)
    const data = this.data
    const words = this.words
    let cur = this.vertexCount * VERTEX_WORDS
    let written = 0
    for (let c = 0; c < cols; c += 1) {
      const base = c * rows
      for (let r = 0; r < rows - 1; r += 1) {
        const a = base + r
        const b = a + 1
        const h = heat[a] > heat[b] ? heat[a] : heat[b]
        if (h < 0.08) continue
        const hr = (heatR[a] + heatR[b]) * 0.5
        const hg = (heatG[a] + heatG[b]) * 0.5
        const hb = (heatB[a] + heatB[b]) * 0.5
        const hasCol = hr + hg + hb > 12
        const blend = h * 1.05 > 1 ? 1 : h * 1.05
        const cr = (baseR + ((hasCol ? hr : edgeR) - baseR) * blend) | 0
        const cg = (baseG + ((hasCol ? hg : edgeG) - baseG) * blend) | 0
        const cb = (baseB + ((hasCol ? hb : edgeB) - baseB) * blend) | 0
        const color = littleEndian ? ((cr | (cg << 8) | (cb << 16)) >>> 0) : packRgb(cr, cg, cb)
        const alpha = ((42 + blend * 126) | 0) * (1 / 255)
        const w = (1.9 + blend * 2.3) * 0.34
        const half = (w > 1 ? w : 1) * 0.5
        const x1 = posX[a], y1 = posY[a], x2 = posX[b], y2 = posY[b]
        const dx = x2 - x1, dy = y2 - y1
        let ox = -half, oy = 0
        if (dx !== 0) {
          const inv = half / Math.sqrt(dx * dx + dy * dy)
          ox = -dy * inv
          oy = dx * inv
        }
        data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
    }
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols - 1; c += 1) {
        const a = c * rows + r
        const b = a + rows
        const h = heat[a] > heat[b] ? heat[a] : heat[b]
        if (h < 0.08) continue
        const hr = (heatR[a] + heatR[b]) * 0.5
        const hg = (heatG[a] + heatG[b]) * 0.5
        const hb = (heatB[a] + heatB[b]) * 0.5
        const hasCol = hr + hg + hb > 12
        const blend = h * 1.05 > 1 ? 1 : h * 1.05
        const cr = (baseR + ((hasCol ? hr : edgeR) - baseR) * blend) | 0
        const cg = (baseG + ((hasCol ? hg : edgeG) - baseG) * blend) | 0
        const cb = (baseB + ((hasCol ? hb : edgeB) - baseB) * blend) | 0
        const color = littleEndian ? ((cr | (cg << 8) | (cb << 16)) >>> 0) : packRgb(cr, cg, cb)
        const alpha = ((42 + blend * 126) | 0) * (1 / 255)
        const w = (1.9 + blend * 2.3) * 0.34
        const half = (w > 1 ? w : 1) * 0.5
        const x1 = posX[a], y1 = posY[a], x2 = posX[b], y2 = posY[b]
        const dx = x2 - x1, dy = y2 - y1
        let ox = 0, oy = half
        if (dy !== 0) {
          const inv = half / Math.sqrt(dx * dx + dy * dy)
          ox = -dy * inv
          oy = dx * inv
        }
        data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
        data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
        data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
        data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
        data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
        data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
        cur += 24; written += 1
      }
    }
    const verts = written * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += written * 2
    this.stats.segments += written
  }

  // Bulk starfield emitter: 1 quad per star in direct mode (5x fewer verts than 10-tri disc!), 1 orb instance in instanced mode.
  emitStars(
    stars: readonly { readonly x: number; readonly y: number; readonly size: number; readonly phase: number; readonly depth: number }[],
    width: number,
    height: number,
    eyeX: number,
    eyeY: number,
    time: number,
    packedColor: number,
    limit = stars.length
  ): void {
    // Keep stars between the screen plane and the recessed deck.
    const parallaxX = eyeX * 0.27
    const parallaxY = eyeY * 0.27
    const count = Math.min(stars.length, limit)
    if (count <= 0) return
    const hw = width * 0.5
    const hh = height * 0.5
    if (this.instanced) {
      this.ensureInstanceCapacity(count)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const packed = (packedColor & 0xffffff) | INSTANCE_ORB_MODE
      let idx = this.instanceCount
      for (let i = 0; i < count; i += 1) {
        const star = stars[i]
        const phRaw = time * (0.286 + star.depth * 0.159) + star.phase * 0.159155
        const ph = phRaw - Math.floor(phRaw)
        const twinkle = 0.45 + 0.55 * (ph < 0.5 ? ph * 2 : 2 - ph * 2)
        const alpha = (((38 + star.depth * 62) * twinkle) | 0) * (1 / 255)
        let sx = star.x * width + parallaxX * star.depth
        let sy = star.y * height + parallaxY * star.depth
        if (sx < -hw) sx += width
        else if (sx > hw) sx -= width
        if (sy < -hh) sy += height
        else if (sy > hh) sy -= height
        const cur = idx * INSTANCE_WORDS
        instances[cur] = sx; instances[cur + 1] = sy
        instances[cur + 2] = star.size * 2.2
        instances[cur + 3] = star.depth > 0.7 ? 0.3 : 0
        instances[cur + 4] = 0.85
        instances[cur + 5] = 0; instances[cur + 6] = 0; instances[cur + 7] = 0
        instanceWords[cur + 8] = packed
        instances[cur + 9] = alpha
        idx += 1
      }
      this.instanceCount = idx
      this.stats.fills += count
      const verts = count * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += count * 2
      return
    }
    this.ensureVertexCapacity(count * 6)
    const data = this.data
    const words = this.words
    const color = packedColor & 0xffffff
    let cur = this.vertexCount * VERTEX_WORDS
    for (let i = 0; i < count; i += 1) {
      const star = stars[i]
      const phRaw = time * (0.286 + star.depth * 0.159) + star.phase * 0.159155
      const ph = phRaw - Math.floor(phRaw)
      const twinkle = 0.45 + 0.55 * (ph < 0.5 ? ph * 2 : 2 - ph * 2)
      const alpha = (((38 + star.depth * 62) * twinkle) | 0) * (1 / 255)
      let sx = star.x * width + parallaxX * star.depth
      let sy = star.y * height + parallaxY * star.depth
      if (sx < -hw) sx += width
      else if (sx > hw) sx -= width
      if (sy < -hh) sy += height
      else if (sy > hh) sy -= height
      const r = star.size * 0.95
      data[cur] = sx - r; data[cur + 1] = sy - r; words[cur + 2] = color; data[cur + 3] = alpha
      data[cur + 4] = sx + r; data[cur + 5] = sy - r; words[cur + 6] = color; data[cur + 7] = alpha
      data[cur + 8] = sx + r; data[cur + 9] = sy + r; words[cur + 10] = color; data[cur + 11] = alpha
      data[cur + 12] = sx - r; data[cur + 13] = sy - r; words[cur + 14] = color; data[cur + 15] = alpha
      data[cur + 16] = sx + r; data[cur + 17] = sy + r; words[cur + 18] = color; data[cur + 19] = alpha
      data[cur + 20] = sx - r; data[cur + 21] = sy + r; words[cur + 22] = color; data[cur + 23] = alpha
      cur += 24
    }
    this.stats.fills += count
    const verts = count * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += count * 2
  }

  // Bulk emitter for standard 'bullet' projectiles: zero per-bullet dispatch, 100% identical geometry.
  emitStandardBullets(
    bullets: readonly { readonly kind: string; readonly source?: string; readonly x: number; readonly y: number; readonly vx: number; readonly vy: number; readonly angle: number }[],
    tail: number,
    width: number,
    playerPacked: number,
    allyPacked: number,
    alphaByte: number,
    coreMix: number,
    onSpecial: (bullet: any) => void
  ): void {
    const len = bullets.length
    if (len === 0) return
    const alpha = alphaByte * (1 / 255)
    if (this.instanced) {
      this.ensureInstanceCapacity(len)
      let instances = this.instances
      let instanceWords = this.instanceWords
      const hw = width * 0.5 > 0.5 ? width * 0.5 : 0.5
      const pColor = (playerPacked & 0xffffff) | INSTANCE_SPARK_MODE
      const aColor = (allyPacked & 0xffffff) | INSTANCE_SPARK_MODE
      let idx = this.instanceCount
      let written = 0
      for (let i = 0; i < len; i += 1) {
        const b = bullets[i]
        if (b.kind !== 'bullet') {
          this.instanceCount = idx
          if (written > 0) {
            const verts = written * 6
            this.vertexCount += verts
            this.stats.vertices += verts
            this.stats.triangles += written * 2
            this.stats.segments += written
            written = 0
          }
          onSpecial(b)
          this.ensureInstanceCapacity(len - i)
          instances = this.instances
          instanceWords = this.instanceWords
          idx = this.instanceCount
          continue
        }
        const speedSq = b.vx * b.vx + b.vy * b.vy
        let fx: number, fy: number
        if (speedSq > 1) {
          const inv = 1 / Math.sqrt(speedSq)
          fx = b.vx * inv
          fy = b.vy * inv
        } else {
          fx = Math.cos(b.angle)
          fy = Math.sin(b.angle)
        }
        const cur = idx * INSTANCE_WORDS
        instances[cur] = b.x + fx * 3
        instances[cur + 1] = b.y + fy * 3
        instances[cur + 2] = b.x - fx * tail
        instances[cur + 3] = b.y - fy * tail
        instances[cur + 4] = hw
        instances[cur + 5] = coreMix
        instances[cur + 6] = 0
        instances[cur + 7] = 0
        instanceWords[cur + 8] = b.source === 'ally' ? aColor : pColor
        instances[cur + 9] = alpha
        idx += 1
        written += 1
      }
      this.instanceCount = idx
      if (written > 0) {
        const verts = written * 6
        this.vertexCount += verts
        this.stats.vertices += verts
        this.stats.triangles += written * 2
        this.stats.segments += written
      }
      return
    }
    this.ensureVertexCapacity(len * 6)
    let data = this.data
    let words = this.words
    const w = width * 0.35
    const half = (w > 0.8 ? w : 0.8) * 0.5
    const pColor = playerPacked & 0xffffff
    const aColor = allyPacked & 0xffffff
    let cur = this.vertexCount * VERTEX_WORDS
    let written = 0
    for (let i = 0; i < len; i += 1) {
      const b = bullets[i]
      if (b.kind !== 'bullet') {
        if (written > 0) {
          const verts = written * 6
          this.vertexCount += verts
          this.stats.vertices += verts
          this.stats.triangles += written * 2
          this.stats.segments += written
          written = 0
        }
        onSpecial(b)
        this.ensureVertexCapacity((len - i) * 6)
        data = this.data
        words = this.words
        cur = this.vertexCount * VERTEX_WORDS
        continue
      }
      const speedSq = b.vx * b.vx + b.vy * b.vy
      let fx: number, fy: number
      if (speedSq > 1) {
        const inv = 1 / Math.sqrt(speedSq)
        fx = b.vx * inv
        fy = b.vy * inv
      } else {
        fx = Math.cos(b.angle)
        fy = Math.sin(b.angle)
      }
      const hx = b.x + fx * 3, hy = b.y + fy * 3
      const tx = b.x - fx * tail, ty = b.y - fy * tail
      const ox = fy * half, oy = -fx * half
      const color = b.source === 'ally' ? aColor : pColor
      data[cur] = hx + ox; data[cur + 1] = hy + oy; words[cur + 2] = color; data[cur + 3] = alpha
      data[cur + 4] = tx + ox; data[cur + 5] = ty + oy; words[cur + 6] = color; data[cur + 7] = alpha
      data[cur + 8] = tx - ox; data[cur + 9] = ty - oy; words[cur + 10] = color; data[cur + 11] = alpha
      data[cur + 12] = hx + ox; data[cur + 13] = hy + oy; words[cur + 14] = color; data[cur + 15] = alpha
      data[cur + 16] = tx - ox; data[cur + 17] = ty - oy; words[cur + 18] = color; data[cur + 19] = alpha
      data[cur + 20] = hx - ox; data[cur + 21] = hy - oy; words[cur + 22] = color; data[cur + 23] = alpha
      cur += 24
      written += 1
    }
    if (written > 0) {
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      this.stats.segments += written
    }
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
    const count = points.length >> 1
    if (count < 2) return
    const edges = closed && count >= 3 ? count : count - 1
    if (this.instanced) {
      this.ensureInstanceCapacity(edges)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let idx = this.instanceCount
      let written = 0
      for (let i = 0; i < edges; i += 1) {
        const next = i + 1 < count ? i + 1 : 0
        const x1 = points[i * 2]
        const y1 = points[i * 2 + 1]
        const x2 = points[next * 2]
        const y2 = points[next * 2 + 1]
        const dx = x2 - x1
        const dy = y2 - y1
        if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) continue
        const cursor = idx * INSTANCE_WORDS
        instances[cursor] = x1
        instances[cursor + 1] = y1
        instances[cursor + 2] = x2
        instances[cursor + 3] = y2
        instances[cursor + 4] = hw
        instances[cursor + 5] = coreMix
        instances[cursor + 6] = 0
        instances[cursor + 7] = 0
        instanceWords[cursor + 8] = packed
        instances[cursor + 9] = alpha
        idx += 1
        written += 1
      }
      this.instanceCount = idx
      this.stats.segments += written
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      return
    }
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    this.ensureVertexCapacity(edges * 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let c = this.vertexCount * VERTEX_WORDS
    let written = 0
    for (let i = 0; i < edges; i += 1) {
      const next = i + 1 < count ? i + 1 : 0
      const x1 = points[i * 2]
      const y1 = points[i * 2 + 1]
      const x2 = points[next * 2]
      const y2 = points[next * 2 + 1]
      const dx = x2 - x1
      const dy = y2 - y1
      const lenSq = dx * dx + dy * dy
      if (lenSq < MIN_SEGMENT_LENGTH_SQUARED) continue
      const invLen = half / Math.sqrt(lenSq)
      const offsetX = -dy * invLen
      const offsetY = dx * invLen
      const ax = x1 + offsetX
      const ay = y1 + offsetY
      const bx = x2 + offsetX
      const by = y2 + offsetY
      const cx = x2 - offsetX
      const cy = y2 - offsetY
      const ex = x1 - offsetX
      const ey = y1 - offsetY
      data[c] = ax; data[c + 1] = ay; words[c + 2] = color; data[c + 3] = alpha
      data[c + 4] = bx; data[c + 5] = by; words[c + 6] = color; data[c + 7] = alpha
      data[c + 8] = cx; data[c + 9] = cy; words[c + 10] = color; data[c + 11] = alpha
      data[c + 12] = ax; data[c + 13] = ay; words[c + 14] = color; data[c + 15] = alpha
      data[c + 16] = cx; data[c + 17] = cy; words[c + 18] = color; data[c + 19] = alpha
      data[c + 20] = ex; data[c + 21] = ey; words[c + 22] = color; data[c + 23] = alpha
      c += 24
      written += 1
    }
    const verts = written * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += written * 2
    this.stats.segments += written
  }

  neonPolygon(points: readonly number[], x = 0, y = 0, scale = 1, rotation = 0, coreMix = 0.72): void {
    const count = points.length >> 1
    if (count < 2) return
    const cos = Math.cos(rotation) * scale
    const sin = Math.sin(rotation) * scale
    let polyX = this.scratchPolyX
    let polyY = this.scratchPolyY
    if (polyX.length < count) {
      polyX = this.scratchPolyX = new Float64Array(Math.max(count, polyX.length * 2))
      polyY = this.scratchPolyY = new Float64Array(polyX.length)
    }
    for (let index = 0; index < count; index += 1) {
      const px = points[index * 2]
      const py = points[index * 2 + 1]
      polyX[index] = x + px * cos - py * sin
      polyY[index] = y + px * sin + py * cos
    }
    if (this.instanced) {
      this.ensureInstanceCapacity(count)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let idx = this.instanceCount
      let written = 0
      for (let index = 0; index < count; index += 1) {
        const next = index + 1 < count ? index + 1 : 0
        const x1 = polyX[index]
        const y1 = polyY[index]
        const x2 = polyX[next]
        const y2 = polyY[next]
        const dx = x2 - x1
        const dy = y2 - y1
        if (dx * dx + dy * dy < MIN_SEGMENT_LENGTH_SQUARED) continue
        const cursor = idx * INSTANCE_WORDS
        instances[cursor] = x1
        instances[cursor + 1] = y1
        instances[cursor + 2] = x2
        instances[cursor + 3] = y2
        instances[cursor + 4] = hw
        instances[cursor + 5] = coreMix
        instances[cursor + 6] = 0
        instances[cursor + 7] = 0
        instanceWords[cursor + 8] = packed
        instances[cursor + 9] = alpha
        idx += 1
        written += 1
      }
      this.instanceCount = idx
      this.stats.segments += written
      const verts = written * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += written * 2
      return
    }
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    this.ensureVertexCapacity(count * 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let c = this.vertexCount * VERTEX_WORDS
    let written = 0
    for (let index = 0; index < count; index += 1) {
      const next = index + 1 < count ? index + 1 : 0
      const x1 = polyX[index]
      const y1 = polyY[index]
      const x2 = polyX[next]
      const y2 = polyY[next]
      const dx = x2 - x1
      const dy = y2 - y1
      const lenSq = dx * dx + dy * dy
      if (lenSq < MIN_SEGMENT_LENGTH_SQUARED) continue
      const invLen = half / Math.sqrt(lenSq)
      const offsetX = -dy * invLen
      const offsetY = dx * invLen
      const ax = x1 + offsetX
      const ay = y1 + offsetY
      const bx = x2 + offsetX
      const by = y2 + offsetY
      const cx = x2 - offsetX
      const cy = y2 - offsetY
      const ex = x1 - offsetX
      const ey = y1 - offsetY
      data[c] = ax; data[c + 1] = ay; words[c + 2] = color; data[c + 3] = alpha
      data[c + 4] = bx; data[c + 5] = by; words[c + 6] = color; data[c + 7] = alpha
      data[c + 8] = cx; data[c + 9] = cy; words[c + 10] = color; data[c + 11] = alpha
      data[c + 12] = ax; data[c + 13] = ay; words[c + 14] = color; data[c + 15] = alpha
      data[c + 16] = cx; data[c + 17] = cy; words[c + 18] = color; data[c + 19] = alpha
      data[c + 20] = ex; data[c + 21] = ey; words[c + 22] = color; data[c + 23] = alpha
      c += 24
      written += 1
    }
    const verts = written * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += written * 2
    this.stats.segments += written
  }

  disc(x: number, y: number, radius: number, quality = 10): void {
    this.stats.fills += 1
    if (!(quality > 0)) return
    const points = circlePoints(quality)
    const count = Math.ceil(quality)
    if (this.instanced) {
      this.pushFan(x, y, radius, points, count)
      return
    }
    this.ensureVertexCapacity(count * 3)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let c = this.vertexCount * VERTEX_WORDS
    for (let index = 0; index < quality; index += 1) {
      const offset = index * 2
      data[c] = x; data[c + 1] = y; words[c + 2] = color; data[c + 3] = alpha
      data[c + 4] = x + points[offset] * radius; data[c + 5] = y + points[offset + 1] * radius; words[c + 6] = color; data[c + 7] = alpha
      data[c + 8] = x + points[offset + 2] * radius; data[c + 9] = y + points[offset + 3] * radius; words[c + 10] = color; data[c + 11] = alpha
      c += 12
    }
    const verts = Math.ceil(quality) * 3
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += Math.ceil(quality)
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
    if (span < 0.0001 || radius <= 0.05) return
    const segments = Math.max(2, Math.min(this.circleQuality(radius), Math.ceil(span * (28 / (Math.PI * 2)))))
    const step = (endAngle - startAngle) / segments
    const cosStep = Math.cos(step)
    const sinStep = Math.sin(step)
    let cos = Math.cos(startAngle)
    let sin = Math.sin(startAngle)
    if (this.instanced) {
      this.ensureInstanceCapacity(segments)
      const instances = this.instances
      const instanceWords = this.instanceWords
      const hw = this.lineWidth * 0.5
      const packed = this.color | INSTANCE_NEON_MODE
      const alpha = this.alpha
      let cur = this.instanceCount * INSTANCE_WORDS
      for (let index = 0; index < segments; index += 1) {
        const nextCos = cos * cosStep - sin * sinStep
        const nextSin = sin * cosStep + cos * sinStep
        instances[cur] = x + cos * radius
        instances[cur + 1] = y + sin * radius
        instances[cur + 2] = x + nextCos * radius
        instances[cur + 3] = y + nextSin * radius
        instances[cur + 4] = hw
        instances[cur + 5] = coreMix
        instances[cur + 6] = 0
        instances[cur + 7] = 0
        instanceWords[cur + 8] = packed
        instances[cur + 9] = alpha
        cur += INSTANCE_WORDS
        cos = nextCos
        sin = nextSin
      }
      this.instanceCount += segments
      const verts = segments * 6
      this.vertexCount += verts
      this.stats.vertices += verts
      this.stats.triangles += segments * 2
      this.stats.segments += segments
      return
    }
    // Every chord of a uniform circular arc has identical length: 2 * r * |sin(step / 2)| -> zero Math.sqrt!
    const w = this.lineWidth * 0.34
    const half = (w > 1 ? w : 1) * 0.5
    const chordLen = 2 * radius * Math.abs(Math.sin(step * 0.5))
    if (chordLen < 0.0001) return
    const invLen = half / chordLen
    this.ensureVertexCapacity(segments * 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    let cur = this.vertexCount * VERTEX_WORDS
    for (let index = 0; index < segments; index += 1) {
      const nextCos = cos * cosStep - sin * sinStep
      const nextSin = sin * cosStep + cos * sinStep
      const x1 = x + cos * radius
      const y1 = y + sin * radius
      const x2 = x + nextCos * radius
      const y2 = y + nextSin * radius
      const ox = -(y2 - y1) * invLen
      const oy = (x2 - x1) * invLen
      data[cur] = x1 + ox; data[cur + 1] = y1 + oy; words[cur + 2] = color; data[cur + 3] = alpha
      data[cur + 4] = x2 + ox; data[cur + 5] = y2 + oy; words[cur + 6] = color; data[cur + 7] = alpha
      data[cur + 8] = x2 - ox; data[cur + 9] = y2 - oy; words[cur + 10] = color; data[cur + 11] = alpha
      data[cur + 12] = x1 + ox; data[cur + 13] = y1 + oy; words[cur + 14] = color; data[cur + 15] = alpha
      data[cur + 16] = x2 - ox; data[cur + 17] = y2 - oy; words[cur + 18] = color; data[cur + 19] = alpha
      data[cur + 20] = x1 - ox; data[cur + 21] = y1 - oy; words[cur + 22] = color; data[cur + 23] = alpha
      cur += 24
      cos = nextCos
      sin = nextSin
    }
    const verts = segments * 6
    this.vertexCount += verts
    this.stats.vertices += verts
    this.stats.triangles += segments * 2
    this.stats.segments += segments
  }

  polygon(points: readonly number[], x = 0, y = 0, scale = 1, rotation = 0, fill = true, stroke = true): void {
    const count = points.length >> 1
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
    const count = points.length >> 1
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
    if (this.vertexCount + 6 > this.vertexCapacity) this.growTo(this.vertexCount + 6)
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    const c = this.vertexCount * VERTEX_WORDS
    data[c] = x; data[c + 1] = y; words[c + 2] = color; data[c + 3] = alpha
    data[c + 4] = right; data[c + 5] = y; words[c + 6] = color; data[c + 7] = alpha
    data[c + 8] = right; data[c + 9] = bottom; words[c + 10] = color; data[c + 11] = alpha
    data[c + 12] = x; data[c + 13] = y; words[c + 14] = color; data[c + 15] = alpha
    data[c + 16] = right; data[c + 17] = bottom; words[c + 18] = color; data[c + 19] = alpha
    data[c + 20] = x; data[c + 21] = bottom; words[c + 22] = color; data[c + 23] = alpha
    this.vertexCount += 6
    this.stats.vertices += 6
    this.stats.triangles += 2
  }

  triangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
    if (this.instanced) {
      this.pushRecord(x1, y1, x2, y2, x3, y3, x3, y3, this.color | INSTANCE_QUAD_MODE)
      this.countExpanded(3, 1)
      return
    }
    if (this.vertexCount + 3 > this.vertexCapacity) this.growTo(this.vertexCount + 3)
    const c = this.vertexCount * VERTEX_WORDS
    const data = this.data
    const words = this.words
    const color = this.color
    const alpha = this.alpha
    data[c] = x1; data[c + 1] = y1; words[c + 2] = color; data[c + 3] = alpha
    data[c + 4] = x2; data[c + 5] = y2; words[c + 6] = color; data[c + 7] = alpha
    data[c + 8] = x3; data[c + 9] = y3; words[c + 10] = color; data[c + 11] = alpha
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
    if (this.instanceCount >= this.instanceCapacity) this.growInstancesTo(this.instanceCount + 1)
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
    const records = (count + 1) >> 1
    this.ensureInstanceCapacity(records)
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
    const records = (count + 1) >> 1
    this.ensureInstanceCapacity(records)
    for (let index = 0; index < count; index += 2) {
      const next = (index + 1) % count
      const paired = index + 2 < count
      const third = paired ? index + 2 : next
      this.pushRecord(centerX, centerY, polyX[index], polyY[index], polyX[next], polyY[next], polyX[third], polyY[third], this.color | INSTANCE_QUAD_MODE)
    }
    this.countExpanded(count * 3, count)
  }

  private growTo(requiredVertices: number): void {
    this.stats.grows += 1
    const next = new Float32Array(Math.max(this.data.length * 2, requiredVertices * VERTEX_WORDS))
    new Uint32Array(next.buffer).set(this.words)
    this.data = next
    this.words = new Uint32Array(next.buffer)
    this.vertexCapacity = next.length / VERTEX_WORDS
  }

  private growInstancesTo(requiredInstances: number): void {
    this.stats.grows += 1
    const next = new Float32Array(Math.max(this.instances.length * 2, requiredInstances * INSTANCE_WORDS))
    const nextWords = new Uint32Array(next.buffer)
    nextWords.set(this.instanceWords.subarray(0, this.instanceCount * INSTANCE_WORDS))
    this.instances = next
    this.instanceWords = nextWords
    this.instanceCapacity = next.length / INSTANCE_WORDS
  }

  private circleQuality(radius: number): number {
    return Math.max(10, Math.min(30, Math.round(radius * 0.9)))
  }
}
