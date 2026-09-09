// Thin WebGL 1.0 surface for the standalone renderer. Each frame is exactly
// one triangle-batch upload with ordered alpha/additive draws, followed by
// textured HUD quads. The GL context lives here so the rest
// of the game stays engine- and platform-free.

import type { TextLabel } from './text-surface.ts'
import type { VectorRenderer } from './renderer.ts'
import { TITLE_GLOW } from './design-tokens.ts'

const WORLD_VERTEX_SOURCE = `
attribute vec2 aPosition;
attribute vec4 aColor;
uniform vec2 uHalf;
uniform vec2 uOffset;
varying vec4 vColor;
void main() {
  gl_Position = vec4((aPosition - uOffset) / uHalf, 0.0, 1.0);
  vColor = aColor;
}
`

const WORLD_FRAGMENT_SOURCE = `
precision mediump float;
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}
`

const TEXT_VERTEX_SOURCE = `
attribute vec2 aPosition;
attribute vec2 aUv;
uniform vec2 uHalf;
varying vec2 vUv;
void main() {
  gl_Position = vec4(aPosition / uHalf, 0.0, 1.0);
  vUv = aUv;
}
`

// uTint scales the premultiplied label texture; the crisp pass keeps it white
// while the neon passes multiply in a glow color and the flicker alpha.
const TEXT_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform vec4 uTint;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(uSampler, vUv) * uTint;
}
`

const POST_VERTEX_SOURCE = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
  vUv = aPosition * 0.5 + 0.5;
}
`

const BLUR_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 color = texture2D(uSampler, vUv).rgb * 0.2270270270;
  color += texture2D(uSampler, vUv + uStep * 1.3846153846).rgb * 0.3162162162;
  color += texture2D(uSampler, vUv - uStep * 1.3846153846).rgb * 0.3162162162;
  color += texture2D(uSampler, vUv + uStep * 3.2307692308).rgb * 0.0702702703;
  color += texture2D(uSampler, vUv - uStep * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(color, 1.0);
}
`

const BLOOM_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uSampler, vUv).rgb * uIntensity, 0.0);
}
`

const POST_VERTICES = new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1])
const BLOOM_MAX_DIMENSION = 512

export interface FrameCamera {
  readonly halfWidth: number
  readonly halfHeight: number
  readonly offsetX: number
  readonly offsetY: number
}

export interface FrameOptions {
  readonly camera: FrameCamera
  readonly background: readonly [number, number, number]
  readonly bloomIntensity?: number
}

function tintOf(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [((value >> 16) & 0xff) / 0xff, ((value >> 8) & 0xff) / 0xff, (value & 0xff) / 0xff]
}

const GLOW_CYAN = tintOf(TITLE_GLOW.cyan)
const GLOW_MAGENTA = tintOf(TITLE_GLOW.magenta)

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('WebGL shader allocation failed')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown'
    gl.deleteShader(shader)
    throw new Error(`WebGL shader compile failed: ${log}`)
  }
  return shader
}

function link(gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
  const program = gl.createProgram()
  if (!program) throw new Error('WebGL program allocation failed')
  let vertex: WebGLShader | null = null
  let fragment: WebGLShader | null = null
  try {
    vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
    fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'unknown'
      throw new Error(`WebGL program link failed: ${log}`)
    }
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  } finally {
    if (vertex) gl.deleteShader(vertex)
    if (fragment) gl.deleteShader(fragment)
  }
}

interface GlCanvas {
  width: number
  height: number
  getContext(type: string, options?: WebGLContextAttributes): WebGLRenderingContext | null
  addEventListener?(type: string, listener: (event: Event) => void): void
  removeEventListener?(type: string, listener: (event: Event) => void): void
}

interface GlResources {
  readonly worldProgram: WebGLProgram
  readonly worldPosition: number
  readonly worldColor: number
  readonly worldHalf: WebGLUniformLocation | null
  readonly worldOffset: WebGLUniformLocation | null
  readonly worldBuffer: WebGLBuffer
  readonly textProgram: WebGLProgram
  readonly textPosition: number
  readonly textUv: number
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

interface BloomResources {
  readonly blurProgram: WebGLProgram
  readonly blurPosition: number
  readonly blurSampler: WebGLUniformLocation | null
  readonly blurStep: WebGLUniformLocation | null
  readonly compositeProgram: WebGLProgram
  readonly compositePosition: number
  readonly compositeSampler: WebGLUniformLocation | null
  readonly compositeIntensity: WebGLUniformLocation | null
  readonly quadBuffer: WebGLBuffer
  readonly first: BloomTarget
  readonly second: BloomTarget
  width: number
  height: number
}

export class GlSurface {
  private readonly gl: WebGLRenderingContext
  private readonly canvas: GlCanvas
  private readonly hasContextEvents: boolean
  private resources: GlResources | null = null
  private readonly textVertices = new Float32Array(6 * 4)
  private readonly textures = new Map<TextLabel, LabelTexture>()
  private uploadedBytes = 0
  private contextLost = false
  private disposed = false
  private bloom: BloomResources | null = null
  private bloomUnavailable = false

  get available(): boolean {
    return !this.disposed && (this.hasContextEvents ? !this.contextLost : !this.gl.isContextLost())
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault()
    this.invalidateContext()
  }

  private readonly onContextRestored = (): void => {
    if (this.disposed || !this.contextLost || this.gl.isContextLost()) return
    this.resources = this.createResources()
    this.contextLost = false
  }

  constructor(canvas: unknown) {
    const glCanvas = canvas as GlCanvas | null
    if (!glCanvas || typeof glCanvas.getContext !== 'function') throw new Error('WebGL requires a canvas')
    const gl = glCanvas.getContext('webgl', { alpha: false, antialias: true, depth: false, stencil: false, preserveDrawingBuffer: false })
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
    this.bloom = null
    this.bloomUnavailable = false
    this.textures.clear()
    this.uploadedBytes = 0
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener?.('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener?.('webglcontextrestored', this.onContextRestored)
    if (this.resources) {
      this.gl.deleteProgram(this.resources.worldProgram)
      this.gl.deleteProgram(this.resources.textProgram)
      this.gl.deleteBuffer(this.resources.worldBuffer)
      this.gl.deleteBuffer(this.resources.textBuffer)
    }
    for (const entry of this.textures.values()) this.gl.deleteTexture(entry.texture)
    if (this.bloom) this.deleteBloom(this.bloom)
    this.bloom = null
    this.resources = null
    this.textures.clear()
  }

  private createBloomTarget(): BloomTarget {
    const gl = this.gl
    const texture = gl.createTexture()
    if (!texture) throw new Error('WebGL bloom texture allocation failed')
    const framebuffer = gl.createFramebuffer()
    if (!framebuffer) {
      gl.deleteTexture(texture)
      throw new Error('WebGL bloom framebuffer allocation failed')
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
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
    if (error !== gl.NO_ERROR) throw new Error(`WebGL bloom texture storage allocation failed: ${error}`)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  }

  private createBloom(width: number, height: number): BloomResources | null {
    const gl = this.gl
    let blurProgram: WebGLProgram | null = null
    let compositeProgram: WebGLProgram | null = null
    let quadBuffer: WebGLBuffer | null = null
    let first: BloomTarget | null = null
    let second: BloomTarget | null = null
    try {
      blurProgram = link(gl, POST_VERTEX_SOURCE, BLUR_FRAGMENT_SOURCE)
      compositeProgram = link(gl, POST_VERTEX_SOURCE, BLOOM_FRAGMENT_SOURCE)
      quadBuffer = gl.createBuffer()
      if (!quadBuffer) throw new Error('WebGL bloom buffer allocation failed')
      first = this.createBloomTarget()
      second = this.createBloomTarget()
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, POST_VERTICES, gl.STATIC_DRAW)
      const bloom: BloomResources = {
        blurProgram,
        blurPosition: gl.getAttribLocation(blurProgram, 'aPosition'),
        blurSampler: gl.getUniformLocation(blurProgram, 'uSampler'),
        blurStep: gl.getUniformLocation(blurProgram, 'uStep'),
        compositeProgram,
        compositePosition: gl.getAttribLocation(compositeProgram, 'aPosition'),
        compositeSampler: gl.getUniformLocation(compositeProgram, 'uSampler'),
        compositeIntensity: gl.getUniformLocation(compositeProgram, 'uIntensity'),
        quadBuffer, first, second, width, height
      }
      if (!this.sizeBloomTarget(first, width, height) || !this.sizeBloomTarget(second, width, height)) {
        this.deleteBloom(bloom)
        if (gl.isContextLost()) this.invalidateContext()
        else this.bloomUnavailable = true
        return null
      }
      return bloom
    } catch (error) {
      if (blurProgram) gl.deleteProgram(blurProgram)
      if (compositeProgram) gl.deleteProgram(compositeProgram)
      if (quadBuffer) gl.deleteBuffer(quadBuffer)
      if (first) this.deleteBloomTarget(first)
      if (second) this.deleteBloomTarget(second)
      if (gl.isContextLost()) {
        this.invalidateContext()
        return null
      }
      throw error
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    }
  }

  private prepareBloom(): BloomResources | null {
    if (this.bloomUnavailable) return null
    const scale = Math.min(0.25, BLOOM_MAX_DIMENSION / Math.max(this.canvas.width, this.canvas.height))
    const width = Math.max(1, Math.floor(this.canvas.width * scale))
    const height = Math.max(1, Math.floor(this.canvas.height * scale))
    if (!this.bloom) this.bloom = this.createBloom(width, height)
    const bloom = this.bloom
    if (!bloom || (bloom.width === width && bloom.height === height)) return bloom
    try {
      if (!this.sizeBloomTarget(bloom.first, width, height) || !this.sizeBloomTarget(bloom.second, width, height)) {
        this.deleteBloom(bloom)
        this.bloom = null
        if (this.gl.isContextLost()) this.invalidateContext()
        else this.bloomUnavailable = true
        return null
      }
      bloom.width = width
      bloom.height = height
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
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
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
      gl.bufferData(gl.ARRAY_BUFFER, this.textVertices.byteLength, gl.DYNAMIC_DRAW)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
      gl.enable(gl.BLEND)
      return {
        worldProgram,
        worldPosition: gl.getAttribLocation(worldProgram, 'aPosition'),
        worldColor: gl.getAttribLocation(worldProgram, 'aColor'),
        worldHalf: gl.getUniformLocation(worldProgram, 'uHalf'),
        worldOffset: gl.getUniformLocation(worldProgram, 'uOffset'),
        worldBuffer,
        textProgram,
        textPosition: gl.getAttribLocation(textProgram, 'aPosition'),
        textUv: gl.getAttribLocation(textProgram, 'aUv'),
        textHalf: gl.getUniformLocation(textProgram, 'uHalf'),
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
    const [red, green, blue] = options.background
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(red, green, blue, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    gl.useProgram(resources.worldProgram)
    gl.uniform2f(resources.worldHalf, options.camera.halfWidth, options.camera.halfHeight)
    gl.uniform2f(resources.worldOffset, options.camera.offsetX, options.camera.offsetY)
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.worldBuffer)
    const requiredBytes = renderer.data.byteLength
    if (requiredBytes > this.uploadedBytes) {
      gl.bufferData(gl.ARRAY_BUFFER, requiredBytes, gl.DYNAMIC_DRAW)
      this.uploadedBytes = requiredBytes
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, renderer.data.subarray(0, renderer.vertexCount * 6))
    gl.enableVertexAttribArray(resources.worldPosition)
    gl.enableVertexAttribArray(resources.worldColor)
    gl.vertexAttribPointer(resources.worldPosition, 2, gl.FLOAT, false, 24, 0)
    gl.vertexAttribPointer(resources.worldColor, 4, gl.FLOAT, false, 24, 8)
    for (const batch of renderer.batches) {
      gl.blendFunc(gl.SRC_ALPHA, batch.blendMode === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArrays(gl.TRIANGLES, batch.first, batch.count)
    }

    const bloomIntensity = Math.min(1, options.bloomIntensity ?? 0)
    if (bloomIntensity > 0) {
      for (const batch of renderer.batches) {
        if (batch.blendMode !== 'additive') continue
        this.drawBloom(renderer, resources, bloomIntensity)
        if (this.contextLost || gl.isContextLost()) {
          this.invalidateContext()
          return
        }
        break
      }
    }
    this.drawText(labels, options.camera, resources)
  }

  private drawBloom(renderer: VectorRenderer, resources: GlResources, intensity: number): void {
    const bloom = this.prepareBloom()
    if (!bloom) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.first.framebuffer)
    gl.viewport(0, 0, bloom.width, bloom.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(resources.worldProgram)
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.worldBuffer)
    gl.enableVertexAttribArray(resources.worldPosition)
    gl.enableVertexAttribArray(resources.worldColor)
    gl.vertexAttribPointer(resources.worldPosition, 2, gl.FLOAT, false, 24, 0)
    gl.vertexAttribPointer(resources.worldColor, 4, gl.FLOAT, false, 24, 8)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE)
    for (const batch of renderer.batches) {
      if (batch.blendMode === 'additive') gl.drawArrays(gl.TRIANGLES, batch.first, batch.count)
    }

    gl.disableVertexAttribArray(resources.worldPosition)
    gl.disableVertexAttribArray(resources.worldColor)
    gl.bindBuffer(gl.ARRAY_BUFFER, bloom.quadBuffer)
    gl.useProgram(bloom.blurProgram)
    gl.enableVertexAttribArray(bloom.blurPosition)
    gl.vertexAttribPointer(bloom.blurPosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(bloom.blurSampler, 0)
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.second.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
    gl.uniform2f(bloom.blurStep, 1 / bloom.width, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloom.first.framebuffer)
    gl.bindTexture(gl.TEXTURE_2D, bloom.second.texture)
    gl.uniform2f(bloom.blurStep, 0, 1 / bloom.height)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    gl.disableVertexAttribArray(bloom.blurPosition)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(bloom.compositeProgram)
    gl.enableVertexAttribArray(bloom.compositePosition)
    gl.vertexAttribPointer(bloom.compositePosition, 2, gl.FLOAT, false, 8, 0)
    gl.uniform1i(bloom.compositeSampler, 0)
    gl.uniform1f(bloom.compositeIntensity, intensity)
    gl.bindTexture(gl.TEXTURE_2D, bloom.first.texture)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.disableVertexAttribArray(bloom.compositePosition)
  }

  private drawText(labels: readonly TextLabel[], camera: FrameCamera, resources: GlResources): void {
    const gl = this.gl
    for (const [label, entry] of this.textures) {
      if (labels.includes(label)) continue
      gl.deleteTexture(entry.texture)
      this.textures.delete(label)
    }
    gl.useProgram(resources.textProgram)
    gl.uniform2f(resources.textHalf, camera.halfWidth, camera.halfHeight)
    gl.uniform1i(resources.textSampler, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.textBuffer)
    gl.enableVertexAttribArray(resources.textPosition)
    gl.enableVertexAttribArray(resources.textUv)
    gl.vertexAttribPointer(resources.textPosition, 2, gl.FLOAT, false, 16, 0)
    gl.vertexAttribPointer(resources.textUv, 2, gl.FLOAT, false, 16, 8)

    for (const label of labels) {
      if (!label.visible || label.string === '') continue
      if (label.rasterRevision === 0) continue
      let entry = this.textures.get(label)
      if (!entry) {
        const texture = gl.createTexture()
        if (!texture) throw new Error('WebGL texture allocation failed')
        entry = { texture, uploadedRevision: -1 }
        this.textures.set(label, entry)
      }
      if (entry.uploadedRevision !== label.rasterRevision) {
        this.uploadLabelTexture(entry.texture, label)
        entry.uploadedRevision = label.rasterRevision
      }
      gl.bindTexture(gl.TEXTURE_2D, entry.texture)

      if (label.glow > 0) {
        // Neon bloom: additive copies of the label raster spread past the
        // glyphs. Dark pixels add nothing under gl.ONE, so only the glyphs
        // flare; the flicker rides in on the tint alpha.
        const cyan = (TITLE_GLOW.cyanAlpha / 0xff) * label.glow
        const magenta = (TITLE_GLOW.magentaAlpha / 0xff) * label.glow
        gl.blendFunc(gl.ONE, gl.ONE)
        gl.uniform4f(resources.textTint, GLOW_CYAN[0] * cyan, GLOW_CYAN[1] * cyan, GLOW_CYAN[2] * cyan, cyan)
        this.drawLabelQuad(label, TITLE_GLOW.cyanSpread, TITLE_GLOW.cyanOffsetX)
        gl.uniform4f(resources.textTint, GLOW_MAGENTA[0] * magenta, GLOW_MAGENTA[1] * magenta, GLOW_MAGENTA[2] * magenta, magenta)
        this.drawLabelQuad(label, TITLE_GLOW.magentaSpread, TITLE_GLOW.magentaOffsetX)
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.uniform4f(resources.textTint, 1, 1, 1, 1)
      this.drawLabelQuad(label, 1, 0)
    }
  }

  private drawLabelQuad(label: TextLabel, spread: number, offsetX: number): void {
    const gl = this.gl
    const halfWidth = label.config.width * 0.5 * spread
    const halfHeight = label.config.height * 0.5 * spread
    const centerX = label.x + offsetX
    const left = centerX - halfWidth
    const right = centerX + halfWidth
    const bottom = label.y - halfHeight
    const top = label.y + halfHeight
    const vertices = this.textVertices
    vertices[0] = left
    vertices[1] = bottom
    vertices[2] = 0
    vertices[3] = 0
    vertices[4] = right
    vertices[5] = bottom
    vertices[6] = 1
    vertices[7] = 0
    vertices[8] = left
    vertices[9] = top
    vertices[10] = 0
    vertices[11] = 1
    vertices[12] = right
    vertices[13] = bottom
    vertices[14] = 1
    vertices[15] = 0
    vertices[16] = right
    vertices[17] = top
    vertices[18] = 1
    vertices[19] = 1
    vertices[20] = left
    vertices[21] = top
    vertices[22] = 0
    vertices[23] = 1
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
  }

  private uploadLabelTexture(texture: WebGLTexture, label: TextLabel): void {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, label.raster as TexImageSource)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
}
