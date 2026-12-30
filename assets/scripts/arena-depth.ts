// The screen is the mouth of the shaft. Only the vanishing point moves:
// the reactive grid, hazards, input and HUD stay in their own coordinates.
export class ArenaDepth {
  halfWidth = 0
  halfHeight = 0
  eyeX = 0
  eyeY = 0
  time = 0
  pilotX = 0
  pilotY = 0
  readonly tint: readonly [number, number, number]

  constructor(edge: { r: number; g: number; b: number }) {
    this.tint = [edge.r / 255, edge.g / 255, edge.b / 255]
  }

  resize(width: number, height: number): void {
    this.halfWidth = width * 0.5
    this.halfHeight = height * 0.5
    // Keep the eye inside the narrower lower shaft even after a tall-to-short resize.
    this.eyeY = Math.max(-height * 0.25, Math.min(height * 0.25, this.eyeY))
  }

  advance(dt: number, x: number, y: number): void {
    if (dt <= 0) return
    this.pilotX = x
    this.pilotY = y
    this.time += dt
    const follow = 1 - Math.exp(-5 * dt)
    const targetX = -0.43 * x + 24 * Math.sin(this.time * 0.67)
    const targetY = -0.32 * y + this.halfHeight * 0.14 + 32 * Math.sin(this.time * 0.51)
    this.eyeX += (targetX - this.eyeX) * follow
    this.eyeY += (targetY - this.eyeY) * follow
  }
}

// Intersect a view ray with an octagonal shaft and its back plane analytically.
// All markings live on those surfaces, so they foreshorten and occlude together.
export const ARENA_FRAGMENT_SOURCE = `
precision highp float;
varying vec2 vUv;
uniform vec4 uView;     // camera half-size, shake offset
uniform vec4 uShaft;    // world half-size, vanishing point
uniform vec2 uPilot;
uniform vec4 uBase;     // clear colour, world units per pixel
uniform vec4 uLight;    // rim colour, exposure

float stripe(float d, float width, float aa) {
  return 1.0 - smoothstep(width - aa, width + aa, abs(d));
}

float studs(vec2 p, float aa) {
  vec2 delta = abs(fract(p) - 0.5);
  return 1.0 - smoothstep(0.115 - aa, 0.115 + aa, max(delta.x, delta.y));
}

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uView.xy + uView.zw;
  vec2 eye = uShaft.zw;
  vec2 extent = max(uShaft.xy - 26.0, vec2(40.0));
  vec2 ray = p - eye;
  vec2 reach = max(extent - sign(ray) * eye, vec2(1.0));
  // Reciprocal distance along the ray. The first plane hit has the largest value.
  vec2 side = abs(ray) / reach;
  float corner = (abs(ray.x) + abs(ray.y)) / max(reach.x + reach.y - 84.0, 1.0);
  float invZ = max(max(side.x, side.y), corner);
  // An intermediate lip occludes the deeper wall as the eye moves.
  const float ledgeZ = 0.684;
  const float floorZ = 0.48;
  bool ledge = false;
  if (invZ < ledgeZ) {
    extent = max(extent - 36.0, vec2(4.0));
    reach = max(reach - 36.0, vec2(1.0));
    side = abs(ray) / reach;
    corner = (abs(ray.x) + abs(ray.y)) / max(reach.x + reach.y - 84.0, 1.0);
    invZ = max(max(side.x, side.y), corner);
    ledge = invZ >= ledgeZ;
  }
  vec2 hit = eye + ray / max(invZ, floorZ);
  float aa = uBase.w / max(invZ, floorZ);
  float light;
  float accent = 0.0;
  if (ledge) {
    vec2 ledgeHit = eye + ray / ledgeZ;
    vec2 gap = abs(ledgeHit) - extent;
    float edge = max(max(gap.x, gap.y), (gap.x + gap.y + 84.0) * 0.5);
    float along = gap.x > gap.y ? ledgeHit.y : ledgeHit.x;
    light = 0.025 + 0.035 * stripe(edge - 24.0, 4.0, aa);
    light += 0.054 * stripe(edge - 18.0, 1.0, aa);
    accent = 0.104 * stripe(edge - 3.0, 1.4, aa);
    accent += 0.086 * stripe(edge - 11.0, 2.2, aa) * stripe(fract(along / 14.0) - 0.5, 0.25, aa / 14.0);
  } else if (invZ < floorZ) {
    // Inset deck tiles with a perforated strip down each side.
    vec2 tile = abs(mod(hit + 72.0, 144.0) - 72.0);
    float seam = max(tile.x, tile.y);
    float track = abs(hit.x) - 216.0;
    float lane = stripe(track, 18.0, aa);
    float dots = studs(hit / 14.4, aa / 14.4);
    light = 0.018 + 0.024 * stripe(seam - 69.0, 1.5, aa);
    light += dots * (0.054 + 0.076 * lane) + 0.048 * stripe(abs(track) - 22.0, 1.2, aa);
    light *= 0.86 - 0.5 * smoothstep(0.34, floorZ, invZ);
    // Spill from the fighter illuminates the perforations below its hull.
    vec2 delta = (hit - uPilot) / 144.0;
    light += max(0.0, 1.0 - dot(delta, delta)) * (0.017 + 0.12 * dots);
  } else if (invZ <= 1.0) {
    // Wall panels in local coordinates. Repeated ribs narrow with distance.
    float z = (1.0 / invZ - 1.0) * 540.0;
    bool bevel = corner > max(side.x, side.y);
    float along = side.x > side.y ? hit.y : hit.x;
    float span = side.x > side.y ? extent.y : extent.x;
    float pitch = (span - 84.0) / max(1.0, floor((span - 84.0) / 148.0 + 0.5));
    float u = bevel ? (extent.x - abs(hit.x)) / 84.0 : fract(along / pitch);
    float rib = min(u, 1.0 - u) * pitch;
    float panel = smoothstep(12.0, 17.0, rib);
    float mesh = studs(vec2(u * 14.0, z / 18.0), aa / 14.0);
    float window = stripe(u - 0.5, 0.245, 0.06) * stripe(z - 168.0, 53.0, 38.0);
    float distanceFade = mix(0.34, 1.0, invZ);
    float ribs = stripe(rib - 10.0, 1.6, aa) + 0.42 * stripe(rib - 16.0, 1.2, aa);
    float casing = stripe(z - 270.0, 26.0, 5.0);
    light = 0.012 + panel * (0.023 + window * 0.038);
    light += panel * mesh * (0.049 + window * 0.176);
    light += 0.086 * ribs + 0.022 * stripe(rib - 10.0, 5.0, aa);
    light *= 1.0 - 0.75 * casing;
    light += 0.046 * stripe(z - 48.0, 18.0, 14.0);
    light += 0.035 * stripe(z - 222.0, 7.0, 6.0);
    light += 0.051 * stripe(z - 495.0, 3.0, aa);
    light *= distanceFade;
    light += 0.022 * stripe(z - 115.0, 50.0, 96.0) * panel;
    light += 0.038 * mesh * stripe(z - 408.0, 48.0, 16.0);
    // Recessed luminous strips, clipped at each structural rib.
    accent = stripe(z - 46.0, 2.3, aa) * (0.053 + 0.108 * stripe(u - 0.5, 0.28, 0.01));
    accent += stripe(z - 219.0, 2.2, aa) * (0.052 + 0.04 * panel);
    accent += 0.08 * stripe(z - 575.0, 2.6, aa);
    accent += 0.12 * stripe(rib - 4.0, 1.15, aa) * stripe(z - 142.0, 72.0, 4.0);
    accent *= distanceFade * (bevel ? 1.25 : 1.0);
  } else {
    light = 0.012 + 0.065 * stripe(invZ - 1.0, 0.004, 0.003);
  }
  vec3 surface = mix(uLight.rgb, vec3(0.37, 0.45, 0.89), 0.48);
  gl_FragColor = vec4(uBase.rgb + (surface * light + uLight.rgb * accent) * uLight.w, 1.0);
}
`
