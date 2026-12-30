import type { CoreKind, FrameKind } from './core-types.ts'
import type { FlightPod, Echo, Well } from './flight-core.ts'
export type { FrameKind } from './core-types.ts'
const FRAMES: readonly FrameKind[] = ['lance', 'shear', 'relay']
export const FRAME_NAMES = {
  lance: '长枪', shear: '剪翼', relay: '星梭'
} as const
const FRAME_MOVES = {
  lance: '稳住瞄准，打出贯穿炮',
  shear: '横向切入，双翼交叉齐射',
  relay: '折返尾梭，释放震荡脉冲'
} as const
export const BUILD_GOLD = '#ffc47d'
export const BUILD_TEAL = '#77e8d5'
export const GUN_SIDE = 9
export function gunForward(level: number): number { return level === 3 ? 27 : 19 }
export const WING_PORT = { forward: 4, side: 23 }
export const LANCE_TIP = 29
export const RELAY_PORT = -12
export const ECHO_PORT = { forward: -4, side: 14 }
export const ECHO_DELAY = 0.32
export const GUARD_COOLDOWN = 8
export const SLIP_COOLDOWN = 3
export const SLIP_BANK_TIME = 0.42
export const FIELD_REPAIR_SECONDS = 5
export const FIELD_REPAIR_COST = 12
export const FAULT_CLUTCH_WINDOW = 1.5
export const FAULT_SURGE_DURATION = 5.5
export const FAULT_OVERDRIVE_FIRE_SCALE = 1.35
export const FAULT_OVERDRIVE_DAMAGE_BONUS = 0.25
export const FAULT_OVERDRIVE_SPEED_SCALE = 1.12
type FaultKind = 'fire' | 'armor' | 'mod'
interface Fault {
  kind: FaultKind
  name: string
  remaining: number
  collected: number
  intactPlate: boolean
}

const REFIT_COSTS: readonly number[] = [8, 32, 64]

export const FLIGHT_MODS = {
  echo: { name: '回声翼', color: BUILD_GOLD, level: 1 },
  split: { name: '分裂回声', color: BUILD_GOLD, level: 2 },
  hunt: { name: '追猎回声', color: BUILD_GOLD, level: 2 },
  guard: { name: '护盾翼', color: BUILD_TEAL, level: 1 },
  recoil: { name: '反冲翼', color: BUILD_TEAL, level: 2 },
  phase: { name: '相位翼', color: BUILD_TEAL, level: 2 }
} as const
export type FlightMod = keyof typeof FLIGHT_MODS
const ECHO_MOVES = {
  lance: '稳瞄后沿原方向追射贯穿光束',
  shear: '横切后双翼再射原交叉点',
  relay: '折返时尾梭留在原地追射'
} as const
const SPLIT_MOVES = {
  lance: '双道贯穿，首击向外分叉',
  shear: '双翼交叉连射两轮，贯穿敌群',
  relay: '同时部署双尾梭，回收即齐射'
} as const
const GUARD_MOVES = {
  lance: '抵挡一次伤害，破盾打出重型贯穿炮',
  shear: '抵挡一次伤害，破盾向四周射出切刃',
  relay: '抵挡一次伤害，尾梭力场减速敌弹'
} as const

export class AirframeBuild {
  readonly starters: readonly FrameKind[]
  private readonly reverseModOrder: boolean
  frame: FrameKind | null = null
  mod: FlightMod | null = null
  private openingMod: 'echo' | 'guard' = 'echo'
  private salvageBank = 0
  private lostLevels = 0
  private wearIndex: number
  fault: Fault | null = null
  faultSurge = 0
  lastRepairClutch = false
  refittedThisSector = false
  readonly echoes: Echo[] = []
  core: CoreKind | null = null
  coreCooldown = 0
  dilation = 0
  well: Well | null = null
  mirrorVolleys = 0
  resonances = 0
  maneuvers = 0
  returns = 0
  secondPod: FlightPod | null = null
  echoVolleys = 0
  guardCharge = 0
  guardCooldown = 0
  fire = 0
  armor = 0
  plates = 0
  blocks = 0
  partKills = 0
  counter = false
  counterUsed = false
  slipCooldown = 0
  slipBankTime = 0
  slipSide = 0
  slipStreak = 0
  deflected = false
  repaired = false
  crystals = 0
  private readonly coreVolleys = new Set<number>()
  private openTurn = -1
  auxClock = 0
  muzzleFlash = 0
  cooldown = 0
  aimReference = NaN
  charge = 0
  side = 0
  motionX = 0
  motionY = 0
  foldSide = 0
  fold = 0
  crossX = 0
  crossY = 0
  pod: FlightPod | null = null

  constructor(seed: number, tutorial: boolean) {
    this.wearIndex = seed >>> 0
    const n = (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0) % 6
    const first = n % 3
    this.starters = tutorial ? ['lance', 'shear'] : [FRAMES[first], FRAMES[(first + 1 + Math.floor(n / 3)) % 3]]
    this.reverseModOrder = !tutorial && Boolean((Math.imul(seed, 0x9e3779b1) >>> 24) & 1)
  }

  // Losing a component costs its power, but never rewinds the refit price or slot.
  get installedLevels(): number {
    return this.fire + this.armor + (this.mod ? FLIGHT_MODS[this.mod].level : 0)
  }

  get refits(): number { return this.installedLevels + this.lostLevels }
  get activeFire(): number { return this.fire - Number(this.fault?.kind === 'fire') }
  get activeMod(): FlightMod | null { return this.fault?.kind === 'mod' ? null : this.mod }
  get faultOverdrive(): boolean { return Boolean(this.fault) || this.faultSurge > 0 }

  get nextFault(): Pick<Fault, 'kind' | 'name'> | null {
    const available: FaultKind[] = []
    if (this.fire) available.push('fire')
    if (this.mod) available.push('mod')
    if (this.armor) available.push('armor')
    if (!available.length) return null
    const kind = available[this.wearIndex % available.length]
    const name = kind === 'fire' ? '副炮' : kind === 'armor' ? '装甲' : FLIGHT_MODS[this.mod!].name
    return { kind, name }
  }

  startFault(): void {
    if (this.fault) return
    const next = this.nextFault
    if (!next) return
    this.wearIndex++
    const { kind, name } = next
    const intactPlate = kind === 'armor' && this.plates === this.armor
    this.fault = { kind, name, remaining: FIELD_REPAIR_SECONDS, collected: 0, intactPlate }
    if (intactPlate) this.plates--
    if (kind === 'mod') { this.echoes.length = 0; this.secondPod = null }
    if (kind === 'fire') this.fold = this.muzzleFlash = 0
  }

  collectRepairFragment(): boolean {
    if (!this.fault) return false
    this.fault.collected++
    if (this.fault.collected < FIELD_REPAIR_COST) return false
    const clutch = this.fault.remaining <= FAULT_CLUTCH_WINDOW
    this.lastRepairClutch = clutch
    if (this.fault.intactPlate) this.plates++
    this.fault = null
    if (clutch) {
      this.faultSurge = FAULT_SURGE_DURATION
      if (this.guardCapacity > 0) {
        this.guardCooldown = 0
        this.guardCharge = this.guardCapacity
      }
    }
    return true
  }

  tickFault(dt: number): boolean {
    const fault = this.fault
    if (!fault) return false
    fault.remaining -= dt
    if (fault.remaining > 1e-9) return false
    const previous = this.installedLevels
    if (fault.kind === 'fire') this.fire--
    else if (fault.kind === 'armor') {
      this.armor--
      this.plates = Math.min(this.plates, this.armor)
    } else {
      this.mod = null
      this.guardCooldown = this.guardCharge = 0
    }
    this.lostLevels += previous - this.installedLevels
    this.fault = null
    return true
  }

  get salvage(): number { return this.salvageBank }
  get refitCost(): number { return REFIT_COSTS[this.refits] ?? 0 }
  get canRefit(): boolean { return !this.fault && !this.refittedThisSector && this.refitCost > 0 && this.salvage >= this.refitCost }

  collectSalvage(): void {
    if (this.refitCost > 0) this.salvageBank++
  }

  refit(index: number): boolean {
    const cost = this.refitCost
    if (!this.canRefit || !this.install(index)) return false
    this.refittedThisSector = true
    this.salvageBank = this.refitCost > 0 ? this.salvageBank - cost : 0
    return true
  }

  offeredMod(index = 2): FlightMod | null {
    if (index !== 2 && index !== 3) return null
    if (!this.frame || this.refits >= REFIT_COSTS.length) return null
    if (this.mod === 'echo') return index === 2 ? 'split' : 'hunt'
    if (this.mod === 'guard') return index === 2 ? 'recoil' : 'phase'
    // Keep the seeded recommendation first, but always offer both paths.
    const preferred = (this.refits === 1) === (index === 2)
    return preferred ? this.openingMod : this.openingMod === 'echo' ? 'guard' : 'echo'
  }

  install(index: number): boolean {
    if (this.refits >= REFIT_COSTS.length) return false
    if (index === 2 || index === 3) {
      const mod = this.offeredMod(index)
      if (!mod) return false
      this.mod = mod
      if (mod === 'guard') this.guardCharge = this.guardCapacity
      if (mod === 'recoil') this.guardCharge = Math.min(this.guardCharge, this.guardCapacity)
      return true
    }
    if (index !== 0 && index !== 1) return false
    if (!this.frame) {
      this.frame = this.starters[index]
      this.openingMod = (index === 0) !== this.reverseModOrder ? 'echo' : 'guard'
    }
    if (index === 0) this.fire++
    else {
      this.armor++
      this.plates++
    }
    return true
  }

  card(index: number): readonly [string, string] {
    if (index === 2 || index === 3) {
      const mod = this.offeredMod(index)
      if (!mod || !this.frame) return ['', '']
      const details = {
        echo: ECHO_MOVES[this.frame],
        split: SPLIT_MOVES[this.frame],
        hunt: this.frame === 'shear' ? '双翼追射重新锁敌，总伤害翻倍' : '追射时重新锁定，单发回声伤害翻倍',
        guard: GUARD_MOVES[this.frame],
        recoil: '护盾破裂时触发机架反击',
        phase: '擦弹反击立即充满护盾，无视冷却'
      }
      return [FLIGHT_MODS[mod].name, details[mod]]
    }
    if (!this.frame) {
      const frame = this.starters[index]
      const system = index === 0 ? '齐射伤害 +25%' : '抵挡 1 次伤害'
      return [FRAME_NAMES[frame] + ' · ' + system, FRAME_MOVES[frame]]
    }
    const mixed = index === 0 ? this.fire === 0 && this.armor > 0 : this.armor === 0 && this.fire > 0
    const counter = mixed ? ' · 本区首次挡伤充能反击' : ''
    if (index === 0) {
      const level = this.fire + 1
      const terminal = { lance: '双重贯穿', shear: '回旋切割', relay: '追踪尾梭' }
      const extra = level === 3 ? ' · ' + terminal[this.frame] : counter
      return ['火控 ' + ['I','II','III'][level-1],
        `齐射伤害 +${level * 25}%${extra}`]
    }
    const level = this.armor + 1
    return ['装甲 ' + ['I','II','III'][level-1],
      '护甲 ' + this.plates + '/' + this.armor + ' → ' + (this.plates+1) + '/' + level +
      (level === 3 ? ' · 偏转来弹' : counter)]
  }

  modNote(index: number, canEvolve: boolean): string {
    const mod = this.offeredMod(index)
    if (!mod) return ''
    if (mod === 'hunt') return '延迟 0.32 秒 · 擦弹反击冷却减半'
    if (mod === 'split') return '延迟 0.32 秒 · 每道贯穿两敌'
    if (mod === 'recoil') return '冷却 8 秒后只需拾取 3 枚碎片'
    if (mod === 'phase') return '也可等 8 秒后拾取 6 枚碎片'
    const note = mod === 'echo' ? '延迟 0.32 秒' : '冷却 8 秒后拾 6 枚'
    if (!canEvolve || this.refits !== 1) return note
    return note + (mod === 'echo' ? ' · 进阶可选分裂或追猎' : ' · 进阶可选反冲或相位')
  }

  resetCoreFlight(): void {
    this.well = null
    this.mirrorVolleys = this.dilation = this.coreCooldown = 0
  }

  clearFlight(): void {
    this.charge = this.fold = this.side = this.auxClock = this.muzzleFlash = 0
    this.aimReference = NaN
    this.pod = this.secondPod = null
    this.resetCoreFlight()
    this.echoes.length = 0
    this.counter = false
    this.slipCooldown = this.slipBankTime = this.slipSide = this.slipStreak = 0
    this.faultSurge = 0
    this.lastRepairClutch = false
    this.cooldown = 0
  }

  get guardCapacity(): number {
    if (this.activeMod === 'guard' || this.activeMod === 'phase') return 6
    return this.activeMod === 'recoil' ? 3 : 0
  }

  get guardReady(): boolean {
    return this.guardCapacity > 0 && this.guardCharge === this.guardCapacity
  }

  collectGuardCrystal(): boolean {
    if (this.guardCooldown > 0 || this.guardCharge >= this.guardCapacity) return false
    this.guardCharge++
    return this.guardCharge === this.guardCapacity
  }

  spendGuard(): boolean {
    if (!this.guardReady) return false
    this.guardCharge = 0
    this.guardCooldown = GUARD_COOLDOWN
    this.blocks++
    if (this.mod === 'recoil') this.counter = true
    return true
  }

  get slipInterval(): number { return this.activeMod === 'hunt' ? SLIP_COOLDOWN / 2 : SLIP_COOLDOWN }

  rechargeOnSlip(): boolean {
    if (this.activeMod !== 'phase' || this.guardReady) return false
    this.guardCooldown = 0
    this.guardCharge = this.guardCapacity
    return true
  }

  modStatus(): string {
    if (!this.mod || !this.activeMod) return ''
    if (!this.guardCapacity) return this.mod === 'echo' ? '回声追射' : FLIGHT_MODS[this.mod].name
    if (this.guardCooldown > 0) return '护盾冷却 ' + Math.ceil(this.guardCooldown) + ' 秒'
    return this.guardCharge === this.guardCapacity ? '护盾就绪' : '护盾充能 ' + this.guardCharge + '/' + this.guardCapacity
  }

  nextSector(): void {
    this.clearFlight()
    this.refittedThisSector = false
    this.counterUsed = this.deflected = this.repaired = false
    this.resetRepairProgress()
  }

  resetRepairProgress(): void {
    this.crystals = 0
    this.openTurn = -1
    this.coreVolleys.clear()
  }

  private repair(): boolean {
    this.plates++
    this.repaired = true
    return true
  }

  collectCrystal(): boolean {
    if (this.fault?.kind === 'armor' || this.repaired || this.plates >= this.armor) return false
    this.crystals++
    return this.crystals >= 6 && this.repair()
  }

  hitOpenCore(turn: number, volley: number): boolean {
    if (this.fault?.kind === 'armor' || this.repaired || this.plates >= this.armor) return false
    if (this.openTurn !== turn) {
      this.coreVolleys.clear()
      this.openTurn = turn
    }
    this.coreVolleys.add(volley)
    return this.coreVolleys.size >= 3 && this.repair()
  }

  block(): boolean {
    if (!this.plates) return false
    this.plates--
    this.blocks++
    if (this.activeFire && !this.counterUsed) { this.counter = true; this.counterUsed = true }
    return true
  }
}
