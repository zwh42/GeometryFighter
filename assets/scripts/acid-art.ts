// Acid Radio. A pair of twisting oscilloscope ribbons runs through the gap
// between neon towers. Only the background signal tears, never the flight layer.
import { parseHexRgb, type VectorRenderer } from './renderer.ts'

export const ACID_LIME = '#c2ff08'
const LIME = parseHexRgb(ACID_LIME)
export const ACID_CYAN = parseHexRgb('#00f6ee')
const PINK = parseHexRgb('#ff218e')
export const ACID_VIOLET = parseHexRgb('#8840ff')
const INK = parseHexRgb('#08051a')

// A screen-printed approximation for the tier without a fragment pass.
// The broken horizontal bands share the full planet's centre and tilt.
function printPlanet(r: VectorRenderer, h: number, time: number, fade: number): void {
  const x = -86, y = h * 0.145
  r.setPackedColor(ACID_CYAN, 53 * fade)
  r.setWidth(2.6)
  r.ring(x, y, 218, 40)
  for (let j = -14; j <= 14; j++) {
    const dy = j * 15
    const span = Math.sqrt(218 * 218 - dy * dy)
    const tear = j % 7 === 4 || j % 7 === -3
    const cx = tear ? x + 28 : x
    const bend = 0.64 * Math.sin(j * 0.46 + time * 0.22)
    r.setPackedColor(tear ? PINK : ACID_VIOLET, 34 * fade)
    r.rectFill(cx - span, y + dy - 5, span * 2, 10)
    r.setPackedColor(j < 0 ? LIME : ACID_CYAN, 35 * fade)
    r.rectFill(cx + span * (bend - 0.29), y + dy - 5, span * 0.58, 10)
  }
  // Project a shallow ellipse. Omit its far arc inside the disc.
  r.setWidth(5)
  let u = 316, v = 0
  for (let i = 0; i < 32; i++) {
    const a = u * 0.980785 - v * 0.19509, b = v * 0.980785 + u * 0.19509
    if (v + b < 0 || Math.abs(u + a) > 420) {
      r.setPackedColor(i % 7 === 2 ? PINK : LIME, 56 * fade)
      r.segment(x + u * 0.91 - v * 0.092, y + u * 0.415 + v * 0.202,
        x + a * 0.91 - b * 0.092, y + a * 0.415 + b * 0.202)
    }
    u = a
    v = b
  }
}

// Slow vertical parallax. The rooflines, cut corners and windows all wrap
// together, so there are no independent dots that could look like pickups.
function towers(r: VectorRenderer, w: number, h: number, t: number, side: number, quality: number, fade: number): void {
  const edge = side * w * 0.5
  const pitch = h / 5
  const home = side < 0 ? ACID_VIOLET : ACID_CYAN
  r.setWidth(1.6)
  for (let i = 0; i < 6; i++) {
    const y = h * 0.5 - ((i * pitch + t * 47 + (side > 0 ? pitch * 0.4 : 0)) % (6 * pitch))
    const x = edge * (0.51 + (i * 7 % 5) * 0.056)
    const span = edge - x, rise = pitch * 0.63
    const accent = i % 3 === 1 ? PINK : home
    r.setPackedColor(ACID_VIOLET, 28 * fade)
    r.rectFill(x, y, span, rise)
    r.rectFill(x + span * 0.25, y + rise, span * 0.75, pitch - rise - 8)
    r.setPackedColor(accent, 51 * fade)
    r.segment(x, y, x, y + rise)
    r.segment(x, y + rise, x + span * 0.25, y + rise)
    r.rectFill(x + span * 0.25, y + rise, side * 3, pitch - rise - 8)
    r.rectFill(x + span * 0.12, y + 12, span * 0.18, 4)
    if (!quality) continue
    r.setPackedColor(INK, 140 * fade)
    r.rectFill(x + span * 0.18, y + 26, span * 0.8, rise - 50)
    r.setPackedColor(accent, 72 * fade)
    r.rectFill(x + span * 0.08, y + 26, side * 3, rise * 0.42)
    for (let j = 0; j < 6; j++) {
      r.rectFill(x + span * 0.32, y + rise * (0.24 + j * 0.077), span * (j % 3 ? 0.14 : 0.34), 2)
    }
  }
}

// Evaluate the bend and twist once per cross section, independent of the
// number of strands. Lower tiers trace the same curves with fewer samples.
function signal(r: VectorRenderer, w: number, h: number, t: number, side: number, quality: number, fade: number): void {
  const steps = quality === 2 ? 34 : quality ? 28 : 24
  const half = quality + 2
  const phase = t * 0.38 + side * 1.6
  const outer = 0.393 + (1 - fade) * 0.22
  let cx = 0, cy = 0, dx = 0, dy = 0, bend = 0
  for (let i = 0; i <= steps; i++) {
    const v = i / steps - 0.5
    const wave = v * 10 + phase
    const twist = v * 16 - t * 0.26 + side
    const prevX = cx, prevY = cy, prevDx = dx, prevDy = dy, prevBend = bend
    cx = side * w * (outer + 0.072 * Math.sin(wave) + 0.035 * Math.cos(wave * 2.1))
    cy = v * (h + 160)
    dx = side * w * 0.086 * Math.sin(twist)
    dy = w * 0.083 * Math.cos(twist)
    bend = side * w * 0.034 * Math.cos(wave + twist)
    if (!i) continue

    const torn = (i + Math.floor(t * 1.7) + 2 * side) % (steps / 2) === 4
    const shift = torn ? -side * 23 : 0
    const light = fade * (0.72 + 0.28 * Math.sin(twist + 1.2))
    for (let j = -half; j <= half; j++) {
      const u = j / half, curve = 1 - u*u
      const front = j === -half, rear = j === half
      const ink = front ? LIME : rear ? PINK : j < 0 ? ACID_CYAN : ACID_VIOLET
      r.setPackedColor(ink, (front ? 138 : rear ? 116 : 83) * light)
      r.setWidth(front ? 5 : rear ? 3.4 : 1.7)
      r.segment(prevX + prevDx*u + prevBend*curve + shift, prevY + prevDy*u,
        cx + dx*u + bend*curve + shift, cy + dy*u)
    }
    if (torn) {
      r.setPackedColor(INK, 190 * fade)
      r.rectFill(cx - 76, cy - 6, 152, 13)
      r.setPackedColor(PINK, 96 * fade)
      r.rectFill(cx - 78, cy + 1, 102, 4)
      r.setPackedColor(ACID_CYAN, 110 * fade)
      r.rectFill(cx - 30, cy - 6, 105, 3)
    }
  }
}

export function drawAcidSignal(r: VectorRenderer, w: number, h: number, t: number, quality: number, fade: number): void {
  if (fade <= 0) return
  if (!quality) printPlanet(r, h, t, fade)
  for (let side = -1; side <= 1; side += 2) {
    towers(r, w, h, t, side, quality, fade)
    signal(r, w, h, t, side, quality, fade)
    // Staggered barcode lights hug the bezel, separated from the flight path.
    for (let i = 0; i < 3; i++) {
      const y = h * (0.27 - i * 0.32 + side * 0.04)
      const x = side * (w * 0.5 - 19)
      r.setPackedColor(INK, 204 * fade)
      r.rectFill(x - 10, y - 6, 20, 83)
      for (let j = 0; j < 10; j++) {
        r.setPackedColor(j === 8 ? PINK : i === 1 ? ACID_CYAN : LIME, (j % 3 ? 91 : 147) * fade)
        r.rectFill(x - 6, y + j * 7, 12, j % 4 ? 2 : 5)
      }
    }
  }
}

// Four split vanes hint at the incoming fleet on the vector-only backend.
// Keep the centre of the boss open for its vulnerability indicator.
export function drawAcidVanes(r: VectorRenderer, x: number, y: number, radius: number, open: boolean): void {
  const alpha = open ? 88 : 212
  for (let i = 0; i < 4; i++) {
    const dx = (i < 2 ? 1 : -1) * radius, dy = (i % 2 ? 1 : -1) * radius
    r.setPackedColor(i === 1 || i === 2 ? PINK : ACID_CYAN, alpha)
    r.triangle(x + dx*0.27, y + dy*0.4, x + dx*0.83, y + dy*0.09, x + dx*0.51, y + dy*0.56)
    r.setPackedColor(LIME, alpha)
    r.triangle(x + dx*0.11, y + dy*0.58, x + dx*0.79, y + dy*0.21, x + dx*0.3, y + dy*0.66)
    r.setPackedColor(PINK, alpha)
    r.rectFill(x + dx*0.48, y + dy*0.31, dx*0.4, dy*0.065)
  }
}

// A low-contrast, screen-printed planet behind the city. The pass replaces
// the clear and never samples combat pixels.
export const ACID_FRAGMENT_SOURCE = `
precision highp float;
varying vec2 vUv;
uniform vec4 uView;
uniform vec4 uBase;
uniform vec2 uAcid; // flight time and sector reveal

float band(float d, float w) {
  return 1.0 - smoothstep(w, w + uBase.w, abs(d));
}

void main() {
  vec2 pos = (vUv * 2.0 - 1.0) * uView.xy + uView.zw;
  float t = uAcid.x * 0.13;
  vec3 violet = vec3(0.42, 0.12, 1.0);
  vec3 pink = vec3(1.0, 0.02, 0.57);
  vec3 cyan = vec3(0.0, 0.91, 0.95);
  vec3 lime = vec3(0.73, 1.0, 0.04);
  vec3 col = violet * (0.056 + 0.07 * smoothstep(60.0, 360.0, abs(pos.x)));

  // Only selected scan lines lose registration. Keep their motion slow.
  vec2 p = pos - vec2(-86.0, 0.29 * uView.y);
  float row = floor((p.y + 14.0 * sin(t)) / 8.0);
  float glitch = fract(0.381966 * row + 0.24);
  float split = step(0.89, glitch);
  p.x += split * (29.0 + 12.0 * sin(row + t)) * sign(glitch - 0.95);
  float radius = 218.0;
  float d = length(p) - radius;
  vec3 aura = mix(pink, cyan, 0.5 + 0.5 * p.y / (abs(p.y) + 72.0));
  col += aura * 0.13 / (1.0 + abs(d) * 0.022);
  float edge = 1.0 - smoothstep(-1.0, 1.0, d);
  if (edge > 0.0) {
    vec2 q = p / radius;
    float z = sqrt(max(0.0, 1.0 - dot(q,q)));
    // Posterise the reflected light into contour bands, then knock out
    // halftone dots in the shadow like a two-ink print.
    float liquid = 2.8*q.y + 1.2*q.x + sin(4.0*q.x + t + 2.1*z)
      + 0.52*sin(6.0*q.y + 3.0*q.x - t) + 2.6*z;
    float sheen = fract(liquid * 1.72);
    float veins = 1.0 - smoothstep(0.026, 0.078, abs(sheen - 0.52));
    vec3 metal = mix(violet, cyan, smoothstep(0.21, 0.66, sheen));
    metal = mix(metal, lime, smoothstep(0.68, 0.91, sheen));
    metal = mix(metal, pink, 0.72 * split);
    vec2 dotUV = fract(vec2(p.x + p.y, p.y - p.x) / 7.5) - 0.5;
    float dots = smoothstep(0.15, 0.33, length(dotUV));
    vec3 surface = metal * (0.07 + 0.154 * sheen + 0.076 * veins);
    col = mix(col, surface * (0.68 + 0.32 * dots), edge);
  }
  col += (mix(cyan, pink, split) * band(d, 1.15) + lime * band(d - 6.0, 0.8)) * 0.21;

  // A tilted orbit disappears behind the far hemisphere.
  vec2 axis = mat2(0.91, -0.4146, 0.4146, 0.91) * p;
  float orbit = length(axis * vec2(1.0, 4.5));
  float visible = axis.y < 0.0 ? 1.0 : (1.0 - edge);
  col += visible * (0.25 * lime * band(orbit - 316.0, 4.1) +
                    0.16 * pink * band(orbit - 338.0, 5.0) +
                    0.15 * cyan * band(orbit - 357.0, 2.3));

  // Backlit skyline, with the brighter signs on the outer buildings.
  float y = pos.y + uView.y * 0.63;
  float side = smoothstep(30.0, 300.0, abs(pos.x));
  col += mix(pink, violet, side) * 0.145 / (1.0 + 0.000036 * y*y);
  if (y < 460.0) {
    float block = floor(pos.x / 33.0);
    float local = mod(pos.x, 33.0);
    float noise = fract(block * 0.478 + 0.217 * block * block);
    float top = 56.0 + 124.0 * noise + side * (100.0 + 110.0 * noise);
    float roof = top + (1.0 - step(8.0, abs(local - 14.0))) * 12.0;
    roof += (1.0 - step(1.1, abs(local - 9.0))) * noise * 64.0;
    if (y < roof && local < 31.0) {
      float lit = step(0.44, fract(floor(y / 9.0) * 0.376 + noise));
      float windows = band(mod(y, 9.0) - 4.5, 0.65) * step(5.0, local) * step(local, 24.0);
      float signLight = band(local - 27.0, 0.92) * step(top - 84.0, y) * step(y, top - 8.0);
      vec3 light = noise > 0.3 ? cyan : pink;
      vec3 city = violet * (0.051 + 0.06 * noise) + light * (0.047 * windows * lit + 0.14 * signLight);
      col = mix(col, city, smoothstep(-232.0, -35.0, y));
    }
    col *= 0.38 + 0.62 * smoothstep(-208.0, 0.0, y);
  }
  float scan = band(mod(pos.y, 5.0) - 2.5, 0.35);
  gl_FragColor = vec4(uBase.rgb + col * (1.0 - 0.18 * scan) * uAcid.y, 1.0);
}
`
