// World-event feedback translator: maps discrete simulation WorldEvents into
// particles, shockwaves, reactive grid impulses, camera shake/flash/chroma,
// haptics, HUD messages, and synthesized audio cues.

import type { BossKind } from './core-types.ts'
import { BUILD_GOLD, BUILD_TEAL } from './airframe.ts'
import { hexToRgb } from './color.ts'
import {
  COLORS,
  COMBAT_ART_SCALE,
  DEATH_COPY,
  ENEMY_ART_RADIUS,
  LIGHTNING_ART,
  MUTATED_ART,
  REPULSAR_SHIELD_ART,
  SUPER_EVENT_ART
} from './design-tokens.ts'
import type { FireworkEffects } from './effects.ts'
import { CORES } from './flight-core.ts'
import type { PlatformHost } from './platform.ts'
import { GRID_SPACING, type GridBounds, type ReactiveGridLattice } from './presentation.ts'
import type { GeometryWorld, WorldEvent } from './simulation.ts'
import { IMPACT } from './sound-bank.ts'
import type { Synth } from './synth.ts'

export interface FeedbackContext {
  readonly world: GeometryWorld
  readonly effects: FireworkEffects
  readonly gridLattice: ReactiveGridLattice
  readonly gridLayout: GridBounds
  readonly synth: Synth
  readonly platform: PlatformHost
  readonly unitsPerCssPixel: number
  readonly qualityTier: number
  shakeIntensity: number
  flashIntensity: number
  chromaIntensity: number
  borderPulse: number
  cameraZoom: number
  hudClock: number
  hullWarningAt: number
  hullWarningY: number | null
  addShake(amount: number): void
  showMessage(text: string, color: string, duration: number): void
}

export function dispatchWorldEvents(ctx: FeedbackContext, events: readonly WorldEvent[]): void {
  // One audible accent per burst. Preserve every visual event and keep player
  // feedback independent of the number of kills or pickups in this frame.
  const boss = ctx.world.expedition?.boss
  let defeated: BossKind | undefined
  const stereoScale = 1.28 / Math.max(1, ctx.world.width)
  let impact = -1
  let critical = false
  let impactPan = 0
  let blastPan = 0
  let largestKill = 0
  let blast: 'supernova' | 'singularity' | undefined
  let streak = 0
  let bossCue: 'part' | 'exposed' | 'phase' | 'victory' | undefined

  for (const event of events) {
    const pan = event.x * stereoScale
    // A lethal round only emits a kill. Include its contact sound, but
    // keep one dominant impact and its location across the whole volley.
    if (event.kind === 'pierce' || (event.kind === 'hit' && event.amount !== 0) ||
      (event.kind === 'kill' && event.surface)) {
      const surface = event.kind === 'pierce' ? IMPACT.pierce : IMPACT[event.surface ?? 'hull']
      if (surface > impact) { impact = surface; impactPan = pan }
      if (event.kind === 'pierce') continue
      critical ||= !!event.critical
      ctx.effects.marks.strike(event.x, event.y, !!event.critical)
    }
    if (event.kind === 'boss_latch') {
      if (boss?.latched) ctx.synth.cue('latchBeam', 0, pan)
    } else if (event.kind === 'pulse_ready') {
      ctx.synth.cue('ready')
      ctx.hudClock = 0
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 230,
        life: 0.24, strength: 6, color: event.color, bandWidth: 5 })
    } else if (event.kind === 'critical') {
      ctx.hudClock = 0
      ctx.synth.cue('lastChance')
      ctx.borderPulse = 1
    } else if (event.kind === 'pulse') {
      const rescue = event.amount === 2
      ctx.hudClock = 0
      ctx.synth.cue('pulse', rescue ? 1 : 0, pan)
      ctx.platform.vibrateSuperWeapon?.()
      ctx.effects.spawnFlare(event.x, event.y, 92, event.color, 0.18, 1.21)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
        count: ctx.qualityTier ? 42 : 20, minSpeed: 320, maxSpeed: 820, duration: 0.32, width: 3.2 })
      const rgb = hexToRgb(event.color)
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 440, 720, rgb.r, rgb.g, rgb.b, 0.78)
      ctx.addShake(rescue ? 8 : 4)
      if (rescue) ctx.showMessage(event.text, event.color, 0.82)
    } else if (event.kind === 'gem') {
      ctx.synth.cue('crystal', ctx.world.drive.chimeStep - 1, pan)
      ctx.effects.spawnFlare(event.x, event.y, 18, event.color, 0.085, 0.52)
      ctx.effects.spawnPopup(event.x, event.y + 32, '+' + event.amount, event.color, 0.88, 0.38)
    } else if (event.kind === 'graze' || event.kind === 'absorb' || event.kind === 'polarity') {
      ctx.hudClock = 0
      const flip = event.kind === 'polarity'
      const skim = event.kind === 'graze'
      if (skim) ctx.synth.cue('graze', event.amount - 1, -Math.cos(event.angle ?? 0) * 0.66)
      else ctx.synth.cue(flip ? 'flip' : 'absorb', flip ? event.amount : 0, pan)
      if (!flip) ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
        count: skim ? 7 : 11, minSpeed: 110, maxSpeed: 370, duration: 0.16, width: 2.5,
        angle: skim ? event.angle : undefined, spread: skim ? 0.46 : undefined })
      ctx.effects.spawnFlare(event.x, event.y, flip ? 15 : 29, event.color, 0.1, 0.64)
      if (skim && event.amount === 2) ctx.cameraZoom = Math.max(1.026, ctx.cameraZoom)
    } else if (event.kind === 'flight_target' || event.kind === 'gate_pass' || event.kind === 'flight_reward') {
      ctx.hudClock = 0
      const done = event.kind === 'flight_reward'
      ctx.synth.cue(done ? 'powerUp' : event.kind === 'gate_pass' ? 'pickup' : 'wave', 0, pan)
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: 16, speed: done ? 510 : 265,
        life: 0.38, strength: done ? 24 : 11, color: event.color, bandWidth: 9
      })
      if (done) {
        ctx.effects.spawnFirework({
          x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
          count: 25, minSpeed: 145, maxSpeed: 412, duration: 0.48, width: 3
        })
        if (!event.amount) ctx.showMessage(event.text, event.color, 1.2)
      }
    } else if (event.kind === 'resonance') {
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: 25, speed: 180, life: 0.32,
        strength: 15, color: event.color, bandWidth: 5
      })
    } else if (event.kind === 'core_trigger' && event.core) {
      ctx.synth.cue(event.core, 0, pan)
    } else if (event.kind === 'boost') {
      ctx.synth.cue('boost', 0, pan * 0.5)
    } else if (event.kind === 'enemy_volley') {
      // A boss warning can clear an outgoing fan on this very frame.
      if (ctx.world.swarmShots.length) ctx.synth.cue('enemyVolley', 0, pan)
    } else if (event.kind === 'boss_lock') {
      if (boss?.phase === 'warning') ctx.synth.boss(boss.kind, 'lockOn', boss.phaseDuration, boss.enraged)
    } else if (event.kind === 'boss_strike') {
      if (boss?.phase === 'strike') ctx.synth.boss(boss.kind, 'strike', boss.phaseDuration, boss.enraged, pan)
    } else if (event.kind === 'shoot') {
      const angle = event.angle ?? ctx.world.player.angle
      const muzzle = 18 * ctx.unitsPerCssPixel
      const mx = event.x + Math.cos(angle) * muzzle
      const my = event.y + Math.sin(angle) * muzzle
      ctx.effects.spawnFirework({
        x: mx, y: my, color: COLORS.yellow, secondaryColor: COLORS.orange,
        count: 4, minSpeed: 90, maxSpeed: 230, duration: 0.09, width: 2.8, angle, spread: 1.1, bounce: false
      })
      ctx.effects.bursts.muzzle(mx, my, angle)
      ctx.effects.spawnFlare(mx, my, 14, COLORS.yellow, 0.05, 0.45)
      ctx.synth.shoot(event.amount, event.shotKind, pan * 0.45)
    } else if (event.kind === 'wall') {
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
        count: 5, minSpeed: 120, maxSpeed: 340, duration: 0.24, width: 3.0, angle: event.angle, spread: 1.6
      })
      const rgb = hexToRgb(event.color)
      ctx.gridLattice.kick(ctx.gridLayout, GRID_SPACING, event.x, event.y, 70, 95, rgb.r, rgb.g, rgb.b, 0.35)
    } else if (event.kind === 'hit') {
      const blocked = event.amount === 0
      ctx.effects.bursts.contact(event.x, event.y, event.angle)
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: blocked ? event.color : COLORS.white, secondaryColor: event.color,
        count: blocked ? 6 : event.critical ? 16 : 10, minSpeed: 120, maxSpeed: blocked ? 260 : 380, duration: 0.22,
        width: event.critical ? 5.12 : 3.2,
        angle: event.angle === undefined ? undefined : event.angle + Math.PI, spread: 1.4
      })
      ctx.effects.spawnFlare(event.x, event.y, blocked ? 14 : event.critical ? 32 : 20, event.color, 0.08, 0.65)
      if (blocked) ctx.synth.cue('block', 0, pan)
    } else if (event.kind === 'kill') {
      if (event.enemyKind === 'snake' && event.amount === 0) {
        ctx.effects.spawnShatter(event.x, event.y, 8, event.color, 5, 155)
        ctx.effects.spawnFlare(event.x, event.y, 18, COLORS.white, 0.08, 0.65)
        continue
      }
      const count = Math.floor((event.weight > 0 ? event.weight : 42) * 1.25)
      const rgb = hexToRgb(event.color)
      const radius = event.enemyKind ? ENEMY_ART_RADIUS[event.enemyKind] * COMBAT_ART_SCALE : 20
      ctx.effects.bursts.explode(event.x, event.y, Math.max(72, Math.min(138, radius * 3.9)))
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: event.color,
        count, minSpeed: 120, maxSpeed: 640 + count * 3.2, duration: 0.95 + Math.min(0.7, count * 0.005),
        width: 3.6, angle: event.angle, spread: 4.4
      })
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: COLORS.white, secondaryColor: event.color,
        count: Math.max(10, Math.floor(count * 0.28)), minSpeed: 280, maxSpeed: 840, duration: 0.42, width: event.critical ? 4.8 : 3.0
      })
      ctx.effects.spawnShatter(event.x, event.y, radius, event.color, count >= 70 ? 8 : 5, 240 + count * 1.8)
      ctx.effects.spawnFlare(event.x, event.y, Math.min(74, 30 + count * 0.42), event.color, 0.14, 1.15)
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: 6, speed: 360 + count * 2.0, life: 0.3,
        strength: Math.min(34, 16 + count * 0.2), color: event.color, bandWidth: 6.5
      })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 185 + count * 0.9, 320 + count * 3.8, rgb.r, rgb.g, rgb.b, 0.72)
      if (event.amount >= 500 || (event.amount > 0 && ctx.world.killChain >= 8)) {
        ctx.effects.spawnPopup(event.x, event.y + 8, `+${event.amount}`, event.color, event.amount >= 5000 ? 1.18 : 0.92, 0.72)
      }
      ctx.shakeIntensity = Math.max(ctx.shakeIntensity, Math.min(6.5, 1.8 + count * 0.045))
      ctx.chromaIntensity = Math.max(ctx.chromaIntensity, count >= 80 ? 0.012 : 0.004)
      if (count > largestKill) { largestKill = count; blastPan = pan }
    } else if (event.kind === 'supernova') {
      ctx.effects.bursts.explode(event.x, event.y, 216, true)
      const rgb = hexToRgb(COLORS.orange)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.orange, secondaryColor: COLORS.magenta, count: 190, minSpeed: 160, maxSpeed: 1080, duration: 1.55, width: 4.4 })
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 80, minSpeed: 280, maxSpeed: 940, duration: 0.95, width: 3.4 })
      ctx.effects.spawnFlare(event.x, event.y, 145, COLORS.white, 0.28, 1.65)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 960, life: 0.72, strength: 64, color: COLORS.white, bandWidth: 13 })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 660, life: 0.82, strength: 48, color: COLORS.orange, bandWidth: 11 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 440, 1050, rgb.r, rgb.g, rgb.b, 0.95)
      ctx.effects.spawnPopup(event.x, event.y + 16, '超新星爆发！', COLORS.gold, 1.35, 1.05)
      ctx.showMessage(event.text, COLORS.gold, 1.35)
      ctx.addShake(20)
      ctx.cameraZoom = 0.965
      ctx.flashIntensity = Math.max(ctx.flashIntensity, 0.6)
      ctx.chromaIntensity = Math.max(ctx.chromaIntensity, 0.026)
      ctx.borderPulse = 1
      blast = 'supernova'
    } else if (event.kind === 'build_fault' || event.kind === 'build_lost') {
      ctx.hudClock = 0
      const lost = event.kind === 'build_lost'
      if (lost) ctx.effects.spawnShatter(event.x, event.y, 28, event.color, 5, 175)
      ctx.effects.spawnFlare(event.x, event.y, 34, event.color, 0.14, 0.75)
      ctx.showMessage(event.text, event.color, 1.2)
      ctx.synth.cue(lost ? 'shieldBreak' : 'block')
    } else if (event.kind === 'fault_surge') {
      ctx.hudClock = 0
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: COLORS.gold, secondaryColor: COLORS.orange,
        count: 26, minSpeed: 120, maxSpeed: 390, duration: 0.45, width: 3.2, bounce: false
      })
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: 14, speed: 440, life: 0.4,
        strength: 22, color: COLORS.gold, bandWidth: 10
      })
      ctx.effects.spawnFlare(event.x, event.y, 52, COLORS.gold, 0.18, 1.05)
      if (event.text) ctx.showMessage(event.text, COLORS.gold, 1.15)
      ctx.synth.cue('powerUp', 0, pan)
    } else if (event.kind === 'rally') {
      ctx.hudClock = 0
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: 14, speed: 360, life: 0.34,
        strength: 18, color: COLORS.green, bandWidth: 9
      })
      ctx.effects.spawnFlare(event.x, event.y, 44, COLORS.green, 0.16, 0.95)
      if (event.text) ctx.showMessage(event.text, COLORS.green, 0.95)
      ctx.synth.cue('recharge', 0, pan)
    } else if (event.kind === 'build_refit') {
      const { x, y, color } = event
      const rgb = hexToRgb(color)
      ctx.effects.spawnFirework({
        x, y, color, secondaryColor: COLORS.white, count: 42 + event.amount * 10,
        minSpeed: 110, maxSpeed: 510, duration: 0.64, width: 3.6, bounce: false
      })
      ctx.effects.spawnFlare(x, y, 70 + event.amount * 10, color, 0.24, 1.2)
      ctx.effects.spawnShockwave({ x, y, radius: 12, speed: 410, life: 0.6, strength: 42, color, bandWidth: 18 })
      ctx.effects.spawnShockwave({ x, y, radius: 24, speed: 230, life: 0.42, strength: 18, color: COLORS.white, bandWidth: 8 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, x, y, 230, 510, rgb.r, rgb.g, rgb.b, 0.75)
      ctx.borderPulse = Math.max(ctx.borderPulse, 0.55)
      ctx.addShake(5)
      ctx.platform.vibrateSuperWeapon?.()
      ctx.synth.cue('refit', event.amount - 1)
    } else if (event.kind === 'build_shot') {
      const { x, y, color, angle } = event
      ctx.effects.spawnFirework({
        x, y, color, secondaryColor: COLORS.white, count: 6 + 3 * event.amount,
        minSpeed: 90, maxSpeed: 340, duration: 0.24, width: 2.9, angle, spread: 0.72, bounce: false
      })
      ctx.effects.spawnFlare(x, y, 26 + 8 * event.amount, color, 0.11, 0.95)
      const frame = ctx.world.build?.frame ?? 'lance'
      if (color === BUILD_GOLD) ctx.synth.cue('echo', frame === 'lance' ? 0 : frame === 'shear' ? 1 : 2, pan)
      else ctx.synth.cue(frame, 0, pan)
    } else if (event.kind === 'pickup') {
      ctx.platform.vibrateSuperWeapon?.()
      const rgb = hexToRgb(event.color)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 48, minSpeed: 130, maxSpeed: 540, duration: 0.75, width: 3.8 })
      ctx.effects.spawnFlare(event.x, event.y, 76, event.color, 0.18, 1.25)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 480, life: 0.45, strength: 32, color: event.color, bandWidth: 16 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 240, 480, rgb.r, rgb.g, rgb.b, 0.75)
      if (event.text) {
        ctx.effects.spawnPopup(event.x, event.y + 18, event.text, event.color, 1.12, 0.9)
        ctx.showMessage(event.text, event.color, 1.15)
      }
      ctx.addShake(7)
      ctx.synth.cue('pickup')
    } else if (event.kind === 'lightning') {
      const primaryHit = event.amount === 1
      const scale = ctx.unitsPerCssPixel
      if (event.amount <= 1 || ctx.qualityTier >= 1) {
        ctx.effects.spawnFirework({
          x: event.x, y: event.y, color: event.color, secondaryColor: primaryHit ? LIGHTNING_ART.primary.edge : COLORS.white,
          count: Math.max(4, Math.floor(event.weight * (ctx.qualityTier === 2 ? 1 : 0.6))),
          minSpeed: 110 * scale, maxSpeed: (primaryHit ? 295 : 160) * scale,
          duration: primaryHit ? 0.24 : 0.16, width: (primaryHit ? 3.2 : 2.2) * scale,
          angle: primaryHit ? event.angle : undefined, spread: 1.65, bounce: false
        })
        ctx.effects.spawnFlare(event.x, event.y, (primaryHit ? 34 : 12) * scale, event.color, primaryHit ? 0.12 : 0.07, 0.85)
      }
      if (primaryHit) {
        ctx.effects.spawnShockwave({
          x: event.x, y: event.y, radius: 7 * scale, speed: 170 * scale, life: 0.18,
          strength: 27, color: LIGHTNING_ART.primary.edge, bandWidth: 5 * scale
        })
        if (ctx.qualityTier >= 1) {
          const rgb = hexToRgb(event.color)
          ctx.gridLattice.kick(ctx.gridLayout, GRID_SPACING, event.x, event.y, 95, 130, rgb.r, rgb.g, rgb.b, 0.42)
        }
      }
      if (event.amount <= 1) ctx.synth.cue('lightning', 0, pan)
    } else if (event.kind === 'split') {
      ctx.effects.bursts.explode(event.x, event.y, 56)
      const sparkCount = ctx.qualityTier === 2 ? 18 : ctx.qualityTier === 1 ? 10 : 6
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: sparkCount, minSpeed: 160, maxSpeed: 480, duration: 0.34, width: 3.2 })
      ctx.effects.spawnFlare(event.x, event.y, 32, COLORS.gold, 0.09, 1.0)
      if (ctx.qualityTier >= 1) {
        const rgb = hexToRgb(event.color)
        ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 320, life: 0.24, strength: 18, color: event.color, bandWidth: 6 })
        ctx.gridLattice.kick(ctx.gridLayout, GRID_SPACING, event.x, event.y, 110, 180, rgb.r, rgb.g, rgb.b, 0.45)
      }
      ctx.synth.cue('split', 0, pan)
    } else if (event.kind === 'boss_part') {
      ctx.effects.bursts.explode(event.x, event.y, 132)
      const rgb = hexToRgb(event.color)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: 32, minSpeed: 160, maxSpeed: 480, duration: 0.45, width: 3.0 })
      ctx.effects.spawnShatter(event.x, event.y, 26, COLORS.gold, 8, 340)
      ctx.effects.spawnFlare(event.x, event.y, 76, COLORS.white, 0.16, 1.12)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 740, life: 0.54, strength: 48, color: COLORS.gold, bandWidth: 11 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 320, 780, rgb.r, rgb.g, rgb.b, 0.9)
      // The HUD already shows remaining parts. Keep the firing lane clear.
      if (!ctx.world.expedition?.boss && event.text) ctx.effects.spawnPopup(event.x, event.y + 16, event.text, COLORS.gold, 1.15, 0.95)
      ctx.addShake(8)
      ctx.chromaIntensity = Math.max(ctx.chromaIntensity, 0.009)
      bossCue ??= 'part'
    } else if (event.kind === 'boss_warning') {
      const rgb = hexToRgb(event.color)
      ctx.effects.spawnShockwave({ x: 0, y: 0, radius: 24, speed: 920, life: 0.65, strength: 44, color: event.color, bandWidth: 16 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, 0, 0, 360, 720, rgb.r, rgb.g, rgb.b, 0.85)
      const teachSkim = ctx.world.build?.frame && event.amount === 1
      const clock = ctx.world.build?.core === 'clock' && ctx.world.build.frame
      const warning = clock ? event.text + '\n横移擦过首领弹 · 敌弹减速 2 秒' :
        teachSkim ? event.text + '\n擦过首领弹可触发反击' : event.text
      if (warning) ctx.showMessage(warning, event.color, teachSkim || clock ? 2.65 : 1.85)
      ctx.addShake(9)
      ctx.borderPulse = 1
      if (event.bossKind) ctx.synth.boss(event.bossKind, 'warning')
      else ctx.synth.cue('warning')
    } else if (event.kind === 'slip_counter') {
      ctx.hudClock = 0
      if (event.amount >= 2) {
        ctx.effects.spawnShockwave({
          x: event.x, y: event.y, radius: 12, speed: 290, life: 0.28,
          strength: 14, color: BUILD_GOLD, bandWidth: 7
        })
        ctx.effects.spawnPopup(event.x, event.y + 16, `擦弹 ×${event.amount}`, BUILD_GOLD, 1.0, 0.75)
      }
      // Enter from the side the projectile crossed from, relative to the pilot.
      ctx.synth.cue('counter', 0, event.angle === undefined ? 0 : -Math.cos(event.angle) * 0.62)
    } else if (event.kind === 'boss_defeat') {
      ctx.effects.bursts.explode(event.x, event.y, 256, true)
      const rgb = hexToRgb(event.color)
      // The aerial salute continues after the last piece of hull burns out.
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: 165, minSpeed: 180, maxSpeed: 980, duration: 1.55, width: 4.6 })
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 95, minSpeed: 240, maxSpeed: 840, duration: 1.15, width: 3.6 })
      ctx.effects.spawnShatter(event.x, event.y, 38, event.color, 12, 380)
      ctx.effects.spawnFlare(event.x, event.y, 165, COLORS.white, 0.34, 1.75)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 18, speed: 1120, life: 0.78, strength: 68, color: COLORS.white, bandWidth: 16 })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 10, speed: 780, life: 0.9, strength: 52, color: event.color, bandWidth: 13 })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 6, speed: 520, life: 1.0, strength: 38, color: COLORS.gold, bandWidth: 11 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 520, 1200, rgb.r, rgb.g, rgb.b, 1.0)
      ctx.effects.spawnPopup(event.x, event.y + 20, `+${event.amount}`, COLORS.gold, 1.45, 1.25)
      const trial = ctx.world.build?.core && ctx.world.expedition?.cleared === 1 ? CORES[ctx.world.build.core] : null
      ctx.showMessage(trial ? event.text + ' · 装配' + trial.name + '\n' + trial.effect : `★ ${event.text} ★`, COLORS.gold, 2.0)
      ctx.addShake(22)
      ctx.cameraZoom = 0.958
      ctx.flashIntensity = Math.max(ctx.flashIntensity, 0.72)
      ctx.chromaIntensity = Math.max(ctx.chromaIntensity, 0.028)
      ctx.borderPulse = 1
      defeated = event.bossKind
      bossCue = 'victory'
    } else if (event.kind === 'boss_firework') {
      const rgb = hexToRgb(event.color)
      const sparkBudget = ctx.qualityTier === 2 ? 96 : ctx.qualityTier === 1 ? 64 : 38
      // Layered festive aerial chrysanthemum firework shell: outer colorful bloom + glittering white-gold heart.
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.gold, count: sparkBudget, minSpeed: 150, maxSpeed: 680, duration: 1.25, width: 4.2 })
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: event.color, count: Math.floor(sparkBudget * 0.45), minSpeed: 70, maxSpeed: 340, duration: 0.95, width: 3.2 })
      ctx.effects.spawnFlare(event.x, event.y, 92, COLORS.white, 0.22, 1.55)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 560, life: 0.56, strength: 38, color: event.color, bandWidth: 10 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 260, 520, rgb.r, rgb.g, rgb.b, 0.85)
      ctx.borderPulse = Math.max(ctx.borderPulse, 0.55)
      ctx.synth.cue('firework', (event.amount - 1) % 8)
    } else if (event.kind === 'boss_phase') {
      const rgb = hexToRgb(event.color)
      // Keep the next telegraph visible when the core opens or splits.
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white,
        count: ctx.qualityTier === 2 ? 64 : 32, minSpeed: 180, maxSpeed: 720, duration: 0.55, width: 3.5
      })
      ctx.effects.spawnFlare(event.x, event.y, 84, COLORS.white, 0.16, 1.15)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 860, life: 0.62, strength: 56, color: event.color, bandWidth: 13 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 380, 920, rgb.r, rgb.g, rgb.b, 0.95)
      if (event.text) ctx.showMessage(event.text, event.color, 1.35)
      ctx.addShake(9)
      ctx.cameraZoom = Math.min(ctx.cameraZoom, 0.98)
      ctx.flashIntensity = Math.max(ctx.flashIntensity, 0.16)
      ctx.borderPulse = Math.max(ctx.borderPulse, 0.85)
      if (bossCue !== 'victory') bossCue = event.amount === 1 ? 'exposed' : 'phase'
    } else if (event.kind === 'geom') {
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: event.color,
        secondaryColor: COLORS.cyan, count: event.color === BUILD_GOLD || event.color === COLORS.gold ? 8 : 5, minSpeed: 70, maxSpeed: 190, duration: 0.28, width: 3.0, bounce: false
      })
      streak = Math.max(streak, event.amount)
    } else if (event.kind === 'geom_temper') {
      ctx.effects.spawnFlare(event.x, event.y, 28, COLORS.gold, 0.12, 0.9)
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: COLORS.gold, secondaryColor: COLORS.white,
        count: Math.min(18, 6 + event.amount * 2), minSpeed: 65, maxSpeed: 220, duration: 0.3, width: 2.8, bounce: false
      })
      if (event.text) ctx.effects.spawnPopup(event.x, event.y + 14, '淬炼 ×3', COLORS.gold, 1.0, 0.78)
      ctx.synth.cue('pickup', 0, pan)
    } else if (event.kind === 'milestone') {
      if (ctx.world.expedition?.boss) {
        ctx.synth.cue('milestone')
        continue
      }
      const rgb = hexToRgb(COLORS.hud)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 16, speed: 540, life: 0.55, strength: 28, color: COLORS.hud, bandWidth: 20 })
      ctx.effects.spawnPopup(event.x, event.y + 20, `×${event.amount}!`, COLORS.hud, 1.35, 1.05)
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 260, 420, rgb.r, rgb.g, rgb.b, 0.65)
      ctx.showMessage(event.text, COLORS.hud, 1.05)
      ctx.synth.cue('milestone')
    } else if (event.kind === 'shield' && ctx.world.build && event.color === BUILD_TEAL) {
      const restored = event.amount === 0
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: BUILD_TEAL, secondaryColor: COLORS.white,
        count: restored ? 12 : 26, minSpeed: 55, maxSpeed: 300, duration: 0.36, width: 2.9
      })
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: ctx.world.player.radius,
        speed: restored ? 120 : 265, life: 0.32, strength: restored ? 12 : 26, color: BUILD_TEAL, bandWidth: 10
      })
      ctx.effects.spawnFlare(event.x, event.y, restored ? 32 : 48, BUILD_TEAL, 0.15, 0.9)
      ctx.showMessage(event.text, BUILD_TEAL, 0.75)
      ctx.synth.cue(restored ? 'recharge' : event.shieldBroken ? 'shieldBreak' : 'shield')
    } else if (event.kind === 'shield') {
      const rgb = hexToRgb(event.color)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.white, count: 56, minSpeed: 160, maxSpeed: 540, duration: 0.65, width: 4.0 })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 18, speed: 340, life: 0.4, strength: 30, color: event.color, bandWidth: 22 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 240, 520, rgb.r, rgb.g, rgb.b, 0.85)
      ctx.showMessage(event.text, event.color, 0.8)
      ctx.synth.cue(event.shieldBroken ? 'shieldBreak' : 'shield')
    } else if (event.kind === 'hull_hit') {
      ctx.hudClock = 0
      if (ctx.world.hull <= 2) {
        ctx.hullWarningAt = ctx.world.elapsed
        ctx.hullWarningY = null
      }
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: COLORS.red, secondaryColor: COLORS.orange,
        count: 16 + 8 * event.amount, minSpeed: 95, maxSpeed: 330, duration: 0.38, width: 3.4
      })
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: ctx.world.player.radius,
        speed: 190, life: 0.28, strength: 18, color: COLORS.red, bandWidth: 11
      })
      ctx.borderPulse = Math.max(ctx.borderPulse, 0.45)
      ctx.addShake(4)
      ctx.synth.cue('damage', ctx.world.hull <= 2 ? 1 : 0)
    } else if (event.kind === 'hull_repair') {
      ctx.hudClock = 0
      ctx.hullWarningAt = -Infinity
      ctx.effects.spawnFlare(event.x, event.y, 36, COLORS.green, 0.17, 0.85)
      ctx.effects.spawnShockwave({
        x: event.x, y: event.y, radius: ctx.world.player.radius,
        speed: 110, life: 0.3, strength: 10, color: COLORS.green, bandWidth: 8
      })
      ctx.synth.cue('repair')
    } else if (event.kind === 'death') {
      ctx.effects.bursts.explode(event.x, event.y, 188, true)
      ctx.hudClock = 0
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.white, secondaryColor: COLORS.cyan, count: 180, minSpeed: 140, maxSpeed: 880, duration: 1.45, width: 4.8 })
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: COLORS.red, secondaryColor: COLORS.orange, count: 140, minSpeed: 120, maxSpeed: 720, duration: 1.25, width: 4.4 })
      ctx.effects.spawnFlare(event.x, event.y, 160, COLORS.white, 0.34, 1.65)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 15, speed: 780, life: 0.9, strength: 58, color: COLORS.red, bandWidth: 32 })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 460, life: 0.78, strength: 42, color: COLORS.white, bandWidth: 24 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 460, 1100, 255, 85, 77, 1.0)
      ctx.flashIntensity = 1
      ctx.chromaIntensity = 0.036
      ctx.borderPulse = 1
      ctx.platform.vibrateShipDestroyed?.()
      ctx.showMessage(DEATH_COPY.final.join('\n'), COLORS.red, 1.2)
      ctx.synth.cancelLock()
      ctx.synth.cue('death')
    } else if (event.kind === 'wave') {
      const launch = ctx.world.build && !ctx.world.build.frame && !ctx.world.expedition?.boss && event.amount === 1
      if (launch) {
        const steer = ctx.platform.touchFirst ? '自动开火 · 拖动下半屏移动' : '自动开火 · 拖动或按方向键移动'
        ctx.showMessage(steer, event.color, 2.5)
      } else {
        ctx.showMessage(event.text, event.color, 1.1)
      }
      if (event.bossKind) ctx.synth.boss(event.bossKind, 'arrival')
      else ctx.synth.cue(launch ? 'launch' : 'wave')
    } else if (event.kind === 'deflect') {
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: REPULSAR_SHIELD_ART.color, secondaryColor: COLORS.white,
        count: event.text ? 18 : 10, minSpeed: 180, maxSpeed: 420, duration: 0.24, width: 3.2,
        angle: event.angle, spread: 1.35, bounce: false
      })
      ctx.effects.spawnFlare(event.x, event.y, event.text ? 34 : 24, REPULSAR_SHIELD_ART.color, 0.08, 0.9)
      if (event.text) {
        ctx.effects.spawnShatter(event.x, event.y, 18, REPULSAR_SHIELD_ART.color, 6, 220)
        ctx.effects.spawnPopup(event.x, event.y + 14, event.text, REPULSAR_SHIELD_ART.color, 1.0, 0.75)
        ctx.synth.cue('shieldBreak', 0, pan)
      } else {
        ctx.synth.cue('deflect', 0, pan)
      }
    } else if (event.kind === 'mutate') {
      const rgb = hexToRgb(MUTATED_ART.color)
      ctx.effects.spawnFirework({
        x: event.x, y: event.y, color: MUTATED_ART.color, secondaryColor: COLORS.cyan,
        count: 28, minSpeed: 110, maxSpeed: 420, duration: 0.55, width: 3.4
      })
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 8, speed: 340, life: 0.32, strength: 22, color: MUTATED_ART.color, bandWidth: 8 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 170, 320, rgb.r, rgb.g, rgb.b, 0.65)
      ctx.synth.cue('mutate')
    } else if (event.kind === 'mine') {
      ctx.effects.bursts.explode(event.x, event.y, 110)
      const rgb = hexToRgb(SUPER_EVENT_ART.mines)
      const count = Math.max(96, Math.floor(event.weight * 1.15))
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: SUPER_EVENT_ART.mines, secondaryColor: COLORS.white, count, minSpeed: 160, maxSpeed: 920, duration: 1.15, width: 4.2 })
      ctx.effects.spawnFlare(event.x, event.y, 115, SUPER_EVENT_ART.mines, 0.2, 1.45)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 12, speed: 780, life: 0.52, strength: 52, color: SUPER_EVENT_ART.mines, bandWidth: 11 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 330, 820, rgb.r, rgb.g, rgb.b, 0.9)
      if (event.text) ctx.effects.spawnPopup(event.x, event.y + 12, event.text, SUPER_EVENT_ART.mines, 1.15, 0.85)
      ctx.addShake(14)
      ctx.chromaIntensity = Math.max(ctx.chromaIntensity, 0.018)
      if (90 > largestKill) { largestKill = 90; blastPan = pan }
    } else if (event.kind === 'singularity') {
      const rgb = hexToRgb(SUPER_EVENT_ART.singularity)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: SUPER_EVENT_ART.singularity, secondaryColor: COLORS.cyan, count: 145, minSpeed: 150, maxSpeed: 960, duration: 1.35, width: 4.2 })
      ctx.effects.spawnFlare(event.x, event.y, 130, COLORS.white, 0.24, 1.55)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 14, speed: 840, life: 0.62, strength: 58, color: SUPER_EVENT_ART.singularity, bandWidth: 12 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 390, 920, rgb.r, rgb.g, rgb.b, 0.95)
      if (event.text) ctx.effects.spawnPopup(event.x, event.y + 14, event.text, COLORS.cyan, 1.25, 0.95)
      ctx.addShake(16)
      ctx.cameraZoom = Math.min(ctx.cameraZoom, 0.968)
      blast ??= 'singularity'
    } else if (event.kind === 'blackhole') {
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, secondaryColor: COLORS.orange, count: 8, minSpeed: 60, maxSpeed: 210, duration: 0.35, width: 3.2 })
    } else if (event.kind === 'supply') {
      if (event.text) ctx.showMessage(event.text, event.color, 1.15)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, count: event.text ? 26 : 10, minSpeed: 90, maxSpeed: 290, duration: 0.45, width: 3.6 })
    } else if (event.kind === 'super' || event.kind === 'eruption') {
      if (event.kind === 'super') ctx.platform.vibrateSuperWeapon?.()
      const rgb = hexToRgb(event.color)
      ctx.showMessage(event.text, event.color, 1.4)
      ctx.effects.spawnFirework({ x: event.x, y: event.y, color: event.color, count: 92, minSpeed: 180, maxSpeed: 760, duration: 1.1, width: 4.6 })
      ctx.effects.spawnFlare(event.x, event.y, 120, event.color, 0.25, 1.35)
      ctx.effects.spawnShockwave({ x: event.x, y: event.y, radius: 12, speed: 520, life: 0.72, strength: 44, color: event.color, bandWidth: 26 })
      ctx.gridLattice.applyExplosion(ctx.gridLayout, GRID_SPACING, event.x, event.y, 340, 740, rgb.r, rgb.g, rgb.b, 0.95)
      ctx.addShake(15)
      if (event.amount === 2) {
        ctx.flashIntensity = Math.max(ctx.flashIntensity, 0.65)
        ctx.chromaIntensity = Math.max(ctx.chromaIntensity, 0.022)
      }
      if (event.kind === 'super') ctx.synth.cue('powerUp')
      else blast = 'supernova'
    }
  }
  if (bossCue === 'exposed' || bossCue === 'victory' || (bossCue === 'phase' && boss?.phase !== 'warning')) {
    ctx.synth.cancelLock()
  }
  if (bossCue === 'victory' && defeated) ctx.synth.boss(defeated, 'victory')
  else if (bossCue === 'phase' && boss) ctx.synth.boss(boss.kind, 'phase')
  else if (bossCue) ctx.synth.cue(bossCue)
  if (impact >= 0) ctx.synth.cue('hit', impact, impactPan, 'hit', critical ? 1.2 : 1)
  if (blast) ctx.synth.cue(blast)
  else if (largestKill && !bossCue) ctx.synth.explosion(largestKill, blastPan)
  if (streak) ctx.synth.geomPickup(streak)
}
