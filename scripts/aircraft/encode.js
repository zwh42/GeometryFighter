'use strict'

// Atlas rows repeat both horizontally and vertically. Store either a literal
// palette index or a span copied from earlier pixels, including overlaps.
// All searching and tree construction happen offline when baking the models.
function encode(pixels) {
  const palette = new Map([[0, 0]])
  const indices = new Uint16Array(pixels.length)
  for (const [i, ink] of pixels.entries()) {
    if (!palette.has(ink)) palette.set(ink, palette.size)
    indices[i] = palette.get(ink)
  }
  const last = new Int32Array(65536).fill(-1)
  const prev = new Int32Array(indices.length)
  const symbols = [], high = [], low = []
  for (let i = 0; i < indices.length; i++) {
    const key = ((indices[i] * 317 + indices[i+1]) * 317 + indices[i+2]) & 65535
    prev[i] = last[key]
    last[key] = i
  }
  for (let i = 0; i < indices.length;) {
    let length = 2, distance = 0, tries = 96
    const max = Math.min(258, indices.length - i)
    for (let j = prev[i]; j >= 0 && i - j <= 65536 && tries-- > 0; j = prev[j]) {
      if (indices[j + length] !== indices[i + length]) continue
      let n = 0
      while (n < max && indices[j + n] === indices[i + n]) n++
      if (n > length) {
        length = n
        distance = i - j
        if (n === max) break
      }
    }
    if (!distance || (length === 3 && distance > 1025)) {
      symbols.push(indices[i++])
    } else {
      symbols.push(palette.size + length - 3)
      high.push((distance - 1) >>> 8)
      low.push((distance - 1) & 255)
      i += length
    }
  }

  // Three small Huffman alphabets: literal/length, distance high and low.
  // Positive tree entries point at another pair, non-positive are leaves.
  const tree = []
  function alphabet(stream) {
    const counts = []
    for (const s of stream) counts[s] = (counts[s] || 0) + 1
    const nodes = counts.map((weight, symbol) => ({ weight, symbol })).filter(Boolean)
    while (nodes.length > 1) {
      nodes.sort((a, b) => b.weight - a.weight)
      const left = nodes.pop(), right = nodes.pop()
      nodes.push({ weight: left.weight + right.weight, left, right })
    }
    const codes = []
    function visit(node, bits) {
      if (node.symbol !== undefined) {
        codes[node.symbol] = bits
        return -node.symbol
      }
      const offset = tree.length
      tree.push(0, 0)
      tree[offset] = visit(node.left, bits + '0')
      tree[offset + 1] = visit(node.right, bits + '1')
      return offset
    }
    return { offset: visit(nodes[0], ''), codes }
  }
  const tokens = alphabet(symbols), hi = alphabet(high), lo = alphabet(low)
  const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let data = '', value = 0, count = 0, copy = 0
  function write(bits) {
    for (const b of bits) {
      value = 2 * value + Number(b)
      if (++count === 6) {
        data += digits[value]
        count = value = 0
      }
    }
  }
  for (const s of symbols) {
    write(tokens.codes[s])
    if (s >= palette.size) {
      write(hi.codes[high[copy]])
      write(lo.codes[low[copy++]])
    }
  }
  if (count) data += digits[value << (6 - count)]
  return { palette: [...palette.keys()], tree, hi: hi.offset, lo: lo.offset, data }
}

module.exports = { encode }
