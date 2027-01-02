// One unit here is a design unit. A screen pixel in the world pass spans two.
// Use filled strips for all key edges so subpixel stroke coverage cannot erase them.
import type { VectorRenderer } from './renderer.ts'

export const BAY = '#0c162d'
export const RAIL = '#41668b'
export const FROST = '#adf5ff'
export const STEEL = '#1d3451'
export const PANEL = '#12233f'
export const INK = '#070d20'

export function steppedBox(r: VectorRenderer, x: number, y: number, w: number, h: number, cut = 8): void {
  const step = cut / 2
  r.rectFill(x + cut, y, w - 2 * cut, step)
  r.rectFill(x + step, y + step, w - cut, step)
  r.rectFill(x, y + cut, w, h - 2 * cut)
  r.rectFill(x + step, y + h - cut, w - cut, step)
  r.rectFill(x + cut, y + h - step, w - cut * 2, step)
}

// A stamped metal lip and a single dark lower edge. The supplied dimensions
// are the existing input rectangle, including its bevel.
export function panel(r: VectorRenderer, x: number, y: number, w: number, h: number,
  rim: string, face = PANEL, raised = true): void {
  const cut = h >= 72 ? 12 : 8
  r.setColor(INK)
  steppedBox(r, x - 2, y - 4, w + 4, h + 6, cut)
  r.setColor(rim, raised ? 220 : 150)
  steppedBox(r, x, y, w, h, cut)
  r.setColor(face)
  steppedBox(r, x + 4, y + 4, w - 8, h - 8, cut - 4)
  if (!raised) return
  r.setColor('#ebffff', 44)
  r.rectFill(x + cut, y + h - 8, w - cut * 2, 4)
  r.setColor(INK, 108)
  r.rectFill(x + cut, y + 4, w - cut * 2, 5)
}

export function bevelMark(r: VectorRenderer, x: number, y: number, pitch: number, direction = 1): void {
  r.rectFill(x, y - pitch * 2.5, direction * pitch, pitch)
  r.rectFill(x, y + pitch * 1.5, direction * pitch, pitch)
  r.rectFill(x + direction * pitch, y - pitch * 1.5, direction * pitch, pitch * 3)
  r.rectFill(x + direction * pitch * 2, y - pitch / 2, direction * pitch, pitch)
}

export function selector(r: VectorRenderer, left: number, center: number, w: number, h: number,
  accent: string, well: number): void {
  const bottom = center - h / 2
  panel(r, left, bottom, w, h, RAIL, '#192e49')
  r.setColor(INK)
  steppedBox(r, left + 10, bottom + 10, well - 16, h - 20, 8)
  r.setColor(accent, 41)
  steppedBox(r, left + 14, bottom + 14, well - 24, h - 28, 6)
  // A pair of locator brackets and an illuminated latch.
  r.setColor(accent, 222)
  r.rectFill(left, bottom + 20, 6, h - 40)
  for (const side of [-1, 1]) {
    const x = left + well / 2 + 2 + side * (well / 2 - 18)
    const y = center + side * (h / 2 - 16)
    r.rectFill(x, y, -side * 16, -side * 4)
    r.rectFill(x, y, -side * 4, -side * 16)
  }
  r.setColor(accent)
  bevelMark(r, left + w - 32, center, 5)
}

export function fasteners(r: VectorRenderer, x: number, y: number, w: number, h: number): void {
  for (const dx of [16, w - 24]) for (const dy of [16, h - 24]) {
    r.setColor(INK)
    r.rectFill(x + dx - 2, y + dy - 2, 12, 12)
    r.setColor(RAIL)
    r.rectFill(x + dx, y + dy, 8, 8)
    r.setColor(FROST, 130)
    r.rectFill(x + dx, y + dy + 4, 4, 4)
  }
}

// A lower, one-step bezel for short controls and large repeated grids.
// Eight strips per button keep a full standings panel within one small batch.
export function slot(r: VectorRenderer, x: number, y: number, w: number, h: number, rim: string, face = PANEL): void {
  r.setColor(rim, 207)
  r.rectFill(x + 8, y, w - 16, h)
  r.rectFill(x, y + 8, 8, h - 16)
  r.rectFill(x + w - 8, y + 8, 8, h - 16)
  r.setColor(face)
  r.rectFill(x + 8, y + 4, w - 16, h - 8)
  r.rectFill(x + 4, y + 8, 4, h - 16)
  r.rectFill(x + w - 8, y + 8, 4, h - 16)
  r.setColor(FROST, 32)
  r.rectFill(x + 8, y + h - 8, w - 16, 4)
  r.setColor(INK, 96)
  r.rectFill(x + 8, y + 4, w - 16, 4)
}
