// Thin WebGL 1.0 surface for the standalone renderer. Supports two render paths:
//  - Full HDR Post-Process Pipeline (all real WebGL 1.0 devices / WeChat / browsers):
//      1. World pass -> full-res Scene FBO (with subtle 2.5D perspective & zoom)
//      2. Phosphor Persistence pass -> half-res ping-pong Trail FBO (CRT neon ribbons!)
//      3. Two-level Pyramid Gaussian Bloom (1/4 + 1/8 res) fed directly from Trail FBO
//      4. Final Composite with Gravitational Lensing / Shockwave UV Refraction,
//         chromatic prism edge, vignette, and ACES filmic tone mapping
//      5. Crisp screen-space HUD labels & friend overlays on top
//  - Lightweight Fallback (single-texture mocks or FBO-constrained GPUs):
//      Direct world draw + two-level additive bloom + HUD.

import { ARENA_FRAGMENT_SOURCE } from './arena-depth.ts'
import type { ArenaDepth } from './arena-depth.ts'
import type { TextLabel } from './text-surface.ts'
import { INSTANCE_CORNER_INDICES, INSTANCE_CORNER_VERTICES, INSTANCE_STRIDE_BYTES, INSTANCE_WORDS, VERTEX_WORDS, VERTEX_STRIDE_BYTES } from './renderer.ts'
import type { DrawBatch, VectorRenderer } from './renderer.ts'
import { TITLE_GLOW } from './design-tokens.ts'
import type { ImageOverlay } from './social.ts'
import { FLEET_SIZE, FLEET_STRIDE, fleetPixels, type AircraftLayer } from './aircraft.ts'

// A white core on a pale sky would hide incoming fire. Keep saturated warning
// reds while turning pale outlines into graphite, in both vector paths.
const PAPER_INK = `
uniform float uInk;
vec3 material(vec3 rgb) {
  if (uInk < 0.5) return rgb;
  float base = min(rgb.r, min(rgb.g, rgb.b));
  return vec3(0.065, 0.105, 0.16) + (rgb - base) * vec3(0.83, 0.38, 0.52);
}
`

const WORLD_VERTEX_SOURCE = `
attribute vec2 aPosition;
attribute vec3 aColor;
attribute float aAlpha;
uniform vec2 uHalf;
uniform vec2 uOffset;
${PAPER_INK}
void main() {
  gl_Position = vec4((aPosition - uOffset) / uHalf, 0.0, 1.0);
  vColor = vec4(material(aColor), aAlpha);
}
`.replace('void main() {', 'varying vec4 vColor;\nvoid main() {')

const WORLD_FRAGMENT_SOURCE = `
precision mediump float;
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
}
`

// Unified GPU primitive expander for 6 modes encoded in aColor.a:
//   0x00 (<0.12): flat quad
//   0x40 (<0.37): crisp flat line
//   0x80 (<0.62): Gaussian neon filament capsule (hot core + soft corona)
//   0xC0 (<0.84): tapered firework spark / plasma bolt
//   0xE0 (<0.94): soft radial glow orb + optional 4-point starburst flare
//   0xFF (>=0.94): analytic smooth neon shockwave ring
const INSTANCE_VERTEX_SOURCE = `
attribute vec2 aCorner;
attribute vec4 aGeom;
attribute vec4 aExtra;
attribute vec4 aColor;
attribute float aAlpha;
uniform vec2 uHalf;
uniform vec2 uOffset;
${PAPER_INK}
varying vec4 vColor;
varying vec2 vLocal;
varying vec3 vMeta;
void main() {
  float mode = aColor.a;
  vec2 point;
  vec2 local = aCorner;
  float p1 = aExtra.y;
  float p2 = aExtra.z;
  if (mode < 0.12) {
    if (aCorner.x < 0.0) point = aCorner.y < 0.0 ? aGeom.xy : aExtra.zw;
    else point = aCorner.y < 0.0 ? aGeom.zw : aExtra.xy;
  } else if (mode < 0.37) {
    vec2 delta = aGeom.zw - aGeom.xy;
    float span = length(delta);
    vec2 normal = span > 0.0001 ? vec2(-delta.y, delta.x) * (aExtra.x / span) : vec2(0.0);
    vec2 base = aCorner.x < 0.0 ? aGeom.xy : aGeom.zw;
    point = base - normal * aCorner.y;
  } else if (mode < 0.62) {
    vec2 delta = aGeom.zw - aGeom.xy;
    float span = length(delta);
    float hw = max(aExtra.x, 0.5);
    vec2 dir = span > 0.0001 ? delta / span : vec2(1.0, 0.0);
    vec2 normal = vec2(-dir.y, dir.x);
    float halfLen = span * 0.5;
    float ext = halfLen + hw;
    vec2 mid = (aGeom.xy + aGeom.zw) * 0.5;
    point = mid + dir * (aCorner.x * ext) - normal * (aCorner.y * hw);
    local = vec2(aCorner.x * ext / hw, aCorner.y);
    p1 = halfLen / hw;
    p2 = aExtra.y;
  } else if (mode < 0.84) {
    vec2 delta = aGeom.zw - aGeom.xy;
    float span = length(delta);
    float hw = max(aExtra.x, 0.5);
    vec2 dir = span > 0.0001 ? delta / span : vec2(1.0, 0.0);
    vec2 normal = vec2(-dir.y, dir.x);
    vec2 head = aGeom.xy - dir * (hw * 0.85);
    vec2 tail = aGeom.zw;
    float t = aCorner.x * 0.5 + 0.5;
    float widthScale = mix(1.0, 0.2, t);
    point = mix(head, tail, t) - normal * (aCorner.y * hw * widthScale);
    local = vec2(t, aCorner.y);
    p1 = aExtra.y;
  } else {
    float radius = aGeom.z;
    point = aGeom.xy + aCorner * radius;
    local = aCorner;
    p1 = aGeom.w;
    p2 = aExtra.x;
  }
  gl_Position = vec4((point - uOffset) / uHalf, 0.0, 1.0);
  vColor = vec4(material(aColor.rgb), aAlpha);
  vLocal = local;
  if (uInk > 0.5) {
    if (mode > 0.62 && mode < 0.84) p1 = 0.0;
    if (mode < 0.94) p2 = 0.0;
  }
  vMeta = vec3(mode, p1, p2);
}
`

const INSTANCE_FRAGMENT_SOURCE = `
precision mediump float;
varying vec4 vColor;
varying vec2 vLocal;
varying vec3 vMeta;
void main() {
  float mode = vMeta.x;
  if (mode < 0.12) {
    gl_FragColor = vColor;
    return;
  }
  if (mode < 0.37) {
    float edge = 1.0 - smoothstep(0.76, 1.0, abs(vLocal.y));
    gl_FragColor = vec4(vColor.rgb, vColor.a * edge);
    return;
  }
  if (mode < 0.62) {
    vec2 q = vec2(max(abs(vLocal.x) - vMeta.y, 0.0), vLocal.y);
    float d2 = dot(q, q);
    if (d2 >= 1.0) discard;
    float e = exp(-d2 * 4.4);
    float e2 = e * e;
    float halo = e * (1.0 - smoothstep(0.5184, 1.0, d2));
    float core = e2 * e2 * e;
    vec3 col = mix(vColor.rgb, vec3(1.0), core * vMeta.z);
    float a = vColor.a * clamp(halo * 0.72 + core * 0.98, 0.0, 1.0);
    gl_FragColor = vec4(col, a);
    return;
  }
  if (mode < 0.84) {
    float t = vLocal.x;
    float ay2 = vLocal.y * vLocal.y;
    float headCap = smoothstep(0.0, 0.08, t);
    float tailFade = (1.0 - t) * (1.0 - t * 0.22);
    float e = exp(-ay2 * 3.8);
    float e2 = e * e;
    float glow = e * (1.0 - smoothstep(0.5184, 1.0, ay2));
    float core = e2 * e2 * e * (1.0 - t * 0.6);
    vec3 col = mix(vColor.rgb, vec3(1.0), core * vMeta.y);
    float a = vColor.a * headCap * tailFade * clamp(glow * 0.78 + core * 0.96, 0.0, 1.0);
    gl_FragColor = vec4(col, a);
    return;
  }
  if (mode < 0.94) {
    float r2 = dot(vLocal, vLocal);
    if (r2 >= 1.0) discard;
    float e = exp(-r2 * 5.2);
    float e2 = e * e;
    float soft = e * (1.0 - smoothstep(0.49, 1.0, r2));
    float core = e2 * e2 * e;
    float flare = 0.0;
    if (vMeta.y > 0.01) {
      float ax = abs(vLocal.x);
      float ay = abs(vLocal.y);
      float sx = exp(-ax * 18.0 - ay * 2.6);
      float sy = exp(-ay * 18.0 - ax * 2.6);
      flare = (sx + sy) * vMeta.y * (1.0 - smoothstep(0.4225, 1.0, r2));
    }
    vec3 col = mix(vColor.rgb, vec3(1.0), clamp(core * vMeta.z + flare * 0.7, 0.0, 1.0));
    float a = vColor.a * clamp(soft * 0.82 + core + flare * 0.9, 0.0, 1.0);
    gl_FragColor = vec4(col, a);
    return;
  }
  float r2 = dot(vLocal, vLocal);
  if (r2 >= 1.0) discard;
  float r = sqrt(r2);
  float dist = abs(r - vMeta.y) / max(vMeta.z, 0.008);
  if (dist >= 1.0) discard;
  float d2 = dist * dist;
  float e = exp(-d2 * 3.8);
  float e2 = e * e;
  float halo = e * (1.0 - smoothstep(0.5184, 1.0, d2));
  float crest = e2 * e2 * e;
  vec3 col = mix(vColor.rgb, vec3(1.0), crest * 0.82);
  float a = vColor.a * clamp(halo * 0.72 + crest * 0.95, 0.0, 1.0);
  gl_FragColor = vec4(col, a);
}
`

const TEXT_VERTEX_SOURCE = `
attribute vec2 aPosition;
attribute vec4 aUv;
uniform vec2 uHalf;
uniform vec4 uRect;
varying vec4 vUv;
void main() {
  gl_Position = vec4((aPosition * uRect.zw + uRect.xy) / uHalf, 0.0, 1.0);
  vUv = aUv;
}
`

const TEXT_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform vec4 uTint;
varying vec4 vUv;
void main() {
  // Labels supply xy only. WebGL expands them to (x, y, 0, 1).
  vec4 texel = texture2D(uSampler, vUv.xy) * uTint;
  texel.rgb = mix(texel.rgb, vec3(step(vUv.z, 0.0) * texel.a), abs(vUv.z));
  gl_FragColor = texel * vUv.w;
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
uniform float uChroma;
varying vec2 vUv;
void main() {
  vec3 color;
  if (uChroma > 0.0001) {
    vec2 shift = (vUv - vec2(0.5)) * uChroma;
    color.r = texture2D(uSampler, vUv + shift).r;
    color.g = texture2D(uSampler, vUv).g;
    color.b = texture2D(uSampler, vUv - shift).b;
  } else {
    color = texture2D(uSampler, vUv).rgb;
  }
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  color = max(mix(vec3(luma), color, 1.24), vec3(0.0));
  gl_FragColor = vec4(color * uIntensity, 0.0);
}
`

// Decays the previous frame's phosphor persistence buffer for liquid-neon trails.
const TRAIL_DECAY_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform float uDecay;
uniform vec2 uShift;
varying vec2 vUv;
void main() {
  vec2 uv = vUv + uShift;
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec3 prev = texture2D(uSampler, uv).rgb * uDecay;
  // Slightly cool trails toward electric blue/violet as phosphor fades.
  prev *= vec3(0.95, 0.97, 1.02);
  gl_FragColor = vec4(max(prev - vec3(0.004), vec3(0.0)), 1.0);
}
`

// Fullscreen HDR composite: gravitational lensing & shockwave UV refraction +
// phosphor trails + dual-pyramid saturated bloom + ACES filmic tone mapping.
const HDR_FINAL_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uScene;
uniform sampler2D uTrail;
uniform sampler2D uBloomTight;
uniform sampler2D uBloomWide;
uniform float uIntensity;
uniform float uChroma;
uniform float uTrailStrength;
uniform float uAspect;
uniform vec4 uWave0;
uniform vec4 uWave1;
uniform vec4 uWave2;
uniform vec4 uWave3;
varying vec2 vUv;

vec2 waveOffset(vec2 uv, vec4 wave) {
  if (abs(wave.w) < 0.0001) return vec2(0.0);
  vec2 delta = uv - wave.xy;
  vec2 aspectDelta = vec2(delta.x * uAspect, delta.y);
  float dist = length(aspectDelta);
  if (wave.w > 0.0) {
    float band = dist - wave.z;
    float env = exp(-band * band * 240.0);
    float push = sin(band * 40.0) * env * wave.w;
    return dist > 0.0001 ? (delta / dist) * push : vec2(0.0);
  }
  float r = max(wave.z, 0.025);
  if (dist >= r * 2.2 || dist < 0.001) return vec2(0.0);
  float falloff = 1.0 - dist / (r * 2.2);
  float pull = falloff * falloff * wave.w;
  return (delta / dist) * pull;
}

vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 offset = vec2(0.0);
  if (uWave0.w != 0.0) offset += waveOffset(vUv, uWave0);
  if (uWave1.w != 0.0) offset += waveOffset(vUv, uWave1);
  if (uWave2.w != 0.0) offset += waveOffset(vUv, uWave2);
  if (uWave3.w != 0.0) offset += waveOffset(vUv, uWave3);
  vec2 uv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

  vec2 chromaShift = (vUv - vec2(0.5)) * uChroma + offset * 0.55;
  vec3 scene;
  if (dot(chromaShift, chromaShift) > 0.0000001) {
    scene.r = texture2D(uScene, clamp(uv + chromaShift, vec2(0.001), vec2(0.999))).r;
    scene.g = texture2D(uScene, uv).g;
    scene.b = texture2D(uScene, clamp(uv - chromaShift, vec2(0.001), vec2(0.999))).b;
  } else {
    scene = texture2D(uScene, uv).rgb;
  }

  vec3 trail = texture2D(uTrail, uv).rgb * uTrailStrength;
  vec3 bloomTight = texture2D(uBloomTight, uv).rgb * (uIntensity * 0.78);
  vec3 bloomWide = texture2D(uBloomWide, clamp(uv + chromaShift * 0.65, vec2(0.001), vec2(0.999))).rgb * (uIntensity * 0.72);

  vec3 bloom = bloomTight + bloomWide;
  float luma = dot(bloom, vec3(0.299, 0.587, 0.114));
  bloom = max(mix(vec3(luma), bloom, 1.32), vec3(0.0));

  vec2 vigPos = vUv * 2.0 - 1.0;
  float vignette = 1.0 - dot(vigPos, vigPos) * 0.11;

  vec3 hdr = (scene + trail + bloom) * vignette;
  vec3 mapped = mix(clamp(hdr, 0.0, 1.0), acesFilm(hdr * 1.18), 0.7);
  gl_FragColor = vec4(mapped, 1.0);
}
`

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
}

interface OverlayTexture {
  readonly texture: WebGLTexture
  revision: number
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

interface DepthResources {
  readonly program: WebGLProgram
  readonly position: number
  readonly view: WebGLUniformLocation | null
  readonly shaft: WebGLUniformLocation | null
  readonly pilot: WebGLUniformLocation | null
  readonly base: WebGLUniformLocation | null
  readonly light: WebGLUniformLocation | null
}

interface GlResources {
  depth?: DepthResources | null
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
  readonly wideFirst: BloomTarget | null
  readonly wideSecond: BloomTarget | null
  readonly hdr: HdrPipelineResources | null
  width: number
  height: number
  wideWidth: number
  wideHeight: number
}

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
  private fleet: { texture: WebGLTexture; buffer: WebGLBuffer } | null = null
  private ink = false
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
    if (this.resources) {
      if (this.resources.depth) this.gl.deleteProgram(this.resources.depth.program)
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
      scene = this.createBloomTarget()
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
      if (!quadBuffer) throw new Error('WebGL bloom buffer allocation failed')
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
      const trailScale = Math.min(0.5, TRAIL_MAX_DIMENSION / Math.max(1, Math.max(this.canvas.width, this.canvas.height)))
      const trailWidth = Math.max(1, Math.floor(this.canvas.width * trailScale))
      const trailHeight = Math.max(1, Math.floor(this.canvas.height * trailScale))
      const hdr = wideFirst && wideSecond ? this.createHdrPipeline(Math.max(1, this.canvas.width), Math.max(1, this.canvas.height), trailWidth, trailHeight) : null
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
        quadBuffer, first, second, wideFirst, wideSecond, hdr, width, height, wideWidth, wideHeight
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
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    }
  }

  private prepareBloom(): BloomResources | null {
    if (this.bloomUnavailable) return null
    const scale = Math.min(0.25, BLOOM_MAX_DIMENSION / Math.max(this.canvas.width, this.canvas.height))
    const width = Math.max(1, Math.min(BLOOM_MAX_DIMENSION, Math.floor(this.canvas.width * scale + 1e-6)))
    const height = Math.max(1, Math.min(BLOOM_MAX_DIMENSION, Math.floor(this.canvas.height * scale + 1e-6)))
    const wideWidth = Math.max(1, Math.floor(width * 0.5))
    const wideHeight = Math.max(1, Math.floor(height * 0.5))
    const sceneWidth = Math.max(1, this.canvas.width)
    const sceneHeight = Math.max(1, this.canvas.height)
    const trailScale = Math.min(0.5, TRAIL_MAX_DIMENSION / Math.max(sceneWidth, sceneHeight))
    const trailWidth = Math.max(1, Math.floor(sceneWidth * trailScale))
    const trailHeight = Math.max(1, Math.floor(sceneHeight * trailScale))

    if (!this.bloom) this.bloom = this.createBloom(width, height)
    const bloom = this.bloom
    if (!bloom) return null
    const hdrNeedsResize = bloom.hdr !== null && (bloom.hdr.sceneWidth !== sceneWidth || bloom.hdr.sceneHeight !== sceneHeight)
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
        this.sizeBloomTarget(bloom.wideFirst, wideWidth, wideHeight)
        this.sizeBloomTarget(bloom.wideSecond, wideWidth, wideHeight)
      }
      if (bloom.hdr) {
        this.sizeBloomTarget(bloom.hdr.scene, sceneWidth, sceneHeight)
        this.sizeBloomTarget(bloom.hdr.trailPrev, trailWidth, trailHeight)
        this.sizeBloomTarget(bloom.hdr.trailCurr, trailWidth, trailHeight)
        bloom.hdr.sceneWidth = sceneWidth
        bloom.hdr.sceneHeight = sceneHeight
        bloom.hdr.trailWidth = trailWidth
        bloom.hdr.trailHeight = trailHeight
        bloom.hdr.trailCleared = false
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

  private createDepthResources(): DepthResources | null {
    const gl = this.gl
    let program: WebGLProgram
    try {
      program = link(gl, POST_VERTEX_SOURCE, ARENA_FRAGMENT_SOURCE)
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
      light: gl.getUniformLocation(program, 'uLight')
    }
  }

  private drawBackground(resources: GlResources, options: FrameOptions): void {
    const gl = this.gl
    const { depth, camera, background } = options
    if (depth && resources.depth === undefined) resources.depth = this.createDepthResources()
    const pass = resources.depth
    if (!depth || !pass) {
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
    gl.uniform4f(pass.view, camera.halfWidth, camera.halfHeight, camera.offsetX, camera.offsetY)
    gl.uniform4f(pass.shaft, depth.halfWidth, depth.halfHeight, depth.eyeX, depth.eyeY)
    gl.uniform2f(pass.pilot, depth.pilotX, depth.pilotY)
    gl.uniform4f(pass.base, background[0], background[1], background[2], 2 * camera.halfWidth / this.canvas.width)
    gl.uniform4f(pass.light, depth.tint[0], depth.tint[1], depth.tint[2], options.bloomWide ? 1.22 : 1.62)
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

    if (renderer.isInstanced && !this.instanced) renderer.expand()
    const instanced = renderer.isInstanced && this.instanced

    const bloomIntensity = Math.min(1.6, options.bloomIntensity ?? 0)
    const batches = renderer.batches
    let hasAdditive = false
    for (let i = 0; i < batches.length; i += 1) {
      if (batches[i].blendMode === 'additive') { hasAdditive = true; break }
    }
    const wantHdr = bloomIntensity > 0 && hasAdditive && options.bloomWide !== false && this.supportsMultiTexture()

    if (wantHdr) {
      const bloom = this.prepareBloom()
      if (this.contextLost || gl.isContextLost()) {
        this.invalidateContext()
        return
      }
      if (bloom?.hdr && bloom.wideFirst && bloom.wideSecond) {
        this.drawHdrFrame(renderer, resources, bloom, bloom.hdr, options, bloomIntensity, instanced)
        this.drawText(labels, options.camera, resources, options.overlays ?? [])
        return
      }
    }

    // Direct frames can last several waves. Never revive the last HDR frame's
    // projectiles when the neon arena (or a higher quality tier) returns.
    if (this.bloom?.hdr) this.bloom.hdr.trailCleared = false
    // Direct / fallback path.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    this.drawBackground(resources, options)
    this.drawScene(renderer, resources, options, instanced)

    if (bloomIntensity > 0 && hasAdditive) {
      this.drawBloom(renderer, resources, bloomIntensity, options.bloomWide !== false, options.bloomChroma ?? 0, instanced)
      if (this.contextLost || gl.isContextLost()) {
        this.invalidateContext()
        return
      }
    }
    this.unbindWorldGeometry(resources, instanced)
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

    // 1. Render sharp full-res world into Scene FBO (single buffer upload!).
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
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
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]
      gl.blendFunc(gl.SRC_ALPHA, !this.ink && batch.blendMode === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
      this.drawWorldBatch(batch, instanced)
      if (aircraft?.vertices && aircraft.before === i + 1) {
        this.unbindWorldGeometry(resources, instanced)
        this.drawAircraft(aircraft, resources, camera)
        // The geometry is already resident. Never upload it twice for a layer.
        if (instanced) this.bindInstanceGeometry(renderer, resources, camera, false)
        else this.bindWorldGeometry(renderer, resources, camera, false)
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLEET_SIZE, FLEET_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, fleetPixels())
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
    this.fleet = { texture, buffer }
    return true
  }

  private drawAircraft(layer: AircraftLayer, r: GlResources, camera: FrameCamera): void {
    if (!this.fleet && !this.prepareAircraft(layer.data.byteLength)) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.fleet!.texture)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fleet!.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.data.subarray(0, layer.vertices * FLEET_STRIDE))
    gl.useProgram(r.textProgram)
    gl.uniform2f(r.textHalf, camera.halfWidth, camera.halfHeight)
    gl.uniform4f(r.textRect, -camera.offsetX, -camera.offsetY, 1, 1)
    gl.uniform4f(r.textTint, 1, 1, 1, 1)
    gl.uniform1i(r.textSampler, 0)
    gl.enableVertexAttribArray(r.textPosition)
    gl.enableVertexAttribArray(r.textUv)
    gl.vertexAttribPointer(r.textPosition, 2, gl.FLOAT, false, FLEET_STRIDE * 4, 0)
    gl.vertexAttribPointer(r.textUv, 4, gl.FLOAT, false, FLEET_STRIDE * 4, 8)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.TRIANGLES, 0, layer.vertices)
    gl.disableVertexAttribArray(r.textPosition)
    gl.disableVertexAttribArray(r.textUv)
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
        gl.bufferData(gl.ARRAY_BUFFER, requiredBytes, gl.DYNAMIC_DRAW)
        this.uploadedInstanceBytes = requiredBytes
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

  private drawBloom(renderer: VectorRenderer, resources: GlResources, intensity: number, wide: boolean, chroma: number, instanced: boolean): void {
    const bloom = this.prepareBloom()
    if (!bloom) return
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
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
      if (this.ink) gl.uniform4f(resources.textTint, alpha * 0.15, alpha * 0.19, alpha * 0.27, alpha)
      else gl.uniform4f(resources.textTint, alpha, alpha, alpha, alpha)
      gl.uniform4f(resources.textRect, label.x, label.y, label.config.width * 0.5, label.config.height * 0.5)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    this.drawOverlays(overlays)
    gl.disableVertexAttribArray(resources.textPosition)
    gl.disableVertexAttribArray(resources.textUv)
  }
}
