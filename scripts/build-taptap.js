'use strict'

const { buildSync } = require('esbuild')
const { copyFileSync, mkdirSync, rmSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { finishWebPackage } = require('./web-package.js')
const { GAME_NAME } = require('../assets/scripts/branding.ts')
const { MUSIC_TRACKS } = require('../assets/scripts/synth.ts')
const { version } = require('../package.json')

const project = resolve(__dirname, '..')
const root = join(project, 'build', 'taptap')
const output = join(root, 'html5')
const zip = join(root, 'nova-rift-' + version + '.zip')
rmSync(output, { recursive: true, force: true })
mkdirSync(join(output, 'music'), { recursive: true })
buildSync({
  absWorkingDir: project,
  entryPoints: ['assets/scripts/taptap-main.ts'],
  outfile: join(output, 'game.js'),
  bundle: true, format: 'iife', platform: 'browser', target: 'es2018',
  minify: true, define: { 'globalThis.wx': 'undefined' }
})
for (const track of MUSIC_TRACKS) copyFileSync(join(project, track), join(output, track))
finishWebPackage(output, zip, GAME_NAME, { extraFiles: MUSIC_TRACKS, wrapDirectory: true })
console.log('TapTap H5:', output, zip)
