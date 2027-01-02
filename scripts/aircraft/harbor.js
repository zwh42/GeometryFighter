'use strict'

// Tideworks. A naval interceptor, carrier aircraft and the floating breakwater.
// Stations along a hull give its half breadth. Project a shaded cross section
// between each adjacent pair. Light falls from port, even on the second engine.
const steel = [0x101c32, 0x32415d, 0x64718a, 0x9daec1, 0xe0edee, 0xffffff, 0x879aae]
const red = [0x390f26, 0x79152d, 0xaf1931, 0xea2536, 0xff5143, 0xffb197, 0xcb2131]
const ochre = [0x3a2026, 0x693b37, 0x9b5535, 0xb87b42, 0xf4b75a, 0xffefa8, 0xdb9643]
const slate = [0x14192b, 0x303048, 0x47485b, 0x686f81, 0x879995, 0xd8e1ce, 0x546369]
const sea = [0x0a212f, 0x16424c, 0x21615c, 0x408778, 0x80b5a0, 0xe0f5d3, 0x35706c]
const glass = [0x14152a, 0x112655, 0x164888, 0x2384cb, 0x43cffa, 0xd6ffff, 0x377dd4]
const [ink, seam, iron, zinc, ice, white] = steel

function shell(p, x, material, ...stations) {
  const stops = [-1, -0.84, -0.57, -0.37, 0.12, 0.58, 0.85, 1]
  const tone = [0, 3, 5, 4, 3, 2, 1]
  for (let i = 2; i < stations.length; i += 2) {
    const a = stations[i - 2], ra = stations[i - 1], b = stations[i], rb = stations[i + 1]
    for (let j = 1; j < stops.length; j++) {
      const t = p.sx < 0 ? -1 : 1, u = t * stops[j - 1], v = t * stops[j]
      p.poly(material[tone[j - 1]], x + u * ra, a, x + v * ra, a, x + v * rb, b, x + u * rb, b)
    }
  }
}

function canopy(p, x, y, r, height, material = glass) {
  shell(p, x, steel, y - 2, 0, y + height * 0.45, r + 2, y + height, r, y + height + 2, 0)
  shell(p, x, material, y, 1, y + height * 0.4, r, y + height * 0.77, r * 0.9, y + height, 1)
  p.line(ink, 1.2, x - r, y + height * 0.5, x + r, y + height * 0.5)
  p.line(white, 1.5, x - r * 0.54, y + height * 0.4, x - r * 0.26, y + height * 0.19)
}

function jet(p, x, y, w, h, material, hot) {
  const end = y + h
  p.rect(ink, x - w, y, w * 2, h)
  shell(p, x, steel, end - 5, w * 0.9, end + 3, w * 0.78)
  p.rect(ink, x - w * 0.9, end - 1, 1.8 * w, 1.8)
  p.rect(hot ? 0x53e9ff : 0xff732c, x - w * 0.64, end + 2, 1.28 * w, 3)
  p.rect(hot ? white : 0xffeb71, x - w * 0.34, end + 2, w * 0.68, 2)
  shell(p, x, material, y, w * 0.75, y + h * 0.27, w, end - 7, w * 0.96, end - 3, w * 0.7)
  p.rect(ink, x - w * 0.77, y, 1.54 * w, h * 0.14)
  p.rect(ice, x - w * 0.82, y - 0.5, w * 1.64, 1.6)
  for (let i = 0; i < 3; i++) p.rect(material[1], x - w / 2, end - 11 + i * 2.5, w, 1.1)
}

function rack(p, x, y, scale, flag) {
  p.poly(flag[3], x, y, x + 4 * scale, y + 20 * scale, x - 4 * scale, y + 20 * scale)
  shell(p, x, steel, y, 0, y + 6 * scale, scale * 2.3, y + 22 * scale, scale * 2.1)
  p.rect(flag[4], x - 2 * scale, y + 6 * scale, 4 * scale, 3 * scale)
}

// Forward shoulder / leading tip / trailing tip / trailing root / span.
const plans = {
  starter: [-19, 6, 18, 11, 44], lance: [-25, 19, 26, 9, 37],
  shear: [-14, -10, 4, 17, 47], relay: [-6, 1, 16, 13, 45],
  scout: [-16, -2, 11, 13, 44], flanker: [-9, -27, -8, 21, 43],
  dive: [-20, 8, 22, 19, 33], interceptor: [-28, 20, 29, 19, 39],
  weaver: [-8, -7, 6, 17, 46], shield: [-15, 2, 20, 28, 45]
}

function fighter(p, role, pilot) {
  const [root, a, b, end, span] = plans[role]
  const relay = role === 'relay' || role === 'weaver', lance = role === 'lance' || role === 'interceptor'
  const blade = role === 'shear' || role === 'flanker', heavy = role === 'shield' || role === 'dive'
  const material = pilot ? red : heavy ? ochre : blade || lance ? slate : sea
  const marks = pilot ? steel : red
  const pod = relay ? 23 : blade ? 14 : 11
  const nose = lance ? -47 : blade ? -30 : heavy ? -28 : -39
  p.mirror(side => {
    const line = (x, bottom = false) => {
      const k = (x - 4) / (span - 4)
      return bottom ? end + (b - end) * k : root + (a - root) * k
    }
    // Tailplane, swept wing box, aileron hinge and identification bands.
    p.poly(material[2], 2, 15, 26, 29, 26, 36, 6, 30)
    p.poly(material[4], 4, 15, 26, 29, 9, 25)
    p.line(ice, 1, 8, 19, 25, 29)
    p.poly(seam, 4, root, span, a, span - 1, b + 2, 4, end + 2)
    p.poly(material[side < 0 ? 4 : 3], 4, root, span, a, span - 1, b, 4, end)
    p.poly(material[2], 4, (root + end) / 2, span - 1, b - 5, span - 1, b, 4, end)
    p.poly(marks[4], span - 13, line(span - 13), span - 6, line(span - 6),
      span - 9, line(span - 9, true), span - 16, line(span - 16, true))
    p.line(material[5], 1.6, 9, line(9), span - 1, a)
    p.line(material[1], 1.4, 19, line(19, true) - 4, span - 2, b - 3)
    p.rect(ochre[4], span - 3, a, 3, 4)
    if (pilot || heavy) rack(p, span - 6, a - 12, 0.93, pilot ? ochre : red)
    if (blade) rack(p, 23, line(23) - 17, 1, marks)
    if (lance) {
      p.poly(material[3], 4, -28, 19, -14, 18, -10, 4, -17)
      p.line(white, 1.6, 6, -28, 17, -15)
    }
    if (relay) p.rect(seam, 4, 25, 21, 5)
    if (pilot || relay || heavy) {
      jet(p, pod, relay ? -17 : -10, heavy ? 8 : 6.6, relay ? 52 : 40, steel, pilot)
      p.poly(material[1], pod - 1, 9, pod + 6, 15, pod + 10, 34, pod, 27)
      p.poly(material[4], pod, 8, pod + 6, 15, pod + 9, 29, pod + 3, 24)
      p.line(ochre[5], 1.5, pod + 1, 11, pod + 5, 16, pod + 7, 22)
    }
  })
  const waist = heavy ? 15 : relay ? 12 : 9
  shell(p, 0, steel, nose, 0, -18, waist * 0.76, 0, waist + 2, 19, waist, 33, 4)
  shell(p, 0, material, nose + 5, 1.8, -16, waist * 0.77, -3, waist, 16, waist * 0.8, 28, 2)
  if (!pilot || relay) jet(p, 0, 6, 6.8, 27, material, pilot)
  if (pilot) {
    p.line(ice, 1.8, -2, nose + 7, -4, -21)
    p.line(ochre[5], 2, 0, 8, 0, 23)
    p.rect(ink, -3, 16, 6, 2)
  }
  canopy(p, 0, Math.max(-24, nose + 11), heavy ? 8 : 5.8, heavy ? 17 : 23, pilot ? glass : ochre)
  if (role === 'relay') {
    p.oval(ink, 0, 12, 15, 7)
    p.oval(ice, 0, 10, 14, 6)
    p.oval(glass[2], 0, 10, 8, 4)
    p.rect(white, -12, 8, 24, 2)
  }
  p.rim(ink)
  if (pilot) p.rim(0xfedbb4)
}

function battery(p, x, y, size, color) {
  p.inset(x, y, size, () => {
    p.oval(ink, 0, 0, 15)
    p.oval(steel[3], 0, -1, 13)
    p.mirror(() => {
      p.rect(ink, 3, -25, 6, 25)
      p.rect(iron, 4, -24, 4, 20)
      p.rect(white, 4, -23, 1.6, 12)
      p.rect(ochre[4], 3, -24, 6, 3)
    })
    shell(p, 0, color, -11, 7, -6, 12, 6, 12, 11, 6)
    p.oval(ink, 0, 0, 6)
    p.oval(red[3], 0, 0, 4.5)
    p.oval(ochre[5], -1, -1, 2.5)
  })
}

function fortress(p, role) {
  const carrier = role === 'fortress', claw = role === 'scythe'
  const color = carrier ? slate : claw ? red : sea
  p.mirror(side => {
    const nose = claw ? -36 : carrier ? -13 : 6
    p.poly(ink, 4, -21, 46, nose, 47, nose + 16, 38, 23, 4, 31)
    p.poly(color[3], 4, -21, 46, nose, 46, nose + 14, 38, 19, 4, 26)
    p.poly(color[1], 8, -8, 46, nose + 10, 38, 19, 4, 26)
    p.line(ice, 1.5, 4, -21, 46, nose)
    for (let i = 0; i < 5; i++) p.line(ochre[4], 1, 12 + i * 6, 12, 15 + i * 6, 16)
    const x = carrier ? 35 : 29
    jet(p, x, nose - 1, 8.4, 30 - nose, steel, false)
    p.poly(color[3], x - 6, 3, x + 7, 9, x + 11, 29, x, 21)
    p.line(ice, 2, x - 3, 5, x + 6, 10, x + 9, 23)
    p.rect(red[3], x - 6, 10, 13, 4)
    if (carrier) {
      jet(p, 18, -19, 6.5, 48, ochre, false)
      p.rect(slate[0], 28, -7, 14, 24)
      p.rect(slate[3], 30, -5, 10, 20)
      for (let i = 0; i < 4; i++) p.rect(ice, 34, -5 + i * 5, 2, 3)
    } else if (claw) {
      rack(p, 39, -36, 1.65, ochre)
      p.line(iron, 4, 17, 12, 19, -10, 29, -20)
    } else {
      p.line(ochre[4], 3.5, 16, -10, 46, 10)
      jet(p, 16, -8, 6, 38, steel, false)
    }
    battery(p, carrier ? 19 : 23, claw ? -14 : -2, carrier ? 0.52 : 0.62, side < 0 ? steel : slate)
  })
  shell(p, 0, steel, -34, 2, -15, 13, 4, 16, 26, 10, 35, 4)
  shell(p, 0, color, -32, 2, -20, 9, 0, 12, 24, 8, 34, 4)
  canopy(p, 0, -29, 6.4, 13, ochre)
  p.mirror(() => {
    p.line(ink, 2, 6, 12, 5, 28)
    p.rect(ochre[4], 3, 19, 4, 6)
  })
  battery(p, 0, 2, 0.9, color)
  p.rim(ink, 2)
  p.rim(zinc)
}

function rotor(p, role) {
  if (role === 'battery') {
    battery(p, 0, 7, 2.05, ochre)
  } else {
    // Four-bladed naval drone, counterweighted anti-air platform and repair rig.
    const count = role === 'spinner' ? 4 : role === 'mine' ? 6 : 3
    const color = count === 6 ? red : count === 4 ? sea : ochre
    for (let i = 0; i < count; i++) {
      const a = 2 * Math.PI * i / count, c = Math.cos(a), s = Math.sin(a)
      const pt = (x, y) => [x * c - y * s, x * s + y * c]
      p.poly(steel[1], ...pt(6, -6), ...pt(28, -12), ...pt(45, 0), ...pt(40, 11), ...pt(8, 2))
      p.poly(color[4], ...pt(6, -6), ...pt(28, -12), ...pt(45, 0), ...pt(32, 5), ...pt(6, 1))
      p.line(ice, 3, ...pt(10, -6), ...pt(28, -10), ...pt(42, 0))
      p.line(red[4], 4, ...pt(36, -4), ...pt(32, 6))
    }
    battery(p, 0, 0, 1.35, color)
  }
  p.rim(ink)
}

// Deck aircraft with twin booms or a flying-wing planform. Maintain the
// carrier's port-side highlights, yellow glass and red recognition bands.
function squadron(p, role, series) {
  const count = { spinner: 4, wanderer: 3, mine: 6 }[role]
  const boom = series === 1, heavy = role === 'shield' || role === 'dive'
  const hull = role === 'mine' ? red : heavy || role === 'wanderer' ? ochre
    : role === 'flanker' || role === 'interceptor' ? slate : sea
  if (count) {
    for (let i = 0; i < count; i++) {
      const angle = (i + (boom ? 0.5 : 0)) * Math.PI * 2 / count
      const c = Math.cos(angle), s = Math.sin(angle)
      const pt = (x, y) => [x*c - y*s, x*s + y*c]
      if (boom) {
        p.line(iron, 12, 0, 0, ...pt(30, 0))
        p.line(ice, 3, 0, 0, ...pt(30, 0))
        p.oval(ink, ...pt(31, 0), 13)
        p.ring(hull[4], 5, ...pt(31, 0), 9)
        p.line(ice, 2, ...pt(27, -4), ...pt(35, 4))
        p.oval(ochre[4], ...pt(31, 0), 3)
      } else {
        p.poly(hull[2], ...pt(8, -4), ...pt(29, -15), ...pt(43, -7), ...pt(43, 7), ...pt(8, 5))
        p.poly(hull[4], ...pt(8, -4), ...pt(29, -15), ...pt(43, -7), ...pt(29, -4))
        p.line(white, 2, ...pt(30, -14), ...pt(41, -7))
        p.line(red[4], 5, ...pt(36, -9), ...pt(33, 5))
      }
    }
    shell(p, 0, steel, -18, 4, -11, 16, 8, 18, 19, 6)
    p.oval(ink, 0, 0, 12)
    p.oval(hull[4], 0, 0, 9)
    p.oval(ochre[5], -2, -2, 5)
  } else {
    // Nose, span, wingtip height, tail height and engine separation.
    const decks = {
      scout: [[-24,42,-3,27,21],[-32,43,17,19,12]],
      flanker: [[-25,45,9,21,29],[-20,45,-28,16,19]],
      dive: [[-36,30,8,34,16],[-32,34,-10,25,14]],
      interceptor: [[-45,27,16,26,16],[-43,41,18,28,12]],
      weaver: [[-19,43,-11,34,27],[-17,43,4,22,31]],
      shield: [[-30,43,-15,22,24],[-26,44,-4,24,17]],
      serpent: [[-40,25,-9,16,16]]
    }
    const [nose, span, tip, tail, pod] = decks[role][series-1]
    const root = nose * (boom ? 0.41 : 0.75)
    p.mirror(side => {
      const end = tip + (boom ? 11 : 8)
      p.poly(hull[side < 0 ? 4 : 3], 3, root, span, tip, span - 2, end, 4, boom ? 12 : tail)
      p.poly(hull[2], 4, 3, span - 2, end - 3, span - 2, end, 4, boom ? 12 : tail)
      p.line(ice, 2.3, 4, root, span, tip)
      p.line(red[4], 5, span - 6, tip, span - 8, end - 1)
      if (boom) {
        p.line(iron, 7, 0, tail, pod + 4, tail)
        p.line(ice, 2, 0, tail - 3, pod + 4, tail - 3)
        const y = role === 'serpent' ? -35 : Math.min(-14, tip - 9)
        shell(p, pod, hull, y, 1, y + 11, 7, 4, 7, tail, 3, tail + 7, 1)
        p.rect(ink, pod - 5, y + 9, 10, 6)
        p.rect(ochre[4], pod - 4, y + 8, 8, 2)
        p.rect(red[4], pod - 4, tail - 2, 8, 4)
      } else {
        jet(p, pod, -7, heavy ? 8 : 6, tail + 7, steel, false)
        if (role === 'weaver' || role === 'flanker') rack(p, span - 5, tip - 12, 1.2, red)
      }
    })
    const r = heavy ? 15 : boom ? 9 : 12
    shell(p, 0, hull, nose, 0, -10, r, 7, r, boom ? 20 : tail, 3)
    canopy(p, 0, Math.max(nose + 6, -25), r * 0.65, 20, ochre)
    if (!boom) p.rect(red[4], -3, 6, 6, 10)
  }
  p.rim(ink)
}

module.exports = { fighter, fortress, rotor, squadron, shell, steel, red, ochre, glass }
