export const ARCADE_FONTS = {
  display: { family: 'Chakra Petch Bold Italic', source: 'fonts/ChakraPetch-BoldItalic.ttf' },
  body: { family: 'Pixelify Sans SemiBold', source: 'fonts/PixelifySans-SemiBold.ttf' },
  mono: { family: 'VT323', source: 'fonts/VT323-Regular.ttf' },
  chinese: { family: 'Noto Sans SC Game', source: 'fonts/NotoSansSC-Game-Bold.ttf' }
} as const

export type ArcadeFonts = Partial<Record<keyof typeof ARCADE_FONTS, string>>

export function fontFamily(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\w][\w -]{0,79}$/.test(value) && value !== 'sans-serif' ? value : undefined
}

export function containsHan(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]/u.test(text)
}

export function arcadeCanvasFont(size: number, family: string | undefined, mono = false, secondary?: string): string {
  const chinese = "'PingFang SC','Noto Sans CJK SC','Microsoft YaHei'"
  const emoji = "'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji'"
  const fallback = mono
    ? `'SF Mono',Menlo,Consolas,'Courier New',${chinese},monospace`
    : `${chinese},${emoji},sans-serif`
  const faces = [family, secondary].filter((name, index, list): name is string => Boolean(name) && list.indexOf(name) === index)
  return faces.length ? `${size}px ${faces.map(name => `"${name}"`).join(',')},${fallback}` : `700 ${size}px ${fallback}`
}
