'use strict'

const { shell, steel, red, ochre, glass } = require('./harbor.js')
const paper = require('./paper.js')

const night = 0x0e102b, white = 0xf8ffff, gold = 0xffdf75, redHot = 0xff4237
const cyan = 0x04edfa, blue = 0x1668fd, violet = 0x5639ba, pink = 0xff37af, pearl = 0xd3bcff

// Tracers are separate from guided shells. The camera and collision system
// both follow the head, so the tail of each tracer can be shortened in crowds.
function tracer(p, era) {
  if (era === 0) {
    p.rect(white, -10, -42, 20, 54)
    p.rect(white, -10, 19, 20, 15)
  } else if (era === 1) {
    p.rect(redHot, -13, -30, 26, 47)
    p.rect(gold, -8, -44, 16, 65)
    p.rect(white, -6, -33, 12, 33)
    p.rect(gold, -6, 29, 12, 10)
  } else if (era === 2) {
    p.poly(blue, 0, -47, 15, -9, 0, 44, -15, -9)
    p.poly(cyan, 0, -46, -15, -9, 0, 32)
    p.poly(white, 0, -45, 8, -14, 0, 19, -7, -14)
  } else if (era === 3) {
    p.line(blue, 18, 0, -35, 0, 29)
    p.line(cyan, 14, 0, -34, 0, 35)
    p.line(white, 8, 0, -34, 0, 26)
    p.oval(white, 0, -30, 12, 14)
  } else if (era === 4) {
    p.poly(violet, 0, -45, 15, -13, 0, 45, -15, -13)
    p.oval(gold, 0, -17, 14, 24)
    p.oval(white, 0, -19, 9, 21)
    p.oval(pearl, 0, 26, 6, 8)
  } else if (era === 5) {
    p.poly(redHot, 0, -46, 14, -19, 0, 44, -14, -19)
    p.oval(gold, 0, -18, 13, 24)
    p.oval(white, -2, -20, 8, 20)
    p.line(gold, 6, 0, -12, 0, 23)
  } else {
    p.oval(night, 0, -6, 12, 31)
    p.rect(night, -12, -16, 24, 41)
    p.rect(0x235688, -8, -19, 16, 34)
    p.rect(white, -6, -22, 5, 13)
  }
}

function missile(p, era, hostile) {
  if (era === 6) return paper.missile(p, hostile)
  if (era === 5) {
    const band = hostile ? red : glass
    p.mirror(() => {
      p.poly(band[3], 5, 4, 19, 23, 19, 36, 4, 30)
      p.line(steel[4], 2, 7, 8, 18, 24)
      p.poly(ochre[4], 4, -17, 12, -7, 8, -5)
    })
    shell(p, 0, steel, -32, 4, -23, 8.2, 26, 8.2, 38, 5)
    shell(p, 0, hostile ? red : ochre, -46, 0, -27, 8)
    shell(p, 0, band, -17, 8.5, -6, 8.5)
    p.rect(steel[1], -8, 18, 16, 3)
    p.rect(ochre[5], -5, 36, 10, 5)
    p.rim(night)
    return
  }
  const paint = hostile ? redHot : era === 0 ? white : era === 1 ? gold : era === 4 ? pink : cyan
  if (era < 2) {
    p.rect(paint, -6, -42, 12, 13)
    p.rect(paint, -10, -30, 20, 56)
    p.rect(era ? redHot : night, -10, -13, 20, 7)
    p.rect(white, -6, -29, 6, 44)
    p.rect(paint, -18, 13, 36, 17)
    p.rect(night, -6, 17, 12, 13)
    p.rect(white, -6, 31, 12, 10)
  } else if (era === 2) {
    p.poly(paint, 0, -44, 19, 32, 0, 21, -19, 32)
    p.poly(white, 0, -44, 0, 20, -10, 29)
    p.poly(blue, 0, -20, 8, 21, 0, 34)
  } else if (era === 3) {
    p.line(blue, 7, 0, -40, -11, -3, -16, 32, 0, 20, 16, 32, 11, -3, 0, -40)
    p.line(paint, 4, 0, -40, -11, -3, -16, 32, 0, 20, 16, 32, 11, -3, 0, -40)
    p.line(white, 6, 0, -28, 0, 13)
    p.oval(white, 0, 27, 6, 10)
  } else {
    p.poly(gold, 0, -44, 20, 26, 0, 16, -20, 26)
    p.oval(violet, 0, -1, 12, 24)
    p.oval(paint, 0, 2, 10, 21)
    p.oval(white, -3, -4, 6, 13)
    p.oval(pearl, 0, 33, 6, 7)
  }
  p.rim(night)
}


module.exports = { tracer, missile }
