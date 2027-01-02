'use strict'

const { stamp } = require('./ordnance.js')

// Vertical loops. Fixed drawing seed is intentionally unrelated to a run seed.
// The water and the paper both cross the tile boundary without a horizon line.
function source(seed) {
  return n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * n)
  }
}

function harbor(p) {
  const random = source(4891), w = p.w, h = p.h
  const sea = [0x10345b, 0x113a61, 0x14416b, 0x164c73, 0x1c5a80, 0x27698b, 0x47879b]
  const tide = [0x173f62, 0x155775, 0x196c80, 0x2f8793, 0x66a69c, 0x90bdba]
  const rock = [0x1b3043, 0x30465a, 0x455561, 0x6e7376, 0x858475]
  const pine = [0x183c40, 0x234e47, 0x325e4a, 0x456d4d, 0x607f47, 0x82954d]
  const hull = [0x132e47, 0x233e53, 0x43586f, 0x61738b, 0x8d9ba0, 0xb0b8aa]
  const sand = 0xc6a255
  // Short strokes deliberately form clusters, leaving dark negative space for rounds.
  p.rect(sea[1], 0, 0, w, h)
  for (let k = 0; k < 380; k++) {
    const x = random(w), y = random(h)
    const ink = sea[random(3)]
    for (let j = 0; j < 8; j++) {
      const yy = (y + random(19)) % h
      p.rect(ink, x + random(13) - j * 2, yy, random(17) + 3, 1 + random(3))
    }
  }
  for (let i = 0; i < 1850; i++) {
    const x = random(w), y = random(h), wave = random(18)
    p.rect(sea[wave < 2 ? 5 : wave < 6 ? 4 : 3], x, y, 1 + random(5), 1)
    if (wave === 0) p.rect(sea[6], x + 4, y - 1, 2, 1)
  }
  for (const [cx, cy, rx, ry] of [[-3, 117, 76, 83], [54, 176, 44, 55], [210, 389, 42, 65],
    [243, 320, 53, 64], [17, 441, 23, 31], [147, 99, 8, 11], [160, 82, 5, 7], [145, 474, 17, 10]]) {
    const radius = (x, y) => {
      const a = Math.atan2((y - cy) / ry, (x - cx) / rx)
      return (1 - Math.hypot((x - cx) / rx, (y - cy) / ry) + 0.11 * Math.sin(a*5) + 0.05 * Math.sin(a*13) + 0.03 * Math.cos(a*27)) * Math.min(rx, ry)
    }
    for (let y = cy - ry * 1.5 - 8; y < cy + ry * 1.5 + 8; y++) {
      for (let x = cx - rx * 1.5 - 8; x < cx + rx * 1.5 + 8; x++) {
        const d = radius(x, y) + random(3) - 1
        if (d < -7) continue
        let c
        if (d < 0) c = tide[Math.max(0, 5 + Math.floor(d * 0.8))]
        else if (d < 4) c = rock[Math.min(4, Math.floor(d * 0.88) + random(2))]
        else c = pine[random(3) + 1]
        const xx = Math.floor(x), yy = Math.floor(y)
        if (xx >= 0 && xx < w && yy >= 0 && yy < h && (d >= 0 || sea.includes(p.pixels[xx + yy*w]))) p.dot(x, y, c)
      }
    }
    for (let j = 0; j < rx * ry * 0.19; j++) {
      const x = cx + random(rx * 2) - rx, y = cy + random(ry * 2) - ry
      if (radius(x, y) < 6) continue
      p.oval(pine[0], x + 1, y + 2, 3.5, 2)
      p.oval(pine[2 + random(2)], x, y, 3, 2)
      p.rect(pine[3 + random(3)], x - 1, y - 1, 2, 1)
    }
  }

  function deck(x, y, width, height) {
    p.rect(hull[0], x + 3, y + 5, width, height)
    p.rect(hull[1], x - 1, y, width + 2, height + 3)
    p.rect(hull[4], x, y, width, height)
    p.rect(hull[2], x + 1, y + 1, width - 2, height - 2)
    for (let j = 3; j < height - 2; j += 6) {
      p.rect(hull[1], x, y + j, 2, 2)
      p.rect(hull[4], x + width - 3, y + j, 1, 2)
    }
  }

  function hangar(x, y, width, height) {
    p.rect(hull[0], x + 2, y + 4, width, height)
    p.rect(hull[1], x, y, width, height + 2)
    p.rect(hull[3], x, y, width, height)
    p.rect(hull[4], x, y, width, 2)
    for (let i = 2; i < width - 1; i += 3) p.rect(hull[2], x + i, y + 2, 1, height - 2)
    p.rect(hull[5], x, y, width, 1)
    p.rect(hull[2], x, y + height - 2, width, 2)
    p.rect(hull[0], x + 2, y + height, width - 5, 2)
  }

  function carrier(x, y, scale) {
    p.inset(x, y, scale, () => {
      p.poly(hull[0], -9, -19, 0, -32, 9, -19, 11, 23, 6, 33, -7, 33, -11, 24)
      p.poly(hull[3], -9, -19, 0, -32, 9, -19, 9, 23, 5, 30, -6, 30, -9, 22)
      p.rect(hull[4], -8, -21, 11, 48)
      p.rect(hull[1], -7, -21, 9, 47)
      p.rect(sand, -2, -20, 1, 45)
      for (let i = -17; i < 24; i += 6) {
        p.rect(hull[5], -6, i, 1, 3)
        p.rect(hull[5], 0, i, 1, 3)
      }
      hangar(3, -8, 5, 13)
      p.rect(hull[4], 4, -6, 3, 8)
      p.rect(hull[0], 4, -2, 3, 2)
      p.rect(hull[5], 4, -14, 1, 12)
      for (let j = 0; j < 18; j++) {
        p.rect(tide[2 + random(3)], random(8) - 7 - j, 28 + j * 2, 3, 1)
        p.rect(tide[2 + random(3)], random(8) + 1 + j, 28 + j * 2, 3, 1)
      }
    })
  }
  deck(-2, 71, 46, 100)
  deck(39, 106, 49, 13)
  deck(37, 137, 62, 13)
  for (let j = 0; j < 4; j++) hangar(1, 76 + j * 21, 14, 15)
  p.rect(hull[1], 20, 73, 17, 95)
  p.rect(hull[4], 21, 74, 1, 93)
  p.rect(hull[4], 35, 74, 1, 93)
  for (let j = 0; j < 11; j++) p.rect(sand, 28, 76 + j * 8, 1, 4)
  for (let j = 0; j < 6; j++) p.rect(hull[5], 23 + j * 2, 76, 1, 7)
  for (let j = 0; j < 5; j++) {
    p.rect(hull[0], 48 + j * 9, 112, 7, 4)
    p.rect([0x995744, sand, 0x658181][j % 3], 47 + j * 9, 110, 7, 4)
  }
  // Crane and breakwater.
  for (const [x, y] of [[56, 142], [79, 142], [197, 382]]) {
    p.rect(hull[0], x, y, 7, 6)
    p.rect(sand, x - 1, y - 1, 6, 5)
    p.line(hull[0], 2, x + 2, y + 2, x + 14, y - 13)
    p.line(sand, 2, x + 1, y, x + 13, y - 15)
    p.line(hull[5], 1, x - 1, y - 1, x + 13, y - 15)
  }
  deck(190, 324, 44, 74)
  deck(152, 366, 42, 12)
  for (let j = 0; j < 3; j++) hangar(197, 329 + 19 * j, 22, 13)
  carrier(123, 153, 0.85)
  carrier(72, 357, 1)
  carrier(108, 334, 0.53)
  stamp(p, 'lighthouse', 182, 185)
}

function paper(p) {
  const random = source(8621), w = p.w, h = p.h
  const sheet = 0xe9e8e1, lead = 0xc5c7c4, fog = 0xf5f3eb, hatch = 0xd3d4d0
  p.rect(sheet, 0, 0, w, h)
  // Sparse fibres, stippled craters and distant contour lines.
  for (let i = 0; i < 3150; i++) p.rect([0xe3e2db, 0xecebe7, 0xdfdfd8][random(3)], random(w), random(h), random(3) + 1, 1)
  for (const [x,y,r] of [[174,47,20], [198,62,6], [38,191,11], [23,177,4], [127,313,14], [114,299,5],
    [197,452,22], [26,487,7], [14,362,15], [62,48,5], [179,209,9], [148,217,3]]) {
    p.ring(hatch, 1, x, y, r, r*0.92, 0.45, 5.95)
    p.ring(hatch, 1, x, y, r - 3, (r - 3)*0.96, 3.18, 5.82)
    p.ring(fog, 1, x, y, r + 1, r*0.92+1, 2.8, 5.44)
    for (let i = 0; i < r * 0.45; i++) {
      const a = 3.34 + i * 3 / r
      p.line(hatch, 1, x + Math.cos(a) * (r - 1), y + Math.sin(a) * (r - 1),
        x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 4))
    }
  }
  for (let i = 0; i < 24; i++) {
    const x = random(w), y = 20 + random(h - 38)
    p.line(hatch, 1, x, y, x + 1, y + 8 + random(12))
    p.line(fog, 1, x + 3, y + 7, x + 3, y + 14)
  }
  for (const [x, y, size] of [[32,81,0.9], [186,149,1.2], [82,266,0.55], [7,323,1.35], [203,374,0.72], [90,465,0.66]]) {
    p.inset(x, y, size, () => {
      for (const [cx, cy, r] of [[-22, 2, 10], [-7, -3, 16], [8, -3, 10], [22, 3, 9]]) {
        p.oval(fog, cx, cy, r)
        p.ring(lead, 1, cx, cy, r, r, 3.32, 6.02)
      }
      p.oval(fog, 0, 6, 29, 7)
      p.line(lead, 1, -38, 9, -16, 10, 32, 9)
      p.line(hatch, 1, 5, 13, 40, 12)
      p.line(hatch, 1, -22, 14, -9, 14)
      for (let j = 0; j < 6; j++) p.line(hatch, 1, 3*j-25, 7, 3*j-21, 3)
    })
  }
  stamp(p, 'doodle', 82, 146)
}
module.exports = { harbor, paper }
