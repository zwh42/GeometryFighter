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
  ink.lineJoin = 'round'

  const rim = ink.createLinearGradient(x - width / 2, y, x + width / 2, y)
  rim.addColorStop(0, '#42efff')
  rim.addColorStop(0.5, '#a6abff')
  rim.addColorStop(1, '#ff48ed')
  for (const [lineWidth, color] of [[18, 'rgba(122,118,255,0.16)'], [9, 'rgba(122,118,255,0.32)'], [4, rim]] as const) {
    ink.lineWidth = lineWidth
    ink.strokeStyle = color
    ink.strokeText(GAME_NAME, x, y, width)
  }

  const fill = ink.createLinearGradient(x, y - width / 9, x, y + width / 9)
  fill.addColorStop(0, '#f4fdff')
  fill.addColorStop(0.45, '#c2eaff')
  fill.addColorStop(1, '#ad85fa')
  ink.fillStyle = fill
  ink.fillText(GAME_NAME, x, y, width)
  ink.restore()
  return true
}
