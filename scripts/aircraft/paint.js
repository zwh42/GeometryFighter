'use strict'

// Build-time pixel tools. All craft use the same top view, nose north, ±50 units.
// Bake at the native resolution of the period, with no canvas or OS font dependency.
class Plate {
  constructor(w, h = w, span = 100) {
    this.w = w
    this.h = h
    this.pixels = new Uint32Array(w * h)
    this.sx = this.sy = span ? w / span : 1
    this.ox = span ? w / 2 : 0
    this.oy = span ? h / 2 : 0
  }

  mirror(fn) {
    for (const side of [-1, 1]) {
      this.sx = Math.abs(this.sx) * side
      fn(side)
    }
    this.sx = Math.abs(this.sx)
  }

  inset(x, y, scale, draw) {
    const { sx, sy, ox, oy } = this
    this.ox += sx * x
    this.oy += sy * y
    this.sx *= scale
    this.sy *= scale
    draw()
    Object.assign(this, { sx, sy, ox, oy })
  }

  dot(x, y, ink) {
    x = Math.floor(this.ox + x * this.sx)
    y = Math.floor(this.oy + y * this.sy)
    if (x >= 0 && x < this.w && y >= 0 && y < this.h) this.pixels[y * this.w + x] = ink
  }

  rect(ink, x, y, w, h) {
    x = this.ox + x * this.sx
    y = this.oy + y * this.sy
    w *= this.sx
    h *= this.sy
    const l = Math.round(Math.min(x, x + w)), r = Math.round(Math.max(x, x + w))
    const t = Math.round(Math.min(y, y + h)), b = Math.round(Math.max(y, y + h))
    for (let i = t; i < b; i++) this.row(ink, i, l, Math.max(l + 1, r))
    if (t === b) this.row(ink, t, l, Math.max(l + 1, r))
  }

  row(ink, y, x, end) {
    if (x >= this.w || end <= 0 || y < 0 || y >= this.h) return
    const start = y * this.w
    this.pixels.fill(ink, start + Math.max(0, x), start + Math.min(this.w, end))
  }

  poly(ink, ...points) {
    let top = this.h, bottom = 0
    for (let i = 0; i < points.length; i += 2) {
      points[i] = this.ox + points[i] * this.sx
      const y = points[i + 1] = this.oy + points[i + 1] * this.sy
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    const hits = []
    for (let row = Math.max(0, Math.round(top)); row < Math.min(this.h, Math.round(bottom)); row++) {
      const y = row + 0.5
      hits.length = 0
      for (let i = 0, prev = points.length - 2; i < points.length; prev = i, i += 2) {
        const a = points[prev + 1], b = points[i + 1]
        if ((a <= y) !== (b <= y)) {
          hits.push(points[prev] + (points[i] - points[prev]) * (y - a) / (b - a))
        }
      }
      hits.sort((a, b) => a - b)
      for (let j = 0; j < hits.length; j += 2) this.row(ink, row, Math.round(hits[j]), Math.round(hits[j + 1]))
    }
  }

  oval(ink, x, y, rx, ry = rx) {
    x = this.ox + x * this.sx
    y = this.oy + y * this.sy
    rx *= Math.abs(this.sx)
    ry *= this.sy
    for (let i = Math.round(y - ry); i < Math.round(y + ry); i++) {
      const dy = (i + 0.5 - y) / ry
      const dx = rx * Math.sqrt(Math.max(0, 1 - dy * dy))
      this.row(ink, i, Math.round(x - dx), Math.round(x + dx))
    }
  }

  line(ink, width, ...xy) {
    for (let i = 2; i < xy.length; i += 2) {
      const x = xy[i - 2], y = xy[i - 1], dx = xy[i] - x, dy = xy[i + 1] - y
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * this.sy * 1.4))
      for (let j = 0; j <= n; j++) {
        const px = x + dx * j / n, py = y + dy * j / n
        if (width * this.sy >= 1.65) this.oval(ink, px, py, width / 2)
        else this.dot(px, py, ink)
      }
    }
  }

  ring(ink, width, x, y, rx, ry = rx, from = 0, to = 2 * Math.PI) {
    const pts = [], n = Math.ceil((to - from) * Math.max(5, rx, ry))
    for (let j = 0; j <= n; j++) {
      const a = from + (to - from) * j / n
      pts.push(x + rx * Math.cos(a), y + ry * Math.sin(a))
    }
    this.line(ink, width, ...pts)
  }

  rim(ink, thickness = 1) {
    const { pixels, w, h } = this
    const source = pixels.slice()
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!source[y * w + x]) continue
        for (let j = Math.max(0, y - thickness); j <= Math.min(h - 1, y + thickness); j++) {
          for (let i = Math.max(0, x - thickness); i <= Math.min(w - 1, x + thickness); i++) {
            if (!source[j * w + i]) pixels[j * w + i] = ink
          }
        }
      }
    }
  }
}

module.exports = { Plate }
