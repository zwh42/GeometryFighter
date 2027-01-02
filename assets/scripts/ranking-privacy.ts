import { BAY, RAIL, fasteners, panel, slot } from './pixel-ui.ts'
import type { PlatformHost, PrivacyReply, TouchPoint } from './platform.ts'
import type { VectorRenderer } from './renderer.ts'
import { TextLabel } from './text-surface.ts'

const buttons = [
  { action: 'contract', text: '查看《用户隐私保护指引》', x: 0, y: -48, width: 548 },
  { action: 'disagree', text: '不同意', x: -142, y: -158, width: 256 },
  { action: 'agree', text: '同意', x: 142, y: -158, width: 256 }
] as const
const buttonHeight = 84

function buttonAt(point: TouchPoint) {
  return buttons.find(button => Math.abs(point.x - button.x) <= button.width / 2 && Math.abs(point.y - button.y) <= buttonHeight / 2)
}

// Created only when WeChat requests a decision. Its callbacks stay pending
// while the player reads the official policy or switches away from the game.
export class RankingPrivacyPrompt {
  readonly labels: TextLabel[] = []
  private readonly requests = new Map<PrivacyReply, boolean>()
  private press: { id: number; button: typeof buttons[number] } | null = null
  private readonly policyLink: TextLabel
  private readonly platform: PlatformHost

  constructor(platform: PlatformHost) {
    this.platform = platform
    this.label('好友排行榜', 0, 192, 600, 38)
    this.label('我们将使用你的微信朋友关系，展示你与同玩好友的\n昵称、头像、最高分和排名。你可以继续单独游戏。', 0, 81, 640, 25)
    const actions = buttons.map(button => this.label(button.text, button.x, button.y, button.width - 12, 28))
    this.policyLink = actions[0]
    this.policyLink.setColor('#42efff')
  }

  private label(text: string, x: number, y: number, width: number, fontSize: number): TextLabel {
    const lineHeight = fontSize + 12
    const label = new TextLabel({ width, height: lineHeight * text.split('\n').length, fontSize, lineHeight,
      align: 'center', outlineWidth: 0, monospace: false, fitText: true }, this.platform.createRaster)
    label.setText(text)
    label.x = x
    label.y = y
    this.labels.push(label)
    return label
  }

  get visible(): boolean { return this.requests.size > 0 }

  request(reply: PrivacyReply): void {
    if (!this.visible) this.policyLink.setText(buttons[0].text)
    if (!this.requests.has(reply)) this.requests.set(reply, false)
  }

  draw(renderer: VectorRenderer): void {
    renderer.begin()
    panel(renderer, -342, -258, 684, 516, RAIL, BAY)
    fasteners(renderer, -342, -258, 684, 516)
    for (const button of buttons) {
      slot(renderer, button.x - button.width / 2, button.y - buttonHeight / 2, button.width, buttonHeight, RAIL)
    }
    for (const label of this.labels) if (label.dirty) this.platform.rasterizeLabel(label)
  }

  didDraw(): void {
    for (const [reply, exposed] of this.requests) {
      if (exposed) continue
      this.requests.set(reply, true)
      reply({ event: 'exposureAuthorization' })
    }
  }

  touchStart(point: TouchPoint): void {
    if ([...this.requests.values()].includes(false)) return
    const button = buttonAt(point)
    this.press = button ? { id: point.id, button } : null
  }

  cancelTouch(): void { this.press = null }

  touchEnd(id: number, point?: TouchPoint): void {
    const press = this.press
    if (!press || press.id !== id) return
    this.press = null
    if (!point || buttonAt(point) !== press.button) return
    const action = press.button.action
    if (action === 'contract') {
      this.platform.openPrivacyContract?.(() => this.policyLink.setText('指引打开失败，点此重试'))
      return
    }
    const replies = [...this.requests.keys()]
    this.requests.clear()
    for (const reply of replies) reply({ event: action })
  }
}
