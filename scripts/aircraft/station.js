'use strict'

// Ring stations spin about the live boss centre. The vents and lift fans are
// integral parts of the hull. Only the outboard mounts carry a separate HP arc.
const { steel, ochre, red } = require('./harbor.js')
const ink = 0x0a1022, white = 0xeefff8, pale = 0xfffdf2, pencil = 0x222934
const lemon = 0xffff88, cyan = 0x04edfa, pink = 0xff37af, violet = 0x5639ba

function radial(n, fn, phase = 0) {
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n + phase, c = Math.cos(a), s = Math.sin(a)
    fn((x, y) => [x * c - y * s, y * c + x * s], i)
  }
}

function orbital(p, era) {
  if (era === 0) {
    p.oval(white, 0, 0, 35)
    p.oval(ink, 0, 0, 29)
    radial(8, pt => {
      const [x, y] = pt(35, 0)
      p.rect(white, x - 7, y - 7, 14, 14)
      p.rect(ink, x - 4, y - 4, 8, 8)
      p.line(white, 5, ...pt(14, 0), ...pt(27, 0))
    })
    p.rect(white, -15, -15, 30, 30)
    p.rect(ink, -10, -10, 20, 20)
    p.rect(white, -5, -5, 10, 10)
  } else if (era === 1) {
    p.oval(0x6529a8, 0, 0, 31)
    radial(6, pt => {
      p.poly(0x254ddd, ...pt(8, 0), ...pt(27, -12), ...pt(44, -2), ...pt(37, 16), ...pt(20, 12))
      p.poly(0x41dbff, ...pt(12, 0), ...pt(27, -12), ...pt(44, -2), ...pt(37, 5))
      p.oval(lemon, ...pt(32, -1), 7)
      p.oval(0xff3984, ...pt(32, -1), 4)
    })
    p.oval(ink, 0, 0, 23)
    p.oval(0xeb3730, 0, 0, 19)
    p.oval(0xffb529, 0, -3, 15)
    p.rect(ink, -21, -5, 42, 10)
    p.rect(lemon, -14, -3, 28, 6)
    p.rect(white, -7, -7, 14, 14)
  } else if (era === 2) {
    radial(8, (pt, i) => {
      const light = i > 2 && i < 7
      p.poly(light ? 0xcde8f3 : 0x518bce, ...pt(10, 0), ...pt(32, -14), ...pt(43, 0))
      p.poly(light ? 0x518bce : 0x294f89, ...pt(10, 0), ...pt(43, 0), ...pt(32, 14))
      p.poly(light ? 0xe62e66 : 0xa42b56, ...pt(17, 0), ...pt(29, -9), ...pt(35, 0), ...pt(29, 9))
      p.line(white, 1.4, ...pt(32, -13), ...pt(43, 0))
    })
    radial(4, pt => {
      p.poly(0xc281fd, 0, 0, ...pt(20, 0), ...pt(15, 15))
      p.poly(0x593a9e, 0, 0, ...pt(15, 15), ...pt(0, 20))
    })
  } else if (era === 3) {
    p.oval(0x37143f, 0, 0, 24)
    radial(6, pt => {
      p.line(violet, 8, ...pt(18, -10), ...pt(37, -19), ...pt(43, -2), ...pt(35, 12))
      p.line(pink, 5, ...pt(18, -10), ...pt(37, -19), ...pt(43, -2), ...pt(35, 12))
      p.line(white, 1.8, ...pt(18, -10), ...pt(37, -19), ...pt(43, -2), ...pt(35, 12))
      p.line(cyan, 2.6, ...pt(26, -9), ...pt(35, -2), ...pt(31, 4))
    })
    for (const [r, color] of [[24,pink],[19,white],[12,cyan]]) p.ring(color, 2, 0, 0, r)
    p.oval(white, 0, 0, 7)
  } else if (era === 4) {
    p.oval(0x502055, 0, 0, 26)
    radial(10, pt => {
      p.poly(violet, ...pt(9, -3), ...pt(26, -17), ...pt(44, -7), ...pt(26, 3))
      p.poly(0xd882ff, ...pt(13, -4), ...pt(26, -14), ...pt(44, -7), ...pt(29, -7))
      p.line(0xffdf75, 2.6, ...pt(13, -4), ...pt(29, -16), ...pt(44, -7))
      p.oval(0xffacdb, ...pt(31, -6), 4.5)
      p.oval(white, ...pt(32, -7), 2)
    })
    p.ring(lemon, 3, 0, 0, 19)
    p.oval(pink, 0, 0, 14)
    p.oval(white, -3, -3, 7)
  } else {
    const paper = era === 6
    const edge = paper ? pencil : steel[0]
    const panel = paper ? pale : steel[3]
    const trim = paper ? 0x9ba7ae : ochre[4]
    p.oval(edge, 0, 0, 35)
    p.oval(panel, 0, 0, 32)
    p.ring(edge, 2, 0, 0, 29)
    radial(8, (pt, i) => {
      if (i % 2) {
        p.line(edge, 11, ...pt(16, 0), ...pt(39, 0))
        p.line(trim, 6, ...pt(19, 0), ...pt(37, 0))
        for (let j = 0; j < 3; j++) p.line(edge, 2, ...pt(24+j*4, -3), ...pt(26+j*4, 3))
        return
      }
      const [x, y] = pt(31, 0)
      p.oval(edge, x, y, 16)
      p.oval(panel, x, y, 14)
      p.oval(edge, x, y, 11)
      radial(paper ? 3 : 7, fan => {
        const [u, v] = fan(9, 1)
        p.line(paper ? pale : steel[3], paper ? 3.2 : 2.2, x, y, x + u, y + v)
      }, i)
      p.oval(trim, x, y, 4.8)
      p.oval(white, x - 1, y - 1, 2.2)
    }, Math.PI / 4)
    p.oval(edge, 0, 0, 19)
    p.oval(paper ? pale : red[3], 0, 0, 16)
    p.ring(paper ? pencil : red[5], 2, 0, 0, 13)
    p.oval(edge, 0, 0, 9)
    p.oval(paper ? trim : 0x43cffa, 0, 0, 6)
    p.oval(white, -2, -2, 3)
  }
  p.rim(era === 6 ? pencil : ink)
  if (era >= 5) p.rim(era === 6 ? pale : steel[3])
}
module.exports = { orbital }
