'use strict'

// Share the builders' source of truth. Do not load JS from a candidate package.
const { name, version } = require('../../package.json')
const { GAME_NAME } = require('../../assets/scripts/branding.ts')
const { GAME_MODES, DEFAULT_MODE } = require('../../assets/scripts/simulation-types.ts')
const { MUSIC_TRACKS } = require('../../assets/scripts/synth.ts')
const { PAINTINGS } = require('../../assets/scripts/scenery.ts')
const { XHS_TRACKS, XHS_RELEASE } = require('../../assets/scripts/xhs-platform.ts')
const { fontFiles } = require('../web-package.js')

process.stdout.write(JSON.stringify({
  name, version, title: GAME_NAME, modes: GAME_MODES, mode: DEFAULT_MODE,
  tracks: MUSIC_TRACKS, skies: PAINTINGS.map(scene => scene.src), fonts: fontFiles,
  xhsTracks: XHS_TRACKS, xhsVersion: XHS_RELEASE.version, xhsReward: XHS_RELEASE.rewardEnabled
}))
