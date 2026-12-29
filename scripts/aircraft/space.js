'use strict'

// Three different construction methods: a folded hard-surface mesh, lit
// wireframe prongs and curved, overlapping vanes on a jewel-like fuselage.
const night = 0x0e102b, white = 0xf8ffff, yellow = 0xffdf75, orange = 0xff7540
const ice = 0x8fffff, cyan = 0x04edfa, blue = 0x1668fd, ink = 0x182869
const amethyst = 0x5639ba, plum = 0x502055, pink = 0xff37af, orchid = 0xd882ff
const candy = 0xffacdb, lilac = 0xd3bcff, ruby = 0xe62e66

function roles(role, pilot, boss) {
  const wide = role === 'shear' || role === 'flanker' || role === 'wing'
  const twin = role === 'relay' || role === 'weaver' || role === 'scythe'
  const dart = role === 'lance' || role === 'interceptor' || role === 'dive'
  const heavy = role === 'shield' || role === 'fortress' || role === 'dive'
  const blades = role === 'wanderer' ? 3 : role === 'spinner' ? 4 : role === 'mine' ? 6 : role === 'battery' ? 2 : 0
  return { pilot, boss, wide, twin, dart, heavy, blades }
}

// Each polygon fans out from a raised ridge point. Its triangles are lit
// according to their object-space normals under a single fixed light.
function facets(p, role, pilot, boss) {
  const { wide, twin, dart, heavy, blades } = roles(role, pilot, boss)
  const frost = [0x142452, 0x294f89, 0x518bce, 0x82b8e2, 0xcde8f3, white]
  const fire = [0x471839, 0xa42b56, 0xde4f54, 0xff925d, 0xffc76a, 0xffebb0]
  const poison = [0x30225e, 0x593a9e, 0x966ada, 0xc281fd, 0xeeadfd, 0xffdef7]
  const shell = pilot ? frost : boss || heavy || twin ? poison : fire
  const trim = pilot ? fire : shell === fire ? poison : fire
  function panel(material, x, y, z, ...pts) {
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length
      const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[j + 1]
      const nx = (d - b) * z, ny = (a - c) * z, nz = (a - x) * (d - y) - (b - y) * (c - x)
      const light = (nz * 0.61 - Math.sign(p.sx) * nx * 0.71 - ny * 0.34) / (Math.hypot(nx, ny, nz) || 1)
      const k = Math.max(0, Math.min(5, Math.round((light * Math.sign(nz) + 0.46) * 3.65)))
      p.poly(material[k], x, y, a, b, c, d)
    }
  }
  if (blades) {
    radial(blades, (pt) => {
      panel(shell, ...pt(23, 1), 11, ...pt(4, 0), ...pt(23, -12), ...pt(45, -4), ...pt(29, 14))
      p.line(yellow, 2, ...pt(30, -8), ...pt(43, -4))
    })
    panel(trim, 0, 0, 18, 0, -20, 20, 0, 0, 20, -20, 0)
    p.oval(white, -2, -3, 6)
  } else {
    const span = dart ? 31 : 45, tip = twin ? -29 : wide ? -14 : boss ? 5 : 22
    const nose = boss ? -35 : dart ? -47 : heavy ? -24 : -39
    p.mirror(() => {
      panel(shell, 19, 6, 14, 4, boss ? -21 : -18, span, tip, span - 6, tip + 13, 9, 27)
      panel(trim, 16, 16, 11, 3, 7, 23, 9, 30, 36, 11, 27)
      p.line(night, 1.5, 10, 4, span, tip)
      p.line(white, 1.6, 8, -15, span - 4, tip - 1)
      if (twin || heavy) {
        panel(trim, 29, -5, 12, 31, twin ? -37 : -24, 39, 3, 28, 26, 20, 7)
        panel(frost, 30, 5, 8, 30, -12, 35, 2, 29, 16, 24, 0)
        p.line(ice, 1.8, 26, 20, 28, 31)
      }
      if (dart || wide) {
        const n = wide ? 39 : 13
        panel(trim, n, -7, 5, n, -30, n + 5, 6, n - 3, 13)
      }
      p.poly(ink, 3, 10, 17, 20, 11, 36, 5, 35)
      p.line(cyan, 3.6, 6, 30, 13, 30)
    })
    if (boss && wide) {
      p.mirror(() => {
        panel(frost, 34, -8, 9, 12, 4, 43, -27, 42, 12, 30, 24)
        p.line(orange, 3, 43, -25, 39, 10)
      })
    }
    const width = boss ? 23 : heavy ? 19 : 13
    panel(shell, 0, -8, 16, 0, nose, width, 6, 0, 29, -width, 6)
    panel(frost, 0, -1, 13, 0, nose + 7, width * 0.72, 0, 0, 14, -width * 0.72, 0)
    p.poly(night, 0, -23, 7, -1, 0, 9, -7, -1)
    p.poly(pilot ? cyan : orange, 0, -18, 4, -2, 0, 4, -4, -2)
    p.line(white, 2, 0, -14, -2, -4)
    if (boss) {
      panel(trim, 0, 4, 20, 0, -16, 15, 0, 0, 24, -15, 0)
      p.poly(white, 0, -6, 5, 2, 0, 9, -5, 2)
    }
  }
  p.rim(night)
  if (pilot) p.rim(ice)
}

function radial(n, draw) {
  for (let i = 0; i < n; i++) {
    const a = i * Math.PI * 2 / n
    draw((x, y) => [Math.cos(a) * x - Math.sin(a) * y, Math.sin(a) * x + Math.cos(a) * y], i)
  }
}

function neon(p, role, pilot, boss) {
  const { wide, twin, dart, heavy, blades } = roles(role, pilot, boss)
  const tint = pilot ? cyan : wide || blades === 4 ? yellow : dart || twin ? 0xff633a : pink
  const halo = pilot ? blue : tint === pink ? amethyst : ruby
  const glass = pilot ? 0x072a48 : 0x37143f
  const trim = pilot ? white : tint === pink ? candy : 0xffffb2
  function track(...v) {
    p.line(halo, 6, ...v)
    p.line(tint, 3.7, ...v)
    p.line(trim, 1.4, ...v)
  }
  if (blades) {
    radial(blades, pt => {
      track(...pt(7, -6), ...pt(21, -12), ...pt(42, -4), ...pt(29, 13))
      p.line(trim, 3, ...pt(19, 0), ...pt(30, 1))
    })
  } else {
    const nose = boss ? -35 : dart ? -44 : -32
    const tip = wide ? -15 : twin ? -29 : dart ? 9 : 14
    const span = dart ? 32 : 43
    p.mirror(() => {
      p.poly(glass, 0, nose, 12, -6, span, tip, 18, 28, 3, 16)
      track(0, nose, 12, -7, 5, 13, 0, 17)
      track(10, 23, span - 12, tip + 10, span, tip, 18, -2, 11, -14)
      p.line(white, 2, 13, 15, 25, 7, 18, 6)
      if (boss || heavy) {
        track(10, -18, 22, -28, 32, -18, 27, -5)
        p.line(yellow, 3, 23, -19, 20, -10)
        track(5, 23, 19, 33, 38, 23)
      }
      if (twin || boss) track(32, 8, 38, -16, 23, -33)
      if (wide || dart) track(17, 4, 22, -20, 16, -28)
      if (pilot) p.line(ice, 3, 7, 23, 9, 34)
    })
  }
  if (boss || blades || heavy) {
    p.oval(night, 0, 0, 16)
    p.ring(halo, 6, 0, 0, 16)
    p.ring(trim, 2.5, 0, 0, 16)
    p.ring(tint, 3, 0, 0, 11)
  }
  p.poly(tint, 0, -18, 6, 1, 0, 10, -6, 1)
  p.poly(white, 0, -10, 3, 1, 0, 6, -3, 1)
  p.rim(night)
}

function stardust(p, role, pilot, boss) {
  const { wide, twin, dart, heavy, blades } = roles(role, pilot, boss)
  const edge = pilot ? 0xffecac : boss ? yellow : candy
  const deep = pilot ? amethyst : wide || twin ? 0x095563 : plum
  const mid = pilot ? orchid : wide || twin ? 0x0dc9bc : pink
  const light = pilot ? white : wide || twin ? ice : candy
  function jewel(x, y, r) {
    p.oval(night, x, y, r + 1.8)
    p.oval(edge, x, y, r)
    p.oval(deep, x, y, r * 0.78)
    p.oval(mid, x, y - 0.16 * r, r * 0.63)
    p.oval(light, x - 0.12 * r, y - 0.23 * r, r * 0.45)
    p.oval(white, x - 0.33 * r, y - 0.34 * r, r * 0.21)
  }
  // A tapered curved vane with an enamel edge and a two-tone inlay.
  function vane(x, y, bendX, bendY, tx, ty, w) {
    const len = Math.hypot(ty - y, tx - x), dx = (y - ty) / len, dy = (tx - x) / len
    const outer = [], inner = [], ridge = []
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, s = 1 - t
      const a = x*s*s + 2*bendX*s*t + tx*t, b = y*s*s + 2*bendY*s*t + ty*t
      const radius = w * Math.sin(t * Math.PI)
      outer.push(a + dx * radius, b + dy * radius)
      inner.unshift(a - dx * radius, b - dy * radius)
      ridge.push(a, b)
    }
    p.poly(deep, ...outer, ...inner)
    p.poly(mid, ...ridge, ...inner)
    p.line(edge, 2.6, ...outer)
    p.line(light, 1.9, ...ridge)
  }
  if (blades) {
    radial(blades, pt => vane(...pt(3, 0), ...pt(21, -17), ...pt(42, 3), 9))
  } else {
    p.mirror(() => {
      const y = wide ? -19 : dart ? 18 : twin ? -36 : -6
      const x = dart ? 31 : 44
      vane(3, 5, 33, 10, x - 4, 29, 8)
      vane(3, 11, 12, 20, 17, 37, 6)
      vane(2, -5, x - 4, 22, x, y, 10)
      if (heavy || boss && twin) {
        vane(0, 6, 20, -21, 42, -28, 9)
        vane(6, -11, 19, -18, 19, -36, 6)
        jewel(27, -13, 5)
      } else if (pilot || twin) {
        vane(3, -7, 22, -4, twin ? 23 : 15, dart ? -36 : -22, 5)
      }
      if (boss && wide) {
        vane(0, -7, 38, -6, 45, -35, 6)
        vane(11, -4, 32, -4, 45, 10, 6)
      }
      jewel(x * 0.68, y * 0.36 + 6, pilot ? 4.8 : 5)
    })
    p.poly(deep, 0, -40, 11, -3, 0, 28, -11, -3)
    p.poly(lilac, 0, -39, 6, -2, 0, 21, -6, -2)
    p.line(edge, 2.8, 0, dart ? -46 : -38, -10, 1, 0, 26, 10, 1, 0, dart ? -46 : -38)
  }
  jewel(0, -3, boss || blades ? 14 : 9)
  if (pilot) p.line(ice, 2.3, 0, -30, 0, -13)
  p.rim(night)
  if (pilot) p.rim(0xffecac)
}

module.exports = { facets, neon, stardust }
