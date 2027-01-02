'use strict'

// Local listening bench only. Use the game's clock, cache, mix and panners.
// No GameApp, gameplay session, scores or persistence.
const { BOSS_NAMES, BossFight } = require('../assets/scripts/boss-run.ts')
const { Synth } = require('../assets/scripts/synth.ts')
const { webMusic } = require('../assets/scripts/web-music.ts')
const { airSequence } = require('./audition-air.js')
const air = document.querySelector('#air')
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
let playing = null
const intro = status.textContent
function stop() {
  cancelAnimationFrame(frame)
  frame = 0
  playing = null
  synth.setPaused(true)
  start.textContent = '试听首领'
  air.textContent = '试听空战'
  status.textContent = intro
}
function bossSequence(kind) {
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
  return {
    chapters: steps.map(([t, label]) => [1000 * t, BOSS_NAMES[kind] + ' · ' + label]),
    events: steps.map(([t, , cue, duration, angry]) => [1000 * t, 'boss', kind, cue, duration, angry]),
    duration: 1000 * (end + 1.5)
  }
}
function listen(button) {
  if (playing === button) return stop()
  if (playing) stop()
  comparison.pause()
  playing = button
  synth.setPaused(false)
  synth.unlock()
  const { chapters, events, duration } = button === air ? airSequence() : bossSequence(choice.value)
  let last = performance.now(), elapsed = 0, next = 0, chapter = 0
  button.textContent = '停止试听'
  function tick(now) {
    elapsed += Math.min(60, Math.max(0, now - last))
    last = now
    synth.update(elapsed / 1000, true)
    while (next < events.length && elapsed >= events[next][0]) {
      const [, method, ...args] = events[next++]
      synth[method](...args)
    }
    while (chapter < chapters.length && elapsed >= chapters[chapter][0]) status.textContent = chapters[chapter++][1]
    if (elapsed >= duration) stop()
    else frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}
air.onclick = () => listen(air)
start.onclick = () => listen(start)
choice.onchange = () => { if (playing === start) { stop(); listen(start) } }
comparison.addEventListener('play', stop)
document.addEventListener('visibilitychange', () => { if (document.hidden && frame) stop() })
