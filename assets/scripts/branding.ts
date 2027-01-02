export const GAME_NAME = '新星裂隙'

type WordmarkContext = Pick<CanvasRenderingContext2D,
  'font' | 'textAlign' | 'textBaseline' | 'lineJoin' | 'lineWidth' | 'strokeStyle' | 'fillStyle' |
  'createLinearGradient' | 'strokeText' | 'fillText' | 'save' | 'restore'>

export function drawGameWordmark(target: unknown, font: string, x: number, y: number, width: number): boolean {
  const context = target as Partial<WordmarkContext>
  if (!context.createLinearGradient || !context.save || !context.restore) return false
  const ink = context as WordmarkContext
  ink.save()
  ink.font = font
  ink.textAlign = 'center'
  ink.textBaseline = 'middle'
  // Stepped enamel bands. Avoid a blurred shadow that would round off
  // the square terminals of the 12-dot display face.
  ink.lineJoin = 'miter'
  for (const [offset, weight, color] of [[10, 13, '#090d22'], [7, 8, '#3866ab'], [0, 7, '#111739']] as const) {
    ink.strokeStyle = color
    ink.lineWidth = weight
    ink.strokeText(GAME_NAME, x, y + offset, width)
  }
  const fill = ink.createLinearGradient(x, y - width / 9, x, y + width / 9)
  fill.addColorStop(0, '#ffffff')
  fill.addColorStop(0.42, '#ffffff')
  fill.addColorStop(0.42, '#c4faff')
  fill.addColorStop(0.60, '#c4faff')
  fill.addColorStop(0.60, '#55bdff')
  fill.addColorStop(0.85, '#55bdff')
  fill.addColorStop(0.85, '#78eaff')
  ink.fillStyle = fill
  ink.fillText(GAME_NAME, x, y, width)
  ink.restore()
  return true
}
