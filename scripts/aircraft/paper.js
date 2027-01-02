'use strict'

// Field notes. Rounded piston aircraft, fabric ribs, offset pen strokes and
// shaded lifting cells. Wide outer graphite lines survive the phone downsample.
const k = 0x222934, pen = 0x434c54, lead = 0x697783, hatch = 0x9ba7ae
const gray = 0xc1cbd0, linen = 0xe8e8e1, paper = 0xfffdf2, blue = 0x25578b, white = 0xffffff

function prop(p, x, y, r) {
  p.oval(k, x, y, r, 1.8)
  p.oval(paper, x - r * 0.58, y - 0.6, r * 0.32, 0.7)
  p.oval(k, x, y, r * 0.2, r * 0.25)
  p.oval(linen, x - 1, y, r * 0.1, r * 0.14)
  p.ring(pen, 1.2, x, y, r + 3, 4, 0.1, 1.7)
  p.ring(lead, 1, x, y, r + 4, 4, 3.5, 5.2)
}

function fuselage(p, x, y, span, color, isPilot) {
  const r = span * 0.17
  p.inset(x, y, r / 10, () => {
    p.poly(k, -11, 6, 11, 6, 5, 52, -5, 52)
    p.oval(k, 0, 9, 11.5, 14)
    p.poly(color, -8.7, 6, 8.7, 6, 3, 51, -3, 51)
    p.oval(color, 0, 9, 9, 12.5)
    p.poly(hatch, 7, 7, 2, 43, -1, 50, 3, 51, 8.5, 13)
    p.line(k, 2, -10, 8, -1, 10, 10, 8)
    p.line(white, 2, -6, 5, -3, 1, 2, 1)
    p.oval(k, 0, 20, 7.5, 9.7)
    p.oval(isPilot ? blue : pen, 0, 20, 5.2, 7)
    p.line(paper, 2.6, -3, 21, -3, 17, 0, 15)
    p.line(k, 1.5, -5, 31, 1, 32, 6, 30)
    for (let j = 0; j < 3; j++) p.line(pen, 1, 1, 37 + j * 3, 5, 34 + j * 3)
  })
}

function airplane(p, role, pilot) {
  const wide = role === 'shear' || role === 'flanker', twin = role === 'weaver' || role === 'relay'
  const heavy = role === 'shield', dive = role === 'dive', long = role === 'lance' || role === 'interceptor'
  const shade = pilot ? paper : heavy ? lead : twin || long ? gray : 0xb0b6b5
  const sweep = dive ? 11 : long ? 22 : wide ? -8 : heavy ? -11 : 0
  const span = dive ? 30 : long ? 33 : heavy ? 43 : 44
  const y = long || dive ? -34 : -27
  p.mirror(() => {
    // Rounded wings with diagonal stitching on the trailing edge.
    p.poly(k, 3, -19, span - 6, sweep - 12, span, sweep - 8, span, sweep + 3,
      span - 5, sweep + 7, 10, 13, 3, 11)
    p.poly(shade, 3, -16, span - 7, sweep - 9, span - 3, sweep - 6, span - 3, sweep + 1,
      span - 6, sweep + 4, 10, 10, 3, 9)
    p.line(lead, 1, 10, 5, span - 6, sweep + 0.6)
    p.line(white, 1.6, 11, -13, span - 9, sweep - 7)
    for (let j = 13; j < span - 6; j += 4) {
      const hinge = 6 + (sweep - 6) * (j - 10) / (span - 16)
      p.line(pen, 1.2, j, hinge + 2, j + 3, hinge - 1)
    }
    if (pilot) {
      p.line(k, 3.8, span - 12, sweep - 9, span - 13, sweep + 5)
      p.line(lead, 2, span - 8, sweep - 8, span - 9, sweep + 4)
    } else {
      p.oval(k, span - 11, sweep - 2, 5)
      p.oval(paper, span - 11, sweep - 2, 2)
    }
    if (wide || long) {
      p.rect(k, 11, -24, 5, 28)
      p.rect(hatch, 12, -21, 2, 20)
    }
    if (dive) {
      p.line(k, 5, 20, -19, 23, 16)
      p.line(paper, 2.3, 20, -15, 22, 10)
      p.oval(k, 20, -16, 4, 7)
    }
    if (twin || heavy) {
      p.rect(k, 17, -9, 5, 39)
      p.rect(gray, 18, -9, 2, 37)
      fuselage(p, 19, -18, 39, shade, false)
      prop(p, 19, -23, 12)
    }
  })
  p.oval(k, 0, 30, twin ? 26 : 21, 8.5)
  p.oval(shade, 0, 30, twin ? 23 : 18, 5.7)
  p.line(lead, 1.5, -16, 33, 14, 33)
  fuselage(p, 0, y, long ? 76 : 69, shade, pilot)
  if (!twin && !heavy) prop(p, 0, y - 7, long ? 17 : 21)
  if (heavy) {
    p.oval(k, 0, 5, 24, 15)
    p.oval(linen, 0, 5, 20, 12)
    p.line(k, 3, -18, 1, 0, -5, 18, 1)
    p.oval(pen, 0, 5, 8)
    p.oval(white, -2, 3, 4)
  }
  if (wide) {
    p.rect(k, -39, 6, 78, 6)
    p.rect(shade, -36, 7, 72, 2)
  }
  p.oval(k, 0, 33, 5, 10)
  p.oval(shade, -0.6, 32, 2.2, 8)
  if (pilot) p.line(blue, 3, -3, 34, 2, 34)
  else if (!heavy) p.line(k, 3, -4, 33, 3, 33)
  if (pilot) p.rim(k)
  p.rim(paper, pilot ? 2 : 1)
}

function cell(p, x, y, r, h) {
  p.oval(k, x, y, r + 1.7, h + 1.7)
  p.oval(gray, x, y, r, h)
  p.oval(linen, x - 0.16 * r, y - 1, r * 0.8, h - 1)
  p.oval(paper, x - 0.42 * r, y - 2, r * 0.29, h * 0.72)
  p.ring(pen, 1, x, y, r * 0.47, h)
  for (let j = -2; j <= 2; j++) {
    const dy = j * h * 0.33, w = r * Math.sqrt(1 - dy * dy / (h * h))
    p.line(lead, 1, x - w, y + dy, x, y + dy + 1.3, x + w, y + dy)
  }
  for (let j = -3; j <= 3; j++) p.line(pen, 1, x + r * 0.48, y + j * 3, x + r * 0.78, y + j * 3 - 2)
}

function fortress(p, role) {
  const twin = role === 'scythe', bat = role === 'wing'
  p.mirror(() => {
    const a = bat ? 0 : -12
    p.poly(k, 1, -23, 43, a, 47, a + 4, 46, 14, 8, 21)
    p.poly(gray, 2, -20, 42, a + 2, 44, a + 5, 43, 11, 8, 18)
    p.poly(paper, 2, -20, 43, a + 3, 41, a + 7, 3, -9)
    p.line(pen, 1.5, 6, 11, 44, 6)
    for (let j = 0; j < 7; j++) p.line(lead, 1, 15 + 4 * j, 14 - j * 0.6, 18 + 4 * j, 9 - j * 0.6)
    p.line(k, 3, 36, a + 1, 36, 12)
    p.line(k, 1.5, 39, a + 1, 39, 12)
    if (twin) {
      p.rect(k, 19, 10, 4, 21)
      p.oval(k, 22, 28, 12, 6)
      p.oval(paper, 22, 28, 10, 4)
      cell(p, 23, -7, 11, 24)
      prop(p, 23, -34, 15)
    } else {
      fuselage(p, 24, -14, bat ? 44 : 36, linen, false)
      prop(p, 24, -19, 13)
      p.oval(k, 14, 27, 12, 7)
      p.oval(linen, 14, 27, 10, 5)
      p.rect(k, 10, 4, 4, 27)
    }
  })
  if (!bat && !twin) {
    cell(p, 0, 0, 15, 35)
    p.oval(k, 0, -8, 9, 12)
    p.oval(paper, 0, -9, 7, 10)
    p.oval(pen, 0, -12, 5, 6)
    p.oval(white, -1.5, -14, 2)
    prop(p, 0, -38, 12)
  } else {
    fuselage(p, 0, twin ? -22 : -32, twin ? 59 : 73, paper, false)
    p.oval(k, 0, 22, 4, 12)
    p.oval(gray, 0, 22, 2, 10)
    if (bat) prop(p, 0, -38, 17)
  }
  p.rim(k)
  p.rim(paper, 2)
}

function rotor(p, role) {
  const n = role === 'mine' ? 6 : role === 'spinner' ? 4 : role === 'battery' ? 2 : 3
  for (let i = 0; i < n; i++) {
    const a = i * 2 * Math.PI / n, x = Math.cos(a), y = Math.sin(a)
    p.line(k, 14, x * 8, y * 8, x * 38 - y * 6, y * 38 + x * 6)
    p.line(linen, 8, x * 8, y * 8, x * 38 - y * 6, y * 38 + x * 6)
    p.line(pen, 4, x * 32, y * 32, x * 32 - y * 9, y * 32 + x * 9)
  }
  p.oval(k, 0, 0, 22)
  p.oval(paper, 0, 0, 17)
  p.oval(pen, 0, 0, 10)
  p.oval(paper, -3, -3, 4)
  p.rim(k)
  p.rim(paper)
}

// Fabric biplanes and pencil studies of little airships. The rib lines,
// wing struts and mooring fins have to survive reduction to phone size.
function squadron(p, role, series) {
  const count = { spinner: 4, wanderer: 3, mine: 6 }[role]
  if (count) {
    for (let i = 0; i < count; i++) {
      const a = (i + (series === 1 ? 0.5 : 0)) * Math.PI * 2 / count
      const c = Math.cos(a), s = Math.sin(a)
      const pt = (x, y) => [x*c - y*s, x*s + y*c]
      if (series === 1) {
        p.line(k, 6, 0, 0, ...pt(35, 0))
        p.oval(k, ...pt(31, 0), 12)
        p.oval(gray, ...pt(31, 0), 9)
        p.oval(paper, ...pt(31, 0), 6)
        p.line(pen, 3, ...pt(31, -9), ...pt(31, 9))
      } else {
        p.poly(k, ...pt(6, 2), ...pt(22, -13), ...pt(45, 1), ...pt(27, 11))
        p.poly(linen, ...pt(12, 1), ...pt(23, -9), ...pt(40, 1), ...pt(26, 7))
        p.poly(hatch, ...pt(12, 1), ...pt(40, 1), ...pt(26, 7))
        p.line(k, 2, ...pt(24, -10), ...pt(26, 9))
      }
    }
    p.oval(k, 0, 0, 16)
    p.oval(gray, 0, 0, 11)
    p.oval(k, 0, 0, 8)
    p.oval(paper, -2, -2, 4)
  } else if (series === 1) {
    const rig = {
      scout: [39,0,14,61], flanker: [45,-9,7,53], dive: [25,-7,19,70],
      interceptor: [36,21,12,76], weaver: [42,5,9,49], shield: [42,-3,13,61],
      serpent: [23,-12,6,64]
    }
    const [w, rise, gap, length] = rig[role]
    p.mirror(() => {
      const brace = w - 12
      p.line(pen, 4, brace, rise - 12, brace, gap + rise)
      p.line(pen, 2, 9, gap, brace, rise - 11, 9, -14)
      for (const b of [1, 0]) {
        const x = w - b * 5, y = b ? gap : -12
        p.poly(k, 0, y - 10, x - 6, y - 8 + rise, x, y + rise, x - 4, y + 8 + rise, 0, y + 10)
        p.poly(b ? hatch : linen, 0, y - 7, x - 8, y - 5 + rise, x - 3, y + rise, x - 5, y + 4 + rise, 0, y + 6)
        p.line(pen, 2.4, x - 10, y - 5 + rise, x - 11, y + 6 + rise)
        p.line(k, 2, 8, y + 2, x - 5, y + 2 + rise)
      }
      if (role === 'weaver' || role === 'shield') {
        p.oval(k, 21, 0, 6, 26)
        p.oval(gray, 21, 0, 3, 23)
        if (role === 'weaver') prop(p, 21, -27, 13)
      }
    })
    const nose = -length * 0.48
    p.oval(k, 0, length * 0.47, 16, 6)
    p.oval(linen, 0, length * 0.47, 13, 3)
    fuselage(p, 0, nose, length, gray, false)
    prop(p, 0, nose - 6, role === 'serpent' ? 10 : 16)
  } else {
    const gasbags = {
      scout: [14,29,31,6], flanker: [11,24,43,-9], dive: [18,34,26,19],
      interceptor: [11,38,29,23], weaver: [9,30,38,3], shield: [21,29,40,0]
    }
    const [r, h, span, lift] = gasbags[role]
    p.mirror(() => {
      p.poly(k, 3, -15, span, lift - 4, span - 4, lift + 10, 4, 12)
      p.line(hatch, 5, 5, -6, span - 4, lift + 1)
      p.line(k, 8, 0, h - 13, r + 7, h - 1)
      p.line(linen, 3, 0, h - 13, r + 7, h - 1)
      if (role === 'weaver') cell(p, 23, -2, 8, 22)
      else prop(p, span - 9, lift - 6, 9)
    })
    cell(p, 0, -3, r, h)
    p.oval(k, 0, 0, 8, 12)
    p.oval(gray, -1, -2, 4, 8)
    p.line(k, 2, -7, -1, 7, -1)
  }
  p.rim(k)
  p.rim(paper)
}

module.exports = { fighter: airplane, fortress, rotor, squadron }
