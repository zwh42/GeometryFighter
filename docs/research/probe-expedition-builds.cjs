// Research companion to the December 2026 design study. Runs the current world
// without a renderer. The two candidate triggers below only observe play.
const { GeometryWorld, weaponTier } = require('../../assets/scripts/simulation.ts')
const { BossFight } = require('../../assets/scripts/boss-run.ts')

const dt = 1 / 60
const scale = 720 / 390

function start(index) {
  const world = new GeometryWorld()
  world.resize(720, 844 * scale, scale)
  world.reset(Math.imul(index, 2654435761) >>> 0)
  return world
}

function advance(world, path) {
  const time = world.elapsed
  const move = path === 'circle'
    ? { x: Math.cos(time * 1.3), y: Math.sin(time * 1.3) }
    : { x: Math.floor(time / 0.8) % 2 ? -0.94 : 0.94, y: 0.32 * Math.cos(time * 1.5) }
  world.update(dt, { move, aim: { x: 0, y: 0 }, engaged: true, independentAim: false, start: false, pause: false })
  world.consumeEvents()
}

function median(numbers) {
  if (!numbers.length) return null
  const sorted = [...numbers].sort((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}

function measureExpeditions() {
  const first = [], second = [], clearTimes = []
  const bosses = new Set()
  let ended = 0, salvoOffered = 0, salvoNoTierGain = 0
  for (let index = 1; index <= 64; index++) {
    const world = start(index)
    const run = world.expedition
    let frame = 0
    while (frame < 300 * 60 && world.state === 'playing') {
      if (run.choosing) {
        const choiceTimes = run.cleared === 1 ? first : second
        choiceTimes.push(frame / 60)
        if (run.stages[run.cleared - 1].choices.includes('salvo')) {
          salvoOffered++
          const floor = 1 + run.cleared + run.upgrades.salvo
          const tier = weaponTier(world.score)
          if (Math.min(5, Math.max(tier, floor)) === Math.min(5, Math.max(tier, floor + 1))) salvoNoTierGain++
        }
        world.chooseUpgrade(0)
      }
      advance(world, 'circle')
      if (run.boss) bosses.add(run.boss.kind)
      frame++
    }
    if (world.state === 'gameover') ended++
    if (run.cleared === 3) clearTimes.push(frame / 60)
  }
  return {
    runs: 64, ended, bosses: bosses.size,
    firstOffers: first.length, firstMedianSeconds: median(first),
    secondOffers: second.length, secondMedianSeconds: median(second),
    clears: clearTimes.length, clearMedianSeconds: median(clearTimes),
    salvoOffered, salvoNoTierGain
  }
}

function observeTriggers(index, path) {
  const world = start(index)
  let reference = null, stableTime = 0, lateralTime = 0, lastSide = 0
  let stableReady = 0, lateralReady = 0, stableCount = 0, lateralCount = 0
  for (let frame = 0; frame < 50 * 60 && !world.expedition.boss && world.state === 'playing'; frame++) {
    const x = world.player.x, y = world.player.y
    advance(world, path)
    const target = world.aimTarget
    if (world.expedition.approach > 18 || world.expedition.boss || !world.player.alive ||
        !target || !world.enemies.includes(target) || target.dead) {
      reference = null
      stableTime = lateralTime = lastSide = 0
      continue
    }
    const heading = Math.atan2(target.y - world.player.y, target.x - world.player.x)
    const delta = heading - reference
    if (reference === null || Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) > Math.PI / 10) {
      reference = heading
      stableTime = 0
    }
    stableTime += dt
    const vx = (world.player.x - x) / dt, vy = (world.player.y - y) / dt
    const speed = Math.hypot(vx, vy)
    const cross = (Math.cos(heading) * vy - Math.sin(heading) * vx) / Math.max(speed, 0.01)
    const side = Math.sign(cross)
    const movingAcross = speed >= 40 * scale && Math.abs(cross) >= 0.65
    if (!movingAcross || side !== lastSide) lateralTime = 0
    if (movingAcross) lateralTime += dt
    lastSide = side
    const now = (frame + 1) / 60
    if (stableTime >= 0.55 && now >= stableReady) {
      stableCount++
      stableReady = now + 1.8
      stableTime = 0
      reference = heading
    }
    if (lateralTime >= 0.35 && now >= lateralReady) {
      lateralCount++
      lateralReady = now + 1.8
      lateralTime = 0
    }
  }
  return { stableCount, lateralCount }
}

// Paper balance: all normal rounds and the proposed auxiliary guns hit a
// stationary part. This measures volleys, without modelling aim or flight time.
function forecastFireControl() {
  const world = start(1)
  world.score = 45000
  world.fire(0)
  const primaryRounds = world.bullets.filter(bullet => bullet.kind === 'bullet').length
  const pylonHealth = new BossFight('rift', '#ffffff', 1).parts[0].maxHealth
  const primaryDamage = primaryRounds // Each ordinary round deals 1 damage to a part.
  const results = []
  for (let level = 0; level <= 3; level++) {
    const auxiliaryDamage = primaryDamage * 0.25 * level
    const damagePerVolley = primaryDamage + auxiliaryDamage
    const volleys = Math.ceil(pylonHealth / damagePerVolley)
    results.push({ level, pylonHealth, primaryRounds, damagePerVolley, volleys })
  }
  return results
}

const probes = {}
for (const path of ['circle', 'zigzag']) {
  const rows = Array.from({ length: 32 }, (_, i) => observeTriggers(i + 1, path))
  probes[path] = {
    runs: rows.length,
    stableMedian: median(rows.map(row => row.stableCount)),
    lateralMedian: median(rows.map(row => row.lateralCount))
  }
}
console.log(JSON.stringify({
  node: process.version,
  baseline: measureExpeditions(),
  triggerProbes: probes,
  proposedFireControlAtFullAccuracy: forecastFireControl()
}, null, 2))
