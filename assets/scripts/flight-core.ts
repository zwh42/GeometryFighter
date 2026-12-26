import type { BossKind } from './boss-run.ts'
import type { Vector } from './simulation.ts'

// A core is a single interchangeable part. Every boss belongs to one family.
export const CORES = {
  hive:    { name: '蜂巢核心', color: '#ffcd68', effect: '定时放出追踪蜂机，尾梭也能发射' },
  gravity: { name: '引力核心', color: '#b79aff', effect: '命中聚拢敌群，长枪沿射线收束' },
  fission: { name: '裂变核心', color: '#ffae82', effect: '击破敌机或首领部件，向外分裂弹片' },
  prism:   { name: '棱镜核心', color: '#83efff', effect: '命中后向两侧折射穿透光束' },
  clock:   { name: '时空核心', color: '#8affce', effect: '擦过首领弹后，周围敌弹减速 2 秒' },
  mirror:  { name: '镜像核心', color: '#92bcff', effect: '幻影战机每三轮同步齐射一次' },
  web:     { name: '雷网核心', color: '#b0f6ff', effect: '命中传导电弧，剪翼多跳一次' }
} as const
export type CoreKind = keyof typeof CORES
export const CORE_FROM_BOSS: Record<BossKind, CoreKind> = {
  swarm: 'hive', siege: 'hive', fan: 'hive',
  vortex: 'gravity', cage: 'gravity', orbit: 'gravity',
  fission: 'fission', mine: 'fission', avalanche: 'fission', comet: 'fission',
  prism: 'prism', gate: 'prism', scissors: 'prism', scythe: 'prism',
  clock: 'clock', tide: 'clock', spiral: 'clock',
  mirror: 'mirror', twin: 'mirror', trace: 'mirror', lance: 'mirror',
  web: 'web', rail: 'web', rift: 'web'
}
export const WELL_RADIUS = 164
export const DILATION_RADIUS = 228
export const FIELD_RADIUS = 96
export const RECALL_RANGE = 24
export const RECALL_TIME = 3.5
export const MIRROR_OFFSET = 46

export interface FlightPod extends Vector { away: boolean; life: number }
export interface Echo extends Vector {
  heading: number
  delay: number
  damage: number
  second?: Vector
}
export interface Well extends Vector { angle: number; life: number }

// Saturated volleys keep their nominal damage. Spread narrows only when there
// are fewer physical lanes than requested. Never merge across volleys or owners.
export function availableLanes(live: number, requested: number, limit: number): number {
  const budget = live >= limit * 0.8 ? 1 : live >= limit * 0.6 ? Math.ceil(requested / 2) : requested
  return Math.max(0, Math.min(limit - live, budget))
}

export function mirrorPosition(player: Vector & { angle: number }, width: number, height: number): Vector {
  return {
    x: Math.min(width / 2 - 12, Math.max(12 - width / 2, player.x + Math.sin(player.angle) * MIRROR_OFFSET)),
    y: Math.min(height / 2 - 12, Math.max(12 - height / 2, player.y - Math.cos(player.angle) * MIRROR_OFFSET))
  }
}
