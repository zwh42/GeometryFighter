// WebGL 1.0 GLSL shader sources and program compile/link utilities for
// GlSurface. Kept separate from GlSurface so shader definitions are cleanly
// decoupled from WebGL buffer/FBO lifecycle management.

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

export const WORLD_VERTEX_SOURCE = `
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

export const WORLD_FRAGMENT_SOURCE = `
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
export const INSTANCE_VERTEX_SOURCE = `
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

export const INSTANCE_FRAGMENT_SOURCE = `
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

export const TEXT_VERTEX_SOURCE = `
attribute vec2 aPosition;
attribute vec4 aUv;
attribute vec3 aLight;
varying vec3 vLight;
uniform vec4 uSkyPool;
uniform vec4 uSkyColor;
uniform vec2 uHalf;
uniform vec4 uRect;
varying vec4 vUv;
void main() {
  gl_Position = vec4((aPosition * uRect.zw + uRect.xy) / uHalf, 0.0, 1.0);
  vUv = aUv;
  vLight = aLight;
  if (uSkyColor.w > 0.0 && aUv.z < 1.0) {
    vec2 d = (gl_Position.xy - uSkyPool.xy) * uSkyPool.zw;
    float light = max(0.0, 1.0 - dot(d, d));
    vLight = min(vec3(0.85), aLight + uSkyColor.rgb * (uSkyColor.w * light * light));
  }
}
`

export const TEXT_FRAGMENT_SOURCE = `
precision mediump float;
uniform sampler2D uSampler;
uniform vec4 uTint;
varying vec4 vUv;
varying vec3 vLight;
void main() {
  // Labels supply xy only. WebGL expands them to (x, y, 0, 1).
  vec4 texel = texture2D(uSampler, vUv.xy) * uTint;
  if (vUv.z == 0.0 && dot(vLight, vLight) == 0.0) {
    gl_FragColor = texel * vUv.w;
    return;
  }
  if (vUv.z > 1.5) {
    // A low-opacity, coloured emitter. The alpha shoulder limits overlapping
    // lights on snow, paper and pale sky without another framebuffer pass.
    float energy = texel.r * vUv.w;
    gl_FragColor = vec4(vLight * energy, energy * 0.53);
    return;
  }
  // The input attribute is disabled (zero) for the screen and glyph quads.
  float peak = max(vLight.r, max(vLight.g, vLight.b));
  // Preserve the unlit keyline around the shell. Enamel takes a highlight
  // while the dark edges still separate a salvo from its own exhaust.
  float enamel = clamp(max(max(texel.r, texel.g), texel.b) * 2.0 - 0.29, 0.0, 1.0);
  texel.rgb = texel.rgb * (1.0 - peak * 0.30) + vLight * (texel.a * 0.045 + 0.60 * enamel);
  texel.rgb = mix(texel.rgb, vec3(step(vUv.z, 0.0) * texel.a), abs(vUv.z));
  gl_FragColor = texel * vUv.w;
}
`

export const POST_VERTEX_SOURCE = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
  vUv = aPosition * 0.5 + 0.5;
}
`

export const BLUR_FRAGMENT_SOURCE = `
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

export const BLOOM_FRAGMENT_SOURCE = `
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
export const TRAIL_DECAY_FRAGMENT_SOURCE = `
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
export const HDR_FINAL_FRAGMENT_SOURCE = `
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

  // Roll off only the scattered light. A dense salvo should not bleach the
  // dark gaps between cels. One shared gain preserves the hue of the flame.
  vec3 scattered = trail + bloom;
  float density = max(scattered.r, max(scattered.g, scattered.b));
  vec3 hdr = (scene + scattered / (1.0 + 5.5 * density)) * vignette;
  vec3 mapped = mix(clamp(hdr, 0.0, 1.0), acesFilm(hdr * 1.18), 0.38);
  gl_FragColor = vec4(mapped, 1.0);
}
`

export function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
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

export function linkProgram(gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
  const program = gl.createProgram()
  if (!program) throw new Error('WebGL program allocation failed')
  let vertex: WebGLShader | null = null
  let fragment: WebGLShader | null = null
  try {
    vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource)
    fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource)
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
