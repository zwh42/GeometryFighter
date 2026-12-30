// Super-weapon supplies, auto-turrets, proximity mines, friendly singularities,
// and attack/collector escort drones extracted from GeometryWorld.

import type { BossRun } from './boss-run.ts'
import type { Vector } from './core-types.ts'
import { SUPER_EVENT_ART } from './design-tokens.ts'
import { angleDelta, clamp, length } from './simulation-math.ts'
import type {
  Ally,
  Bullet,
  DroneRole,
  Enemy,
  EnemyKind,
  FriendlySingularity,
  Geom,
  Mine,
  Player,
  SuperWeaponKind,
  Supply,
  Turret,
  WorldEvent,
  WorldEventKind
} from './simulation-types.ts'

export const HOMING_BURST_COUNT = 18
export const SUPPLY_HITS = 4
const SUPPLY_LIFE = 18
export const MAX_SUPPLIES = 1
const SUPPLY_EFFECTS: readonly SuperWeaponKind[] = [
  'turret', 'homing', 'mines', 'singularity', 'drone', 'overload', 'shield'
]
export const SUPPORT_GAP = 20
export const SUPER_DURATIONS: Readonly<Record<SuperWeaponKind, number>> = {
  turret: 10,
  homing: 4.5,
  mines: 12,
  singularity: 5.5,
  drone: 10,
  overload: 6.5,
  shield: 8
}
export const MINE_COUNT = 6
export const MINE_TRIGGER_RADIUS = 68
export const MINE_BLAST_RADIUS = 148
export const SINGULARITY_PULL_RADIUS = 290
const SUPPORT_MISSILE_SPEED = 700
const SUPPORT_MAX_BULLETS = 220

export interface SupportContext {
  readonly width: number
  readonly height: number
  readonly unitsPerPixel: number
  readonly player: Player
  readonly expedition: BossRun | null
  readonly enemies: Enemy[]
  readonly bullets: Bullet[]
  readonly supplies: Supply[]
  readonly allies: Ally[]
  readonly turrets: Turret[]
  readonly mines: Mine[]
  readonly singularities: FriendlySingularity[]
  readonly geoms: Geom[]
  readonly supplyBag: SuperWeaponKind[]
  lastSupplyEffect: SuperWeaponKind | null
  supportCooldown: number
  superTimer: number
  activeSuper: SuperWeaponKind | null
  missileTimer: number
  overloadTimer: number
  shieldCharges: number
  random(): number
  nearestEnemy(point: Vector): Enemy | null
  findBossTargetPoint(point: Vector): Vector | null
  collectGeom(geom: Geom, collectorX: number, collectorY: number): void
  killEnemy(enemy: Enemy, emitPresentation?: boolean, dropGeoms?: boolean, allowSplit?: boolean, impactAngle?: number): void
  triggerBlackholeSupernova(enemy: Enemy): void
  pushEvent(kind: WorldEventKind, x: number, y: number, color: string, amount: number, text: string, weight?: number, angle?: number, enemyKind?: EnemyKind): WorldEvent
}

export function spawnSupplyBeacon(ctx: SupportContext, x?: number, y?: number, effect?: SuperWeaponKind): Supply {
  let living = 0
  let deadSlot = -1
  let oldest: Supply | null = null
  for (let index = 0; index < ctx.supplies.length; index += 1) {
    const supply = ctx.supplies[index]
    if (supply.dead) {
      if (deadSlot < 0) deadSlot = index
      continue
    }
    living += 1
    if (!oldest || supply.age > oldest.age) oldest = supply
  }
  if (living >= MAX_SUPPLIES && oldest) return oldest
  const spawnX = x ?? (ctx.random() - 0.5) * Math.max(120, ctx.width - 136)
  const spawnY = y ?? (ctx.random() - 0.5) * Math.max(220, ctx.height - 210)
  const selectedEffect = effect ?? pickSuperWeapon(ctx)
  const supply: Supply = {
    x: spawnX,
    y: spawnY,
    radius: 22 * ctx.unitsPerPixel,
    health: SUPPLY_HITS,
    maxHealth: SUPPLY_HITS,
    effect: selectedEffect,
    spawnTimer: 0.6,
    age: 0,
    life: SUPPLY_LIFE,
    dead: false
  }
  if (deadSlot >= 0) ctx.supplies[deadSlot] = supply
  else ctx.supplies.push(supply)
  ctx.pushEvent('supply', supply.x, supply.y, SUPER_EVENT_ART[selectedEffect], supply.maxHealth, '超级补给接近')
  return supply
}

function pickSuperWeapon(ctx: SupportContext): SuperWeaponKind {
  if (ctx.supplyBag.length === 0) {
    ctx.supplyBag.push(...SUPPLY_EFFECTS)
    for (let index = ctx.supplyBag.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(ctx.random() * (index + 1))
      const effect = ctx.supplyBag[index]
      ctx.supplyBag[index] = ctx.supplyBag[swap]
      ctx.supplyBag[swap] = effect
    }
  }
  const last = ctx.supplyBag.length - 1
  if (ctx.supplyBag[last] === ctx.lastSupplyEffect) {
    const other = ctx.supplyBag.findIndex(effect => effect !== ctx.lastSupplyEffect)
    if (other >= 0) [ctx.supplyBag[last], ctx.supplyBag[other]] = [ctx.supplyBag[other], ctx.supplyBag[last]]
  }
  if (ctx.supplyBag.length === 3 && ctx.supplyBag[0] === ctx.supplyBag[1]) {
    [ctx.supplyBag[1], ctx.supplyBag[2]] = [ctx.supplyBag[2], ctx.supplyBag[1]]
  }
  const effect = ctx.supplyBag.pop() as SuperWeaponKind
  ctx.lastSupplyEffect = effect
  return effect
}

export function updateSupplyBeacons(ctx: SupportContext, dt: number): void {
  const player = ctx.player
  for (const supply of ctx.supplies) {
    if (supply.dead) continue
    supply.age += dt
    supply.spawnTimer = Math.max(0, supply.spawnTimer - dt)
    supply.life -= dt
    if (supply.life <= 0) {
      supply.dead = true
      ctx.supportCooldown = Math.max(ctx.supportCooldown, SUPPORT_GAP)
      continue
    }
    if (supply.spawnTimer <= 0 && player.alive) {
      const dx = player.x - supply.x
      const dy = player.y - supply.y
      const touchRadius = player.radius + supply.radius * 0.95
      if (dx * dx + dy * dy <= touchRadius * touchRadius) {
        collectSupplyBeacon(ctx, supply)
      }
    }
  }
}

export function collectSupplyBeacon(ctx: SupportContext, supply: Supply): void {
  if (supply.dead) return
  if (activateSuperWeaponSupport(ctx, supply.effect)) {
    supply.dead = true
  }
}

export function activateSuperWeaponSupport(ctx: SupportContext, effect: SuperWeaponKind): boolean {
  if (!ctx.player.alive || ctx.supportCooldown > 0 || ctx.superTimer > 0) return false
  endSuperWeaponSupport(ctx)
  ctx.activeSuper = effect
  ctx.superTimer = SUPER_DURATIONS[effect]
  ctx.supportCooldown = ctx.superTimer + SUPPORT_GAP
  for (const supply of ctx.supplies) supply.dead = true

  if (effect === 'turret') {
    ctx.turrets.push({
      x: ctx.player.x,
      y: ctx.player.y,
      angle: ctx.player.angle,
      life: SUPER_DURATIONS.turret,
      maxLife: SUPER_DURATIONS.turret,
      fireTimer: 0.08,
      target: null,
      dead: false
    })
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.turret, 1, '自动炮塔 · 10 秒')
    return true
  }

  if (effect === 'homing') {
    ctx.missileTimer = SUPER_DURATIONS.homing
    const replaced = Math.max(0, HOMING_BURST_COUNT - Math.max(0, SUPPORT_MAX_BULLETS - ctx.bullets.length))
    const firstReplacement = ctx.bullets.length - replaced
    const candidates = ctx.enemies.filter((e) => !e.dead && e.spawnTimer <= 0)
    for (let i = 0; i < HOMING_BURST_COUNT; i += 1) {
      const angle = i * Math.PI * 2 / HOMING_BURST_COUNT
      const dx = Math.cos(angle)
      const dy = Math.sin(angle)
      const target = candidates.length > 0 ? candidates[i % candidates.length] : null
      const shot: Bullet = {
        x: ctx.player.x + dx * 18 * ctx.unitsPerPixel,
        y: ctx.player.y + dy * 18 * ctx.unitsPerPixel,
        vx: dx * SUPPORT_MISSILE_SPEED,
        vy: dy * SUPPORT_MISSILE_SPEED,
        angle,
        life: 2.5,
        radius: 4.5 * ctx.unitsPerPixel,
        kind: 'missile',
        source: 'player',
        target
      }
      if (i < replaced) ctx.bullets[firstReplacement + i] = shot
      else ctx.bullets.push(shot)
    }
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.homing, 1, '追踪弹群')
    return true
  }

  if (effect === 'mines') {
    for (let i = 0; i < MINE_COUNT; i += 1) {
      const angle = i * Math.PI * 2 / MINE_COUNT + ctx.player.angle
      ctx.mines.push({
        x: ctx.player.x + Math.cos(angle) * 26 * ctx.unitsPerPixel,
        y: ctx.player.y + Math.sin(angle) * 26 * ctx.unitsPerPixel,
        vx: Math.cos(angle) * 180,
        vy: Math.sin(angle) * 180,
        radius: 12 * ctx.unitsPerPixel,
        triggerRadius: MINE_TRIGGER_RADIUS * ctx.unitsPerPixel,
        blastRadius: MINE_BLAST_RADIUS * ctx.unitsPerPixel,
        armTimer: 0.28,
        life: SUPER_DURATIONS.mines,
        maxLife: SUPER_DURATIONS.mines,
        phase: i * 1.1,
        chainDelay: 0,
        dead: false
      })
    }
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.mines, 1, '感应地雷')
    return true
  }

  if (effect === 'singularity') {
    const dirX = Math.cos(ctx.player.angle)
    const dirY = Math.sin(ctx.player.angle)
    ctx.singularities.push({
      x: clamp(ctx.player.x + dirX * 42 * ctx.unitsPerPixel, -ctx.width * 0.42, ctx.width * 0.42),
      y: clamp(ctx.player.y + dirY * 42 * ctx.unitsPerPixel, -ctx.height * 0.42, ctx.height * 0.42),
      vx: dirX * 260,
      vy: dirY * 260,
      radius: 24 * ctx.unitsPerPixel,
      pullRadius: SINGULARITY_PULL_RADIUS * ctx.unitsPerPixel,
      life: SUPER_DURATIONS.singularity,
      maxLife: SUPER_DURATIONS.singularity,
      devoured: 0,
      angle: 0,
      dead: false
    })
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.singularity, 1, '奇点部署')
    return true
  }

  if (effect === 'drone') {
    spawnSupportDrones(ctx)
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.drone, 1, '双无人机支援')
    return true
  }

  if (effect === 'overload') {
    ctx.overloadTimer = SUPER_DURATIONS.overload
    ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.overload, 1, '武器超载')
    return true
  }

  ctx.shieldCharges = 1
  ctx.pushEvent('super', ctx.player.x, ctx.player.y, SUPER_EVENT_ART.shield, 1, '电弧护盾 · 8 秒')
  return true
}

export function endSuperWeaponSupport(ctx: SupportContext): void {
  ctx.activeSuper = null
  ctx.superTimer = 0
  ctx.missileTimer = ctx.overloadTimer = ctx.shieldCharges = 0
  // Preserve rescued sector-long companions (life === Infinity) when temporary super drones end.
  let kept = 0
  for (let i = 0; i < ctx.allies.length; i += 1) {
    if (!Number.isFinite(ctx.allies[i].life)) ctx.allies[kept++] = ctx.allies[i]
  }
  ctx.allies.length = kept
  ctx.turrets.length = 0
  ctx.mines.length = 0
  ctx.singularities.length = 0
}

function spawnSupportDrones(ctx: SupportContext): void {
  let kept = 0
  for (let i = 0; i < ctx.allies.length; i += 1) {
    if (!Number.isFinite(ctx.allies[i].life)) ctx.allies[kept++] = ctx.allies[i]
  }
  ctx.allies.length = kept
  const roles: readonly DroneRole[] = ['attack', 'collector']
  for (let index = 0; index < roles.length; index += 1) {
    const phase = index * Math.PI
    ctx.allies.push({
      role: roles[index],
      x: ctx.player.x + Math.cos(phase) * 44 * ctx.unitsPerPixel,
      y: ctx.player.y + Math.sin(phase) * 44 * ctx.unitsPerPixel,
      angle: ctx.player.angle,
      phase,
      life: SUPER_DURATIONS.drone,
      fireTimer: 0.08,
      target: null
    })
  }
}

export function updateAllyUnits(ctx: SupportContext, dt: number): void {
  const halfW = ctx.width * 0.5 - 20
  const halfH = ctx.height * 0.5 - 20
  for (let index = 0; index < ctx.allies.length; index += 1) {
    const ally = ctx.allies[index]
    ally.life -= dt
    if (ally.life <= 0) continue

    if (ally.role === 'collector') {
      let nearestGeom: Geom | null = null
      let bestDistSq = Number.POSITIVE_INFINITY
      for (const geom of ctx.geoms) {
        if (geom.dead) continue
        const dx = geom.x - ally.x
        const dy = geom.y - ally.y
        const dSq = dx * dx + dy * dy
        if (dSq < bestDistSq) {
          bestDistSq = dSq
          nearestGeom = geom
        }
      }
      if (nearestGeom) {
        const dx = nearestGeom.x - ally.x
        const dy = nearestGeom.y - ally.y
        const dist = Math.max(1, length(dx, dy))
        const stepDist = Math.min(dist, 560 * dt)
        ally.x = clamp(ally.x + dx / dist * stepDist, -halfW, halfW)
        ally.y = clamp(ally.y + dy / dist * stepDist, -halfH, halfH)
        ally.angle = Math.atan2(dy, dx)
      } else {
        ally.phase += dt * 2.2
        const orbit = 52 * ctx.unitsPerPixel
        const tx = ctx.player.x + Math.cos(ally.phase) * orbit
        const ty = ctx.player.y + Math.sin(ally.phase) * orbit
        const follow = clamp(dt * 8, 0, 1)
        ally.x += (tx - ally.x) * follow
        ally.y += (ty - ally.y) * follow
        ally.angle = ally.phase + Math.PI * 0.5
      }
      const vacuumSq = (32 * ctx.unitsPerPixel) ** 2
      for (const geom of ctx.geoms) {
        if (geom.dead) continue
        const dx = geom.x - ally.x
        const dy = geom.y - ally.y
        if (dx * dx + dy * dy <= vacuumSq) ctx.collectGeom(geom, ally.x, ally.y)
      }
      continue
    }

    ally.phase += dt * 2.4
    const orbit = 42 * ctx.unitsPerPixel
    const targetX = ctx.player.x + Math.cos(ally.phase) * orbit
    const targetY = ctx.player.y + Math.sin(ally.phase) * orbit
    const follow = clamp(dt * 9, 0, 1)
    ally.x += (targetX - ally.x) * follow
    ally.y += (targetY - ally.y) * follow
    ally.fireTimer -= dt
    if (ctx.expedition?.boss) ally.target = null
    else if (!ally.target || ally.target.dead || ally.target.spawnTimer > 0) ally.target = ctx.nearestEnemy(ally)
    const target = ally.target ?? ctx.findBossTargetPoint(ally)
    ally.angle = target ? Math.atan2(target.y - ally.y, target.x - ally.x) : ctx.player.angle
    if (target && ally.fireTimer <= 0) {
      spawnAllyBullet(ctx, ally.x, ally.y, ally.angle, 0)
      ally.fireTimer = 0.16
    }
  }
}

export function spawnAllyBullet(ctx: SupportContext, x: number, y: number, angle: number, lateralOffset: number): void {
  if (ctx.bullets.length >= SUPPORT_MAX_BULLETS) return
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const sx = -dy * lateralOffset
  const sy = dx * lateralOffset
  ctx.bullets.push({
    x: x + dx * 14 * ctx.unitsPerPixel + sx,
    y: y + dy * 14 * ctx.unitsPerPixel + sy,
    vx: dx * 920,
    vy: dy * 920,
    angle,
    life: 1.25,
    radius: 3.1 * ctx.unitsPerPixel,
    kind: 'bullet',
    source: 'ally',
    target: null
  })
}

export function updateTurretUnits(ctx: SupportContext, dt: number): void {
  for (const turret of ctx.turrets) {
    if (turret.dead) continue
    turret.life -= dt
    if (turret.life <= 0) {
      turret.dead = true
      continue
    }
    if (!turret.target || turret.target.dead || turret.target.spawnTimer > 0) turret.target = ctx.nearestEnemy(turret)
    if (turret.target) {
      const desired = Math.atan2(turret.target.y - turret.y, turret.target.x - turret.x)
      turret.angle += angleDelta(turret.angle, desired) * -Math.expm1(-dt * 16)
      turret.fireTimer -= dt
      if (turret.fireTimer <= 0) {
        const offset = 5.5 * ctx.unitsPerPixel
        spawnAllyBullet(ctx, turret.x, turret.y, turret.angle, offset)
        spawnAllyBullet(ctx, turret.x, turret.y, turret.angle, -offset)
        turret.fireTimer = 0.115
      }
    } else {
      turret.angle += dt * 1.4
    }
  }
}

export function updateMineUnits(ctx: SupportContext, dt: number): void {
  if (!ctx.mines.length) return
  const halfW = ctx.width * 0.5 - 26
  const halfH = ctx.height * 0.5 - 26
  const drag = Math.exp(-5.5 * dt)
  for (const mine of ctx.mines) {
    if (mine.dead) continue
    mine.phase += dt * 6
    mine.life -= dt
    if (mine.life <= 0) {
      detonateMine(ctx, mine)
      continue
    }
    mine.vx *= drag
    mine.vy *= drag
    mine.x = clamp(mine.x + mine.vx * dt, -halfW, halfW)
    mine.y = clamp(mine.y + mine.vy * dt, -halfH, halfH)
    if (mine.chainDelay > 0) {
      mine.chainDelay -= dt
      if (mine.chainDelay <= 0) detonateMine(ctx, mine)
      continue
    }
    if (mine.armTimer > 0) {
      mine.armTimer = Math.max(0, mine.armTimer - dt)
      continue
    }
    const triggerSq = mine.triggerRadius * mine.triggerRadius
    for (const enemy of ctx.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      const dx = enemy.x - mine.x
      const dy = enemy.y - mine.y
      if (dx * dx + dy * dy <= triggerSq) {
        detonateMine(ctx, mine)
        break
      }
    }
  }
}

function detonateMine(ctx: SupportContext, mine: Mine): void {
  if (mine.dead) return
  mine.dead = true
  const blastSq = mine.blastRadius * mine.blastRadius
  let killed = 0
  for (const enemy of ctx.enemies) {
    if (enemy.dead) continue
    const dx = enemy.x - mine.x
    const dy = enemy.y - mine.y
    if (dx * dx + dy * dy <= blastSq) {
      const wasBlackhole = enemy.kind === 'blackhole'
      ctx.killEnemy(enemy, true, true, false)
      if (wasBlackhole) ctx.triggerBlackholeSupernova(enemy)
      killed += 1
    }
  }
  const chainSq = (mine.blastRadius * 1.15) ** 2
  for (const other of ctx.mines) {
    if (other.dead || other.chainDelay > 0) continue
    const dx = other.x - mine.x
    const dy = other.y - mine.y
    if (dx * dx + dy * dy <= chainSq) other.chainDelay = 0.08
  }
  ctx.pushEvent('mine', mine.x, mine.y, SUPER_EVENT_ART.mines, killed, killed >= 4 ? `地雷 ×${killed}！` : '', Math.min(120, 56 + killed * 6))
}

export function updateSingularityUnits(ctx: SupportContext, dt: number): void {
  if (!ctx.singularities.length) return
  const halfW = ctx.width * 0.5 - 36
  const halfH = ctx.height * 0.5 - 36
  const drag = Math.exp(-3.4 * dt)
  for (const hole of ctx.singularities) {
    if (hole.dead) continue
    hole.angle += dt * 4.2
    hole.vx *= drag
    hole.vy *= drag
    hole.x = clamp(hole.x + hole.vx * dt, -halfW, halfW)
    hole.y = clamp(hole.y + hole.vy * dt, -halfH, halfH)
    hole.life -= dt
    const pullRange = hole.pullRadius
    const pullRangeSq = pullRange * pullRange
    const crushRadius = hole.radius * 1.15
    for (const enemy of ctx.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue
      const dx = hole.x - enemy.x
      const dy = hole.y - enemy.y
      const distSq = dx * dx + dy * dy
      if (distSq > pullRangeSq) continue
      const dist = Math.max(10, Math.sqrt(distSq))
      const force = 42000 / (dist + 22)
      enemy.vx += dx / dist * force * dt
      enemy.vy += dy / dist * force * dt
      if (dist <= crushRadius + enemy.radius * 0.5) {
        ctx.killEnemy(enemy, true, true, false)
        hole.devoured += 1
        hole.radius = Math.min(44 * ctx.unitsPerPixel, hole.radius + 0.85 * ctx.unitsPerPixel)
      }
    }
    if (hole.life <= 0) {
      hole.dead = true
      const collapseRadiusSq = (165 * ctx.unitsPerPixel) ** 2
      for (const enemy of ctx.enemies) {
        if (enemy.dead) continue
        const dx = enemy.x - hole.x
        const dy = enemy.y - hole.y
        if (dx * dx + dy * dy <= collapseRadiusSq) ctx.killEnemy(enemy, true, true, false)
      }
      ctx.pushEvent('singularity', hole.x, hole.y, SUPER_EVENT_ART.singularity, hole.devoured, hole.devoured >= 5 ? `奇点 ×${hole.devoured}！` : '', 110)
    }
  }
}
