'use strict'

// Fixed listening score in milliseconds. Drive the actual mixer so cooldowns,
// overlapping reports, panning and warning priority stay audible in the lab.
const chapters = [
  [0, '起飞与五级机炮'], [2550, '机体、装甲、暴露核心与贯穿'], [4360, '小型、中型与大型击毁'],
  [6620, '导弹、加速与过载'], [9300, '长枪、剪翼与巡游者'], [10960, '敌机齐射与擦弹反击'],
  [12360, '破盾与低血量警报'], [13600, '持续交火'], [18000, '首领锁定与攻击'], [21480, '击破与展翼']
]

function airSequence() {
  const events = []
  const add = (...args) => events.push(args)
  const cue = (at, name, step = 0, pan = 0) => add(at, 'cue', name, step, pan)
  const fire = (at, tier, pan = 0, kind = 'bullet') => add(at, 'shoot', tier, kind, pan)
  const hit = (at, surface, pan = 0, size = 0) => {
    cue(at, 'hit', surface, pan)
    if (size) add(at, 'explosion', size, pan)
  }

  cue(70, 'launch')
  for (let i = 0; i < 5; i++) fire(1030 + i * 292, i + 1)
  for (let i = 0; i < 4; i++) hit(2720 + i * 400, i)
  hit(4460, 0, 0.48, 27)
  hit(5156, 0, -0.36, 45)
  hit(5852, 1, 0.29, 73)
  fire(6750, 1, -0.14, 'missile')
  cue(7290, 'boost', 0, 0.09)
  fire(8150, 3, 0.15, 'cluster')
  fire(8460, 4, 0.14, 'ricochet')
  for (let i = 0; i < 6; i++) fire(8790 + i * 50, 4, 0.12, 'overload')
  cue(9430, 'lance', 0, -0.25)
  cue(9940, 'shear', 0, 0.21)
  cue(10450, 'relay', 0, -0.24)
  cue(11065, 'enemyVolley', 0, 0.63)
  cue(11690, 'counter', 0, 0.62)
  cue(12420, 'shieldBreak')
  cue(12980, 'damage', 1)

  // Three passes at the 88, 72 and 56 ms gun intervals.
  for (let i = 0; i < 16; i++) {
    const t = 13730 + i * 88
    fire(t, 1, -0.164 + i * 0.018)
    if ([2, 4, 5, 7, 9, 12, 13, 14].includes(i)) {
      hit(t + 157, i % 2, (i - 7.3) * 0.052, i === 9 ? 30 : i === 5 || i === 14 ? 52 : 0)
    }
  }
  cue(14610, 'geom')
  cue(14716, 'geom', 1)
  for (let i = 0; i < 17; i++) {
    const t = 15430 + i * 72
    fire(t, 3, 0.17)
    if (i % 2 === 0) hit(t + 136, i % 3 === 0 ? 3 : 1, -0.46 + i * 0.055, i === 6 ? 50 : 0)
  }
  for (let i = 0; i < 19; i++) {
    const t = 16850 + i * 56
    fire(t, 5, -0.17)
    if (i % 2 === 0) hit(t + 130, i % 3 === 0 ? 3 : 2, 0.21, i === 16 ? 73 : 0)
  }
  add(18190, 'boss', 'rail', 'lockOn', 1.35)
  for (let i = 0; i < 25; i++) {
    const t = 18225 + i * 80
    fire(t, 2, 0.1)
    if (i % 3 === 1) hit(t + 130, 1, -0.43)
  }
  add(19540, 'boss', 'rail', 'strike', 0.47, false, -0.35)
  cue(20380, 'part', 0, 0.45)
  cue(20860, 'exposed')
  for (let i = 0; i < 5; i++) fire(21020 + 80 * i, 4, -0.06)
  add(21580, 'boss', 'rail', 'victory')
  return { chapters, events: events.sort((a, b) => a[0] - b[0]), duration: 23400 }
}

module.exports = { airSequence }
