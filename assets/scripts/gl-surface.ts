// Thin WebGL 1.0 surface for the standalone renderer. Supports two render paths:
//  - Full HDR Post-Process Pipeline (all real WebGL 1.0 devices / WeChat / browsers):
//      1. World pass -> native pixel grid (with subtle 2.5D perspective & zoom)
//      2. Phosphor Persistence pass -> half-res ping-pong Trail FBO (CRT neon ribbons!)
//      3. Two-level Pyramid Gaussian Bloom (1/4 + 1/8 res) fed directly from Trail FBO
//      4. Final Composite with Gravitational Lensing / Shockwave UV Refraction,
//         chromatic prism edge, vignette, and ACES filmic tone mapping
//      5. Nearest-neighbour presentation, then full-resolution text and friend overlays
//  - Lightweight Fallback (single-texture mocks or FBO-constrained GPUs):
//      Direct world draw + two-level additive bloom + HUD.

import { ARENA_FRAGMENT_SOURCE } from './arena-depth.ts'
import { PaintingLayer, PAINTING_FRAGMENT_SOURCE } from './painting-layer.ts'
import type { Painting, SceneryFrame } from './scenery.ts'
import { ACID_FRAGMENT_SOURCE } from './acid-art.ts'
import type { ArenaDepth } from './arena-depth.ts'
import type { TextLabel } from './text-surface.ts'
import { INSTANCE_CORNER_INDICES, INSTANCE_CORNER_VERTICES, INSTANCE_STRIDE_BYTES, INSTANCE_WORDS, VERTEX_WORDS, VERTEX_STRIDE_BYTES } from './renderer.ts'
import type { DrawBatch, VectorRenderer } from './renderer.ts'
import { TITLE_GLOW } from './design-tokens.ts'
import type { ImageOverlay } from './social.ts'
import { FLEET_WIDTH, FLEET_HEIGHT, FLEET_STRIDE, fleetPixels, type AircraftLayer } from './aircraft.ts'
import { tintOf } from './color.ts'
import {
  BLOOM_FRAGMENT_SOURCE,
  BLUR_FRAGMENT_SOURCE,
  HDR_FINAL_FRAGMENT_SOURCE,
  INSTANCE_FRAGMENT_SOURCE,
  INSTANCE_VERTEX_SOURCE,
  POST_VERTEX_SOURCE,
  TEXT_FRAGMENT_SOURCE,
  TEXT_VERTEX_SOURCE,
  TRAIL_DECAY_FRAGMENT_SOURCE,
  WORLD_FRAGMENT_SOURCE,
  WORLD_VERTEX_SOURCE,
  linkProgram as link
} from './gl-shaders.ts'

const TEXT_VERTICES = new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, -1, 1, 0, 1, 1, 1, 1, -1, 1, 0, 1])
const POST_VERTICES = new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1])
const INSTANCE_CORNERS = new Float32Array(INSTANCE_CORNER_VERTICES)
const INSTANCE_INDICES = new Uint16Array(INSTANCE_CORNER_INDICES)
const BLOOM_MAX_DIMENSION = 384
const TRAIL_MAX_DIMENSION = 512

interface InstancedArraysExtension {
  vertexAttribDivisorANGLE(index: number, divisor: number): void
  drawElementsInstancedANGLE(mode: number, count: number, type: number, offset: number, instances: number): void
}

export interface FrameCamera {
  readonly halfWidth: number
  readonly halfHeight: number
  readonly offsetX: number
  readonly offsetY: number
}

// Up to 4 screen-space UV refraction lenses (uvX, uvY, radiusUv, strength).
// Positive strength = expanding shockwave ripple; negative = Black Hole lensing.
export interface DistortionLens {
  uvX: number
  uvY: number
  radiusUv: number
  strength: number
}

export interface FrameOptions {
  readonly camera: FrameCamera
  readonly background: readonly [number, number, number]
  readonly depth?: ArenaDepth
  readonly acid?: { time: number; fade: number }
  readonly scenery?: SceneryFrame
  readonly upcoming?: 'neon' | 'stardust' | 'acid'
  readonly bloomIntensity?: number
  readonly bloomWide?: boolean
  readonly bloomChroma?: number
  readonly trailDecay?: number
  readonly trailStrength?: number
  readonly trailShiftX?: number
  readonly trailShiftY?: number
  readonly lenses?: readonly DistortionLens[]
  readonly overlays?: readonly ImageOverlay[]
  readonly aircraft?: AircraftLayer
  readonly ink?: boolean
  readonly pixelColumns?: number
}

interface OverlayTexture {
  readonly texture: WebGLTexture
  revision: number
}

const GLOW_CYAN = tintOf(TITLE_GLOW.cyan)
const GLOW_MAGENTA = tintOf(TITLE_GLOW.magenta)

interface GlCanvas {
  width: number
  height: number
  getContext(type: string, options?: WebGLContextAttributes): WebGLRenderingContext | null
  addEventListener?(type: string, listener: (event: Event) => void): void
  removeEventListener?(type: string, listener: (event: Event) => void): void
}

interface InstanceResources {
  readonly program: WebGLProgram
  readonly corner: number
  readonly geometry: number
  readonly extra: number
  readonly color: number
  readonly alpha: number
  readonly half: WebGLUniformLocation | null
  readonly offset: WebGLUniformLocation | null
  readonly ink: WebGLUniformLocation | null
  readonly buffer: WebGLBuffer
  readonly cornerBuffer: WebGLBuffer
  readonly indexBuffer: WebGLBuffer
}

interface BackgroundResources {
  readonly program: WebGLProgram
  readonly position: number
  readonly view: WebGLUniformLocation | null
  readonly shaft: WebGLUniformLocation | null
  readonly pilot: WebGLUniformLocation | null
  readonly base: WebGLUniformLocation | null
  readonly light: WebGLUniformLocation | null
  readonly acid: WebGLUniformLocation | null
  readonly beacon: WebGLUniformLocation | null
  readonly radiance: WebGLUniformLocation | null
  readonly painting: WebGLUniformLocation | null
}

interface GlResources {
  depth?: BackgroundResources | null
  acid?: BackgroundResources | null
  scenery?: BackgroundResources | null
  readonly worldProgram: WebGLProgram
  readonly worldPosition: number
  readonly worldColor: number
  readonly worldAlpha: number
  readonly worldHalf: WebGLUniformLocation | null
  readonly worldOffset: WebGLUniformLocation | null
  readonly worldInk: WebGLUniformLocation | null
  readonly worldBuffer: WebGLBuffer
  readonly instance: InstanceResources | null
  readonly textProgram: WebGLProgram
  readonly textPosition: number
  readonly textUv: number
  readonly textLight: number
  readonly skyPool: WebGLUniformLocation | null
  readonly skyColor: WebGLUniformLocation | null
  readonly textRect: WebGLUniformLocation | null
  readonly textHalf: WebGLUniformLocation | null
  readonly textSampler: WebGLUniformLocation | null
  readonly textTint: WebGLUniformLocation | null
  readonly textBuffer: WebGLBuffer
}

interface LabelTexture {
  readonly texture: WebGLTexture
  uploadedRevision: number
}

interface BloomTarget {
  readonly texture: WebGLTexture
  readonly framebuffer: WebGLFramebuffer
}

interface HdrPipelineResources {
  readonly trailProgram: WebGLProgram
  readonly trailPosition: number
  readonly trailSampler: WebGLUniformLocation | null
  readonly trailDecay: WebGLUniformLocation | null
  readonly trailShift: WebGLUniformLocation | null
  readonly finalProgram: WebGLProgram
  readonly finalPosition: number
  readonly finalScene: WebGLUniformLocation | null
  readonly finalTrail: WebGLUniformLocation | null
  readonly finalBloomTight: WebGLUniformLocation | null
  readonly finalBloomWide: WebGLUniformLocation | null
  readonly finalIntensity: WebGLUniformLocation | null
  readonly finalChroma: WebGLUniformLocation | null
  readonly finalTrailStrength: WebGLUniformLocation | null
  readonly finalAspect: WebGLUniformLocation | null
  readonly finalWaves: readonly (WebGLUniformLocation | null)[]
  readonly scene: BloomTarget
  trailPrev: BloomTarget
  trailCurr: BloomTarget
  sceneWidth: number
  sceneHeight: number
  trailWidth: number
  trailHeight: number
  trailCleared: boolean
}

interface BloomResources {
  readonly blurProgram: WebGLProgram
  readonly blurPosition: number
  readonly blurSampler: WebGLUniformLocation | null
  readonly blurStep: WebGLUniformLocation | null
  readonly compositeProgram: WebGLProgram
  readonly compositePosition: number
  readonly compositeSampler: WebGLUniformLocation | null
  readonly compositeIntensity: WebGLUniformLocation | null
  readonly compositeChroma: WebGLUniformLocation | null
  readonly quadBuffer: WebGLBuffer
  readonly first: BloomTarget
  readonly second: BloomTarget
  wideFirst: BloomTarget | null
  wideSecond: BloomTarget | null
  // undefined defers creation until a wide pass, null records a failed probe.
  hdr: HdrPipelineResources | null | undefined
  width: number
  height: number
  wideWidth: number
  wideHeight: number
}

class TargetAllocationError extends Error {}

export class GlSurface {
  private readonly gl: WebGLRenderingContext
  private readonly canvas: GlCanvas
  private readonly hasContextEvents: boolean
  private resources: GlResources | null = null
  private readonly textures = new Map<TextLabel, LabelTexture>()
  private readonly overlayTextures = new Map<ImageOverlay, OverlayTexture>()
  private lastLabelsRef: readonly TextLabel[] | null = null
  private lastLabelsCount = -1
  private uploadedBytes = 0
  private uploadedInstanceBytes = 0
  private fleetUnavailable = false
  private fleet: { texture: WebGLTexture; buffer: WebGLBuffer; capacity: number } | null = null
  private landscapes?: PaintingLayer
  private readonly skyLight = { x: 0, y: 0, scaleX: 0, scaleY: 0, red: 0, green: 0, blue: 0, power: 0 }
  private readonly createImage?: () => HTMLImageElement
  private ink = false
  private pixelTarget?: BloomTarget
  private pixelTargetFailed = false
  private pixelActive = false
  private pixelWidth = 0
  private pixelHeight = 0
  private instancing: InstancedArraysExtension | null = null
  private contextLost = false
  private disposed = false
  private bloom: BloomResources | null = null
  private bloomUnavailable = false
  private readonly frameCamera: { halfWidth: number; halfHeight: number; offsetX: number; offsetY: number } = { halfWidth: 1, halfHeight: 1, offsetX: 0, offsetY: 0 }

  get available(): boolean {
    return !this.disposed && (this.hasContextEvents ? !this.contextLost : !this.gl.isContextLost())
  }

  get instanced(): boolean {
    return this.instancing !== null && this.resources?.instance !== null && this.resources !== null
  }

  get hdrEnabled(): boolean {
    return this.bloom?.hdr !== null && this.bloom?.hdr !== undefined
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault()
    this.invalidateContext()
  }

  private readonly onContextRestored = (): void => {
    if (this.disposed || !this.contextLost || this.gl.isContextLost()) return
    try {
      this.resources = this.createResources()
      this.contextLost = false
    } catch {
      this.resources = null
      this.contextLost = true
    }
  }

  constructor(canvas: unknown, createImage?: () => HTMLImageElement) {
    this.createImage = createImage
    const glCanvas = canvas as GlCanvas | null
    if (!glCanvas || typeof glCanvas.getContext !== 'function') throw new Error('WebGL requires a canvas')
    const gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false })
    if (!gl) throw new Error('WebGL is unavailable on this device')
    this.gl = gl
    this.canvas = glCanvas
    this.hasContextEvents = typeof glCanvas.addEventListener === 'function'
    this.resources = this.createResources()
    glCanvas.addEventListener?.('webglcontextlost', this.onContextLost)
    glCanvas.addEventListener?.('webglcontextrestored', this.onContextRestored)
  }

  private invalidateContext(): void {
    if (this.disposed || this.contextLost) return
    this.contextLost = true
    this.resources = null
    this.landscapes = undefined
    this.pixelTarget = undefined
    this.pixelTargetFailed = this.pixelActive = false
    this.fleet = null
    this.fleetUnavailable = false
    this.bloom = null
    this.bloomUnavailable = false
    this.textures.clear()
    this.overlayTextures.clear()
    this.lastLabelsRef = null
    this.lastLabelsCount = -1
    this.uploadedBytes = 0
    this.uploadedInstanceBytes = 0
    this.instancing = null
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener?.('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener?.('webglcontextrestored', this.onContextRestored)
    if (this.fleet) {
      this.gl.deleteTexture(this.fleet.texture)
      this.gl.deleteBuffer(this.fleet.buffer)
      this.fleet = null
    }
    if (this.pixelTarget) this.deleteBloomTarget(this.pixelTarget)
    this.pixelTarget = undefined
    this.landscapes?.select()
    this.landscapes = undefined
    if (this.resources) {
      if (this.resources.scenery) this.gl.deleteProgram(this.resources.scenery.program)
      if (this.resources.depth) this.gl.deleteProgram(this.resources.depth.program)
      if (this.resources.acid) this.gl.deleteProgram(this.resources.acid.program)
      this.gl.deleteProgram(this.resources.worldProgram)
      this.gl.deleteProgram(this.resources.textProgram)
      this.gl.deleteBuffer(this.resources.worldBuffer)
      this.gl.deleteBuffer(this.resources.textBuffer)
      this.deleteInstanceResources(this.resources.instance)
    }
    for (const entry of this.textures.values()) this.gl.deleteTexture(entry.texture)
    for (const entry of this.overlayTextures.values()) this.gl.deleteTexture(entry.texture)
    this.overlayTextures.clear()
    if (this.bloom) this.deleteBloom(this.bloom)
    this.bloom = null
    this.resources = null
    this.textures.clear()
  }

  // Render world geometry at a stable pitch across DPR and quality changes.
  // Camera/physics keep subpixel precision. Fonts never enter this target.
  private preparePixels(columns: number | undefined): void {
    this.pixelActive = false
    if (!columns || this.pixelTargetFailed || columns >= this.canvas.width) return
    const height = Math.max(1, Math.round(columns * this.canvas.height / this.canvas.width))
    if (this.pixelTarget && this.pixelWidth === columns && this.pixelHeight === height) {
      this.pixelActive = true
      return
    }
    const gl = this.gl
    try {
      gl.activeTexture(gl.TEXTURE0)
      this.pixelTarget ??= this.createBloomTarget(gl.NEAREST)
      if (!this.sizeBloomTarget(this.pixelTarget, columns, height)) throw Error('Incomplete pixel target')
      this.pixelWidth = columns
      this.pixelHeight = height
      this.pixelActive = true
    } catch {
      if (this.pixelTarget) this.deleteBloomTarget(this.pixelTarget)
      this.pixelTarget = undefined
      if (gl.isContextLost()) this.invalidateContext()
      else this.pixelTargetFailed = true
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
  }

  private get worldWidth(): number { return this.pixelActive ? this.pixelWidth : this.canvas.width }
  private get worldHeight(): number { return this.pixelActive ? this.pixelHeight : this.canvas.height }

  private bindWorldTarget(): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pixelActive ? this.pixelTarget!.framebuffer : null)
    gl.viewport(0, 0, this.worldWidth, this.worldHeight)
  }

  private createBloomTarget(filter: number = this.gl.LINEAR): BloomTarget {
    const gl = this.gl
    const texture = gl.createTexture()
    if (!texture) throw new TargetAllocationError('WebGL bloom texture allocation failed')
    const framebuffer = gl.createFramebuffer()
    if (!framebuffer) {
      gl.deleteTexture(texture)
      throw new TargetAllocationError('WebGL bloom framebuffer allocation failed')
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, framebuffer }
  }

  private sizeBloomTarget(target: BloomTarget, width: number, height: number): boolean {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, target.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const error = gl.getError()
    if (error !== gl.NO_ERROR) throw new TargetAllocationError(`WebGL bloom texture storage allocation failed: ${error}`)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  }

  private supportsMultiTexture(): boolean {
    const gl = this.gl
    return typeof gl.TEXTURE1 === 'number' && typeof gl.TEXTURE2 === 'number' && typeof gl.TEXTURE3 === 'number'
  }

  private createHdrPipeline(sceneWidth: number, sceneHeight: number, trailWidth: number, trailHeight: number): HdrPipelineResources | null {
    if (!this.supportsMultiTexture()) return null
    const gl = this.gl
    let trailProgram: WebGLProgram | null = null
    let finalProgram: WebGLProgram | null = null
    let scene: BloomTarget | null = null
    let trailPrev: BloomTarget | null = null
    let trailCurr: BloomTarget | null = null
    try {
      trailProgram = link(gl, POST_VERTEX_SOURCE, TRAIL_DECAY_FRAGMENT_SOURCE)
      finalProgram = link(gl, POST_VERTEX_SOURCE, HDR_FINAL_FRAGMENT_SOURCE)
      // A shockwave moves whole texels of the combat layer. Only the lower
      // resolution glow and persistence buffers interpolate between samples.
      scene = this.createBloomTarget(gl.NEAREST)
      trailPrev = this.createBloomTarget()
      trailCurr = this.createBloomTarget()
      if (
        !this.sizeBloomTarget(scene, sceneWidth, sceneHeight) ||
        !this.sizeBloomTarget(trailPrev, trailWidth, trailHeight) ||
        !this.sizeBloomTarget(trailCurr, trailWidth, trailHeight)
      ) {
        this.deleteBloomTarget(scene)
        this.deleteBloomTarget(trailPrev)
        this.deleteBloomTarget(trailCurr)
        gl.deleteProgram(trailProgram)
        gl.deleteProgram(finalProgram)
        return null
      }
      return {
        trailProgram,
        trailPosition: gl.getAttribLocation(trailProgram, 'aPosition'),
        trailSampler: gl.getUniformLocation(trailProgram, 'uSampler'),
        trailDecay: gl.getUniformLocation(trailProgram, 'uDecay'),
        trailShift: gl.getUniformLocation(trailProgram, 'uShift'),
        finalProgram,
        finalPosition: gl.getAttribLocation(finalProgram, 'aPosition'),
        finalScene: gl.getUniformLocation(finalProgram, 'uScene'),
        finalTrail: gl.getUniformLocation(finalProgram, 'uTrail'),
        finalBloomTight: gl.getUniformLocation(finalProgram, 'uBloomTight'),
        finalBloomWide: gl.getUniformLocation(finalProgram, 'uBloomWide'),
        finalIntensity: gl.getUniformLocation(finalProgram, 'uIntensity'),
        finalChroma: gl.getUniformLocation(finalProgram, 'uChroma'),
        finalTrailStrength: gl.getUniformLocation(finalProgram, 'uTrailStrength'),
        finalAspect: gl.getUniformLocation(finalProgram, 'uAspect'),
        finalWaves: [
          gl.getUniformLocation(finalProgram, 'uWave0'),
          gl.getUniformLocation(finalProgram, 'uWave1'),
          gl.getUniformLocation(finalProgram, 'uWave2'),
          gl.getUniformLocation(finalProgram, 'uWave3')
        ],
        scene,
        trailPrev,
        trailCurr,
        sceneWidth,
        sceneHeight,
        trailWidth,
        trailHeight,
        trailCleared: false
      }
    } catch {
      if (trailProgram) gl.deleteProgram(trailProgram)
      if (finalProgram) gl.deleteProgram(finalProgram)
      if (scene) this.deleteBloomTarget(scene)
      if (trailPrev) this.deleteBloomTarget(trailPrev)
      if (trailCurr) this.deleteBloomTarget(trailCurr)
      return null
    }
  }

  private deleteHdrPipeline(hdr: HdrPipelineResources): void {
    this.gl.deleteProgram(hdr.trailProgram)
    this.gl.deleteProgram(hdr.finalProgram)
    this.deleteBloomTarget(hdr.scene)
    this.deleteBloomTarget(hdr.trailPrev)
    this.deleteBloomTarget(hdr.trailCurr)
  }

  private createBloom(width: number, height: number): BloomResources | null {
    const gl = this.gl
    let blurProgram: WebGLProgram | null = null
    let compositeProgram: WebGLProgram | null = null
    let quadBuffer: WebGLBuffer | null = null
    let first: BloomTarget | null = null
    let second: BloomTarget | null = null
    let wideFirst: BloomTarget | null = null
    let wideSecond: BloomTarget | null = null
    const wideWidth = Math.max(1, Math.floor(width * 0.5))
    const wideHeight = Math.max(1, Math.floor(height * 0.5))
    try {
      blurProgram = link(gl, POST_VERTEX_SOURCE, BLUR_FRAGMENT_SOURCE)
      compositeProgram = link(gl, POST_VERTEX_SOURCE, BLOOM_FRAGMENT_SOURCE)
      quadBuffer = gl.createBuffer()
      if (!quadBuffer) throw new TargetAllocationError('WebGL bloom buffer allocation failed')
      first = this.createBloomTarget()
      second = this.createBloomTarget()
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, POST_VERTICES, gl.STATIC_DRAW)
      if (!this.sizeBloomTarget(first, width, height) || !this.sizeBloomTarget(second, width, height)) {
        this.deleteBloomTarget(first)
        this.deleteBloomTarget(second)
        gl.deleteProgram(blurProgram)
        gl.deleteProgram(compositeProgram)
        gl.deleteBuffer(quadBuffer)
        if (gl.isContextLost()) this.invalidateContext()
        else this.bloomUnavailable = true
        return null
      }
      try {
        wideFirst = this.createBloomTarget()
        wideSecond = this.createBloomTarget()
        if (!this.sizeBloomTarget(wideFirst, wideWidth, wideHeight) || !this.sizeBloomTarget(wideSecond, wideWidth, wideHeight)) {
          this.deleteBloomTarget(wideFirst)
          this.deleteBloomTarget(wideSecond)
          wideFirst = null
          wideSecond = null
          if (gl.isContextLost()) {
            this.deleteBloomTarget(first)
            this.deleteBloomTarget(second)
            gl.deleteProgram(blurProgram)
            gl.deleteProgram(compositeProgram)
            gl.deleteBuffer(quadBuffer)
            this.invalidateContext()
            return null
          }
        }
      } catch {
        if (wideFirst) this.deleteBloomTarget(wideFirst)
        if (wideSecond) this.deleteBloomTarget(wideSecond)
        wideFirst = null
        wideSecond = null
        if (gl.isContextLost()) {
          this.deleteBloomTarget(first)
          this.deleteBloomTarget(second)
          gl.deleteProgram(blurProgram)
          gl.deleteProgram(compositeProgram)
          gl.deleteBuffer(quadBuffer)
          this.invalidateContext()
          return null
        }
      }
      return {
        blurProgram,
        blurPosition: gl.getAttribLocation(blurProgram, 'aPosition'),
        blurSampler: gl.getUniformLocation(blurProgram, 'uSampler'),
        blurStep: gl.getUniformLocation(blurProgram, 'uStep'),
        compositeProgram,
        compositePosition: gl.getAttribLocation(compositeProgram, 'aPosition'),
        compositeSampler: gl.getUniformLocation(compositeProgram, 'uSampler'),
        compositeIntensity: gl.getUniformLocation(compositeProgram, 'uIntensity'),
        compositeChroma: gl.getUniformLocation(compositeProgram, 'uChroma'),
        quadBuffer, first, second, wideFirst, wideSecond, hdr: undefined, width, height, wideWidth, wideHeight
      }
    } catch (error) {
      if (blurProgram) gl.deleteProgram(blurProgram)
      if (compositeProgram) gl.deleteProgram(compositeProgram)
      if (quadBuffer) gl.deleteBuffer(quadBuffer)
      if (first) this.deleteBloomTarget(first)
      if (second) this.deleteBloomTarget(second)
      if (wideFirst) this.deleteBloomTarget(wideFirst)
      if (wideSecond) this.deleteBloomTarget(wideSecond)
      if (gl.isContextLost()) {
        this.invalidateContext()
        return null
      }
      throw error
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, this.worldWidth, this.worldHeight)
    }
  }

  private prepareBloom(wide: boolean): BloomResources | null {
    if (this.bloomUnavailable) return null
    const scale = Math.min(0.25, BLOOM_MAX_DIMENSION / Math.max(this.worldWidth, this.worldHeight))
    const width = Math.max(1, Math.min(BLOOM_MAX_DIMENSION, Math.floor(this.worldWidth * scale + 1e-6)))
    const height = Math.max(1, Math.min(BLOOM_MAX_DIMENSION, Math.floor(this.worldHeight * scale + 1e-6)))
    const wideWidth = Math.max(1, Math.floor(width * 0.5))
    const wideHeight = Math.max(1, Math.floor(height * 0.5))
    const sceneWidth = Math.max(1, this.worldWidth)
    const sceneHeight = Math.max(1, this.worldHeight)
    const trailScale = Math.min(0.5, TRAIL_MAX_DIMENSION / Math.max(sceneWidth, sceneHeight))
    const trailWidth = Math.max(1, Math.floor(sceneWidth * trailScale))
    const trailHeight = Math.max(1, Math.floor(sceneHeight * trailScale))

    if (!this.bloom) this.bloom = this.createBloom(width, height)
    const bloom = this.bloom
    if (!bloom) return null
    if (wide && bloom.hdr === undefined) {
      bloom.hdr = bloom.wideFirst && bloom.wideSecond
        ? this.createHdrPipeline(sceneWidth, sceneHeight, trailWidth, trailHeight) : null
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
    }
    const hdrNeedsResize = bloom.hdr && (bloom.hdr.sceneWidth !== sceneWidth || bloom.hdr.sceneHeight !== sceneHeight)
    if (bloom.width === width && bloom.height === height && !hdrNeedsResize) return bloom
    try {
      if (!this.sizeBloomTarget(bloom.first, width, height) || !this.sizeBloomTarget(bloom.second, width, height)) {
        this.deleteBloom(bloom)
        this.bloom = null
        if (this.gl.isContextLost()) this.invalidateContext()
        else this.bloomUnavailable = true
        return null
      }
      if (bloom.wideFirst && bloom.wideSecond) {
        if (!this.sizeBloomTarget(bloom.wideFirst, wideWidth, wideHeight) ||
            !this.sizeBloomTarget(bloom.wideSecond, wideWidth, wideHeight)) {
          this.deleteBloomTarget(bloom.wideFirst)
          this.deleteBloomTarget(bloom.wideSecond)
          bloom.wideFirst = null
          bloom.wideSecond = null
        }
      }
      if (bloom.hdr) {
        if (!this.sizeBloomTarget(bloom.hdr.scene, sceneWidth, sceneHeight) ||
            !this.sizeBloomTarget(bloom.hdr.trailPrev, trailWidth, trailHeight) ||
            !this.sizeBloomTarget(bloom.hdr.trailCurr, trailWidth, trailHeight)) {
          this.deleteHdrPipeline(bloom.hdr)
          bloom.hdr = null
        } else {
          bloom.hdr.sceneWidth = sceneWidth
          bloom.hdr.sceneHeight = sceneHeight
          bloom.hdr.trailWidth = trailWidth
          bloom.hdr.trailHeight = trailHeight
          bloom.hdr.trailCleared = false
        }
      }
      bloom.width = width
      bloom.height = height
      bloom.wideWidth = wideWidth
      bloom.wideHeight = wideHeight
      return bloom
    } catch (error) {
      this.deleteBloom(bloom)
      this.bloom = null
      if (this.gl.isContextLost()) {
        this.invalidateContext()
        return null
      }
      throw error
    } finally {
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
      this.gl.viewport(0, 0, this.worldWidth, this.worldHeight)
    }
  }

  private deleteBloomTarget(target: BloomTarget): void {
    this.gl.deleteTexture(target.texture)
    this.gl.deleteFramebuffer(target.framebuffer)
  }

  private deleteBloom(bloom: BloomResources): void {
    this.gl.deleteProgram(bloom.blurProgram)
    this.gl.deleteProgram(bloom.compositeProgram)
    this.gl.deleteBuffer(bloom.quadBuffer)
    this.deleteBloomTarget(bloom.first)
    this.deleteBloomTarget(bloom.second)
    if (bloom.wideFirst) this.deleteBloomTarget(bloom.wideFirst)
    if (bloom.wideSecond) this.deleteBloomTarget(bloom.wideSecond)
    if (bloom.hdr) this.deleteHdrPipeline(bloom.hdr)
  }

  private deleteInstanceResources(instance: InstanceResources | null): void {
    if (!instance) return
    const gl = this.gl
    gl.deleteProgram(instance.program)
    gl.deleteBuffer(instance.buffer)
    gl.deleteBuffer(instance.cornerBuffer)
    gl.deleteBuffer(instance.indexBuffer)
  }

  private createInstanceResources(): { instance: InstanceResources; extension: InstancedArraysExtension } | null {
    const gl = this.gl
    if (typeof gl.getExtension !== 'function') return null
    let extension: InstancedArraysExtension | null = null
    try {
      extension = gl.getExtension('ANGLE_instanced_arrays') as InstancedArraysExtension | null
    } catch {
      extension = null
    }
    if (!extension || typeof extension.drawElementsInstancedANGLE !== 'function' || typeof extension.vertexAttribDivisorANGLE !== 'function') return null
    let program: WebGLProgram | null = null
    let buffer: WebGLBuffer | null = null
    let cornerBuffer: WebGLBuffer | null = null
    let indexBuffer: WebGLBuffer | null = null
    try {
      program = link(gl, INSTANCE_VERTEX_SOURCE, INSTANCE_FRAGMENT_SOURCE)
      buffer = gl.createBuffer()
      cornerBuffer = gl.createBuffer()
      indexBuffer = gl.createBuffer()
      if (!buffer || !cornerBuffer || !indexBuffer) throw new Error('WebGL instance buffer allocation failed')
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, INSTANCE_CORNERS, gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, INSTANCE_INDICES, gl.STATIC_DRAW)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null)
      const instance: InstanceResources = {
        program,
        corner: gl.getAttribLocation(program, 'aCorner'),
        geometry: gl.getAttribLocation(program, 'aGeom'),
        extra: gl.getAttribLocation(program, 'aExtra'),
        color: gl.getAttribLocation(program, 'aColor'),
        alpha: gl.getAttribLocation(program, 'aAlpha'),
        half: gl.getUniformLocation(program, 'uHalf'),
        offset: gl.getUniformLocation(program, 'uOffset'),
        ink: gl.getUniformLocation(program, 'uInk'),
        buffer, cornerBuffer, indexBuffer
      }
      if (instance.corner < 0 || instance.geometry < 0 || instance.extra < 0 || instance.color < 0 || instance.alpha < 0) throw new Error('WebGL instance attribute missing')
      return { instance, extension }
    } catch {
      if (program) gl.deleteProgram(program)
      if (buffer) gl.deleteBuffer(buffer)
      if (cornerBuffer) gl.deleteBuffer(cornerBuffer)
      if (indexBuffer) gl.deleteBuffer(indexBuffer)
      if (gl.isContextLost()) this.invalidateContext()
      return null
    }
  }

  private createResources(): GlResources {
    const gl = this.gl
    let worldProgram: WebGLProgram | null = null
    let textProgram: WebGLProgram | null = null
    let worldBuffer: WebGLBuffer | null = null
    let textBuffer: WebGLBuffer | null = null
    try {
      worldProgram = link(gl, WORLD_VERTEX_SOURCE, WORLD_FRAGMENT_SOURCE)
      textProgram = link(gl, TEXT_VERTEX_SOURCE, TEXT_FRAGMENT_SOURCE)
      worldBuffer = gl.createBuffer()
      textBuffer = gl.createBuffer()
      if (!worldBuffer || !textBuffer) throw new Error('WebGL buffer allocation failed')
      gl.bindBuffer(gl.ARRAY_BUFFER, textBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, TEXT_VERTICES, gl.STATIC_DRAW)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
      gl.enable(gl.BLEND)
      const instanced = this.createInstanceResources()
      this.instancing = instanced?.extension ?? null
      return {
        worldProgram,
        worldPosition: gl.getAttribLocation(worldProgram, 'aPosition'),
        worldColor: gl.getAttribLocation(worldProgram, 'aColor'),
        worldAlpha: gl.getAttribLocation(worldProgram, 'aAlpha'),
        worldHalf: gl.getUniformLocation(worldProgram, 'uHalf'),
        worldOffset: gl.getUniformLocation(worldProgram, 'uOffset'),
        worldInk: gl.getUniformLocation(worldProgram, 'uInk'),
        worldBuffer,
        instance: instanced?.instance ?? null,
        textProgram,
        textPosition: gl.getAttribLocation(textProgram, 'aPosition'),
        textUv: gl.getAttribLocation(textProgram, 'aUv'),
        textLight: gl.getAttribLocation(textProgram, 'aLight'),
        skyPool: gl.getUniformLocation(textProgram, 'uSkyPool'),
        skyColor: gl.getUniformLocation(textProgram, 'uSkyColor'),
        textHalf: gl.getUniformLocation(textProgram, 'uHalf'),
        textRect: gl.getUniformLocation(textProgram, 'uRect'),
        textSampler: gl.getUniformLocation(textProgram, 'uSampler'),
        textTint: gl.getUniformLocation(textProgram, 'uTint'),
        textBuffer
      }
    } catch (error) {
      if (worldProgram) gl.deleteProgram(worldProgram)
      if (textProgram) gl.deleteProgram(textProgram)
      if (worldBuffer) gl.deleteBuffer(worldBuffer)
      if (textBuffer) gl.deleteBuffer(textBuffer)
      throw error
    }
  }

  private createBackgroundResources(fragment: string): BackgroundResources | null {
    const gl = this.gl
    let program: WebGLProgram
    try {
      program = link(gl, POST_VERTEX_SOURCE, fragment)
    } catch {
      // Fragment highp is optional on WebGL 1. Keep the vector arena on older GPUs.
      return null
    }
    return {
      program,
      position: gl.getAttribLocation(program, 'aPosition'),
      view: gl.getUniformLocation(program, 'uView'),
      shaft: gl.getUniformLocation(program, 'uShaft'),
      pilot: gl.getUniformLocation(program, 'uPilot'),
      base: gl.getUniformLocation(program, 'uBase'),
      light: gl.getUniformLocation(program, 'uLight'),
      acid: gl.getUniformLocation(program, 'uAcid'),
      beacon: gl.getUniformLocation(program, 'uBeacon'),
      radiance: gl.getUniformLocation(program, 'uRadiance'),
      painting: gl.getUniformLocation(program, 'uPainting')
    }
  }

  // Probe before emitting the grid so even the first frame can use the printed
  // planet if the device cannot compile the optional highp fragment shader.
  prepareAcid(): boolean {
    const resources = this.resources
    if (!resources) return false
    if (resources.acid === undefined) resources.acid = this.createBackgroundResources(ACID_FRAGMENT_SOURCE)
    return Boolean(resources.acid)
  }

  prepareScenery(current?: Painting, next?: Painting): boolean {
    const resources = this.resources
    if (!resources || !this.createImage) return false
    if (!current && !next && !this.landscapes) return false
    if (resources.scenery === undefined) resources.scenery = this.createBackgroundResources(PAINTING_FRAGMENT_SOURCE)
    if (!resources.scenery) return false
    if (!this.landscapes) this.landscapes = new PaintingLayer(this.gl, this.createImage)
    return this.landscapes.select(current, next)
  }

  private drawBackground(resources: GlResources, options: FrameOptions): void {
    const gl = this.gl
    const { depth, acid, scenery, camera, background } = options
    const sky = this.skyLight
    sky.power = 0
    const page = this.landscapes?.current
    if (depth && resources.depth === undefined) resources.depth = this.createBackgroundResources(ARENA_FRAGMENT_SOURCE)
    if (acid && resources.acid === undefined) this.prepareAcid()
    const pass = depth ? resources.depth : acid ? resources.acid :
      scenery && page?.texture && page.painting === scenery.painting ? resources.scenery : null
    if (!pass) {
      gl.clearColor(background[0], background[1], background[2], 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    gl.disable(gl.BLEND)
    gl.useProgram(pass.program)
    // Reuse the full-screen text quad. Only its position attribute is needed.
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.textBuffer)
    gl.enableVertexAttribArray(pass.position)
    gl.vertexAttribPointer(pass.position, 2, gl.FLOAT, false, 16, 0)
    if (scenery && page?.texture) {
      // Move in whole painting texels. Continuous sub-texel pan makes
      // individual lines crawl across a nearest-filtered pixel painting.
      const ratio = camera.halfWidth * page.height / (camera.halfHeight * page.width)
      const span = 0.95 - 0.03 * (1 - scenery.fade)
      const width = Math.min(1, ratio) * span, height = Math.min(1, 1 / ratio) * span
      const dx = 0.015 * Math.sin(scenery.time * 0.21) - scenery.eyeX * 0.00004
      const dy = -0.012 * Math.cos(scenery.time * 0.17) - scenery.eyeY * 0.000025
      const edgeX = Math.floor((1 - width) * page.width / 2)
      const edgeY = Math.floor((1 - height) * page.height / 2)
      const panX = Math.min(edgeX, Math.max(-edgeX, Math.round(dx * page.width))) / page.width
      const panY = Math.min(edgeY, Math.max(-edgeY, Math.round(dy * page.height))) / page.height
      gl.uniform4f(pass.view, width, height, panX, panY)
      gl.uniform4f(pass.light, scenery.painting.exposure, scenery.fade, 0, 0)
      const source = scenery.painting.source
      const u = (source.x + 0.5) / page.width, v = 1 - (source.y + 0.5) / page.height
      gl.uniform4f(pass.beacon, u, v, page.width / source.radius, page.height / source.radius)
      const pulse = 0.94 + 0.06 * Math.sin(scenery.time * 1.8)
      gl.uniform4f(pass.radiance, source.red, source.green, source.blue, source.energy * pulse)
      // Invert the exact pan and crop for the aircraft vertex shader. A wing
      // crossing the painted sun or a lantern catches that same moving light.
      sky.x = 2 * (u - 0.5 - panX) / width
      sky.y = 2 * (v - 0.5 - panY) / height
      sky.scaleX = width * page.width / (2 * source.radius)
      sky.scaleY = height * page.height / (2 * source.radius)
      sky.red = source.red
      sky.green = source.green
      sky.blue = source.blue
      sky.power = source.energy * pulse * scenery.fade
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, page.texture)
      gl.uniform1i(pass.painting, 0)
    } else gl.uniform4f(pass.view, camera.halfWidth, camera.halfHeight, camera.offsetX, camera.offsetY)
    gl.uniform4f(pass.base, background[0], background[1], background[2], 2 * camera.halfWidth / Math.max(1, this.worldWidth))
    if (depth) {
      gl.uniform4f(pass.shaft, depth.halfWidth, depth.halfHeight, depth.eyeX, depth.eyeY)
      gl.uniform2f(pass.pilot, depth.pilotX, depth.pilotY)
      gl.uniform4f(pass.light, depth.tint[0], depth.tint[1], depth.tint[2], options.bloomWide ? 1.22 : 1.62)
    } else if (acid) gl.uniform2f(pass.acid, acid.time, acid.fade)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.disableVertexAttribArray(pass.position)
    gl.enable(gl.BLEND)
  }

  drawFrame(renderer: VectorRenderer, labels: readonly TextLabel[], options: FrameOptions): void {
    if (this.disposed) return
    if (this.gl.isContextLost()) {
      this.invalidateContext()
      return
    }
    if (!this.hasContextEvents && this.resources && !this.gl.isProgram(this.resources.worldProgram)) this.invalidateContext()
    if (this.contextLost) this.onContextRestored()
    const resources = this.resources
    if (!resources) return
    const gl = this.gl
    this.frameCamera.halfWidth = options.camera.halfWidth
    this.frameCamera.halfHeight = options.camera.halfHeight
    this.frameCamera.offsetX = options.camera.offsetX
    this.frameCamera.offsetY = options.camera.offsetY
    this.ink = options.ink === true
    this.preparePixels(options.pixelColumns)
    if (this.contextLost) return

    if (renderer.isInstanced && !this.instanced) renderer.expand()
    const instanced = renderer.isInstanced && this.instanced

    const bloomIntensity = Math.min(1.6, options.bloomIntensity ?? 0)
    const batches = renderer.batches
    let hasAdditive = false
    for (let i = 0; i < batches.length; i += 1) {
      if (batches[i].blendMode === 'additive') { hasAdditive = true; break }
    }
    let bloom: BloomResources | null = null
    // Stage the next sector's shaders during its warning. Split the arena,
    // narrow glow and HDR resources over different frames. Do not draw the
    // next scene or stamp the current projectiles into its trail texture.
    const upcoming = options.upcoming
    const wide = options.bloomWide !== false
    const glowing = bloomIntensity > 0 && hasAdditive
    let warmGlow = false
    if (upcoming === 'acid') this.prepareAcid()
    else if (upcoming === 'neon' && resources.depth === undefined) {
      resources.depth = this.createBackgroundResources(ARENA_FRAGMENT_SOURCE)
    } else if (upcoming === 'neon' || upcoming === 'stardust') {
      warmGlow = !this.bloom || (wide && this.bloom.hdr === undefined)
    }
    // Keep the world drawable under memory pressure. Do not request another
    // set of render targets when the base pixel buffer could not be allocated.
    if ((glowing || warmGlow) && !(options.pixelColumns && this.pixelTargetFailed)) {
      try {
        const prepared = this.prepareBloom(wide && (glowing || !!this.bloom))
        if (glowing) bloom = prepared
      } catch (error) {
        if (!options.pixelColumns || !(error instanceof TargetAllocationError)) throw error
        this.bloomUnavailable = true
      }
      if (this.contextLost || gl.isContextLost()) {
        this.invalidateContext()
        return
      }
      if (options.bloomWide !== false && bloom?.hdr && bloom.wideFirst && bloom.wideSecond) {
        this.drawHdrFrame(renderer, resources, bloom, bloom.hdr, options, bloomIntensity, instanced)
        this.drawText(labels, options.camera, resources, options.overlays ?? [])
        return
      }
    }

    // Direct frames can last several waves. Never revive the last HDR frame's
    // projectiles when the neon arena (or a higher quality tier) returns.
    if (this.bloom?.hdr) this.bloom.hdr.trailCleared = false
    // Direct / fallback path.
    this.bindWorldTarget()
    this.drawBackground(resources, options)
    this.drawScene(renderer, resources, options, instanced)

    if (bloom) {
      this.drawBloom(renderer, resources, bloom, bloomIntensity, options.bloomWide !== false, options.bloomChroma ?? 0, instanced)
      if (this.contextLost || gl.isContextLost()) {
        this.invalidateContext()
        return
      }
    } else this.unbindWorldGeometry(resources, instanced)
    this.drawText(labels, options.camera, resources, options.overlays ?? [])
  }

  private drawHdrFrame(
    renderer: VectorRenderer,
    resources: GlResources,
    bloom: BloomResources,
    hdr: HdrPipelineResources,
    options: FrameOptions,
    intensity: number,
    instanced: boolean
  ): void {
    const gl = this.gl

    if (!hdr.trailCleared) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.trailPrev.framebuffer)
      gl.viewport(0, 0, hdr.trailWidth, hdr.trailHeight)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      hdr.trailCleared = true
    }

    // 1. Render the world at the current scene resolution with one upload.
    gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.scene.framebuffer)
    gl.viewport(0, 0, hdr.sceneWidth, hdr.sceneHeight)
    this.drawBackground(resources, options)
    gl.enable(gl.BLEND)
    this.drawScene(renderer, resources, options, instanced)
    this.unbindWorldGeometry(resources, instanced)

    // 2. Phosphor persistence decay: copy trailPrev -> trailCurr with decay + camera pan shift.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.trailCurr.framebuffer)
    gl.viewport(0, 0, hdr.trailWidth, hdr.trailHeight)
    gl.disable(gl.BLEND)
    gl.bindBuffer(gl.ARRAY_BUFFER, bloom.quadBuffer)
    gl.useProgram(hdr.trailProgram)
    gl.enableVertexAttribArray(hdr.trailPosition)
    gl.vertexAttribPointer(hdr.trailPosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(hdr.trailSampler, 0)
    gl.uniform1f(hdr.trailDecay, options.trailDecay ?? 0.76)
    gl.uniform2f(hdr.trailShift, options.trailShiftX ?? 0, options.trailShiftY ?? 0)
    gl.bindTexture(gl.TEXTURE_2D, hdr.trailPrev.texture)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.disableVertexAttribArray(hdr.trailPosition)

    // Stamp current frame's bright additive neon into trailCurr (reusing uploaded VBO!).
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    if (instanced) this.bindInstanceGeometry(renderer, resources, options.camera, false)
    else this.bindWorldGeometry(renderer, resources, options.camera, false)
    for (const batch of renderer.batches) {
      if (batch.blendMode === 'additive') this.drawWorldBatch(batch, instanced)
    }
    this.unbindWorldGeometry(resources, instanced)

    // 3. Dual-level separable Gaussian Bloom directly from trailCurr!
    gl.bindBuffer(gl.ARRAY_BUFFER, bloom.quadBuffer)
    gl.useProgram(bloom.blurProgram)
    gl.enableVertexAttribArray(bloom.blurPosition)
    gl.vertexAttribPointer(bloom.blurPosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(bloom.blurSampler, 0)
    gl.disable(gl.BLEND)

    gl.viewport(0, 0, bloom.width, bloom.height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.second.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, hdr.trailCurr.texture)
    gl.uniform2f(bloom.blurStep, 1.25 / bloom.width, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.first.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, bloom.second.texture)
    gl.uniform2f(bloom.blurStep, 0, 1.25 / bloom.height)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    if (bloom.wideFirst && bloom.wideSecond) {
      gl.viewport(0, 0, bloom.wideWidth, bloom.wideHeight)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.wideSecond.framebuffer)
      gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
      gl.uniform2f(bloom.blurStep, 1.75 / bloom.wideWidth, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.wideFirst.framebuffer)
      gl.bindTexture(gl.TEXTURE_2D, bloom.wideSecond.texture)
      gl.uniform2f(bloom.blurStep, 0, 1.75 / bloom.wideHeight)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    gl.disableVertexAttribArray(bloom.blurPosition)

    // 4. Final HDR composite with Gravitational Lensing / Shockwave Refraction + ACES!
    this.bindWorldTarget()
    gl.useProgram(hdr.finalProgram)
    gl.enableVertexAttribArray(hdr.finalPosition)
    gl.vertexAttribPointer(hdr.finalPosition, 2, gl.FLOAT, false, 8, 0)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, hdr.scene.texture)
    gl.uniform1i(hdr.finalScene, 0)

    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, hdr.trailCurr.texture)
    gl.uniform1i(hdr.finalTrail, 1)

    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
    gl.uniform1i(hdr.finalBloomTight, 2)

    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, (bloom.wideFirst ?? bloom.first).texture)
    gl.uniform1i(hdr.finalBloomWide, 3)

    gl.uniform1f(hdr.finalIntensity, intensity)
    gl.uniform1f(hdr.finalChroma, options.bloomChroma ?? 0)
    gl.uniform1f(hdr.finalTrailStrength, options.trailStrength ?? 0.44)
    gl.uniform1f(hdr.finalAspect, this.canvas.width / Math.max(1, this.canvas.height))

    const lenses = options.lenses ?? []
    for (let i = 0; i < 4; i += 1) {
      const lens = lenses[i]
      if (lens) gl.uniform4f(hdr.finalWaves[i], lens.uvX, lens.uvY, lens.radiusUv, lens.strength)
      else gl.uniform4f(hdr.finalWaves[i], 0.5, 0.5, 0.1, 0)
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.disableVertexAttribArray(hdr.finalPosition)
    gl.activeTexture(gl.TEXTURE0)
    gl.enable(gl.BLEND)

    // Swap phosphor ping-pong targets for next frame.
    const previous = hdr.trailPrev
    hdr.trailPrev = hdr.trailCurr
    hdr.trailCurr = previous
  }

  private drawScene(renderer: VectorRenderer, resources: GlResources, options: FrameOptions, instanced: boolean): void {
    const { aircraft, camera } = options
    const gl = this.gl
    const batches = renderer.batches
    if (aircraft?.vertices && aircraft.before === 0) this.drawAircraft(aircraft, resources, camera)
    if (instanced) this.bindInstanceGeometry(renderer, resources, camera, true)
    else this.bindWorldGeometry(renderer, resources, camera, true)
    let ink = this.ink
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]
      const applyInk = this.ink && batch.blendMode !== 'overlay'
      if (ink !== applyInk) {
        gl.uniform1f(instanced ? resources.instance!.ink : resources.worldInk, applyInk ? 1 : 0)
        ink = applyInk
      }
      gl.blendFunc(gl.SRC_ALPHA, !this.ink && batch.blendMode === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
      this.drawWorldBatch(batch, instanced)
      if (aircraft?.vertices && aircraft.before === i + 1) {
        this.unbindWorldGeometry(resources, instanced)
        this.drawAircraft(aircraft, resources, camera)
        if (i + 1 < batches.length) {
          // The geometry is already resident. Never upload it twice for a layer.
          if (instanced) this.bindInstanceGeometry(renderer, resources, camera, false)
          else this.bindWorldGeometry(renderer, resources, camera, false)
          ink = this.ink
        }
      }
    }
  }

  // Decline the textured pass if a constrained GL host cannot allocate it.
  // The caller then uses its vector hulls without changing the run.
  prepareAircraft(capacity: number): boolean {
    if (this.fleet) return true
    if (this.fleetUnavailable || this.disposed || this.contextLost) return false
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    const texture = gl.createTexture(), buffer = gl.createBuffer()
    if (!texture || !buffer) {
      if (texture) gl.deleteTexture(texture)
      if (buffer) gl.deleteBuffer(buffer)
      this.fleetUnavailable = true
      return false
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLEET_WIDTH, FLEET_HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, fleetPixels())
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, capacity, gl.DYNAMIC_DRAW)
      if (gl.getError() !== gl.NO_ERROR) throw Error('Aircraft texture storage unavailable')
    } catch {
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      if (gl.isContextLost()) this.invalidateContext()
      else this.fleetUnavailable = true
      return false
    } finally {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
    }
    this.fleet = { texture, buffer, capacity }
    return true
  }

  private drawAircraft(layer: AircraftLayer, r: GlResources, camera: FrameCamera): void {
    if (!this.fleet && !this.prepareAircraft(layer.data.byteLength)) return
    const fleet = this.fleet!
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, fleet.texture)
    gl.bindBuffer(gl.ARRAY_BUFFER, fleet.buffer)
    if (layer.data.byteLength > fleet.capacity) {
      gl.bufferData(gl.ARRAY_BUFFER, layer.data.byteLength, gl.DYNAMIC_DRAW)
      fleet.capacity = layer.data.byteLength
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.data.subarray(0, layer.vertices * FLEET_STRIDE))
    gl.useProgram(r.textProgram)
    gl.uniform2f(r.textHalf, camera.halfWidth, camera.halfHeight)
    gl.uniform4f(r.textRect, -camera.offsetX, -camera.offsetY, 1, 1)
    gl.uniform4f(r.textTint, 1, 1, 1, 1)
    const sky = this.skyLight
    if (sky.power > 0) {
      gl.uniform4f(r.skyPool, sky.x, sky.y, sky.scaleX, sky.scaleY)
      gl.uniform4f(r.skyColor, sky.red, sky.green, sky.blue, sky.power)
    }
    gl.uniform1i(r.textSampler, 0)
    gl.enableVertexAttribArray(r.textPosition)
    gl.enableVertexAttribArray(r.textUv)
    gl.enableVertexAttribArray(r.textLight)
    gl.vertexAttribPointer(r.textPosition, 2, gl.FLOAT, false, FLEET_STRIDE * 4, 0)
    gl.vertexAttribPointer(r.textUv, 4, gl.FLOAT, false, FLEET_STRIDE * 4, 8)
    gl.vertexAttribPointer(r.textLight, 3, gl.FLOAT, false, FLEET_STRIDE * 4, 24)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.TRIANGLES, 0, layer.vertices)
    gl.disableVertexAttribArray(r.textPosition)
    gl.disableVertexAttribArray(r.textUv)
    gl.disableVertexAttribArray(r.textLight)
    if (sky.power > 0) gl.uniform4f(r.skyColor, 0, 0, 0, 0)
  }

  private bindWorldGeometry(renderer: VectorRenderer, resources: GlResources, camera: FrameCamera, upload: boolean): void {
    const gl = this.gl
    gl.useProgram(resources.worldProgram)
    gl.uniform2f(resources.worldHalf, camera.halfWidth, camera.halfHeight)
    gl.uniform2f(resources.worldOffset, camera.offsetX, camera.offsetY)
    gl.uniform1f(resources.worldInk, this.ink ? 1 : 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.worldBuffer)
    if (upload) {
      const requiredBytes = renderer.data.byteLength
      if (requiredBytes > this.uploadedBytes) {
        gl.bufferData(gl.ARRAY_BUFFER, requiredBytes, gl.DYNAMIC_DRAW)
        this.uploadedBytes = requiredBytes
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, renderer.data.subarray(0, renderer.vertexCount * VERTEX_WORDS))
    }
    gl.enableVertexAttribArray(resources.worldPosition)
    gl.enableVertexAttribArray(resources.worldColor)
    gl.enableVertexAttribArray(resources.worldAlpha)
    gl.vertexAttribPointer(resources.worldPosition, 2, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 0)
    gl.vertexAttribPointer(resources.worldColor, 3, gl.UNSIGNED_BYTE, true, VERTEX_STRIDE_BYTES, 8)
    gl.vertexAttribPointer(resources.worldAlpha, 1, gl.FLOAT, false, VERTEX_STRIDE_BYTES, 12)
  }

  private bindInstanceGeometry(renderer: VectorRenderer, resources: GlResources, camera: FrameCamera, upload: boolean): void {
    const gl = this.gl
    const instance = resources.instance
    const extension = this.instancing
    if (!instance || !extension) return
    gl.useProgram(instance.program)
    gl.uniform2f(instance.half, camera.halfWidth, camera.halfHeight)
    gl.uniform2f(instance.offset, camera.offsetX, camera.offsetY)
    gl.uniform1f(instance.ink, this.ink ? 1 : 0)
    if (upload) {
      const requiredBytes = renderer.instanceCount * INSTANCE_STRIDE_BYTES
      gl.bindBuffer(gl.ARRAY_BUFFER, instance.buffer)
      if (requiredBytes > this.uploadedInstanceBytes) {
        const allocBytes = this.uploadedInstanceBytes === 0
          ? requiredBytes
          : Math.min(renderer.instances.byteLength, Math.max(requiredBytes, this.uploadedInstanceBytes * 2))
        gl.bufferData(gl.ARRAY_BUFFER, allocBytes, gl.DYNAMIC_DRAW)
        this.uploadedInstanceBytes = allocBytes
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, renderer.instances.subarray(0, renderer.instanceCount * INSTANCE_WORDS))
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, instance.indexBuffer)
    gl.bindBuffer(gl.ARRAY_BUFFER, instance.cornerBuffer)
    gl.enableVertexAttribArray(instance.corner)
    gl.vertexAttribPointer(instance.corner, 2, gl.FLOAT, false, 8, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, instance.buffer)
    gl.enableVertexAttribArray(instance.geometry)
    extension.vertexAttribDivisorANGLE(instance.geometry, 1)
    gl.enableVertexAttribArray(instance.extra)
    extension.vertexAttribDivisorANGLE(instance.extra, 1)
    gl.enableVertexAttribArray(instance.color)
    extension.vertexAttribDivisorANGLE(instance.color, 1)
    gl.enableVertexAttribArray(instance.alpha)
    extension.vertexAttribDivisorANGLE(instance.alpha, 1)
  }

  private unbindWorldGeometry(resources: GlResources, instanced: boolean): void {
    const gl = this.gl
    if (instanced && resources.instance) {
      const instance = resources.instance
      gl.disableVertexAttribArray(instance.corner)
      const ext = this.instancing
      ext?.vertexAttribDivisorANGLE(instance.geometry, 0)
      gl.disableVertexAttribArray(instance.geometry)
      ext?.vertexAttribDivisorANGLE(instance.extra, 0)
      gl.disableVertexAttribArray(instance.extra)
      ext?.vertexAttribDivisorANGLE(instance.color, 0)
      gl.disableVertexAttribArray(instance.color)
      ext?.vertexAttribDivisorANGLE(instance.alpha, 0)
      gl.disableVertexAttribArray(instance.alpha)
      return
    }
    gl.disableVertexAttribArray(resources.worldPosition)
    gl.disableVertexAttribArray(resources.worldColor)
    gl.disableVertexAttribArray(resources.worldAlpha)
  }

  private drawWorldBatch(batch: Readonly<DrawBatch>, instanced: boolean): void {
    const gl = this.gl
    if (!instanced) {
      gl.drawArrays(gl.TRIANGLES, batch.first, batch.count)
      return
    }
    const instance = this.resources?.instance
    const extension = this.instancing
    if (!instance || !extension) return
    const offset = batch.first * INSTANCE_STRIDE_BYTES
    gl.vertexAttribPointer(instance.geometry, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, offset)
    gl.vertexAttribPointer(instance.extra, 4, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, offset + 16)
    gl.vertexAttribPointer(instance.color, 4, gl.UNSIGNED_BYTE, true, INSTANCE_STRIDE_BYTES, offset + 32)
    gl.vertexAttribPointer(instance.alpha, 1, gl.FLOAT, false, INSTANCE_STRIDE_BYTES, offset + 36)
    extension.drawElementsInstancedANGLE(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, batch.count)
  }

  private drawBloom(renderer: VectorRenderer, resources: GlResources, bloom: BloomResources, intensity: number, wide: boolean, chroma: number, instanced: boolean): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.first.framebuffer)
    gl.viewport(0, 0, bloom.width, bloom.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (instanced) this.bindInstanceGeometry(renderer, resources, this.frameCamera, false)
    else this.bindWorldGeometry(renderer, resources, this.frameCamera, false)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    for (const batch of renderer.batches) {
      if (batch.blendMode === 'additive') this.drawWorldBatch(batch, instanced)
    }
    this.unbindWorldGeometry(resources, instanced)

    gl.bindBuffer(gl.ARRAY_BUFFER, bloom.quadBuffer)
    gl.useProgram(bloom.blurProgram)
    gl.enableVertexAttribArray(bloom.blurPosition)
    gl.vertexAttribPointer(bloom.blurPosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(bloom.blurSampler, 0)
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.second.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
    gl.uniform2f(bloom.blurStep, 1.15 / bloom.width, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.first.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, bloom.second.texture)
    gl.uniform2f(bloom.blurStep, 0, 1.15 / bloom.height)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    const useWide = wide && bloom.wideFirst !== null && bloom.wideSecond !== null
    if (useWide && bloom.wideFirst && bloom.wideSecond) {
      gl.viewport(0, 0, bloom.wideWidth, bloom.wideHeight)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.wideSecond.framebuffer)
      gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
      gl.uniform2f(bloom.blurStep, 1.65 / bloom.wideWidth, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.wideFirst.framebuffer)
      gl.bindTexture(gl.TEXTURE_2D, bloom.wideSecond.texture)
      gl.uniform2f(bloom.blurStep, 0, 1.65 / bloom.wideHeight)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }

    gl.disableVertexAttribArray(bloom.blurPosition)
    this.bindWorldTarget()
    gl.useProgram(bloom.compositeProgram)
    gl.enableVertexAttribArray(bloom.compositePosition)
    gl.vertexAttribPointer(bloom.compositePosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(bloom.compositeSampler, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)

    gl.uniform1f(bloom.compositeIntensity, useWide ? intensity * 0.72 : intensity)
    gl.uniform1f(bloom.compositeChroma, chroma * 0.4)
    gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    if (useWide && bloom.wideFirst) {
      gl.uniform1f(bloom.compositeIntensity, intensity * 0.68)
      gl.uniform1f(bloom.compositeChroma, chroma)
      gl.bindTexture(gl.TEXTURE_2D, bloom.wideFirst.texture)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }

    gl.disableVertexAttribArray(bloom.compositePosition)
  }

  private drawOverlays(overlays: readonly ImageOverlay[]): void {
    if (overlays.length === 0 && this.overlayTextures.size === 0) return
    const gl = this.gl
    const resources = this.resources
    if (!resources) return
    for (const [overlay, entry] of this.overlayTextures) {
      if (overlays.includes(overlay)) continue
      gl.deleteTexture(entry.texture)
      this.overlayTextures.delete(overlay)
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    for (const overlay of overlays) {
      if (overlay.revision === 0 || overlay.width <= 0 || overlay.height <= 0) continue
      let entry = this.overlayTextures.get(overlay)
      if (!entry) {
        const texture = gl.createTexture()
        if (!texture) continue
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        entry = { texture, revision: -1 }
        this.overlayTextures.set(overlay, entry)
      }
      gl.bindTexture(gl.TEXTURE_2D, entry.texture)
      if (entry.revision !== overlay.revision) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay.source as TexImageSource)
        entry.revision = overlay.revision
      }
      gl.uniform4f(resources.textTint, 1, 1, 1, 1)
      gl.uniform4f(resources.textRect, overlay.x, overlay.y, overlay.width * 0.5, overlay.height * 0.5)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
  }

  private drawText(labels: readonly TextLabel[], camera: FrameCamera, resources: GlResources, overlays: readonly ImageOverlay[]): void {
    const gl = this.gl
    gl.useProgram(resources.textProgram)
    gl.uniform2f(resources.textHalf, camera.halfWidth, camera.halfHeight)
    gl.uniform1i(resources.textSampler, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.textBuffer)
    gl.enableVertexAttribArray(resources.textPosition)
    gl.enableVertexAttribArray(resources.textUv)
    gl.vertexAttribPointer(resources.textPosition, 2, gl.FLOAT, false, 16, 0)
    gl.vertexAttribPointer(resources.textUv, 2, gl.FLOAT, false, 16, 8)
    if (this.pixelActive) {
      // Same orientation and quad as a label, already in framebuffer space.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.disable(gl.BLEND)
      gl.bindTexture(gl.TEXTURE_2D, this.pixelTarget!.texture)
      gl.uniform4f(resources.textRect, 0, 0, camera.halfWidth, camera.halfHeight)
      gl.uniform4f(resources.textTint, 1, 1, 1, 1)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.enable(gl.BLEND)
    }
    if (labels !== this.lastLabelsRef || labels.length !== this.lastLabelsCount) {
      for (const [label, entry] of this.textures) {
        if (labels.includes(label)) continue
        gl.deleteTexture(entry.texture)
        this.textures.delete(label)
      }
      this.lastLabelsRef = labels
      this.lastLabelsCount = labels.length
    }
    for (const label of labels) {
      if (!label.visible || !label.string || label.rasterRevision === 0) continue
      let entry = this.textures.get(label)
      if (!entry) {
        const texture = gl.createTexture()
        if (!texture) continue
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        entry = { texture, uploadedRevision: -1 }
        this.textures.set(label, entry)
      }
      gl.bindTexture(gl.TEXTURE_2D, entry.texture)
      if (entry.uploadedRevision !== label.rasterRevision) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, label.raster as TexImageSource)
        entry.uploadedRevision = label.rasterRevision
      }
      if (label.glow > 0) {
        gl.blendFunc(gl.ONE, gl.ONE)
        const cyan = TITLE_GLOW.cyanAlpha / 255 * label.glow
        gl.uniform4f(resources.textTint, GLOW_CYAN[0] * cyan, GLOW_CYAN[1] * cyan, GLOW_CYAN[2] * cyan, 0)
        gl.uniform4f(resources.textRect, label.x + TITLE_GLOW.cyanOffsetX, label.y, label.config.width * 0.5 * TITLE_GLOW.cyanSpread, label.config.height * 0.5 * TITLE_GLOW.cyanSpread)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        const magenta = TITLE_GLOW.magentaAlpha / 255 * label.glow
        gl.uniform4f(resources.textTint, GLOW_MAGENTA[0] * magenta, GLOW_MAGENTA[1] * magenta, GLOW_MAGENTA[2] * magenta, 0)
        gl.uniform4f(resources.textRect, label.x + TITLE_GLOW.magentaOffsetX, label.y, label.config.width * 0.5 * TITLE_GLOW.magentaSpread, label.config.height * 0.5 * TITLE_GLOW.magentaSpread)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      const alpha = label.opacity
      gl.uniform4f(resources.textTint, alpha, alpha, alpha, alpha)
      gl.uniform4f(resources.textRect, label.x, label.y, label.config.width * 0.5, label.config.height * 0.5)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    this.drawOverlays(overlays)
    gl.disableVertexAttribArray(resources.textPosition)
    gl.disableVertexAttribArray(resources.textUv)
  }
}
