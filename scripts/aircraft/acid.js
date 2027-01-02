'use strict'

// Acid Radio. Lacquered blades, a liquid chrome ridge and two misregistered
// spot colours. All channel offsets are baked into the artwork, never applied
// to the position or direction of the aircraft in flight.
const ink = 0x0b071d, grape = 0x361163, violet = 0x7741f6
const pink = 0xff218e, coral = 0xff604d, lime = 0xc2ff08
const cyan = 0x00f6ee, blue = 0x1b74e5, ice = 0xaffdff, white = 0xfbfff7
const chrome = [violet, blue, cyan, white, ice, blue, grape, violet, pink, white, ice, violet]

// Taper a bent blade to a needle. Reflections run across the polished half,
// leaving the other half in a single solid colour at thumbnail size.
function blade(p, paint, x, y, cx, cy, tx, ty, width) {
  const norm = Math.hypot(tx - x, ty - y)
  const dx = (y - ty) / norm, dy = (tx - x) / norm
  const ridge = [], edge = [], back = []
  for (let i = 0; i <= chrome.length; i++) {
    const u = i / chrome.length, v = 1 - u
    const a = x*v*v + 2*cx*u*v + tx*u*u, b = y*v*v + 2*cy*u*v + ty*u*u
    const w = width * v * (1 + 2*u)
    const k = ridge.length
    if (i) p.poly(chrome[i-1], ridge[k-2], ridge[k-1], edge[k-2], edge[k-1], a + dx*w, b + dy*w, a, b)
    ridge.push(a, b)
    edge.push(a + dx*w, b + dy*w)
    back.unshift(a - dx*w, b - dy*w)
  }
  p.poly(paint, ...ridge, ...back)
  p.line(ink, 1.6, ...ridge)
  p.line(white, 1.2, ...edge)
}

function radial(count, draw) {
  for (let i = 0; i < count; i++) {
    const a = i * 2 * Math.PI / count, c = Math.cos(a), s = Math.sin(a)
    draw((x, y) => [x*c - y*s, x*s + y*c], i)
  }
}

// Copy only a few horizontal slices of the silhouette. No displaced duplicate
// of the cockpit, muzzle or the vulnerable centre of a boss.
function register(p, large) {
  const { w, h, pixels } = p
  const src = pixels.slice()
  const reach = large ? 5 : 2
  for (let y = 0; y < h; y++) {
    const row = y*w
    const torn = y % (large ? 23 : 13) < (large ? 3 : 1)
    const d = torn ? reach : 1
    for (let x = 0; x < w; x++) {
      if (src[row+x]) continue
      if (x >= d && src[row+x-d]) pixels[row+x] = pink
      else if (x+d < w && src[row+x+d]) pixels[row+x] = cyan
    }
  }
  p.rim(ink)
}

function pilot(p, role) {
  const wing = role === 'shear', twin = role === 'relay', dart = role === 'lance'
  p.mirror(() => {
    if (twin) {
      blade(p, cyan, 8, 2, 44, 37, 41, -12, 7)
      blade(p, lime, 7, 6, 33, 6, 24, -38, 9)
      p.poly(lime, 13, 14, 23, 6, 29, 28, 17, 35)
      p.rect(ink, 18, 16, 6, 13)
      p.rect(white, 18, 21, 6, 3)
    } else if (wing) {
      blade(p, lime, 3, -4, 25, -2, 46, -29, 10)
      blade(p, cyan, 4, 5, 30, 4, 44, -8, 6)
      blade(p, lime, 8, 9, 31, 7, 37, 19, 6)
    } else if (dart) {
      blade(p, lime, 6, -4, 30, 4, 32, 41, 10)
      blade(p, cyan, 8, 7, 23, 7, 19, -31, 5)
    } else {
      blade(p, lime, 5, 3, 16, 17, 43, -21, 10)
      blade(p, cyan, 12, 9, 30, 13, 29, 34, 7)
    }
    p.poly(lime, 1, 3, 13, -11, 22, 28, 12, 24, 8, 34)
    p.line(ink, 3, 10, 2, 16, 20)
    p.line(white, 2, 9, 13, 11, 25)
    p.line(pink, 3, 5, 31, 10, 31)
  })
  const nose = dart ? -46 : wing ? -30 : -37
  p.poly(ink, 0, nose, 13, 0, 5, 32, -5, 32, -13, 0)
  p.poly(white, 0, nose, 10, 0, 0, 24, -10, 0)
  p.poly(cyan, 0, nose + 5, 10, 0, 0, 24)
  p.poly(ink, 0, -23, 7, 1, 0, 17, -7, 1)
  p.poly(lime, 0, -17, 4, -1, 0, 8, -4, -1)
  p.rect(ice, -4, 26, 8, 4)
}

function drone(p, role) {
  const blades = { spinner: 4, wanderer: 3, mine: 6, battery: 2 }[role]
  const paint = role === 'interceptor' || role === 'dive' || role === 'mine' ? coral : pink
  if (blades) {
    radial(blades, pt => {
      blade(p, paint, ...pt(8, 0), ...pt(26, -22), ...pt(42, 1), 12)
      p.line(lime, 4, ...pt(20, -9), ...pt(29, -8))
    })
    if (role === 'battery') p.mirror(() => {
      p.rect(violet, 5, -41, 10, 35)
      p.rect(lime, 6, -41, 8, 13)
    })
  } else {
    const dart = role === 'interceptor', heavy = role === 'dive' || role === 'shield'
    const twin = role === 'weaver', sweep = role === 'flanker'
    const tip = twin ? -38 : sweep ? -17 : heavy ? -26 : dart ? 33 : 12
    p.mirror(() => {
      blade(p, paint, 5, 1, heavy ? 45 : 20, heavy ? 18 : -13, dart ? 32 : 43, tip, 13)
      if (heavy || twin) blade(p, violet, 8, 4, 31, 28, twin ? 40 : 27, 31, 8)
      if (sweep || dart) blade(p, lime, 6, 7, 16, 10, 19, 35, 6)
      if (role === 'shield') p.line(lime, 4, 0, -33, 21, -28, 31, -16)
    })
    const nose = dart ? -45 : heavy ? -28 : twin ? -13 : -32
    p.poly(paint, 0, nose, 16, -7, 14, 15, 0, 31, -14, 15, -16, -7)
    p.line(white, 3, 0, nose + 4, -10, -8)
  }
  p.oval(ink, 0, 0, 17, 14)
  p.oval(paint, 0, 0, 13, 9)
  p.rect(ink, -10, -4, 20, 8)
  p.rect(lime, -4, -4, 8, 8)
}

function iris(p) {
  p.oval(ink, 0, 0, 18)
  p.ring(cyan, 1.5, -1, 0, 16)
  p.ring(pink, 2, 1, 0, 16, 16, -1.9, 1.9)
  p.poly(lime, -21, 0, -6, -9, 6, -9, 21, 0, 6, 9, -6, 9)
  p.oval(ink, 0, 0, 8)
  p.oval(pink, 0, 0, 5)
  p.rect(white, -1, -5, 2, 10)
}

function flagship(p, role) {
  const sickle = role === 'scythe', wing = role === 'wing'
  p.mirror(() => {
    blade(p, violet, 4, 6, 13, 34, 38, wing ? 0 : 36, 10)
    blade(p, pink, 5, 8, 34, 23, 44, sickle ? -32 : 9, 12)
    if (sickle) {
      blade(p, lime, 7, -3, 41, 20, 33, -39, 7)
      blade(p, pink, 7, -9, 22, -9, 20, -32, 6)
    } else if (wing) {
      blade(p, lime, 5, -4, 25, -14, 45, -34, 10)
      blade(p, pink, 8, -4, 33, -4, 45, -15, 6)
    } else {
      p.poly(violet, 5, -20, 17, -32, 37, -23, 44, -3, 36, 18, 8, 17)
      blade(p, pink, 2, -11, 21, -36, 43, -4, 11)
      p.poly(lime, 20, -15, 33, -8, 39, 9, 26, 5)
      p.rect(ink, 24, -7, 9, 6)
      p.rect(cyan, 29, -6, 7, 2)
    }
    for (let i = 0; i < 4; i++) p.line(lime, 1.7, 18 + 3*i, 10, 21 + 3*i, 16)
    blade(p, lime, 3, 2, 4, 24, 16, 34, 5)
    blade(p, pink, 4, 2, 16, -25, 4, -36, 6)
  })
  iris(p)
}

function aircraft(p, role, isPilot, boss) {
  if (isPilot) pilot(p, role)
  else if (boss) flagship(p, role)
  else drone(p, role)
  register(p, boss)
}

function orbital(p) {
  p.ring(grape, 9, 0, 0, 29)
  radial(8, (pt, i) => {
    blade(p, i % 2 ? lime : pink, ...pt(12, 0), ...pt(37, -17), ...pt(41, 13), 8)
    p.line(white, 1.4, ...pt(21, -4), ...pt(32, -6))
  })
  iris(p)
  register(p, true)
}

// Two hostile prints. One grows curved pincers around a fluorescent eye,
// the other is broken into staggered strips of chrome and spot colour.
function squadron(p, role, series) {
  const count = { spinner: 4, wanderer: 3, mine: 6 }[role]
  const hooked = series === 1
  const paint = role === 'dive' || role === 'mine' || role === 'interceptor' ? coral : pink
  if (count) {
    radial(count, pt => {
      if (hooked) {
        blade(p, paint, ...pt(7, 0), ...pt(48, -24), ...pt(30, 15), 9)
        p.oval(lime, ...pt(29, 5), 4)
      } else {
        p.poly(paint, ...pt(7, -6), ...pt(28, -12), ...pt(43, -12), ...pt(37, 7), ...pt(10, 9))
        p.line(ink, 5, ...pt(13, -1), ...pt(39, -6))
        p.line(ice, 3, ...pt(18, 6), ...pt(35, 4))
        p.line(lime, 4, ...pt(30, -15), ...pt(27, -6))
      }
    })
  } else {
    // Nose and roots, then the outer point of each pair of blades.
    const cuts = {
      scout: [[-17,26,-27,40,11],[-19,41,-6,26,21]],
      flanker: [[-26,43,-11,27,22],[-18,42,-24,42,5]],
      dive: [[-37,24,-32,19,35],[-36,20,-16,32,30]],
      interceptor: [[-44,19,11,33,33],[-40,21,4,16,40]],
      weaver: [[-19,40,-32,35,25],[-14,34,-24,36,34]],
      shield: [[-26,43,-4,28,31],[-26,37,-17,41,18]],
      serpent: [[-29,16,-42,19,12]]
    }
    const [nose, x, y, ax, ay] = cuts[role][series-1]
    p.mirror(() => {
      if (hooked) {
        blade(p, paint, 6, 2, x + 12, 15, x, y, 10)
        blade(p, violet, 3, 4, ax - 12, ay + 10, ax, ay, 8)
        p.line(lime, 4, x * 0.68, y * 0.38, x - 2, y + 7)
      } else {
        p.poly(paint, 6, nose * 0.5, x, y, x - 9, y + 15, 2, 9)
        p.line(ink, 5, 11, nose * 0.25, x - 6, y + 4)
        p.line(white, 2, 12, nose * 0.25, x - 7, y + 3)
        blade(p, paint, 9, 2, ax + 6, 9, ax, ay, 9)
        p.rect(lime, x - 12, y + 3, 11, 4)
        p.rect(ink, x - 10, y + 8, 10, 4)
      }
      if (role === 'shield') p.line(coral, 6, 0, -30, 21, -22, 32, -9)
    })
    p.poly(paint, 0, nose, 15, -3, 0, 27, -15, -3)
    p.line(ice, 3, 0, nose + 4, -8, -7)
  }
  p.oval(ink, 0, 0, 15, 14)
  if (hooked) {
    p.poly(lime, -14, 0, 0, -9, 14, 0, 0, 9)
    p.oval(ink, 0, 0, 5, 7)
    p.rect(white, -2, -6, 4, 7)
  } else {
    p.line(paint, 5, -10, -5, 0, 5, 10, -5)
    p.rect(white, -4, -6, 8, 5)
    p.rect(cyan, 3, 9, 12, 3)
  }
  register(p, false)
}

module.exports = { aircraft, orbital, squadron }
