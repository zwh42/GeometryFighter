'use strict'

// Local listening bench only. Use the game's clock, cache, mix and panners.
// No GameApp, gameplay session, scores or persistence.
const { BOSS_NAMES, BossFight } = require('../assets/scripts/boss-run.ts')
const { Synth } = require('../assets/scripts/synth.ts')
const { webMusic } = require('../assets/scripts/web-music.ts')
const choice = document.querySelector('#boss')
const start = document.querySelector('#listen')
const backing = document.querySelector('#backing')
const status = document.querySelector('#status')
const comparison = document.querySelector('audio')
for (const [kind, title] of Object.entries(BOSS_NAMES)) choice.add(new Option(title, kind))
choice.value = 'rail'
const host = webMusic({ storageGet: () => '', storageSet() {} }, ['music/phosphor-pulse.mp3'])
let music
const synth = new Synth(undefined, undefined, {
  ...host,
  createInnerAudioContext() {
    music = host.createInnerAudioContext()
    music.muted = !backing.checked
    return music
  }
})
backing.onchange = () => { if (music) music.muted = !backing.checked }
let frame = 0
function stop() {
  cancelAnimationFrame(frame)
  frame = 0
  synth.setPaused(true)
  start.textContent = '试听首领'
  status.textContent = '接近、现身、锁定、出招、狂暴与击破'
}
function listen() {
  comparison.pause()
  synth.setPaused(false)
  synth.unlock()
  const kind = choice.value
  const boss = new BossFight(kind, '#fff', 0)
  const target = { x: 0, y: -170, vx: 0, vy: 0 }
  boss.layout(720, 1400, 1)
  boss.update(1.21, target, 720, 1400)
  const charge = boss.phaseDuration
  boss.update(charge + 0.01, target, 720, 1400)
  const strike = boss.phaseDuration
  const phase = 2.55 + charge + strike + 0.3
  boss.health *= 0.4
  boss.update(strike + 0.01, target, 720, 1400)
  boss.update(boss.phaseDuration + 0.01, target, 720, 1400)
  const fast = boss.phaseDuration
  const end = phase + 1 + fast + strike + 0.36
  const steps = [
    [0, '接近', 'warning'], [1.35, '现身', 'arrival'],
    [2.55, '锁定', 'lockOn', charge], [2.55 + charge, '出招', 'strike', strike],
    [phase, '狂暴', 'phase'], [phase + 1, '加速锁定', 'lockOn', fast, true],
    [phase + 1 + fast, '狂暴攻击', 'strike', strike, true], [end, '击破', 'victory']
  ]
  let last = performance.now(), elapsed = 0
  start.textContent = '停止试听'
  function tick(now) {
    elapsed += Math.min(0.06, Math.max(0, now - last) / 1000)
    last = now
    synth.update(elapsed, false)
    if (steps.length && elapsed >= steps[0][0]) {
      const [, label, cue, duration, angry] = steps.shift()
      synth.boss(kind, cue, duration, angry)
      status.textContent = BOSS_NAMES[kind] + ' · ' + label
    }
    if (elapsed > end + 1.5) stop()
    else frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}
start.onclick = () => frame ? stop() : listen()
choice.onchange = () => { if (frame) { stop(); listen() } }
comparison.addEventListener('play', stop)
document.addEventListener('visibilitychange', () => { if (document.hidden && frame) stop() })
