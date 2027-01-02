'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer, VERTEX_WORDS, VERTEX_STRIDE_BYTES, INSTANCE_WORDS, INSTANCE_STRIDE_BYTES } = require('../assets/scripts/renderer.ts')
const { GlSurface } = require('../assets/scripts/gl-surface.ts')
const { PAINTINGS } = require('../assets/scripts/scenery.ts')
const { TextLabel } = require('../assets/scripts/text-surface.ts')
const { rasterizeLabelWith } = require('../assets/scripts/platform.ts')

class MockGl {
  constructor(options = {}) {
    this.calls = []
    this.nextId = 0
    this.lost = false
    this.contextGeneration = 0
    this.framebuffer = null
    this.texture = null
    this.buffer = null
    this.program = null
    this.blending = false
    this.blendFactors = []
    this.viewportValue = []
    this.attachments = new Map()
    this.pointers = new Map()
    this.draws = []
    this.statusChecks = 0
    this.options = options
    const constants = ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'ARRAY_BUFFER', 'DYNAMIC_DRAW', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL', 'UNPACK_FLIP_Y_WEBGL', 'BLEND', 'COLOR_BUFFER_BIT', 'FLOAT', 'SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'TRIANGLES', 'TEXTURE0', 'TEXTURE_2D', 'RGBA', 'UNSIGNED_BYTE', 'TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER', 'NEAREST', 'LINEAR', 'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'CLAMP_TO_EDGE', 'FRAMEBUFFER', 'COLOR_ATTACHMENT0', 'FRAMEBUFFER_COMPLETE', 'STATIC_DRAW', 'OUT_OF_MEMORY', 'ELEMENT_ARRAY_BUFFER', 'UNSIGNED_SHORT', 'TRIANGLE_STRIP']
    constants.forEach((name, index) => { this[name] = index + 1 })
    this.NO_ERROR = 0
    const operations = ['shaderSource', 'compileShader', 'deleteShader', 'attachShader', 'linkProgram', 'deleteProgram', 'bindBuffer', 'bufferData', 'pixelStorei', 'enable', 'disable', 'deleteBuffer', 'deleteTexture', 'viewport', 'clearColor', 'clear', 'useProgram', 'uniform2f', 'uniform1i', 'uniform1f', 'uniform4f', 'bufferSubData', 'enableVertexAttribArray', 'disableVertexAttribArray', 'vertexAttribPointer', 'blendFunc', 'drawArrays', 'activeTexture', 'bindTexture', 'texImage2D', 'texParameteri', 'bindFramebuffer', 'framebufferTexture2D', 'deleteFramebuffer', 'vertexAttribDivisorANGLE', 'drawElementsInstancedANGLE', 'drawArraysInstancedANGLE']
    for (const name of operations) this[name] = (...args) => {
      this.calls.push({ name, args })
      this.track(name, args)
    }
  }

  track(name, args) {
    if (name === 'shaderSource') args[0].source = args[1]
    else if (name === 'attachShader') (args[0].shaders ??= []).push(args[1])
    else if (name === 'useProgram') this.program = args[0]
    else if (name === 'bindFramebuffer') this.framebuffer = args[1]
    else if (name === 'bindTexture') this.texture = args[1]
    else if (name === 'bindBuffer') this.buffer = args[1]
    else if (name === 'framebufferTexture2D') this.attachments.set(this.framebuffer, args[3])
    else if (name === 'viewport') this.viewportValue = args
    else if (name === 'blendFunc') this.blendFactors = args
    else if (name === 'enable' && args[0] === this.BLEND) this.blending = true
    else if (name === 'disable' && args[0] === this.BLEND) this.blending = false
    else if (name === 'vertexAttribPointer') this.pointers.set(args[0], { buffer: this.buffer, stride: args[4], offset: args[5] })
    else if (name === 'drawArrays') {
      const role = this.role(this.program)
      if (role !== 'world' && this.framebuffer && this.attachments.get(this.framebuffer) === this.texture) throw new Error('framebuffer texture feedback')
      this.draws.push({ role, framebuffer: this.framebuffer, texture: this.texture, blending: this.blending, blendFactors: this.blendFactors, viewport: this.viewportValue, first: args[1], count: args[2], pointers: new Map(this.pointers) })
    } else if (name === 'drawElementsInstancedANGLE' || name === 'drawArraysInstancedANGLE') {
      const role = this.role(this.program)
      if (role !== 'world' && this.framebuffer && this.attachments.get(this.framebuffer) === this.texture) throw new Error('framebuffer texture feedback')
      const count = name === 'drawElementsInstancedANGLE' ? args[1] * args[4] : args[2] * args[3]
      this.draws.push({ role, framebuffer: this.framebuffer, texture: this.texture, blending: this.blending, blendFactors: this.blendFactors, viewport: this.viewportValue, first: 0, count, instanced: true, pointers: new Map(this.pointers) })
    }
  }

  role(program) {
    const source = program.shaders.map(shader => shader.source).join('\n')
    return source.includes('uOffset') ? 'world' : source.includes('uStep') ? 'blur' : source.includes('uIntensity') ? 'composite' : 'text'
  }

  resource(kind) {
    const resource = { kind, id: ++this.nextId }
    this.calls.push({ name: `create${kind}`, args: [resource] })
    return resource
  }

  createShader(type) {
    const shader = this.resource('Shader')
    shader.type = type
    return shader
  }

  createProgram() {
    const program = this.resource('Program')
    program.contextGeneration = this.contextGeneration
    return program
  }
  createBuffer() { return this.options.failBuffers ? null : this.resource('Buffer') }
  createTexture() {
    if (this.options.loseDuringTexture) this.lost = true
    return this.lost || this.options.failTextures ? null : this.resource('Texture')
  }
  createFramebuffer() { return this.options.failFramebuffers ? null : this.resource('Framebuffer') }
  checkFramebufferStatus() {
    this.statusChecks += 1
    this.calls.push({ name: 'checkFramebufferStatus', args: [this.framebuffer] })
    if (this.options.loseDuringStatus) this.lost = true
    if (this.lost) return -1
    return this.options.incompleteAt === this.statusChecks ? -1 : this.FRAMEBUFFER_COMPLETE
  }
  getError() {
    if (this.options.loseDuringStorage) this.lost = true
    return this.lost || this.options.textureStorageError ? this.OUT_OF_MEMORY : this.NO_ERROR
  }
  getShaderParameter(shader) {
    if (this.options.loseDuringShader) this.lost = true
    return !this.lost && shader.type !== this.options.failShaderType
  }
  getShaderInfoLog() { return 'mock shader error' }
  getProgramParameter() { return !this.options.failLink }
  getProgramInfoLog() { return 'mock link error' }
  getAttribLocation(program, name) {
    if (name === 'aLight') return 4
    if (this.options.variedAttributes) {
      const locations = { world: { aPosition: 3, aColor: 0, aAlpha: 1 }, text: { aPosition: 2, aUv: 3 }, blur: { aPosition: 0 }, composite: { aPosition: 2 } }
      return locations[this.role(program)][name]
    }
    const instanced = { aCorner: 3, aGeom: 4, aExtra: 5 }
    if (name in instanced) return instanced[name]
    return name === 'aPosition' ? 0 : name === 'aAlpha' ? 2 : 1
  }
  getUniformLocation(program, name) { return { program, name } }
  isContextLost() { return this.lost }
  isProgram(program) {
    this.calls.push({ name: 'isProgram', args: [program] })
    return !this.lost && program.contextGeneration === this.contextGeneration
  }

  getExtension(name) {
    this.calls.push({ name: 'getExtension', args: [name] })
    if (name !== 'ANGLE_instanced_arrays' || (!this.options.instancing && !this.options.extensionWithoutDraw)) return null
    const extension = this.instancing ??= { vertexAttribDivisorANGLE: (index, divisor) => this.vertexAttribDivisorANGLE(index, divisor) }
    if (!this.options.extensionWithoutDraw) extension.drawElementsInstancedANGLE = (mode, count, type, offset, instances) => this.drawElementsInstancedANGLE(mode, count, type, offset, instances)
    return extension
  }

  named(name) { return this.calls.filter((call) => call.name === name) }
}

class MockCanvas {
  constructor(gl) {
    this.gl = gl
    this.width = 390
    this.height = 844
    this.listeners = new Map()
  }

  getContext() { return this.gl }
  addEventListener(type, listener) { this.listeners.set(type, listener) }
  removeEventListener(type, listener) {
    if (this.listeners.get(type) === listener) this.listeners.delete(type)
  }

  dispatch(type) {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    this.listeners.get(type)?.(event)
    return event
  }
}

const FRAME_OPTIONS = {
  camera: { halfWidth: 360, halfHeight: 780, offsetX: 0, offsetY: 0 },
  background: [0, 0, 0]
}

function createLabel() {
  return new TextLabel({ width: 200, height: 40, fontSize: 20, lineHeight: 24, outlineWidth: 0, align: 'left', monospace: true }, (width, height) => ({ width, height }))
}

function rasterize(label) {
  rasterizeLabelWith({ clearRect() {}, strokeText() {}, fillText() {} }, label, label.pixelWidth, label.pixelHeight)
}

test('completed HUD rasters upload exactly once per revision and per surface', () => {
  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = new VectorRenderer(64)
  const label = createLabel()
  label.setText('SCORE 0')
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 0)

  rasterize(label)
  assert.equal(label.dirty, false)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  label.setText('SCORE 0')
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 1)

  label.setText('SCORE 100')
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 1)
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 2)

  label.setColor('#00ffff')
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 3)

  label.dirty = true
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 4)
  assert.equal(label.rasterRevision, 4)

  const secondGl = new MockGl()
  const secondSurface = new GlSurface(new MockCanvas(secondGl))
  secondSurface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(secondGl.named('texImage2D').length, 1)
  assert.equal(label.rasterRevision, 4)
})

test('paper HUD reverses type and outline once per palette change and keeps warning ink separate', () => {
  const { COLORS, PAPER_TEXT } = require('../assets/scripts/design-tokens.ts')
  const label = new TextLabel({ ...createLabel().config, outlineWidth: 1 }, () => ({}))
  label.setText('松手脱险')
  const context = { clearRect() {}, strokeText() {}, fillText() {} }
  const draw = () => {
    rasterizeLabelWith(context, label, label.pixelWidth, label.pixelHeight)
    return [context.fillStyle, context.strokeStyle]
  }
  assert.deepEqual(draw(), [COLORS.white, COLORS.background])
  label.paper = true
  assert.equal(label.dirty, true)
  assert.deepEqual(draw(), [PAPER_TEXT.ink, PAPER_TEXT.stock])
  label.paper = true
  assert.equal(label.dirty, false)
  label.setColor(COLORS.red)
  assert.deepEqual(draw(), [PAPER_TEXT.warning, PAPER_TEXT.stock])
  label.paper = false
  assert.equal(label.dirty, true)
  assert.deepEqual(draw(), [COLORS.red, COLORS.background])
  assert.equal(label.rasterRevision, 4)
})

test('blend batches preserve primitive order, merge adjacent modes, and reset each frame', () => {
  const renderer = new VectorRenderer(64)
  renderer.begin()
  renderer.rectFill(0, 0, 1, 1)
  renderer.setBlendMode('additive')
  renderer.setBlendMode('alpha')
  renderer.rectFill(0, 0, 1, 1)
  renderer.setBlendMode('additive')
  renderer.segment(0, 0, 1, 1)
  renderer.setBlendMode('additive')
  renderer.rectFill(0, 0, 1, 1)
  renderer.setBlendMode('alpha')
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [
    { blendMode: 'alpha', first: 0, count: 12 },
    { blendMode: 'additive', first: 12, count: 12 },
    { blendMode: 'alpha', first: 24, count: 6 }
  ])

  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.deepEqual(gl.calls.filter((call) => call.name === 'blendFunc' || call.name === 'drawArrays'), [
    { name: 'blendFunc', args: [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA] },
    { name: 'drawArrays', args: [gl.TRIANGLES, 0, 12] },
    { name: 'blendFunc', args: [gl.SRC_ALPHA, gl.ONE] },
    { name: 'drawArrays', args: [gl.TRIANGLES, 12, 12] },
    { name: 'blendFunc', args: [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA] },
    { name: 'drawArrays', args: [gl.TRIANGLES, 24, 6] }
  ])
  const uploads = gl.named('bufferSubData')
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].args[2].length, renderer.vertexCount * VERTEX_WORDS)

  renderer.setBlendMode('additive')
  renderer.begin()
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [{ blendMode: 'alpha', first: 0, count: 6 }])
})

test('cached circle coordinates preserve exact tessellation across sizes and detail levels', () => {
  const renderer = new VectorRenderer(4096)
  const reference = new VectorRenderer(4096)
  for (const radius of [0, 2, 10, 31]) {
    for (const quality of [4, 10, 12.5, 30]) {
      renderer.begin()
      reference.begin()
      renderer.setWidth(2)
      reference.setWidth(2)
      renderer.ring(14, -12, radius, quality)
      for (let index = 0; index < quality; index += 1) {
        const a0 = index / quality * Math.PI * 2
        const a1 = (index + 1) / quality * Math.PI * 2
        reference.segment(14 + Math.cos(a0) * radius, -12 + Math.sin(a0) * radius,
          14 + Math.cos(a1) * radius, -12 + Math.sin(a1) * radius)
      }
      renderer.disc(14, -12, radius, quality)
      for (let index = 0; index < quality; index += 1) {
        const a0 = index / quality * Math.PI * 2
        const a1 = (index + 1) / quality * Math.PI * 2
        reference.triangle(14, -12, 14 + Math.cos(a0) * radius, -12 + Math.sin(a0) * radius,
          14 + Math.cos(a1) * radius, -12 + Math.sin(a1) * radius)
      }
      assert.equal(renderer.vertexCount, reference.vertexCount)
      assert.deepEqual(renderer.data.subarray(0, renderer.vertexCount * VERTEX_WORDS), reference.data.subarray(0, reference.vertexCount * VERTEX_WORDS))
    }
  }
})

test('reading batches during drawing does not duplicate ranges or retain empty mode switches', () => {
  const renderer = new VectorRenderer(64)
  assert.deepEqual(renderer.batches, [])
  renderer.setBlendMode('additive')
  renderer.segment(1, 1, 1, 1)
  assert.deepEqual(renderer.batches, [])
  renderer.setBlendMode('alpha')
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [{ blendMode: 'alpha', first: 0, count: 6 }])
  assert.deepEqual(renderer.batches, [{ blendMode: 'alpha', first: 0, count: 6 }])
  renderer.setBlendMode('additive')
  renderer.setBlendMode('alpha')
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [{ blendMode: 'alpha', first: 0, count: 12 }])
  renderer.setBlendMode('additive')
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [
    { blendMode: 'alpha', first: 0, count: 12 },
    { blendMode: 'additive', first: 12, count: 6 }
  ])
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [
    { blendMode: 'alpha', first: 0, count: 12 },
    { blendMode: 'additive', first: 12, count: 12 }
  ])
  renderer.begin()
  assert.deepEqual(renderer.batches, [])
  renderer.setBlendMode('additive')
  renderer.rectFill(0, 0, 1, 1)
  assert.deepEqual(renderer.batches, [{ blendMode: 'additive', first: 0, count: 6 }])
})

test('context loss suspends draws and restoration rebuilds buffers, shaders, and HUD textures', () => {
  const gl = new MockGl()
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64)
  renderer.rectFill(0, 0, 1, 1)
  const label = createLabel()
  label.setText('LIVES 3')
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  const uploadsBeforeLoss = gl.named('bufferData').length
  const drawsBeforeLoss = gl.named('drawArrays').length

  gl.lost = true
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss)
  assert.equal(canvas.dispatch('webglcontextlost').defaultPrevented, true)
  label.setText('LIVES 2')
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss)

  gl.lost = false
  canvas.dispatch('webglcontextrestored')
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('createProgram').length, 4)
  assert.equal(gl.named('createBuffer').length, 4)
  assert.equal(gl.named('createTexture').length, 2)
  assert.equal(gl.named('bufferData').length, uploadsBeforeLoss + 2)
  assert.equal(gl.named('texImage2D').length, 2)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss + 2)
  assert.equal(label.dirty, false)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('texImage2D').length, 2)
  assert.equal(gl.named('isProgram').length, 0)
  canvas.dispatch('webglcontextrestored')
  assert.equal(gl.named('createProgram').length, 4)
})

test('canvases without context events recover both observed and background context losses', () => {
  const gl = new MockGl()
  const canvas = { width: 390, height: 844, getContext: () => gl }
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64)
  renderer.rectFill(0, 0, 1, 1)
  const label = createLabel()
  label.setText('SCORE 0')
  rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  const drawsBeforeLoss = gl.named('drawArrays').length

  gl.lost = true
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  label.setText('SCORE 100')
  rasterize(label)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss)
  assert.equal(gl.named('createProgram').length, 2)
  gl.contextGeneration += 1
  gl.lost = false
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('createProgram').length, 4)
  assert.equal(gl.named('createBuffer').length, 4)
  assert.equal(gl.named('bufferData').length, 4)
  assert.equal(gl.named('texImage2D').length, 2)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss + 2)

  gl.contextGeneration += 1
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('createProgram').length, 6)
  assert.equal(gl.named('createBuffer').length, 6)
  assert.equal(gl.named('bufferData').length, 6)
  assert.equal(gl.named('texImage2D').length, 3)
  assert.equal(gl.named('drawArrays').length, drawsBeforeLoss + 4)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('createProgram').length, 6)
  assert.equal(gl.named('texImage2D').length, 3)
  assert.equal(gl.named('deleteProgram').length, 0)
  surface.dispose()
  assert.equal(gl.named('deleteProgram').length, 2)
})

test('removed labels and disposed surfaces release their live GL resources', () => {
  const gl = new MockGl()
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64)
  const labels = [createLabel(), createLabel()]
  for (const label of labels) {
    label.setText('READY')
    rasterize(label)
  }
  surface.drawFrame(renderer, labels, FRAME_OPTIONS)
  surface.drawFrame(renderer, [labels[1]], FRAME_OPTIONS)
  assert.equal(gl.named('deleteTexture').length, 1)

  surface.dispose()
  surface.dispose()
  assert.equal(gl.named('deleteProgram').length, 2)
  assert.equal(gl.named('deleteBuffer').length, 2)
  assert.equal(gl.named('deleteTexture').length, 2)
  assert.equal(canvas.listeners.size, 0)
  const callsAfterDispose = gl.calls.length
  surface.drawFrame(renderer, labels, FRAME_OPTIONS)
  canvas.dispatch('webglcontextrestored')
  assert.equal(gl.calls.length, callsAfterDispose)
})

test('unsupported GL and allocation failures fail clearly and free partial resources', () => {
  assert.throws(() => new GlSurface(null), /requires a canvas/)
  assert.throws(() => new GlSurface(new MockCanvas(null)), /unavailable/)

  const shaderGl = new MockGl()
  shaderGl.options.failShaderType = shaderGl.FRAGMENT_SHADER
  assert.throws(() => new GlSurface(new MockCanvas(shaderGl)), /shader compile failed/)
  assert.equal(shaderGl.named('deleteShader').length, 2)
  assert.equal(shaderGl.named('deleteProgram').length, 1)

  const bufferGl = new MockGl({ failBuffers: true })
  assert.throws(() => new GlSurface(new MockCanvas(bufferGl)), /buffer allocation failed/)
  assert.equal(bufferGl.named('deleteProgram').length, 2)

  const linkGl = new MockGl({ failLink: true })
  assert.throws(() => new GlSurface(new MockCanvas(linkGl)), /program link failed/)
  assert.equal(linkGl.named('deleteShader').length, 2)
  assert.equal(linkGl.named('deleteProgram').length, 1)
})

function bloomScene() {
  const renderer = new VectorRenderer(64)
  renderer.rectFill(0, 0, 1, 1)
  renderer.setBlendMode('additive')
  renderer.rectFill(2, 0, 1, 1)
  renderer.setBlendMode('alpha')
  renderer.rectFill(4, 0, 1, 1)
  renderer.setBlendMode('additive')
  renderer.rectFill(6, 0, 1, 1)
  renderer.setBlendMode('alpha')
  renderer.rectFill(8, 0, 1, 1)
  return renderer
}

test('bloom captures only additive ranges with one world upload, two blur passes, then crisp HUD', () => {
  const gl = new MockGl({ variedAttributes: true })
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = bloomScene()
  const label = createLabel()
  label.setText('READY')
  rasterize(label)
  const options = { ...FRAME_OPTIONS, bloomIntensity: 0.6 }
  surface.drawFrame(renderer, [label], options)
  const buffers = gl.named('createBuffer').map(call => call.args[0])
  const framebuffers = gl.named('createFramebuffer').map(call => call.args[0])
  const capture = gl.draws.filter(draw => draw.role === 'world' && draw.framebuffer)
  assert.deepEqual(capture.map(draw => [draw.first, draw.count]), [[6, 6], [18, 6]])
  for (const draw of capture) {
    assert.equal(draw.framebuffer, framebuffers[0])
    assert.deepEqual(draw.viewport, [0, 0, 97, 211])
    assert.deepEqual(draw.blendFactors, [gl.SRC_ALPHA, gl.ONE])
    assert.equal(draw.pointers.get(3).buffer, buffers[0])
    assert.equal(draw.pointers.get(0).buffer, buffers[0])
    assert.equal(draw.pointers.get(3).stride, VERTEX_STRIDE_BYTES)
  }
  const blur = gl.draws.filter(draw => draw.role === 'blur')
  assert.equal(blur.length, 4)
  assert.equal(blur[0].framebuffer, framebuffers[1])
  assert.equal(blur[0].texture, gl.attachments.get(framebuffers[0]))
  assert.equal(blur[1].framebuffer, framebuffers[0])
  assert.equal(blur[1].texture, gl.attachments.get(framebuffers[1]))
  for (const draw of blur) {
    assert.equal(draw.blending, false)
    assert.equal(draw.pointers.get(0).buffer, buffers[2])
  }
  assert.deepEqual(gl.named('uniform2f').filter(call => call.args[0].name === 'uStep').map(call => call.args.slice(1)), [
    [1.15 / 97, 0], [0, 1.15 / 211],
    [1.65 / 48, 0], [0, 1.65 / 105]
  ])
  const composites = gl.draws.filter(draw => draw.role === 'composite')
  assert.equal(composites.length, 2)
  const composite = composites[0]
  assert.equal(composite.framebuffer, null)
  assert.deepEqual(composite.viewport, [0, 0, 390, 844])
  assert.deepEqual(composite.blendFactors, [gl.ONE, gl.ONE])
  assert.equal(composite.pointers.get(2).buffer, buffers[2])
  const hud = gl.draws.at(-1)
  assert.equal(hud.role, 'text')
  assert.equal(hud.framebuffer, null)
  assert.equal(hud.pointers.get(2).buffer, buffers[1])
  assert.equal(hud.pointers.get(3).buffer, buffers[1])
  assert.deepEqual(hud.blendFactors, [gl.ONE, gl.ONE_MINUS_SRC_ALPHA])
  assert.equal(gl.named('bufferSubData').length, 1)

  const allocationCounts = ['createBuffer', 'createProgram', 'createTexture', 'createFramebuffer', 'texImage2D', 'checkFramebufferStatus', 'bufferData'].map(name => [name, gl.named(name).length])
  const firstFrameDraws = gl.draws.length
  surface.drawFrame(renderer, [label], options)
  for (const [name, count] of allocationCounts) assert.equal(gl.named(name).length, count, name)
  assert.equal(gl.named('bufferSubData').length, 2)
  assert.equal(gl.draws[firstFrameDraws].pointers.get(3).buffer, buffers[0])
  assert.equal(gl.draws[firstFrameDraws].pointers.get(0).buffer, buffers[0])
})

test('disabled bloom and scenes without additive geometry allocate and draw no post processing', () => {
  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = bloomScene()
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 0 })
  renderer.begin()
  renderer.rectFill(0, 0, 1, 1)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 1 })
  assert.equal(gl.named('createFramebuffer').length, 0)
  assert.equal(gl.draws.filter(draw => draw.role !== 'world').length, 0)
  assert.equal(gl.named('bufferSubData').length, 3)

  renderer.setBlendMode('additive')
  renderer.rectFill(2, 0, 1, 1)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 1 })
  const postDraws = gl.draws.filter(draw => draw.framebuffer || draw.role !== 'world').length
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.equal(gl.draws.filter(draw => draw.framebuffer || draw.role !== 'world').length, postDraws)
  assert.equal(gl.named('createFramebuffer').length, 4)
})

test('bloom resizes both reusable textures within bounds and releases every resource once', () => {
  const gl = new MockGl()
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = bloomScene()
  const options = { ...FRAME_OPTIONS, bloomIntensity: 1 }
  surface.drawFrame(renderer, [], options)
  canvas.width = 10000
  canvas.height = 4000
  surface.drawFrame(renderer, [], options)
  assert.deepEqual(gl.named('texImage2D').slice(-4).map(call => call.args.slice(3, 5)), [[384, 153], [384, 153], [192, 76], [192, 76]])
  canvas.width = 1
  canvas.height = 1
  surface.drawFrame(renderer, [], options)
  assert.deepEqual(gl.named('texImage2D').slice(-4).map(call => call.args.slice(3, 5)), [[1, 1], [1, 1], [1, 1], [1, 1]])
  assert.equal(gl.named('createTexture').length, 4)
  assert.equal(gl.named('createFramebuffer').length, 4)
  assert.equal(gl.named('createProgram').length, 4)
  surface.dispose()
  surface.dispose()
  assert.equal(gl.named('deleteTexture').length, 4)
  assert.equal(gl.named('deleteFramebuffer').length, 4)
  assert.equal(gl.named('deleteProgram').length, 4)
  assert.equal(gl.named('deleteBuffer').length, 3)
})

test('incomplete bloom targets degrade to normal rendering until the context is restored', () => {
  for (const incompleteAt of [1, 2]) {
    const gl = new MockGl({ incompleteAt })
    const canvas = new MockCanvas(gl)
    const surface = new GlSurface(canvas)
    const renderer = bloomScene()
    const label = createLabel()
    label.setText('READY')
    rasterize(label)
    const options = { ...FRAME_OPTIONS, bloomIntensity: 1 }
    surface.drawFrame(renderer, [label], options)
    assert.equal(gl.draws.filter(draw => draw.role === 'blur' || draw.role === 'composite').length, 0)
    assert.equal(gl.draws.at(-1).role, 'text')
    assert.equal(gl.draws.at(-1).framebuffer, null)
    assert.deepEqual(gl.draws.at(-1).viewport, [0, 0, 390, 844])
    assert.equal(gl.named('deleteTexture').length, 2)
    assert.equal(gl.named('deleteFramebuffer').length, 2)
    assert.equal(gl.named('deleteProgram').length, 2)
    const statusChecks = gl.statusChecks
    surface.drawFrame(renderer, [label], options)
    assert.equal(gl.statusChecks, statusChecks)
    gl.lost = true
    canvas.dispatch('webglcontextlost')
    gl.lost = false
    canvas.dispatch('webglcontextrestored')
    surface.drawFrame(renderer, [label], options)
    assert.equal(gl.draws.filter(draw => draw.role === 'composite').length, 2)
  }
})

test('bloom resources rebuild after event and missed background context losses', () => {
  for (const withEvents of [true, false]) {
    const gl = new MockGl()
    const canvas = withEvents ? new MockCanvas(gl) : { width: 390, height: 844, getContext: () => gl }
    const surface = new GlSurface(canvas)
    const renderer = bloomScene()
    const options = { ...FRAME_OPTIONS, bloomIntensity: 1 }
    surface.drawFrame(renderer, [], options)
    if (withEvents) {
      gl.lost = true
      canvas.dispatch('webglcontextlost')
      gl.lost = false
      canvas.dispatch('webglcontextrestored')
    } else gl.contextGeneration += 1
    surface.drawFrame(renderer, [], options)
    assert.equal(gl.named('createProgram').length, 8)
    assert.equal(gl.named('createBuffer').length, 6)
    assert.equal(gl.named('createFramebuffer').length, 8)
    assert.equal(gl.named('texImage2D').length, 8)
    surface.dispose()
    assert.equal(gl.named('deleteFramebuffer').length, 4)
    assert.equal(gl.named('deleteProgram').length, 4)
  }
})

test('bloom allocation and shader failures stay visible and clean partial resources', () => {
  for (const failure of ['failTextures', 'failFramebuffers', 'textureStorageError', 'failShaderType']) {
    const gl = new MockGl()
    const surface = new GlSurface(new MockCanvas(gl))
    gl.options[failure] = failure === 'failShaderType' ? gl.FRAGMENT_SHADER : true
    assert.throws(() => surface.drawFrame(bloomScene(), [], { ...FRAME_OPTIONS, bloomIntensity: 1 }), /allocation failed|compile failed/)
    assert.equal(gl.framebuffer, null)
    assert.deepEqual(gl.viewportValue, [0, 0, 390, 844])
    assert.equal(gl.named('deleteFramebuffer').length, gl.named('createFramebuffer').length)
    assert.equal(gl.named('deleteTexture').length, gl.named('createTexture').length)
    assert.equal(gl.named('deleteProgram').length, gl.named('createProgram').length - 2)
  }
})

test('context loss during bloom creation or resize skips stale HUD resources and recovers next frame', () => {
  for (const failure of ['loseDuringTexture', 'loseDuringShader', 'loseDuringStorage', 'loseDuringStatus']) {
    for (const resize of [false, true]) {
      if (resize && (failure === 'loseDuringTexture' || failure === 'loseDuringShader')) continue
      const gl = new MockGl()
      const canvas = { width: 390, height: 844, getContext: () => gl }
      const surface = new GlSurface(canvas)
      const renderer = bloomScene()
      const label = createLabel()
      label.setText('READY')
      rasterize(label)
      const options = { ...FRAME_OPTIONS, bloomIntensity: 0.6 }
      if (resize) {
        surface.drawFrame(renderer, [label], options)
        canvas.width = 844
        canvas.height = 390
      }
      const textDrawsBeforeLoss = gl.draws.filter(draw => draw.role === 'text').length
      gl.options[failure] = true
      assert.doesNotThrow(() => surface.drawFrame(renderer, [label], options))
      assert.equal(surface.available, false)
      assert.equal(gl.draws.filter(draw => draw.role === 'text').length, textDrawsBeforeLoss)
      gl.options[failure] = false
      gl.lost = false
      gl.contextGeneration += 1
      surface.drawFrame(renderer, [label], options)
      assert.equal(surface.available, true)
      assert.equal(gl.draws.at(-1).role, 'text')
      assert.equal(gl.draws.at(-2).role, 'composite')
      assert.equal(gl.framebuffer, null)
      surface.dispose()
    }
  }
})

test('compact vertices preserve RGB bytes and full float alpha across buffer growth', () => {
  const renderer = new VectorRenderer(3)
  const colors = ['#000000', '#0102ff', '#ffffff', '#7f80a3']
  for (let i = 0; i < colors.length; i++) {
    renderer.setColor(colors[i])
    renderer.setAlpha(0.1234567 + i * 0.1)
    renderer.rectFill(i, -i, 2, 3)
  }
  assert.equal(VERTEX_STRIDE_BYTES, 16)
  const bytes = new Uint8Array(renderer.data.buffer)
  for (let i = 0; i < renderer.vertexCount; i++) {
    const group = Math.floor(i / 6), value = parseInt(colors[group].slice(1), 16)
    assert.deepEqual(Array.from(bytes.subarray(i * 16 + 8, i * 16 + 11)), [value >> 16 & 255, value >> 8 & 255, value & 255])
    assert.equal(renderer.data[i * 4 + 3], Math.fround(0.1234567 + group * 0.1))
  }
  const gl = new MockGl(), surface = new GlSurface(new MockCanvas(gl))
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  const pointers = gl.named('vertexAttribPointer').map(call => call.args)
  assert.ok(pointers.some(args => args[1] === 3 && args[2] === gl.UNSIGNED_BYTE && args[3] === true && args[4] === 16 && args[5] === 8))
  assert.ok(pointers.some(args => args[1] === 1 && args[2] === gl.FLOAT && args[4] === 16 && args[5] === 12))
  assert.equal(gl.named('bufferSubData')[0].args[2].byteLength, renderer.vertexCount * 16)
})

test('HUD movement and neon copies use a static quad without dynamic vertex uploads', () => {
  const { TITLE_GLOW } = require('../assets/scripts/design-tokens.ts')
  const gl = new MockGl(), surface = new GlSurface(new MockCanvas(gl))
  const renderer = new VectorRenderer(), label = createLabel()
  label.setText('NEON'); label.x = 13; label.y = -22; label.glow = 0.8; rasterize(label)
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  const rectangles = gl.named('uniform4f').filter(call => call.args[0].name === 'uRect').map(call => call.args.slice(1))
  assert.deepEqual(rectangles, [
    [13 + TITLE_GLOW.cyanOffsetX, -22, 100 * TITLE_GLOW.cyanSpread, 20 * TITLE_GLOW.cyanSpread],
    [13 + TITLE_GLOW.magentaOffsetX, -22, 100 * TITLE_GLOW.magentaSpread, 20 * TITLE_GLOW.magentaSpread],
    [13, -22, 100, 20]
  ])
  label.x = -40; label.glow = 0
  surface.drawFrame(renderer, [label], FRAME_OPTIONS)
  assert.equal(gl.named('bufferSubData').length, 2, 'only world geometry uploads, no label geometry uploads')
  assert.equal(gl.named('texImage2D').length, 1, 'moving a label must not rerasterize or reupload it')
  assert.deepEqual(gl.named('uniform4f').filter(call => call.args[0].name === 'uRect').at(-1).args.slice(1), [-40, -22, 100, 20])
})

// ---- Instanced backend ---------------------------------------------------

function drawPrimitiveMix(renderer) {
  renderer.begin()
  renderer.setColor('#42efff', 200)
  renderer.setWidth(3)
  renderer.segment(10, -4, 80, 30)
  renderer.segment(5, 5, 5, 5)
  renderer.segment(-7.25, 3.5, -7.25005, 3.5)
  renderer.setBlendMode('additive')
  renderer.rectFill(-20, -10, 40, 20)
  renderer.disc(3, 7, 11, 10)
  renderer.disc(-5, 2, 6, 30)
  renderer.setBlendMode('alpha')
  renderer.setColor('#ff48ed', 128)
  renderer.polygon([1, 0, 0, 1, -1, 0, 0, -1, 0.5, 0.5], 4, -2, 3, 0.7, true, true)
  renderer.rectStroke(0, 0, 10, 10)
  renderer.ring(2, 2, 9, 12)
  renderer.arc(0, 0, 5, 0.2, 1.3)
  renderer.polyline([0, 0, 3, 4, -2, 5], true)
}

function decodeTriangles(renderer) {
  const triangles = []
  for (let first = 0; first < renderer.vertexCount; first += 3) {
    const vertex = (index) => [renderer.data[index * VERTEX_WORDS], renderer.data[index * VERTEX_WORDS + 1], new Uint8Array(renderer.data.buffer)[index * 16 + 8], new Uint8Array(renderer.data.buffer)[index * 16 + 9], new Uint8Array(renderer.data.buffer)[index * 16 + 10], renderer.data[index * VERTEX_WORDS + 3]]
    triangles.push([vertex(first), vertex(first + 1), vertex(first + 2)])
  }
  return triangles
}

test('instanced records expand into the direct triangles, colours and alpha in order', () => {
  const direct = new VectorRenderer(4096)
  drawPrimitiveMix(direct)
  const instanced = new VectorRenderer(4096, true)
  drawPrimitiveMix(instanced)
  assert.equal(instanced.isInstanced, true)
  assert.equal(instanced.vertexCount, direct.vertexCount)
  assert.deepEqual(instanced.stats, direct.stats)
  assert.ok(instanced.instanceCount > 0)
  assert.ok(instanced.instanceCount * INSTANCE_STRIDE_BYTES < direct.vertexCount * VERTEX_STRIDE_BYTES)

  const expanded = instanced.expand()
  assert.equal(instanced.isInstanced, false)
  assert.equal(expanded, instanced.instanceCount * 6)
  const real = decodeTriangles(instanced).filter((triangle) => {
    const [[ax, ay], [bx, by], [cx, cy]] = triangle
    return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) > 1e-9
  })
  const expected = decodeTriangles(direct)
  assert.equal(real.length, expected.length)
  for (let index = 0; index < expected.length; index += 1) {
    for (let corner = 0; corner < 3; corner += 1) {
      assert.ok(Math.abs(real[index][corner][0] - expected[index][corner][0]) < 1e-3, `triangle ${index} corner ${corner} x`)
      assert.ok(Math.abs(real[index][corner][1] - expected[index][corner][1]) < 1e-3, `triangle ${index} corner ${corner} y`)
      assert.deepEqual(real[index][corner].slice(2), expected[index][corner].slice(2))
    }
  }
})

test('instanced single triangles and odd fans pad with degenerate triangles only', () => {
  const instanced = new VectorRenderer(64, true)
  instanced.begin()
  instanced.triangle(0, 0, 4, 0, 0, 3)
  assert.equal(instanced.vertexCount, 3)
  assert.equal(instanced.stats.triangles, 1)
  assert.equal(instanced.instanceCount, 1)
  instanced.disc(0, 0, 5, 7)
  assert.equal(instanced.vertexCount, 3 + 21)
  assert.equal(instanced.stats.triangles, 8)
  assert.equal(instanced.instanceCount, 1 + 4)
  const vertices = instanced.expand()
  assert.equal(vertices, 5 * 6)
  let degenerate = 0
  for (let index = 0; index < vertices; index += 3) {
    const [ax, ay] = [instanced.data[index * 4], instanced.data[index * 4 + 1]]
    const [bx, by] = [instanced.data[index * 4 + 4], instanced.data[index * 4 + 5]]
    const [cx, cy] = [instanced.data[index * 4 + 8], instanced.data[index * 4 + 9]]
    if ((bx - ax) * (cy - ay) - (cx - ax) * (by - ay) === 0) degenerate += 1
  }
  assert.equal(degenerate, 2)
})

test('instanced batches count records and expand() rescales them to vertices', () => {
  const instanced = new VectorRenderer(64, true)
  drawPrimitiveMix(instanced)
  const batches = instanced.batches.map((batch) => ({ ...batch }))
  assert.deepEqual(batches.map((batch) => batch.blendMode), ['alpha', 'additive', 'alpha'])
  assert.equal(batches[0].count, 1)
  assert.equal(batches[0].first, 0)
  const total = instanced.instanceCount
  assert.equal(batches.reduce((sum, batch) => sum + batch.count, 0), total)
  instanced.expand()
  assert.deepEqual(instanced.batches, batches.map((batch) => ({ blendMode: batch.blendMode, first: batch.first * 6, count: batch.count * 6 })))
})

test('contexts with ANGLE_instanced_arrays draw each blend batch as one instanced call', () => {
  const gl = new MockGl({ instancing: true })
  const surface = new GlSurface(new MockCanvas(gl))
  assert.equal(surface.instanced, true)
  const renderer = new VectorRenderer(64, true)
  drawPrimitiveMix(renderer)
  const batches = renderer.batches.map((batch) => ({ ...batch }))
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.equal(gl.named('drawArrays').length, 0)
  assert.deepEqual(gl.named('drawElementsInstancedANGLE').map((call) => call.args.slice(1)), batches.map((batch) => [6, gl.UNSIGNED_SHORT, 0, batch.count]))
  const uploads = gl.named('bufferSubData')
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].args[2].length, renderer.instanceCount * INSTANCE_WORDS)
  const pointers = gl.named('vertexAttribPointer').map((call) => call.args)
  for (const batch of batches) {
    const offset = batch.first * INSTANCE_STRIDE_BYTES
    assert.ok(pointers.some((args) => args[0] === 4 && args[1] === 4 && args[4] === INSTANCE_STRIDE_BYTES && args[5] === offset))
    assert.ok(pointers.some((args) => args[0] === 5 && args[1] === 4 && args[4] === INSTANCE_STRIDE_BYTES && args[5] === offset + 16))
    assert.ok(pointers.some((args) => args[0] === 1 && args[1] === 4 && args[2] === gl.UNSIGNED_BYTE && args[3] === true && args[4] === INSTANCE_STRIDE_BYTES && args[5] === offset + 32))
    assert.ok(pointers.some((args) => args[0] === 2 && args[1] === 1 && args[4] === INSTANCE_STRIDE_BYTES && args[5] === offset + 36))
  }
  assert.ok(pointers.some((args) => args[0] === 3 && args[1] === 2 && args[4] === 8 && args[5] === 0))
  // Per-record attributes advance once per record and are plain again afterwards.
  const divisors = gl.named('vertexAttribDivisorANGLE').map((call) => call.args)
  for (const location of [4, 5, 1, 2]) {
    assert.deepEqual(divisors.filter((args) => args[0] === location).at(-1), [location, 0])
  }
  assert.equal(gl.named('bufferData').filter((call) => call.args[1] === renderer.instanceCount * INSTANCE_STRIDE_BYTES).length, 1)
  surface.dispose()
})

test('the bloom pass redraws additive records through the same instanced path', () => {
  const gl = new MockGl({ instancing: true })
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = new VectorRenderer(64, true)
  drawPrimitiveMix(renderer)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 0.8 })
  const world = gl.draws.filter((draw) => draw.role === 'world')
  const additive = renderer.batches.filter((batch) => batch.blendMode === 'additive').reduce((sum, batch) => sum + batch.count, 0)
  assert.equal(world.length, 4)
  // Main pass: alpha, additive, alpha. Bloom: only the additive records again.
  assert.deepEqual(world.slice(0, 3).map((draw) => draw.framebuffer), [null, null, null])
  assert.equal(world[1].count, additive * 6)
  assert.equal(world[3].count, additive * 6)
  assert.equal(world[3].framebuffer !== null, true)
  assert.deepEqual(world[3].blendFactors, [gl.SRC_ALPHA, gl.ONE])
  assert.deepEqual(world[0].blendFactors, [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA])
  assert.equal(world.filter((draw) => draw.instanced).length, 4)
  assert.equal(gl.named('bufferSubData').length, 1, 'the bloom pass reuses the uploaded records')
  surface.dispose()
})

test('an instanced renderer on a context without instanced arrays expands once and stays direct', () => {
  for (const options of [{}, { extensionWithoutDraw: true }]) {
    const gl = new MockGl(options)
    const surface = new GlSurface(new MockCanvas(gl))
    assert.equal(surface.instanced, false)
    const direct = new VectorRenderer(64)
    drawPrimitiveMix(direct)
    const renderer = new VectorRenderer(64, true)
    drawPrimitiveMix(renderer)
    const instancedRanges = renderer.batches.map((batch) => ({ ...batch }))
    surface.drawFrame(renderer, [], FRAME_OPTIONS)
    assert.equal(renderer.isInstanced, false)
    assert.equal(gl.named('drawElementsInstancedANGLE').length, 0)
    assert.equal(gl.named('vertexAttribDivisorANGLE').length, 0)
    const records = renderer.instanceCount
    const instancedBatches = instancedRanges
    assert.deepEqual(gl.named('drawArrays').map((call) => call.args.slice(1)), instancedBatches.map((batch) => [batch.first * 6, batch.count * 6]))
    // Same real triangles as the direct renderer; only degenerate padding differs.
    assert.ok(records * 6 >= direct.vertexCount)
    // Growth counts depend on each backend's allocation steps.
    assert.deepEqual({ ...renderer.stats, grows: 0 }, { ...direct.stats, grows: 0 })
    const uploads = gl.named('bufferSubData')
    assert.equal(uploads.length, 1)
    assert.equal(uploads[0].args[2].length, records * 6 * VERTEX_WORDS)
    surface.dispose()
  }
})

test('a context restored without instanced arrays keeps drawing records that were already emitted', () => {
  const gl = new MockGl({ instancing: true })
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64, true)
  drawPrimitiveMix(renderer)
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.equal(renderer.isInstanced, true)
  assert.equal(gl.named('drawElementsInstancedANGLE').length, 3)
  assert.equal(gl.named('drawArrays').length, 0)

  gl.lost = true
  canvas.dispatch('webglcontextlost')
  gl.lost = false
  gl.options.instancing = false
  canvas.dispatch('webglcontextrestored')
  drawPrimitiveMix(renderer)
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.equal(renderer.isInstanced, false)
  assert.equal(gl.named('drawElementsInstancedANGLE').length, 3)
  assert.equal(gl.named('drawArrays').length, 3)
  assert.equal(surface.instanced, false)
  surface.dispose()
})

test('a context restored with instanced arrays rebuilds the record buffers', () => {
  const gl = new MockGl({ instancing: true })
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64, true)
  drawPrimitiveMix(renderer)
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  const programsBeforeLoss = gl.named('createProgram').length
  const buffersBeforeLoss = gl.named('createBuffer').length

  gl.lost = true
  canvas.dispatch('webglcontextlost')
  gl.lost = false
  canvas.dispatch('webglcontextrestored')
  drawPrimitiveMix(renderer)
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  assert.equal(gl.named('createProgram').length, programsBeforeLoss + 3)
  assert.equal(gl.named('createBuffer').length, buffersBeforeLoss + 5)
  assert.equal(gl.named('drawElementsInstancedANGLE').length, 6)
  assert.equal(gl.named('bufferData').filter((call) => call.args[1] === renderer.instanceCount * INSTANCE_STRIDE_BYTES).length, 2)
  surface.dispose()
})

// ---- Image overlays (open data domain canvases) ---------------------------

function overlaySource() {
  return { width: 648, height: 360 }
}

test('an overlay canvas uploads once per revision and is placed by its rectangle', () => {
  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  const source = overlaySource()
  const overlay = { source, revision: 0, x: 10, y: -20, width: 540, height: 300 }

  surface.drawFrame(new VectorRenderer(64), [], { ...FRAME_OPTIONS, overlays: [overlay] })
  assert.equal(gl.named('texImage2D').length, 0, 'revision 0 presents nothing yet')
  assert.equal(gl.named('drawArrays').length, 0)

  overlay.revision = 1
  surface.drawFrame(new VectorRenderer(64), [], { ...FRAME_OPTIONS, overlays: [overlay] })
  surface.drawFrame(new VectorRenderer(64), [], { ...FRAME_OPTIONS, overlays: [overlay] })
  const uploads = gl.named('texImage2D')
  assert.equal(uploads.length, 1, 'an unchanged revision is not uploaded again')
  assert.equal(uploads[0].args[5], source)
  assert.equal(gl.named('createTexture').length, 1)
  const draws = gl.draws.filter((draw) => draw.role === 'text')
  assert.equal(draws.length, 2)
  assert.deepEqual(draws[0].blendFactors, [gl.ONE, gl.ONE_MINUS_SRC_ALPHA], 'a canvas composited premultiplied over the scene')
  const rectangles = gl.named('uniform4f').filter((call) => call.args[0].name === 'uRect').map((call) => call.args.slice(1))
  assert.deepEqual(rectangles, [[10, -20, 270, 150], [10, -20, 270, 150]])
  const pointers = gl.named('vertexAttribPointer').map((call) => call.args)
  assert.ok(pointers.some((args) => args[1] === 2 && args[4] === 16), 'the text program unit quad draws it')

  overlay.revision = 2
  overlay.x = -40
  surface.drawFrame(new VectorRenderer(64), [], { ...FRAME_OPTIONS, overlays: [overlay] })
  assert.equal(gl.named('texImage2D').length, 2, 'a new revision uploads again')
  assert.deepEqual(gl.named('uniform4f').filter((call) => call.args[0].name === 'uRect').at(-1).args.slice(1), [-40, -20, 270, 150])
})

test('an overlay that stops being presented is released, and a bloom composite does not make the next one additive', () => {
  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = new VectorRenderer(64)
  renderer.begin()
  renderer.setBlendMode('additive')
  renderer.segment(0, 0, 5, 5)
  const overlay = { source: overlaySource(), revision: 1, x: 0, y: 0, width: 540, height: 300 }
  // With bloom on, the additive composite is the last blend set before HUD.
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 0.8, overlays: [overlay] })
  const text = gl.draws.filter((draw) => draw.role === 'text')
  assert.equal(text.length, 1)
  assert.deepEqual(text[0].blendFactors, [gl.ONE, gl.ONE_MINUS_SRC_ALPHA])
  // The text draw records the texture it sampled: that is the canvas texture.
  const firstTexture = text[0].texture

  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, bloomIntensity: 0.8 })
  assert.deepEqual(gl.named('deleteTexture').map((call) => call.args[0]), [firstTexture], 'the canvas texture is freed once it is off screen')
  assert.equal(gl.draws.filter((draw) => draw.role === 'text').length, 1)

  // Presented again, it is uploaded afresh into a new texture.
  // Bloom's own storage allocations are not uploads of this canvas.
  const uploadsOf = (canvas) => gl.named('texImage2D').filter((call) => call.args[5] === canvas).length
  assert.equal(uploadsOf(overlay.source), 1, 'not uploaded while it was off screen')
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, overlays: [overlay] })
  assert.equal(uploadsOf(overlay.source), 2, 'uploaded afresh when presented again')
  const secondTexture = gl.draws.filter((draw) => draw.role === 'text').at(-1).texture
  assert.notEqual(secondTexture, firstTexture)
  surface.dispose()
  assert.ok(gl.named('deleteTexture').some((call) => call.args[0] === secondTexture), 'dispose releases it as well')
})

test('overlay textures are dropped with a lost context so a restored one uploads them again', () => {
  const gl = new MockGl()
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64)
  const overlay = { source: overlaySource(), revision: 3, x: 0, y: 0, width: 540, height: 300 }
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, overlays: [overlay] })
  assert.equal(gl.named('texImage2D').length, 1)

  gl.lost = true
  canvas.dispatch('webglcontextlost')
  gl.lost = false
  canvas.dispatch('webglcontextrestored')
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, overlays: [overlay] })
  assert.equal(gl.named('texImage2D').length, 2, 'the same revision is uploaded into the new context')
  surface.dispose()
})

test('the depth pass reuses the static quad, precedes combat and recovers after context loss', () => {
  const { ArenaDepth } = require('../assets/scripts/arena-depth.ts')
  const gl = new MockGl({ instancing: true, variedAttributes: true })
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64, true)
  const depth = new ArenaDepth({ r: 21, g: 216, b: 255 })
  depth.resize(720, 1560)
  depth.advance(0.02, 184, 0)
  const frame = { ...FRAME_OPTIONS, depth }
  renderer.segment(10, 10, 30, 40)
  const buffers = gl.named('createBuffer').length
  surface.drawFrame(renderer, [], frame)
  const programs = gl.named('createProgram').length
  const first = gl.named('uniform4f').find(c => c.args[0].name === 'uShaft')
  assert.deepEqual(first.args.slice(1), [360, 780, depth.eyeX, depth.eyeY])
  assert.equal(gl.draws.length, 2)
  assert.equal(gl.draws[0].blending, false)
  assert.equal(gl.draws[0].count, 6)
  assert.equal(gl.draws[1].instanced, true)
  assert.equal(gl.draws[1].blending, true)
  surface.drawFrame(renderer, [], frame)
  assert.equal(gl.named('createBuffer').length, buffers)
  assert.equal(gl.named('createProgram').length, programs)
  assert.equal(gl.named('bufferSubData').length, 2)

  canvas.dispatch('webglcontextlost')
  canvas.dispatch('webglcontextrestored')
  surface.drawFrame(renderer, [], frame)
  const last = gl.named('uniform4f').filter(c => c.args[0].name === 'uShaft').at(-1)
  assert.notEqual(first.args[0].program, last.args[0].program)
  surface.dispose()
  assert.ok(gl.named('deleteProgram').some(c => c.args[0] === last.args[0].program))
})

test('the acid backdrop follows its own clock and shares the existing quad across scene changes', () => {
  const { ArenaDepth } = require('../assets/scripts/arena-depth.ts')
  const gl = new MockGl()
  const canvas = new MockCanvas(gl), surface = new GlSurface(canvas)
  const renderer = new VectorRenderer(64)
  renderer.segment(10, 10, 30, 40)
  const depth = new ArenaDepth({ r: 21, g: 216, b: 255 })
  const acid = { time: 23.5, fade: 0.25 }
  const frames = (name, uniform) => gl.named(name).filter(c => c.args[0].name === uniform)
  const before = gl.named('createProgram').length
  const buffers = gl.named('createBuffer').length
  assert.equal(surface.prepareAcid(), true)
  assert.equal(surface.prepareAcid(), true)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, acid })
  assert.equal(gl.draws.length, 2)
  assert.equal(gl.draws[0].blending, false)
  assert.equal(gl.draws[1].role, 'world')
  assert.equal(gl.named('createProgram').length, before + 1)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, depth })
  surface.drawFrame(renderer, [], FRAME_OPTIONS)
  acid.time += 1
  acid.fade = 1
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, acid })
  const uploads = frames('uniform2f', 'uAcid')
  assert.deepEqual(uploads.map(c => c.args.slice(1)), [[23.5, 0.25], [24.5, 1]])
  const first = uploads[0].args[0].program
  assert.equal(uploads[1].args[0].program, first)
  assert.notEqual(frames('uniform4f', 'uShaft')[0].args[0].program, first)
  assert.equal(gl.named('createProgram').length, before + 2)
  assert.equal(gl.named('createBuffer').length, buffers)
  assert.equal(gl.named('createFramebuffer').length, 0)
  assert.equal(gl.named('createTexture').length, 0)
  canvas.dispatch('webglcontextlost')
  canvas.dispatch('webglcontextrestored')
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, acid })
  const restored = frames('uniform2f', 'uAcid').at(-1).args[0].program
  assert.notEqual(first, restored)
  surface.dispose()
  assert.ok(gl.named('deleteProgram').some(c => c.args[0] === restored))
})

function landscapeFixture() {
  const gl = new MockGl(), canvas = new MockCanvas(gl), images = []
  const surface = new GlSurface(canvas, () => {
    const image = { width: 410, height: 892 }
    images.push(image)
    return image
  })
  const renderer = new VectorRenderer(64)
  renderer.segment(10, 10, 30, 40)
  const draw = (painting, camera = FRAME_OPTIONS.camera) => {
    gl.draws.length = 0
    surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, camera,
      scenery: { painting, time: 4, fade: 0.9, eyeX: 90, eyeY: -20 } })
    assert.equal(gl.draws.at(-1).role, 'world')
    return gl.draws.length === 2 ? gl.draws[0].texture : undefined
  }
  return { gl, canvas, surface, images, draw }
}

test('each landscape light follows its original PNG texel through crop, camera movement and replay', () => {
  const { readFileSync } = require('node:fs')
  const { join } = require('node:path')
  const { AircraftLayer } = require('../assets/scripts/aircraft.ts')
  const layer = new AircraftLayer()
  for (const painting of PAINTINGS) {
    const png = readFileSync(join(__dirname, '../art', painting.src))
    assert.equal(png.toString('ascii', 1, 4), 'PNG')
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
    const { x, y, radius, red, green, blue, energy } = painting.source
    assert.ok(x >= 0 && x < width && y >= 0 && y < height && radius > 0)
    const { gl, surface, images } = landscapeFixture()
    const geometry = new VectorRenderer(64)
    layer.begin(0, painting.id, null, false)
    layer.player({ x: 42, y: 32, angle: Math.PI / 2 }, 'shear', 0)
    surface.prepareScenery(painting)
    Object.assign(images[0], { width, height })
    images[0].onload()
    assert.equal(surface.prepareScenery(painting), true)
    for (const halfWidth of [320, 420, 680]) {
      surface.drawFrame(geometry, [], { ...FRAME_OPTIONS, aircraft: layer, camera: { ...FRAME_OPTIONS.camera, halfWidth },
        scenery: { painting, time: 4, fade: 0.9, eyeX: 90, eyeY: -20 } })
      const uniform = name => gl.named('uniform4f').findLast(c => c.args[0].name === name).args.slice(1)
      assert.deepEqual(uniform('uBeacon'), [(x + 0.5) / width, 1 - (y + 0.5) / height, width / radius, height / radius])
      const colour = uniform('uRadiance')
      assert.deepEqual(colour.slice(0, 3), [red, green, blue])
      assert.ok(colour[3] > 0 && colour[3] <= energy)
      const [w,h,dx,dy] = uniform('uView'), [cx,cy,sx,sy] = uniform('uSkyPool')
      assert.ok(Math.abs((cx * w / 2 + dx + 0.5) * width - x - 0.5) < 1e-6)
      assert.ok(Math.abs((0.5 - dy - cy * h / 2) * height - y - 0.5) < 1e-6)
      assert.deepEqual([sx,sy], [w * width / (2 * radius), h * height / (2 * radius)])
      const reflected = gl.named('uniform4f').filter(c => c.args[0].name === 'uSkyColor')
      assert.deepEqual(reflected.at(-2).args.slice(1), [red, green, blue, colour[3] * 0.9])
      assert.deepEqual(reflected.at(-1).args.slice(1), [0,0,0,0], 'no light on the presentation quad or text')
    }
    surface.dispose()
  }
})

test('the current scene and the boss preview decode independently and swap without a new upload', () => {
  const [current, next, later] = PAINTINGS
  const { gl, surface, images, draw } = landscapeFixture()
  const buffers = gl.named('createBuffer').length
  assert.equal(surface.prepareScenery(), false)
  assert.equal(surface.prepareScenery(current, next), false)
  assert.deepEqual(images.map(image => image.src), [current.src, next.src])
  images[1].onload()
  assert.equal(gl.named('texImage2D').length, 0, 'decoding never calls GL')
  assert.equal(surface.prepareScenery(current, next), false)
  assert.equal(draw(current), undefined)
  const preview = gl.texture
  images[0].onload()
  assert.equal(surface.prepareScenery(current, next), true)
  const active = draw(current)
  assert.ok(active && preview && active !== preview)
  assert.equal(draw(next), undefined, 'a stale request cannot draw the wrong texture')
  for (const aspect of [9 / 21, 9 / 16, 0.75, 1.5]) {
    const camera = { ...FRAME_OPTIONS.camera, halfWidth: 780 * aspect }
    assert.equal(draw(current, camera), active)
    const [, w, h, dx, dy] = gl.named('uniform4f').findLast(c => c.args[0].name === 'uView').args
    assert.ok(Math.abs(w / h * (410 / 892) - aspect) < 1e-6)
    for (const offset of [dx * 410, dy * 892]) assert.ok(Math.abs(offset - Math.round(offset)) < 1e-6)
    assert.ok(w + 2 * Math.abs(dx) <= 1 && h + 2 * Math.abs(dy) <= 1)
  }
  assert.equal(surface.prepareScenery(next), true)
  assert.equal(draw(next), preview)
  assert.equal(gl.named('createBuffer').length, buffers)
  assert.equal(gl.named('texImage2D').length, 2)
  assert.deepEqual(gl.named('deleteTexture').map(c => c.args[0]), [active])
  assert.equal(surface.prepareScenery(next, later), true)
  const stale = images[2].onload
  assert.equal(surface.prepareScenery(), false)
  assert.equal(images[2].onload, null)
  stale()
  assert.equal(surface.prepareScenery(undefined, later), false)
  assert.equal(images.length, 4)
  assert.equal(gl.named('texImage2D').length, 2)
  surface.dispose()
  assert.equal(images[3].onload, null)
  assert.deepEqual(gl.named('deleteTexture').map(c => c.args[0]), [active, preview])
})

test('missing artwork and failed texture storage keep the vector fallback without a retry loop', () => {
  const [scene] = PAINTINGS
  for (const failure of ['failTextures', 'textureStorageError', 'imageError', 'zeroSize', 'failShaderType']) {
    const { gl, canvas, surface, images, draw } = landscapeFixture()
    gl.options[failure] = failure === 'failShaderType' ? gl.FRAGMENT_SHADER : true
    assert.equal(surface.prepareScenery(scene), false)
    if (failure === 'zeroSize') images[0].height = 0
    if (failure === 'imageError') images[0].onerror()
    else images[0]?.onload()
    for (let i = 0; i < 4; i++) {
      assert.equal(surface.prepareScenery(scene), false)
      assert.equal(draw(scene), undefined)
    }
    assert.equal(images.length, failure === 'failShaderType' ? 0 : 1)
    assert.equal(gl.named('deleteTexture').length, failure === 'textureStorageError' ? 1 : 0)
    canvas.dispatch('webglcontextlost')
    delete gl.options[failure]
    canvas.dispatch('webglcontextrestored')
    assert.equal(surface.prepareScenery(scene), false)
    images.at(-1).onload()
    assert.equal(surface.prepareScenery(scene), true)
    assert.ok(draw(scene))
    surface.dispose()
  }
})

test('context loss discards both a decoded landscape and the pending preview', () => {
  const [a, b] = PAINTINGS
  const { canvas, surface, images, draw } = landscapeFixture()
  surface.prepareScenery(a, b)
  images[0].onload()
  const late = images[1].onload
  assert.equal(surface.prepareScenery(a, b), true)
  const first = draw(a)
  canvas.dispatch('webglcontextlost')
  assert.equal(surface.prepareScenery(a, b), false)
  canvas.dispatch('webglcontextrestored')
  late()
  assert.equal(surface.prepareScenery(b), false)
  assert.equal(draw(b), undefined)
  images[2].onload()
  assert.equal(surface.prepareScenery(b), true)
  assert.notEqual(draw(b), first)
  surface.dispose()
})

test('a failed background shader falls back to the clear colour without recompiling every frame', () => {
  const gl = new MockGl()
  const surface = new GlSurface(new MockCanvas(gl))
  const renderer = new VectorRenderer(64)
  renderer.segment(10, 10, 30, 40)
  gl.options.failShaderType = gl.FRAGMENT_SHADER
  const programs = gl.named('createProgram').length
  for (let i = 0; i < 2; i++) {
    assert.equal(surface.prepareAcid(), false)
    surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, depth: {} })
    surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, acid: { time: i, fade: 1 } })
  }
  assert.equal(gl.named('createProgram').length, programs + 2)
  assert.equal(gl.named('clear').length, 4)
  assert.deepEqual(gl.draws.map(draw => draw.role), Array(4).fill('world'))
  surface.dispose()
})

test('one fleet draw between like-blended world batches on both backends, with context-safe texture reuse', () => {
  const { AircraftLayer } = require('../assets/scripts/aircraft.ts')
  const { PAPER } = require('../assets/scripts/visual-era.ts')
  for (const instancing of [true, false]) {
    const gl = new MockGl({ instancing })
    const canvas = new MockCanvas(gl)
    const surface = new GlSurface(canvas)
    const layer = new AircraftLayer(), r = new VectorRenderer(64, instancing)
    const opt = { ...FRAME_OPTIONS, ink: true, aircraft: layer }
    r.begin()
    r.rectFill(0, 0, 3, 2)
    layer.begin(r.layerBreak(), PAPER, null, false)
    layer.player({ x: 3, y: 4, angle: 0 }, 'lance', 0)
    layer.tracer({ x: 5, y: 6, vx: 0, vy: 20 }, false, true)
    r.rectFill(3, 2, 3, 2)
    r.rectFill(9, 0, 1, 6)
    r.setBlendMode('additive')
    r.glowOrb(4, 5, 5)
    assert.equal(r.batches.length, 3)
    for (let i = 0; i < 3; i++) {
      gl.draws.length = 0
      const before = gl.named('bufferSubData').length
      surface.drawFrame(r, [], opt)
      assert.deepEqual(gl.draws.map(d => d.role), ['world', 'text', 'world', 'world'])
      assert.equal(gl.draws[1].count, 12)
      assert.deepEqual(gl.draws[1].blendFactors, [gl.ONE, gl.ONE_MINUS_SRC_ALPHA])
      assert.deepEqual(gl.draws[3].blendFactors, [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA])
      assert.equal(gl.named('bufferSubData').length - before, 2)
      assert.equal(gl.named('texImage2D').length, 1)
    }
    const upload = gl.named('texImage2D')[0].args
    assert.deepEqual(upload.slice(3,5), [1024, 1024])
    assert.equal(upload[8].byteLength, 4 * 1024 * 1024)
    assert.deepEqual(gl.named('pixelStorei').slice(-2).map(a => a.args[1]), [1, 1])
    const texture = gl.draws[1].texture
    gl.lost = true
    canvas.dispatch('webglcontextlost')
    gl.lost = false
    canvas.dispatch('webglcontextrestored')
    gl.draws.length = 0
    surface.drawFrame(r, [], { ...opt, ink: false })
    assert.equal(gl.named('texImage2D').length, 2)
    assert.notEqual(gl.draws[1].texture, texture)
    assert.deepEqual(gl.draws[3].blendFactors, [gl.SRC_ALPHA, gl.ONE])
    surface.dispose()
    assert.ok(gl.named('deleteTexture').some(c => c.args[0] === gl.draws[1].texture))
  }
})

test('failed fleet storage is released and retried only after context restoration', () => {
  for (const failure of ['failBuffers','failTextures','textureStorageError']) {
    const gl = new MockGl(), canvas = new MockCanvas(gl), surface = new GlSurface(canvas)
    gl.options[failure] = true
    assert.equal(surface.prepareAircraft(8192), false)
    const attempts = gl.calls.length
    assert.equal(surface.prepareAircraft(8192), false)
    assert.equal(gl.calls.length, attempts)
    if (failure !== 'failBuffers') assert.equal(gl.named('deleteBuffer').length, 1)
    if (failure !== 'failTextures') assert.equal(gl.named('deleteTexture').length, 1)
    gl.options[failure] = false
    canvas.dispatch('webglcontextlost')
    canvas.dispatch('webglcontextrestored')
    assert.ok(surface.prepareAircraft(8192))
    surface.dispose()
  }
})

test('a cached nearest world buffer scales to the screen before native text, and follows aspect changes', () => {
  const gl = new MockGl()
  const canvas = new MockCanvas(gl)
  const surface = new GlSurface(canvas)
  const label = createLabel()
  label.setText('改造机体')
  rasterize(label)
  const options = { ...FRAME_OPTIONS, pixelColumns: 360 }
  const renderer = bloomScene()
  surface.drawFrame(renderer, [label], options)
  const target = gl.named('createFramebuffer')[0].args[0]
  assert.equal(gl.named('createFramebuffer').length, 1)
  assert.deepEqual(gl.named('texParameteri').slice(0, 2).map(call => call.args.slice(1)),
    [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]])
  for (const draw of gl.draws.slice(0, -2)) {
    assert.equal(draw.role, 'world')
    assert.equal(draw.framebuffer, target)
    assert.deepEqual(draw.viewport, [0, 0, 360, 779])
  }
  const [screen, hud] = gl.draws.slice(-2)
  assert.equal(screen.texture, gl.attachments.get(target))
  assert.equal(screen.blending, false)
  assert.equal(hud.blending, true)
  assert.notEqual(hud.texture, screen.texture)
  for (const draw of [screen, hud]) {
    assert.equal(draw.framebuffer, null)
    assert.deepEqual(draw.viewport, [0, 0, 390, 844])
  }
  surface.drawFrame(renderer, [label], options)
  assert.equal(gl.named('texImage2D').length, 2)
  canvas.width = 844
  canvas.height = 390
  surface.drawFrame(renderer, [label], options)
  assert.equal(gl.named('createFramebuffer').length, 1)
  assert.deepEqual(gl.named('texImage2D').at(-1).args.slice(3, 5), [360, 166])
  assert.deepEqual(gl.draws.at(-3).viewport, [0, 0, 360, 166])
  assert.deepEqual(gl.draws.at(-1).viewport, [0, 0, 844, 390])
  canvas.width = 320
  gl.draws.length = 0
  surface.drawFrame(renderer, [], options)
  assert.ok(gl.draws.every(draw => draw.role === 'world' && draw.framebuffer === null))
  assert.deepEqual(gl.viewportValue, [0, 0, 320, 390])
  surface.dispose()
  assert.equal(gl.named('deleteFramebuffer').length, 1)
  assert.equal(gl.named('deleteTexture').length, 2)
})

test('a warning stages the arena, glow and HDR across frames without drawing the incoming sector', () => {
  const gl = new MockGl()
  Object.assign(gl, { TEXTURE1: 101, TEXTURE2: 102, TEXTURE3: 103 })
  const surface = new GlSurface(new MockCanvas(gl)), renderer = bloomScene()
  const before = gl.named('createProgram').length
  const options = { ...FRAME_OPTIONS, pixelColumns: 360, upcoming: 'neon', bloomIntensity: 0 }
  for (const [programs, targets] of [[1,1],[3,5],[5,8],[5,8]]) {
    gl.draws.length = 0
    surface.drawFrame(renderer, [], options)
    assert.equal(gl.named('createProgram').length - before, programs)
    assert.equal(gl.named('createFramebuffer').length, targets)
    assert.equal(gl.draws.filter(d => d.role === 'world').length, 5)
    assert.equal(gl.draws.filter(d => d.role === 'blur').length, 0)
    assert.equal(gl.draws.filter(d => !d.framebuffer).length, 1)
  }
  assert.ok(surface.hdrEnabled)
  surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, pixelColumns: 360, bloomIntensity: 0.5 })
  assert.equal(gl.named('createProgram').length - before, 5)
  assert.equal(gl.named('createFramebuffer').length, 8)
  assert.ok(gl.draws.some(d => d.role === 'blur'))
  surface.dispose()
  assert.equal(gl.named('deleteFramebuffer').length, gl.named('createFramebuffer').length)
})

test('medium quality defers the HDR textures and can promote the existing glow pass once', () => {
  const gl = new MockGl()
  Object.assign(gl, { TEXTURE1: 101, TEXTURE2: 102, TEXTURE3: 103 })
  const surface = new GlSurface(new MockCanvas(gl)), renderer = bloomScene()
  const options = { ...FRAME_OPTIONS, pixelColumns: 360, bloomWide: false }
  for (let i = 0; i < 3; i++) surface.drawFrame(renderer, [], { ...options, upcoming: 'stardust' })
  surface.drawFrame(renderer, [], { ...options, bloomIntensity: 0.45 })
  assert.equal(surface.hdrEnabled, false)
  assert.equal(gl.named('createFramebuffer').length, 5)
  for (let i = 0; i < 3; i++) surface.drawFrame(renderer, [], { ...options, bloomIntensity: 0.52, bloomWide: true })
  assert.equal(surface.hdrEnabled, true)
  assert.equal(gl.named('createFramebuffer').length, 8)
  surface.dispose()
  assert.equal(gl.named('deleteFramebuffer').length, 8)
})

test('both bloom paths composite into the pixel buffer without double scaling', () => {
  for (const multi of [false, true]) {
    const gl = new MockGl()
    if (multi) Object.assign(gl, { TEXTURE1: 101, TEXTURE2: 102, TEXTURE3: 103 })
    const canvas = new MockCanvas(gl)
    const surface = new GlSurface(canvas)
    const renderer = bloomScene()
    const options = { ...FRAME_OPTIONS, pixelColumns: 360, bloomIntensity: 0.6 }
    for (let i = 0; i < 2; i++) {
      gl.draws.length = 0
      surface.drawFrame(renderer, [], options)
      const target = gl.named('createFramebuffer')[0].args[0]
      assert.equal(gl.named('createFramebuffer').length, multi ? 8 : 5)
      assert.equal(gl.draws.filter(draw => !draw.framebuffer).length, 1)
      const [composite, screen] = gl.draws.slice(-2)
      assert.equal(composite.framebuffer, target)
      assert.deepEqual(composite.viewport, [0, 0, 360, 779])
      assert.equal(screen.texture, gl.attachments.get(target))
      assert.deepEqual(screen.viewport, [0, 0, 390, 844])
      assert.ok(gl.draws.some(draw => draw.role === 'blur' && draw.viewport[2] === 90 && draw.viewport[3] === 194))
      if (multi) assert.ok(gl.draws.some(draw => draw.role === 'world' && draw.framebuffer !== target && draw.viewport[2] === 360))
    }
    surface.dispose()
    assert.equal(gl.named('deleteFramebuffer').length, gl.named('createFramebuffer').length)
  }
})

test('failed pixel storage draws directly without retrying bloom until context restoration', () => {
  for (const failure of ['failTextures', 'failFramebuffers', 'textureStorageError', 'incompleteAt']) {
    const gl = new MockGl({ [failure]: 1 })
    const canvas = new MockCanvas(gl)
    const surface = new GlSurface(canvas)
    const options = { ...FRAME_OPTIONS, pixelColumns: 360, bloomIntensity: 1 }
    const renderer = bloomScene()
    surface.drawFrame(renderer, [], options)
    const attempts = gl.named('createTexture').length
    gl.options[failure] = false
    surface.drawFrame(renderer, [], options)
    assert.equal(gl.named('createTexture').length, attempts)
    assert.equal(gl.draws.length, 10)
    assert.ok(gl.draws.every(draw => draw.role === 'world' && !draw.framebuffer))
    assert.equal(gl.named('deleteFramebuffer').length, gl.named('createFramebuffer').length)
    assert.equal(gl.named('deleteTexture').length, attempts)
    gl.lost = true
    canvas.dispatch('webglcontextlost')
    gl.lost = false
    canvas.dispatch('webglcontextrestored')
    surface.drawFrame(renderer, [], options)
    assert.ok(gl.draws.some(draw => draw.role === 'composite'))
    assert.ok(gl.draws.some(draw => draw.role === 'world' && draw.viewport[2] === 360))
  }
})

test('pixel frames survive a failed secondary bloom allocation or a mid-resize context loss', () => {
  for (const failure of ['failFramebuffers', 'textureStorageError', 'loseDuringStorage', 'loseDuringStatus']) {
    const gl = new MockGl()
    const canvas = new MockCanvas(gl)
    const surface = new GlSurface(canvas)
    const renderer = bloomScene()
    const options = { ...FRAME_OPTIONS, pixelColumns: 360 }
    surface.drawFrame(renderer, [], options)
    const target = gl.named('createFramebuffer')[0].args[0]
    gl.options[failure] = true
    gl.draws.length = 0
    if (failure.startsWith('lose')) canvas.height = 722
    surface.drawFrame(renderer, [], { ...options, bloomIntensity: 1 })
    if (failure.startsWith('lose')) {
      assert.equal(gl.draws.length, 0)
      gl.lost = false
      gl.options[failure] = false
      canvas.dispatch('webglcontextrestored')
      surface.drawFrame(renderer, [], options)
      assert.notEqual(gl.draws[0].framebuffer, target)
      assert.deepEqual(gl.draws[0].viewport, [0, 0, 360, 666])
    } else {
      assert.ok(gl.draws.slice(0, -1).every(draw => draw.framebuffer === target))
      assert.equal(gl.draws.at(-1).texture, gl.attachments.get(target))
    }
    assert.equal(gl.draws.at(-1).framebuffer, null)
  }
})

test('paper keeps the world in ink and the final combat signals in color with a single geometry upload', () => {
  for (const instancing of [false, true]) {
    const gl = new MockGl({ instancing })
    const surface = new GlSurface(new MockCanvas(gl))
    const renderer = new VectorRenderer(64, instancing)
    for (const mode of ['alpha', 'additive', 'overlay', 'alpha']) {
      renderer.setBlendMode(mode)
      renderer.rectFill(0, 0, 10, 10)
    }
    surface.drawFrame(renderer, [], { ...FRAME_OPTIONS, ink: true })
    const ink = gl.named('uniform1f').filter(call => call.args[0].name === 'uInk')
    assert.deepEqual(ink.map(call => call.args[1]), [1, 0, 1])
    assert.equal(gl.named('bufferSubData').length, 1)
    assert.equal(gl.draws.length, 4)
    assert.deepEqual(gl.draws[2].blendFactors, [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA])
  }
})
