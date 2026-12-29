import type { PlatformHost, TouchPoint } from './platform.ts'
import type { VectorRenderer } from './renderer.ts'
import { TextLabel } from './text-surface.ts'
import { REVIVE_GRACE } from './simulation.ts'

const ACTION_Y = -64
const EXIT_Y = -180
const HALF_WIDTH = 255
const HALF_HEIGHT = 46

export type ReviveAction = 'watch' | 'settle'

function hit(point: TouchPoint): ReviveAction | undefined {
  if (Math.abs(point.x) > HALF_WIDTH) return
  if (Math.abs(point.y - ACTION_Y) <= HALF_HEIGHT) return 'watch'
  if (Math.abs(point.y - EXIT_Y) <= HALF_HEIGHT) return 'settle'
}

export class RevivePanel {
  readonly labels: TextLabel[] = []
  private press?: { id: number; action: ReviveAction }
  private readonly action: TextLabel
  private readonly exit: TextLabel
  private readonly score: TextLabel
  private readonly watchText: string
  private busy = false

  constructor(platform: PlatformHost) {
    const label = (text: string, y: number, size: number, color: string, monospace = false): TextLabel => {
      const lineHeight = size + 12
      const l = new TextLabel({ width: 564, height: lineHeight, lineHeight, fontSize: size,
        align: 'center', fitText: true, monospace, outlineWidth: 0 }, platform.createRaster)
      l.y = y
      l.setText(text)
      l.setColor(color)
      this.labels.push(l)
      return l
    }
    label('战机损毁', 188, 48, '#ffffff')
    this.score = label('', 122, 28, '#ffd17b', true)
    label('完整观看广告可满血复活一次 · 无敌 ' + REVIVE_GRACE + ' 秒', 51, 25, '#cbecf5')
    this.watchText = platform.touchFirst ? '看广告复活' : '看广告复活   V'
    this.action = label(this.watchText, ACTION_Y, 33, '#082130')
    this.exit = label(platform.touchFirst ? '直接结算' : '直接结算   Esc', EXIT_Y, 30, '#dcf7ff')
  }

  open(score: number, cleared: number): void {
    this.busy = false
    this.press = undefined
    this.score.setText('得分 ' + Math.floor(score) + '     首领击破 ' + cleared)
    this.action.setText(this.watchText)
    this.exit.visible = true
  }

  wait(): void {
    this.busy = true
    this.action.setText('等待广告结束…')
    this.exit.visible = false
  }

  cancelTouch(): void { this.press = undefined }

  touchStart(point: TouchPoint): void {
    const action = hit(point)
    if (action && !this.busy) this.press = { id: point.id, action }
  }

  touchEnd(id: number, release?: TouchPoint): ReviveAction | undefined {
    const press = this.press
    if (!press || press.id !== id) return
    this.cancelTouch()
    if (release && !this.busy && hit(release) === press.action) return press.action
  }

  draw(renderer: VectorRenderer, width: number, height: number): void {
    renderer.setBlendMode('alpha')
    renderer.setColor('#010914', 180)
    renderer.rectFill(-width / 2, -height / 2, width, height)
    renderer.setColor('#071a29', 247)
    renderer.rectFill(-303, -267, 606, 534)
    renderer.setWidth(2)
    renderer.setColor('#387689')
    renderer.rectStroke(-303, -267, 606, 534)
    renderer.setColor('#ff696f')
    for (const side of [-1, 1]) {
      renderer.rectFill(side * 203 - 51, 187, 102, 3)
      renderer.disc(side * 133, 188, 5, 6)
    }
    renderer.setColor('#43e9e4')
    renderer.rectFill(-HALF_WIDTH, ACTION_Y - HALF_HEIGHT, HALF_WIDTH * 2, HALF_HEIGHT * 2)
    if (!this.busy) {
      renderer.setColor('#6898ab')
      renderer.rectStroke(-HALF_WIDTH, EXIT_Y - HALF_HEIGHT, HALF_WIDTH * 2, HALF_HEIGHT * 2)
    }
  }
}
