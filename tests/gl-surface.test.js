'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { VectorRenderer } = require('../assets/scripts/renderer.ts')
const { GlSurface } = require('../assets/scripts/gl-surface.ts')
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
    const constants = ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'ARRAY_BUFFER', 'DYNAMIC_DRAW', 'UNPACK_PREMULTIPLY_ALPHA_WEBGL', 'UNPACK_FLIP_Y_WEBGL', 'BLEND', 'COLOR_BUFFER_BIT', 'FLOAT', 'SRC_ALPHA', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'TRIANGLES', 'TEXTURE0', 'TEXTURE_2D', 'RGBA', 'UNSIGNED_BYTE', 'TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER', 'LINEAR', 'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'CLAMP_TO_EDGE', 'FRAMEBUFFER', 'COLOR_ATTACHMENT0', 'FRAMEBUFFER_COMPLETE', 'STATIC_DRAW', 'OUT_OF_MEMORY']
    constants.forEach((name, index) => { this[name] = index + 1 })
    this.NO_ERROR = 0
    const operations = ['shaderSource', 'compileShader', 'deleteShader', 'attachShader', 'linkProgram', 'deleteProgram', 'bindBuffer', 'bufferData', 'pixelStorei', 'enable', 'disable', 'deleteBuffer', 'deleteTexture', 'viewport', 'clearColor', 'clear', 'useProgram', 'uniform2f', 'uniform1i', 'uniform1f', 'uniform4f', 'bufferSubData', 'enableVertexAttribArray', 'disableVertexAttribArray', 'vertexAttribPointer', 'blendFunc', 'drawArrays', 'activeTexture', 'bindTexture', 'texImage2D', 'texParameteri', 'bindFramebuffer', 'framebufferTexture2D', 'deleteFramebuffer']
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
    if (this.options.variedAttributes) {
      const locations = { world: { aPosition: 3, aColor: 0 }, text: { aPosition: 2, aUv: 3 }, blur: { aPosition: 0 }, composite: { aPosition: 2 } }
      return locations[this.role(program)][name]
    }
    return name === 'aPosition' ? 0 : 1
  }
  getUniformLocation(program, name) { return { program, name } }
  isContextLost() { return this.lost }
  isProgram(program) {
    this.calls.push({ name: 'isProgram', args: [program] })
    return !this.lost && program.contextGeneration === this.contextGeneration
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
  assert.equal(uploads[0].args[2].length, renderer.vertexCount * 6)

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
      assert.deepEqual(renderer.data.subarray(0, renderer.vertexCount * 6), reference.data.subarray(0, reference.vertexCount * 6))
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
    assert.equal(draw.pointers.get(3).stride, 24)
  }
  const blur = gl.draws.filter(draw => draw.role === 'blur')
  assert.equal(blur.length, 2)
  assert.equal(blur[0].framebuffer, framebuffers[1])
  assert.equal(blur[0].texture, gl.attachments.get(framebuffers[0]))
  assert.equal(blur[1].framebuffer, framebuffers[0])
  assert.equal(blur[1].texture, gl.attachments.get(framebuffers[1]))
  for (const draw of blur) {
    assert.equal(draw.blending, false)
    assert.equal(draw.pointers.get(0).buffer, buffers[2])
  }
  assert.deepEqual(gl.named('uniform2f').filter(call => call.args[0].name === 'uStep').map(call => call.args.slice(1)), [[1 / 97, 0], [0, 1 / 211]])
  const composite = gl.draws.find(draw => draw.role === 'composite')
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
  assert.equal(gl.named('bufferSubData').length, 2)

  const allocationCounts = ['createBuffer', 'createProgram', 'createTexture', 'createFramebuffer', 'texImage2D', 'checkFramebufferStatus', 'bufferData'].map(name => [name, gl.named(name).length])
  const firstFrameDraws = gl.draws.length
  surface.drawFrame(renderer, [label], options)
  for (const [name, count] of allocationCounts) assert.equal(gl.named(name).length, count, name)
  assert.equal(gl.named('bufferSubData').length, 4)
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
  assert.equal(gl.named('createFramebuffer').length, 2)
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
  assert.deepEqual(gl.named('texImage2D').slice(-2).map(call => call.args.slice(3, 5)), [[512, 204], [512, 204]])
  canvas.width = 1
  canvas.height = 1
  surface.drawFrame(renderer, [], options)
  assert.deepEqual(gl.named('texImage2D').slice(-2).map(call => call.args.slice(3, 5)), [[1, 1], [1, 1]])
  assert.equal(gl.named('createTexture').length, 2)
  assert.equal(gl.named('createFramebuffer').length, 2)
  assert.equal(gl.named('createProgram').length, 4)
  surface.dispose()
  surface.dispose()
  assert.equal(gl.named('deleteTexture').length, 2)
  assert.equal(gl.named('deleteFramebuffer').length, 2)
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
    assert.equal(gl.draws.filter(draw => draw.role === 'composite').length, 1)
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
    assert.equal(gl.named('createFramebuffer').length, 4)
    assert.equal(gl.named('texImage2D').length, 4)
    surface.dispose()
    assert.equal(gl.named('deleteFramebuffer').length, 2)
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
