import { TOUCH } from './design-tokens.ts'

export type ControlScheme = 'auto' | 'single' | 'dual'

export interface TouchPoint {
  readonly id: number
  readonly x: number
  readonly y: number
}

export interface StickState {
  id: number
  active: boolean
  base: { x: number; y: number }
  knob: { x: number; y: number }
}

export interface TouchVectors {
  readonly move: { x: number; y: number }
  readonly aim: { x: number; y: number }
  readonly engaged: boolean
}

function makeStick(): StickState {
  return { id: -1, active: false, base: { x: 0, y: 0 }, knob: { x: 0, y: 0 } }
}

function vectorFor(stick: StickState, unitsPerPixel: number, output: { x: number; y: number }): void {
  output.x = 0
  output.y = 0
  if (!stick.active) return
  const dx = stick.knob.x - stick.base.x
  const dy = stick.knob.y - stick.base.y
  const magnitude = Math.hypot(dx, dy)
  if (magnitude < 0.0001) return
  const strength = Math.max(0, Math.min(1, (magnitude - TOUCH.deadZone * unitsPerPixel) / (TOUCH.responseSpan * unitsPerPixel)))
  output.x = dx / magnitude * strength
  output.y = dy / magnitude * strength
}

export class TouchControls {
  readonly left = makeStick()
  readonly right = makeStick()
  singleHanded = true
  unitsPerPixel = 1
  private scheme: ControlScheme = 'auto'
  private width = 0
  private height = 0
  private readonly result = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, engaged: false }

  setScheme(scheme: ControlScheme): void {
    if (scheme === this.scheme) return
    this.scheme = scheme
    this.release(this.left)
    this.release(this.right)
    this.updateHandedness()
  }

  resize(width: number, height: number, unitsPerPixel = 1): void {
    const nextUnitsPerPixel = Math.max(0.01, unitsPerPixel)
    if (width !== this.width || height !== this.height || nextUnitsPerPixel !== this.unitsPerPixel) {
      this.release(this.left)
      this.release(this.right)
    }
    this.width = width
    this.height = height
    this.unitsPerPixel = nextUnitsPerPixel
    this.updateHandedness()
  }

  start(point: TouchPoint): void {
    if ((this.left.active && this.left.id === point.id) || (this.right.active && this.right.id === point.id)) return
    if (this.singleHanded) {
      if (point.y < 0 && !this.left.active) this.activate(this.left, point)
    } else if (point.x < 0 && !this.left.active) {
      this.activate(this.left, point)
    } else if (point.x >= 0 && !this.right.active) {
      this.activate(this.right, point)
    }
  }

  move(point: TouchPoint): void {
    this.moveStick(this.left, point)
    if (!this.singleHanded) this.moveStick(this.right, point)
  }

  end(id: number): void {
    if (this.left.id === id) this.release(this.left)
    if (this.right.id === id) this.release(this.right)
  }

  /** The returned vectors are reused; copy their values when retaining a snapshot. */
  vectors(): TouchVectors {
    vectorFor(this.left, this.unitsPerPixel, this.result.move)
    vectorFor(this.right, this.unitsPerPixel, this.result.aim)
    this.result.engaged = this.left.active
    return this.result
  }

  private updateHandedness(): void {
    this.singleHanded = this.height >= this.width || this.scheme === 'single'
  }

  private activate(stick: StickState, point: TouchPoint): void {
    stick.id = point.id
    stick.active = true
    stick.base.x = point.x
    stick.base.y = point.y
    stick.knob.x = point.x
    stick.knob.y = point.y
  }

  private moveStick(stick: StickState, point: TouchPoint): void {
    if (!stick.active || stick.id !== point.id) return
    const dx = point.x - stick.base.x
    const dy = point.y - stick.base.y
    const magnitude = Math.hypot(dx, dy)
    if (magnitude < 0.0001) {
      stick.knob.x = stick.base.x
      stick.knob.y = stick.base.y
      return
    }
    const travel = TOUCH.travel * this.unitsPerPixel
    if (magnitude > travel) {
      stick.base.x = point.x - dx / magnitude * travel
      stick.base.y = point.y - dy / magnitude * travel
    }
    stick.knob.x = point.x
    stick.knob.y = point.y
  }

  private release(stick: StickState): void {
    stick.id = -1
    stick.active = false
    stick.knob.x = stick.base.x
    stick.knob.y = stick.base.y
  }
}
