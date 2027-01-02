'use strict'

// One half-wing per workshop, painted at aircraft scale. The same construction
// reappears as the fins of the smaller craft and the sails of the flagships.
// Coordinates use the same 100-unit, nose-up plates as the original fleet.

// A rounded, enamelled wing with a scalloped cream stripe and riveted end.
function carnival(p, { ink, face, deep, gem, light }) {
  p.oval(ink, 21, 0, 24, 14)
  p.oval(deep, 21, 0, 22, 12)
  p.oval(face, 21, -3, 21, 9)
  p.oval(gem, 36, -1, 7, 9)
  p.line(light, 5, 25, -11, 23, 0, 25, 11)
  p.line(light, 2.3, 29, -10, 27, 0, 29, 10)
  p.oval(light, 36, -6, 3, 1.7)
}

// Fluted pointed arches. The cutouts between ribs show the blue mist below.
function belfry(p, { ink, face, deep, gem, light }) {
  p.poly(ink, 3,-6, 17,-10, 29,-29, 45,-34, 39,-15, 35,15, 32,5, 21,12, 15,24, 6,16)
  p.poly(face, 6,-3, 21,-9, 30,-24, 42,-30, 34,-15, 30,0, 19,6, 12,15)
  p.poly(deep, 14,5, 27,-11, 37,-24, 26,1, 19,1, 13,13)
  p.line(light, 2, 8,-3, 26,-13, 41,-31)
  p.line(ink, 3, 22,5, 27,-7, 33,-14, 30,-2, 31,4)
  p.oval(gem, 20, -4, 3, 4)
  p.poly(light, 15,9, 27,2, 21,7, 17,18)
}

// Broad two-tone sunlit bird pinions, with a little brass edge and pennant.
function highland(p, { ink, face, deep, gem, light }) {
  p.poly(deep, 2,-9, 22,-13, 44,-23, 41,-10, 33,-2, 38,-2, 25,10, 30,10, 14,18, 5,15)
  p.poly(face, 6,-9, 24,-13, 44,-23, 37,-11, 29,-7, 27,-4, 9,2)
  p.poly(gem, 5,-11, 25,-15, 44,-23, 32,-14, 5,-6)
  p.poly(light, 26,-10, 44,-22, 36,-12, 14,-1)
  p.line(ink, 1.7, 12,7, 22,3, 30,-4)
  p.poly(gem, 9,3, 15,6, 19,26, 11,18)
  p.line(light, 2, 11,4, 19,8, 22,0)
}

// Orthogonal chunks with discrete, offset lower faces.
function basalt(p, { ink, face, deep, gem, light }) {
  for (const [x, y, w] of [[4,-8,17],[19,-15,14],[31,-5,14]]) {
    p.rect(ink, x-1, y, w+2, 26)
    p.rect(deep, x, y, w, 23)
    p.rect(face, x, y, w, 15)
    p.rect(light, x, y, w, 4)
    p.rect(gem, x+3, y+7, w-6, 6)
    p.rect(gem, x+3, y+20, w-6, 3)
  }
  p.rect(light, 22, -23, 7, 8)
  p.rect(gem, 22, -27, 7, 5)
}

// Stepped wooden biplane with alternating stripe blocks and green struts.
function harvest(p, { ink, face, deep, gem, light }) {
  p.rect(deep, 5, -10, 39, 19)
  p.rect(gem, 7, -14, 33, 20)
  p.rect(face, 8, -14, 27, 14)
  p.rect(light, 8, -14, 27, 4)
  p.rect(ink, 24, -14, 4, 20)
  p.rect(light, 28, -11, 4, 17)
  p.rect(light, 12, 2, 6, 3)
  p.rect(deep, 14, 9, 5, 8)
  p.rect(ink, 32, 8, 4, 9)
  p.rect(deep, 3, 16, 36, 8)
  p.rect(face, 5, 13, 33, 7)
  p.rect(gem, 29, 13, 6, 7)
}

// Brush-cut crane feathers. The round vermilion dab is deliberately off axis.
function wash(p, { ink, face, deep, gem, light }) {
  p.poly(face, 3,-8, 12,-14, 45,-28, 39,-9, 19,18, 6,21)
  p.poly(light, 8,-5, 24,-13, 43,-25, 26,-4, 11,9)
  p.poly(deep, 5,17, 18,3, 37,-7, 20,14)
  p.poly(ink, 10,12, 34,-1, 45,-28, 39,-3, 29,10, 17,16)
  for (let i = 0; i < 4; i++) {
    const x = 44 - 5*i
    p.poly(ink, x-6, -13+5*i, x+1, -20+5*i, x-3, 5+6*i)
  }
  p.oval(gem, 23, -5, 6)
  p.line(light, 1.5, 16,10, 32,3, 37,-7)
}

// Luminous insect wing: tapering segmented lobes and pearl wing spots.
function grove(p, { ink, face, deep, gem, light }) {
  p.oval(deep, 20, 9, 13, 16)
  p.oval(face, 22, 10, 10, 12)
  p.oval(gem, 24, 14, 4)
  p.poly(face, 4,-7, 13,-15, 29,-26, 44,-31, 43,-14, 38,-3, 26,4, 11,6)
  p.poly(deep, 8,2, 31,-22, 41,-28, 35,-4, 25,1)
  p.line(light, 2.7, 8,1, 16,-10, 32,-25, 43,-30)
  p.line(face, 2, 17,-2, 28,-6, 38,-18)
  p.oval(light, 30, -12, 4, 5)
  p.oval(gem, 29, -11, 2, 3)
  p.line(ink, 2, 17,3, 29,8)
}

// Large folded sails with a single red cloth streaming behind each spar.
function dunes(p, { ink, face, deep, gem, light }) {
  p.poly(gem, 7,-6, 20,-4, 23,10, 20,22, 24,35, 17,29, 12,15)
  p.line(light, 2, 15,12, 19,26)
  p.poly(deep, 6,-17, 46,14, 28,14, 9,23)
  p.poly(face, 6,-17, 46,14, 24,6, 12,14)
  p.poly(light, 6,-17, 46,14, 25,0)
  p.poly(ink, 12,14, 24,6, 40,12, 26,10)
  p.poly(gem, 13,-7, 28,2, 16,1)
  p.poly(light, 13,4, 17,7, 13,10, 10,7)
}

// Only negative space, serrated edges and a sliver of reflected mist.
function silhouette(p, { ink, face, deep, light }) {
  p.poly(ink, 3,-8, 26,-24, 46,-22, 35,-17, 44,-10, 30,-8, 34,3, 26,3, 28,17, 13,9, 10,26, 4,11)
  p.poly(deep, 6,-7, 26,-22, 43,-22, 22,-15, 9,-1)
  p.line(light, 2.5, 6,-8, 26,-23, 43,-22)
  p.line(face, 2, 18,5, 29,0)
  p.line(face, 1.5, 32,-12, 26,-10)
}

// Cut paper lightning, deliberately offset black trap and Ben-Day dots.
function press(p, { ink, face, deep, gem, light }) {
  p.poly(light, 3,-13, 46,-29, 34,-8, 45,-10, 18,21, 8,15)
  p.poly(ink, 6,-10, 42,-26, 29,-5, 40,-7, 16,17)
  p.poly(face, 6,-10, 39,-23, 20,-2, 32,-4, 9,16)
  p.poly(gem, 13,-4, 34,-20, 19,-13)
  p.poly(deep, 15,14, 33,6, 21,26)
  p.line(light, 2, 18,12, 28,10)
  for (let i = 0; i < 3; i++) p.oval(ink, 14+i*4, -6-i*2, 1.45)
}

function diamond(p, color, x, y, w, h) {
  p.poly(color, x, y-h, x+w, y, x, y+h, x-w, y)
}

// Hue, value and outline all change with the workshop. Keep enemy lights
// warmer than the player's canopy, even on the two very light landscapes.
function workshop(wing, ink, deep, face, light, gem, hostile, rim) {
  const pixels = wing === harvest || wing === basalt
  const dark = wing === silhouette
  const home = { ink, deep, face, light, gem }
  const away = { ink, deep, face: dark ? ink : hostile, light, gem: dark ? light : gem }

  function cabin(p, friendly, long) {
    const hull = friendly ? face : hostile, nose = long ? -44 : -34
    if (pixels) {
      p.rect(ink, -11, nose + 7, 22, 30-nose)
      p.rect(hull, -7, nose, 14, 29-nose)
      p.rect(light, -7, nose, 7, 20-nose)
      p.rect(ink, -8, -14, 16, 26)
      p.rect(friendly ? gem : light, -5, -11, 10, 13)
      p.rect(light, -5, -12, 7, 5)
      p.rect(gem, -5, 28, 10, 6)
    } else if (wing === carnival) {
      p.oval(ink, 0, 0, 16, 34)
      p.oval(hull, 0, -1, 13, 31)
      p.oval(ink, 0, -4, 10, 14)
      p.oval(deep, 0, -4, 7, 11)
      p.oval(light, -3, -9, 3, 5)
      p.oval(gem, 0, nose+4, 12, 7)
      p.oval(light, -4, nose+2, 5, 2.4)
      p.line(light, 3, -10,15, 9,15)
      p.oval(deep, 0, 29, 7, 4)
    } else if (dark) {
      p.poly(ink, 0,nose, 7,-26, 12,-28, 16,-8, 9,23, 0,33, -9,23, -16,-8, -12,-28, -7,-26)
      p.mirror(() => {
        p.line(deep, 3, 11,-27, 4,-8, 10,14)
        p.oval(light, 6, -8, friendly ? 4 : 3, 6)
        if (friendly) p.line(light, 3, 0,nose, 7,-24)
      })
      p.oval(light, 0, 25, 3)
    } else {
      p.poly(ink, 0,nose, 14,-7, 8,32, -8,32, -14,-7)
      p.poly(hull, 0,nose+3, 11,-6, 5,28, -5,28, -11,-6)
      p.poly(light, 0,nose+3, 0,27, -6,24, -11,-6)
      p.poly(deep, 0,-14, 9,-5, 3,24, 0,28)
      diamond(p, ink, 0,-4,10,19)
      diamond(p, friendly ? gem : light, 0,-6,6,12)
      diamond(p, light, -2,-9,3,6)
      p.rect(gem, -5, 27, 10, 5)
    }
  }

  function jet(p, role, series) {
    const friendly = ['starter', 'lance', 'shear', 'relay'].includes(role)
    const paint = friendly ? home : away
    const edge = friendly ? face : hostile
    const twin = role === 'relay' || series === 1
    const forward = role === 'lance' || role === 'interceptor' || role === 'dive'
    const wide = role === 'shear' || role === 'flanker'
    const size = series === 1 ? 0.73 : forward ? 0.77 : wide ? 1.01 : 0.92
    const sweep = series === 2 ? 13 : wide ? -9 : forward ? 9 : 0
    p.mirror(() => {
      p.poly(ink, 3,9, 18,20, 26,34, 7,29)
      p.poly(edge, 3,14, 16,22, 23,31, 7,26)
      if (forward) {
        p.poly(deep, 8,5, 17,-33, 21,-8, 18,12)
        p.line(light, 3, 17,-32, 14,0)
      }
      if (twin) {
        p.oval(ink, 26, 6, 9, 29)
        p.oval(edge, 26, 6, 6, 26)
        p.rect(light, 22, 18, 8, 7)
      }
      if (wide || series === 2) p.inset(7, 15, 0.68, () => wing(p, paint))
      p.inset(0, sweep, size, () => wing(p, paint))
      if (role === 'scout') diamond(p, light, 26, 0, 4, 7)
      if (role === 'dive') p.poly(gem, 8,3, 30,29, 12,21)
      if (role === 'weaver') {
        p.line(ink, 6, 8,-8, 19,-24, 32,-32)
        p.oval(gem, 32,-32,5)
      }
      if (role === 'shield') {
        p.ring(light, 7, 0,2,40,35, -1.58,-0.31)
        p.ring(deep, 3, 0,2,40,35, -1.58,-0.31)
      }
      if (role === 'serpent') p.poly(gem, 7,-4, 25,-34, 23,1, 9,8)
      if (series === 1) p.poly(gem, 24,-6, 39,-25, 28,5)
      if (series === 2) p.poly(light, 9,-6, 25,-31, 20,1)
    })
    cabin(p, friendly, forward)
    if (role === 'dive') diamond(p, gem, 0,-22,5,12)
    if (role === 'serpent') p.mirror(() => p.oval(light, 7,-15,4,7))
  }

  function rotor(p, role, series) {
    const orbital = role === 'orbital', battery = role === 'battery', mine = role === 'mine'
    const arms = orbital ? 8 : battery ? 2 : (mine ? 6 : role === 'wanderer' ? 3 : 4) + series
    const radius = orbital ? 28 : battery ? 23 : 18
    p.oval(ink, 0, 0, radius + 3)
    p.oval(deep, 0, 0, radius)
    for (let i = 0; i < arms; i++) {
      const a = (i + 0.5 * series) * 2 * Math.PI / arms
      const x = Math.cos(a), y = Math.sin(a)
      const point = (along, side) => [along*x - side*y, along*y + side*x]
      const swept = role === 'wanderer' || series === 1
      const reach = orbital ? 44 : series === 1 ? 36 : 39
      const bend = swept ? 15 : series === 2 ? -11 : 0
      p.poly(ink, ...point(10,-11), ...point(reach+3,bend), ...point(reach-6,bend+12), ...point(10,8))
      p.poly(hostile, ...point(11,-9), ...point(reach,bend), ...point(reach-7,bend+9), ...point(10,5))
      p.poly(light, ...point(14,-8), ...point(reach,bend), ...point(29,bend+1))
      if (wing === carnival || wing === grove) {
        p.oval(ink, ...point(reach-5, bend+2), 10)
        p.oval(gem, ...point(reach-5, bend+2), 7)
        p.oval(light, ...point(reach-4, bend), 3)
      } else if (pixels) p.rect(gem, ...point(reach-9, bend-5), 11, 11)
      else diamond(p, gem, ...point(reach-9, bend+3), 4, 6)
      if (orbital) {
        p.line(light, 1, ...point(18,0), ...point(34,-9))
        p.oval(light, ...point(20,0), 2)
      }
    }
    if (battery) {
      p.mirror(() => {
        p.rect(ink, 4,-42,14,41)
        p.rect(hostile, 7,-40,8,41)
        p.rect(light, 8,-38,6,9)
      })
    }
    if (orbital) emblem(p)
    else hub(p, 15)
  }

  // The boss arrives before the scenery. Repeat a distant landmark at the
  // scale of the hull, outside the game's live, glowing weak-point marker.
  function emblem(p) {
    p.oval(ink, 0, 0, 19)
    if (wing === carnival) {
      p.oval(face, 0, 0, 17)
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4
        p.poly(light, 0,0, 17*Math.cos(a),17*Math.sin(a), 17*Math.cos(a+0.36),17*Math.sin(a+0.36))
      }
      p.ring(gem, 2, 0,0,17)
      p.oval(ink, 0,0,8)
      p.oval(hostile, 0,0,6)
      p.oval(light, -2,-2,3)
    } else if (wing === belfry || wing === grove) {
      const tower = wing === belfry
      if (tower) p.ring(light, 2, 0,0,18)
      for (let i = 0; i < (tower ? 8 : 6); i++) {
        const a = i * Math.PI / (tower ? 4 : 3)
        const x = Math.cos(a), y = Math.sin(a)
        const r = tower ? 11 : 13
        p.oval(tower ? gem : face, x*r,y*r,tower ? 3.65 : 6)
        p.oval(deep, x*(r-0.5),y*(r-0.5),2.5)
        p.oval(light, x*(r+1),y*(r+1),1.4)
      }
      diamond(p, hostile, 0,0,8,12)
      diamond(p, light, 0,0,4,9)
    } else if (wing === basalt) {
      p.poly(light, 0,-18, 16,-9, 16,9, 0,18, -16,9, -16,-9)
      p.poly(gem, 0,-16, 14,-8, 0,0, -14,-8)
      p.poly(deep, 0,2, 14,-6, 14,8, 0,16)
      p.poly(face, 0,2, -14,-6, -14,8, 0,16)
      p.rect(light, -11,1,5,5)
    } else if (wing === harvest) {
      p.ring(face, 4, 0,0,15)
      for (let i = 0; i < 4; i++) {
        const x = Math.cos(i*Math.PI/4), y = Math.sin(i*Math.PI/4)
        p.line(light, 3.2, x*16,y*16, -x*16,-y*16)
      }
      p.oval(deep, 0,0,8)
      p.oval(gem, 0,0,5)
    } else if (wing === wash) {
      p.oval(face, 0,0,18)
      p.ring(ink, 4.2, -1,-1,15,14,0.18,4.68)
      p.ring(ink, 1.5, 0,-1,12,12,0.86,5.77)
      p.oval(gem, 3,-2,10)
      p.oval(ink, 11,10,2)
      p.oval(ink, 14,6,1.4)
    } else if (wing === press) {
      p.poly(light, -12,-15, 22,-20, 12,-5, 20,-6, -16,22, -9,6, -20,6)
      p.poly(face, -10,-11, 15,-16, 6,-2, 12,-2, -11,16, -4,3, -16,3)
      p.poly(ink, -8,-8, 6,-10, -6,1)
      p.line(light, 2, -17,12, -5,9)
    } else if (dark) {
      p.ring(light, 1.7, 0,0,17,17,0.36,2.75)
      p.mirror(() => {
        p.poly(ink, 0,-9, 19,-26, 14,-2, 6,8)
        p.line(face, 1.6, 3,-12, 17,-22, 14,-7)
        p.oval(light, 7,-2,4,7)
      })
    } else {
      if (wing === dunes) {
        diamond(p, light, 0,0,20,23)
        diamond(p, deep, 0,0,17,20)
        diamond(p, face, 0,0,14,16)
        diamond(p, gem, 0,0,9,13)
      } else {
        p.ring(gem, 3, 0,0,17)
        p.mirror(() => {
          p.poly(face, 0,10, 8,-7, 22,-11, 18,-5, 11,-3, 16,-3, 8,5)
          p.line(light, 2, 0,7, 11,-6, 20,-9)
        })
      }
      diamond(p, light, 0,0,5,10)
    }
  }

  function hub(p, radius) {
    p.oval(ink, 0, 0, radius)
    p.ring(light, 2.6, 0, 0, radius-2)
    if (wing === carnival || wing === grove || wing === wash) {
      p.oval(hostile, 0, 0, radius * 0.65)
      p.oval(light, -2, -3, radius * 0.31)
    } else if (pixels) {
      p.rect(gem, -8,-8,16,16)
      p.rect(light, -5,-5,9,9)
    } else if (dark) {
      p.mirror(() => p.oval(light, 5,-1,2.8,5))
    } else {
      diamond(p, gem, 0, 0, radius*0.65, radius*0.8)
      diamond(p, light, 0, 0, radius*0.32, radius*0.5)
    }
  }

  function flagship(p, role) {
    const heavy = role === 'fortress', hook = role === 'scythe'
    p.mirror(() => {
      if (heavy) {
        p.poly(ink, 0,-30, 34,-23, 44,6, 32,29, 7,32)
        p.poly(deep, 0,-27, 32,-20, 40,7, 31,27, 8,29)
        p.rect(hostile, 19,-30,11,59)
        for (let j = 0; j < 4; j++) p.rect(light, 21,14+j*4,7,2)
      } else if (hook) {
        p.poly(ink, 11,-10, 32,-15, 44,-1, 39,22, 23,37, 29,9, 5,8)
        p.poly(hostile, 28,-14, 42,0, 37,21, 25,33, 33,10)
        p.poly(light, 40,1, 33,21, 26,32, 37,20)
      } else p.inset(7, 16, 0.8, () => wing(p, away))
      p.inset(3, hook ? -8 : 0, 0.94, () => wing(p, away))
      p.inset(5, -12, 0.73, () => wing(p, home))
      p.line(ink, 8, 0,10, 24,8, 34,2)
      p.line(gem, 3, 0,10, 24,8, 34,2)
      for (let i = 0; i < 3; i++) p.oval(light, 17+5*i, 7-i, 1.6)
    })
    p.poly(ink, 0,-38, 15,-15, 10,22, 0,31, -10,22, -15,-15)
    diamond(p, hostile, 0, -4, 13, 29)
    diamond(p, light, 0, -25, 4, 8)
    emblem(p)
  }

  function paint(p, role, series = 0) {
    const boss = ['fortress', 'scythe', 'wing', 'orbital'].includes(role)
    if (['orbital', 'spinner', 'mine', 'wanderer', 'battery'].includes(role)) rotor(p, role, series)
    else if (boss) flagship(p, role)
    else jet(p, role, series)
    p.rim(ink, boss ? 2 : 1)
    if (dark || wing === press || wing === belfry || wing === grove) p.rim(rim)
  }
  return { paint, pixels }
}

// Ink, shadow, wing, highlight, inlay, hostile enamel, optional outer rim.
const illustrated = [
  workshop(carnival, 0x211927, 0x28519a, 0xf73538, 0xfff4d5, 0xffbf31, 0x48acf2),
  workshop(belfry, 0x0b0c21, 0x344277, 0xe0e9fc, 0xffffff, 0x75ebff, 0xff9b35, 0xaccafb),
  workshop(highland, 0x172b42, 0x23538c, 0x28bdff, 0xfffee2, 0xffd042, 0xfe7736),
  workshop(basalt, 0x1e1037, 0x68379c, 0x83ea40, 0xe6ffbd, 0x46efe5, 0xff8538),
  workshop(harvest, 0x331625, 0x8b3926, 0xfab62d, 0xfff3b4, 0x66ca48, 0xfa633b),
  workshop(wash, 0x151524, 0x276395, 0xe6dcc0, 0xfffcec, 0xf12f1a, 0x63c7ed),
  workshop(grove, 0x032337, 0x087587, 0x4dfddd, 0xe5fffe, 0x58acff, 0xffb939, 0x98efef),
  workshop(dunes, 0x47152b, 0xa7322e, 0xffc653, 0xffffde, 0xe51933, 0xff5c42),
  workshop(silhouette, 0x030304, 0x37373a, 0xaeaeb0, 0xffffff, 0xf1f1ee, 0x757577, 0xd5d5d5),
  workshop(press, 0x100917, 0x80002b, 0xff1139, 0xfffdf4, 0xff8eb3, 0xf74668, 0xfffdf4)
]

module.exports = { illustrated }
