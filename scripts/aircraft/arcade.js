'use strict'

// Low-resolution masks. Dark cells inside the silhouettes must stay opaque
// when these craft fly into a paper sky. Pilots read upright, enemies nose-down.
const black = 0x0a1022, white = 0xeefff8
const cobalt = 0x254ddd, cyan = 0x41dbff, purple = 0x6529a8, rose = 0xff3984
const tomato = 0xeb3730, gold = 0xffb529, lemon = 0xffff88, mint = 0x62fc86, pine = 0x088496

// Half masks, read from the centre out. Leave the ports and the space
// between the antennae open even when a craft is only twenty texels wide.
const masks = {
  scout: [
    ['..##', '.###', '####..#', '#..####', '#..#.###', '#####..#', '###....#', '#####', '..#.#', '.##.##'],
    ['......##', '....###', '#..###', '######..#', '..##.####', '#.####', '####..##', '##..##.##', '#..##']
  ],
  flanker: [
    ['.##', '..##', '########', '##..#####', '##....#.#', '####...##', '.####..##', '...#####', '........#'],
    ['.......#', '....#..#', '.###..##', '###.###', '#..#####', '.##....##', '#########', '..#.##', '.....###', '.......##']
  ],
  dive: [
    ['.##', '.##', '##', '#####', '##.###', '##..##', '######', '####.##', '.##..##', '.##..#', '..###', '...##', '....#'],
    ['#', '##', '###', '####..#', '#..#..#', '..#####', '####.##', '##...##', '#####.#', '.###.##', '....##', '...##']
  ],
  interceptor: [
    ['#', '#', '##', '##', '###', '.##', '.###', '##.#', '#..##', '######', '##.####', '.##..###', '.#....##', '.......#'],
    ['..#', '..#', '#.##', '####', '##.#', '.#.#', '.###', '##.##', '#####', '#..##', '####', '###', '.###', '...##', '....##']
  ],
  weaver: [
    ['....##', '.....##', '###...#', '#######', '#..#.###', '.##..#.#', '########', '.##..##', '.....##', '....##', '...##'],
    ['..##', '.#.##', '.#..##', '..#..##', '####..##', '#..#####', '###....##', '.###.###', '...####', '.###..##', '.#.....##']
  ],
  shield: [
    ['#####', '#######', '....####', '###...##', '#..##..#', '..###..#', '########', '#...###', '#####', '.#..##', '##...#'],
    ['###', '#####', '##..###', '#.##.###', '######.##', '#....####', '###...###', '..#####', '###..###', '.##...##', '.......#']
  ],
  serpent: [
    ['...##', '..##', '.###', '####', '#..##', '##..##', '.#####', '###.###', '#..###', '####', '.##', '#']
  ]
}

function invader(p, role, series) {
  const rows = masks[role]?.[series - 1]
  if (rows) {
    p.mirror(() => rows.forEach((row, y) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '#') p.rect(white, i * 5, (y - (rows.length >> 1)) * 5, 5, 5)
      }
    }))
  } else {
    const arms = role === 'spinner' ? 4 : role === 'mine' ? 6 : 3
    for (let i = 0; i < arms; i++) {
      const a = (i + (series === 1 ? 0.5 : 0)) * Math.PI * 2 / arms
      const cell = (r, t, w) => p.rect(white, Math.round(r*Math.cos(a) - t*Math.sin(a) - w/2) * 5,
        Math.round(r*Math.sin(a) + t*Math.cos(a) - w/2) * 5, w*5, w*5)
      for (let j = 2; j <= 7; j++) cell(j, 0, 2)
      if (series === 1) {
        cell(6, 0, 4)
        cell(6, 2, 2)
        cell(6, -2, 2)
      } else if (role === 'spinner') {
        cell(5, 0, 3)
        cell(6, 0, 3)
      } else {
        cell(5, 2, 2)
        cell(6, 3, 2)
        cell(7, 3, 2)
      }
    }
    p.rect(white, -17, -17, 34, 34)
    p.rect(black, -10, -10, 20, 20)
    if (series === 2) p.rect(white, -5, -5, 10, 10)
  }
  p.rim(black)
}

function mono(p, role, pilot, boss, series) {
  if (series) return invader(p, role, series)
  const block = (x, y, w, h, ink = white) => p.rect(ink, 5 * x, 5 * y, w * 5, h * 5)
  const twin = role === 'relay' || role === 'weaver' || role === 'scythe'
  const wide = role === 'shear' || role === 'flanker' || role === 'wing'
  const dart = role === 'lance' || role === 'interceptor' || role === 'dive'
  if (pilot) {
    p.mirror(() => {
      block(0, -6, 2, 11)
      block(1, -3, 2, 7)
      for (let i = 2; i <= 7; i++) {
        const y = wide ? 1 - (i >> 1) : i - 4
        block(i, y, 1, wide ? 6 : i === 7 ? 3 : 4)
        if (i !== 7) block(i, y + 2, 1, 1, black)
      }
      block(7, wide ? -5 : -1, 1, 5)
      block(3, 4, 2, 3)
      block(3, 5, 1, 1, black)
      if (dart) { block(2, -7, 1, 5); block(1, -5, 1, 2, black) }
      if (twin) { block(5, -5, 2, 12); block(5, -3, 1, 4, black) }
    })
    block(-1, dart ? -9 : -8, 2, 4)
    block(-1, -4, 2, 4, black)
    block(-1, 3, 2, 1, black)
    block(-2, 6, 4, 1)
  } else if (boss) {
    p.mirror(() => {
      const low = role === 'fortress'
      block(0, -4, 6, 8)
      block(3, -3, 5, 5)
      block(3, -3, 2, 3, black)
      block(0, -1, 7, 2, black)
      block(0, 2, 4, 1, black)
      block(2, 4, 2, 2)
      block(low ? 5 : 6, 2, 3, low ? 3 : 2)
      block(7, -3, 2, 6)
      block(8, -2, 1, 3, black)
      if (twin) {
        block(6, -6, 2, 5)
        block(5, -7, 2, 2)
        block(4, -7, 2, 1)
      } else if (wide) {
        block(6, -5, 3, 3)
        block(6, -4, 2, 1, black)
        block(0, -6, 2, 3)
      } else {
        block(2, -6, 4, 3)
        block(2, -5, 3, 1, black)
        block(1, 5, 2, 2)
      }
      block(1, -3, 1, 2, black)
    })
    block(-1, -2, 2, 4)
    block(-1, -1, 2, 2, black)
  } else if (role === 'spinner' || role === 'wanderer' || role === 'battery' || role === 'mine') {
    const n = role === 'mine' ? 6 : role === 'wanderer' ? 3 : 4
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n
      for (let j = 1; j <= 6; j++) {
        const turn = role === 'battery' ? 0 : Math.max(0, j - 3)
        const x = Math.round(Math.cos(a) * j - Math.sin(a) * turn)
        const y = Math.round(Math.sin(a) * j + Math.cos(a) * turn)
        block(x - 1, y - 1, 2, 2)
      }
    }
    block(-3, -3, 6, 6)
    block(-2, -2, 4, 4, black)
    if (role !== 'wanderer') block(-1, -1, 2, 2)
  } else {
    p.mirror(() => {
      block(0, -3, 4, 7)
      block(2, -1, 3, 3)
      block(1, -2, 2, 2, black)
      block(1, 2, 2, 1, black)
      if (dart) {
        block(0, -6, 2, 5)
        block(3, 2, 2, 3)
        block(5, 4, 2, 2)
        if (role === 'dive') block(4, -4, 2, 5)
      } else if (twin) {
        block(5, -5, 2, 10)
        block(5, -3, 1, 4, black)
      } else {
        block(4, -3, 3, 2)
        block(6, -5, 2, 3)
        block(4, 3, 2, 2)
        if (wide) block(7, -3, 1, 8)
        if (role === 'shield') block(1, -5, 5, 2)
      }
    })
    block(-1, 4, 2, 2)
    block(-1, 1, 2, 1, black)
  }
  p.rim(black)
}

// Beetle shells and moth wings. Keep one bright pair of eyes towards the
// nose, and use the outer silhouette to distinguish the two broods.
function beetle(p, role, series) {
  const curled = series === 2
  const arms = { spinner: 4, wanderer: 3, mine: 6 }[role]
  const hot = role === 'shield' || role === 'dive' || role === 'mine'
  const [dark, body, gleam] = hot ? [tomato, gold, lemon]
    : role === 'scout' || role === 'weaver' || role === 'wanderer' ? [pine, mint, cyan] : [purple, rose, gold]
  if (arms) {
    for (let i = 0; i < arms; i++) {
      const a = (i + (curled ? 0 : 0.5)) * 2 * Math.PI / arms
      const at = (r, s) => [r*Math.cos(a) - s*Math.sin(a), r*Math.sin(a) + s*Math.cos(a)]
      if (curled) {
        p.line(dark, 13, 0, 0, ...at(24, -9), ...at(35, 0), ...at(26, 15))
        p.line(body, 7, ...at(15, -7), ...at(24, -10), ...at(36, -1))
        p.oval(gleam, ...at(28, 14), 5)
      } else {
        p.line(dark, 11, ...at(6, 0), ...at(26, 0))
        p.poly(dark, ...at(7, 0), ...at(28, -15), ...at(43, 0), ...at(28, 15))
        p.poly(body, ...at(13, 0), ...at(29, -12), ...at(43, 0), ...at(28, 9))
        p.oval(black, ...at(29, 0), 6)
        p.oval(lemon, ...at(33, -2), 4)
      }
    }
    p.oval(black, 0, 0, 18)
    p.oval(dark, 0, 0, 14)
    p.oval(gold, 0, 0, 9)
    p.oval(white, -2, -2, 6)
  } else {
    // Width, leading tip, trailing tip, abdomen and horns.
    const plans = {
      scout: [[33,-28,21,25,13],[42,3,31,19,28]],
      flanker: [[43,-11,2,18,34],[40,-30,2,26,10]],
      dive: [[25,-3,35,37,31],[30,-22,30,31,22]],
      interceptor: [[24,20,39,31,38],[34,11,23,40,27]],
      weaver: [[44,-33,-7,31,18],[39,-25,39,23,30]],
      shield: [[38,-24,19,19,33],[44,-9,9,28,15]],
      serpent: [[24,-17,9,35,39]]
    }
    const [x, y, tip, tail, horn] = plans[role][series - 1]
    p.mirror(() => {
      p.line(body, 6, 5, -11, 12, -horn, 20, -horn)
      p.line(dark, 11, 7, -2, x - 12, (tip + y) / 2)
      if (role === 'weaver' || role === 'shield') {
        p.oval(dark, 23, 19, 12, 17)
        p.oval(body, 23, 15, 8, 13)
      }
      if (curled) {
        p.poly(dark, 5, -11, x, y, x - 6, tip, 15, 17, 4, 6)
        p.line(body, 8, 9, -8, x - 4, y + 3, x - 10, tip - 4)
        p.line(gleam, 4, 11, -11, x - 4, y)
      } else {
        p.oval(dark, x - 13, (tip + y) / 2, 14, (tip - y) / 2 + 5)
        p.oval(body, x - 13, (tip + y) / 2 - 4, 11, (tip - y) / 2 + 2)
        p.line(gleam, 6, 9, -6, x - 12, y)
      }
      p.oval(black, x - 12, (y + tip) / 2, 5)
      p.oval(lemon, x - 13, (y + tip) / 2 - 3, 3)
    })
    p.poly(black, -14, 0, 0, tail + 4, 14, 0)
    p.poly(dark, -11, 0, 0, tail, 11, 0)
    p.rect(body, -7, 9, 14, 5)
    if (tail > 26) p.rect(gleam, -4, 19, 8, 5)
    p.oval(black, 0, -6, 16, 15)
    p.oval(dark, 0, -10, 13, 10)
    p.mirror(() => {
      p.rect(gold, 2, -13, 10, 9)
      p.rect(white, 3, -12, 6, 5)
    })
  }
  p.rim(black)
}

function pixel(p, role, pilot, boss, series) {
  if (series) return beetle(p, role, series)
  const twin = role === 'relay' || role === 'weaver' || role === 'scythe'
  const wide = role === 'shear' || role === 'flanker' || role === 'wing'
  const dart = role === 'lance' || role === 'interceptor'
  if (pilot) {
    p.mirror(() => {
      const w = dart ? 33 : 43, y = wide ? -15 : dart ? 18 : 5
      p.poly(cobalt, 3, -11, w, y, w, y + 14, 14, 25, 3, 20)
      p.poly(cyan, 6, -11, w, y, w - 6, y + 6, 6, 6)
      p.line(white, 3, 8, -12, w - 4, y)
      p.poly(white, 2, -15, 17, 0, 29, 17, 16, 13, 8, 20)
      p.rect(purple, 10, 15, 12, 16)
      p.rect(gold, 12, 25, 9, 10)
      p.rect(lemon, 14, 26, 5, 13)
      p.rect(tomato, w - 9, y - 11, 9, 20)
      p.rect(gold, w - 9, y - 15, 5, 21)
      p.rect(white, w - 9, y - 15, 4, 7)
      if (twin || dart) {
        const d = twin ? 21 : 12
        p.rect(cobalt, d - 4, -23, 11, 47)
        p.rect(white, d - 4, -27, 7, 41)
        p.rect(cyan, d - 3, -25, 4, 21)
        p.rect(gold, d - 4, -32, 7, 10)
      }
    })
    p.poly(cobalt, 0, -45, 13, -4, 9, 26, 0, 34, -9, 26, -13, -4)
    p.poly(white, 0, -45, 9, -5, 5, 16, 0, 24, -5, 16, -9, -5)
    p.rect(tomato, -4, -16, 8, 21)
    p.rect(gold, -3, -13, 6, 10)
    p.rect(white, -4, -14, 4, 5)
    p.rect(cyan, -3, 24, 6, 11)
  } else if (boss) {
    // Serrated wing cases, a stepped thorax and two independent pincers.
    p.mirror(() => {
      const y = twin ? -24 : wide ? -4 : -13
      p.poly(purple, 6, -14, 43, y, 44, y + 22, 21, 32, 8, 20)
      p.poly(tomato, 11, -11, 44, y, 42, y + 15, 15, 22)
      p.poly(rose, 11, -8, 44, y, 32, y + 11, 17, 10)
      p.line(gold, 4, 13, -13, 41, y - 1, 44, y + 8)
      p.line(lemon, 2, 13, -14, 40, y - 2)
      for (let i = 0; i < 3; i++) {
        p.rect(black, 22 + i * 6, y + 10 + i, 4, 7)
        p.rect(mint, 22 + i * 6, y + 9 + i, 4, 4)
      }
      p.line(pine, 8, 13, -9, 21, -22, twin ? 14 : 30, -32)
      p.line(mint, 4, 13, -12, 21, -24, twin ? 14 : 30, -33)
      if (wide) {
        p.rect(cyan, 39, -14, 6, 36)
        p.rect(white, 40, -12, 2, 28)
      }
      if (twin) p.line(lemon, 4, 31, -24, 26, -33, 33, -36)
    })
    for (let i = 2; i >= 0; i--) {
      p.oval(black, 0, i * 13 - 5, 19 - i * 3, 15)
      p.oval(pine, 0, i * 13 - 5, 16 - i * 3, 12)
      p.rect(mint, -9 + i, i * 13, 18 - 2 * i, 4)
    }
    p.oval(gold, 0, -9, 15, 12)
    p.rect(black, -16, -14, 32, 9)
    p.rect(rose, -11, -11, 22, 5)
    p.rect(white, -4, -12, 8, 6)
    p.rect(lemon, -6, -21, 12, 5)
  } else {
    const wheel = ['mine','spinner','wanderer','battery'].includes(role)
    const big = role === 'shield' || role === 'dive'
    const shade = wheel || wide ? purple : big ? tomato : pine
    const lit = wheel || wide ? rose : big ? gold : mint
    if (wheel) {
      const n = role === 'wanderer' ? 3 : role === 'mine' ? 6 : role === 'battery' ? 2 : 4
      for (let j = 0; j < n; j++) {
        const a = 2 * Math.PI * j / n, x = Math.cos(a), y = Math.sin(a)
        p.line(shade, 16, 0, 0, x * 36, y * 36)
        p.line(lit, 9, x * 6, y * 6, x * 38, y * 38)
        p.oval(lemon, x * 36, y * 36, 6)
      }
    } else {
      p.mirror(() => {
        const y = wide ? -30 : dart ? 6 : -16, x = dart ? 28 : 42
        p.poly(shade, 5, -10, x, y, x - 3, y + 22, 16, 33, 0, 22)
        p.poly(lit, 8, -7, x, y, x - 10, y + 18, 8, 15)
        p.line(lemon, 5, 10, -10, x - 1, y)
        p.rect(black, x - 14, y + 6, 7, 7)
        p.line(lit, 5, 5, -7, 12, -25, twin ? 8 : 23, -29)
        if (twin) p.rect(gold, 21, -31, 8, 56)
        if (role === 'shield') p.rect(white, 24, -16, 8, 27)
      })
    }
    p.oval(black, 0, 3, 20, dart ? 31 : 22)
    p.oval(shade, 0, 3, 16, dart ? 27 : 18)
    p.rect(lit, -11, 4, 22, 8)
    p.rect(gold, -15, -12, 30, 9)
    p.rect(lemon, -8, -16, 16, 8)
    p.rect(white, -6, -11, 12, 7)
  }
  p.rim(black)
}

module.exports = { mono, pixel }
