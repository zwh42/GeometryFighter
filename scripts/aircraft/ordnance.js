'use strict'

// Offline bridge from Wet Pixels sheets, shared by flight and dock artwork.
// Inflate each strip once here. The runtime still decodes a single flight atlas.
const { inflateSync } = require('node:zlib')
const { Plate } = require('./paint.js')
const source = require('../../art/pixel/plates.json')
const ammo = ['tracer', 'missile', 'rocket']
const stamps = ['lighthouse', 'doodle']
const extras = Object.keys(source).filter(name => !ammo.includes(name) && !stamps.includes(name))
const pixels = new Map()

function cell(name, index) {
  const { w, h, count, rgb } = source[name]
  if (!pixels.has(name)) pixels.set(name, inflateSync(Buffer.from(rgb, 'base64'), { maxOutputLength: count * w * h * 3 }))
  const data = pixels.get(name)
  if (data.length !== count * w * h * 3 || index < 0 || index >= count) throw Error('Invalid sheet cell ' + name)
  const plate = new Plate(w, h, 0)
  for (let i = 0, at = index * w * h * 3; i < w * h; i++, at += 3) {
    plate.pixels[i] = data.readUIntBE(at, 3)
  }
  return plate
}

// Composite fixed features once. The clock, wrapping and sampler then see a
// single map, even through the join between two copies on a tall screen.
function stamp(chart, name, x, y) {
  const plate = cell(name, 0)
  const [cx, cy] = source[name].pivot
  const left = x - cx, top = y - cy
  if (left < 0 || top < 0 || left + plate.w > chart.w || top + plate.h > chart.h) throw Error('Chart overrun ' + name)
  for (let j = 0; j < plate.h; j++) {
    for (let i = 0; i < plate.w; i++) {
      const pixel = plate.pixels[j * plate.w + i]
      if (pixel) chart.pixels[(top + j) * chart.w + left + i] = pixel
    }
  }
}

function decorations(first) {
  const tiles = [], clips = {}
  for (const name of extras) {
    const { pivot, count, ms } = source[name]
    clips[name] = { id: first + tiles.length, pivot, count, ms }
    for (let i = 0; i < count; i++) tiles.push(cell(name, i))
  }
  return { tiles, clips }
}

module.exports = { cell, decorations, ammo, stamp }
