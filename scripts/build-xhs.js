'use strict'

const { buildSync } = require('esbuild')
const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { GAME_NAME } = require('../assets/scripts/branding.ts')
const { XHS_TRACKS, XHS_RELEASE } = require('../assets/scripts/xhs-platform.ts')
const { fontFiles, copyScenery } = require('./web-package.js')
const { version } = XHS_RELEASE
const { zipBytes: ZIP_LIMIT } = require('./release/platforms.json').xhs.limits

const project = resolve(__dirname, '..')
const root = join(project, 'build', 'xhs')
const output = join(root, 'web')
const zip = join(root, 'nova-rift-xhs-' + version + '.zip')
rmSync(output, { recursive: true, force: true })
for (const folder of ['music', 'fonts']) mkdirSync(join(output, folder), { recursive: true })
const html = readFileSync(join(__dirname, 'xhs.html'), 'utf8').replaceAll('{{GAME_NAME}}', GAME_NAME)
writeFileSync(join(output, 'index.html'), html)
buildSync({
  absWorkingDir: project, entryPoints: ['assets/scripts/xhs-main.ts'], outfile: join(output, 'game.js'),
  bundle: true, format: 'iife', platform: 'browser', target: ['es2017', 'chrome61'],
  minify: true, define: { 'globalThis.wx': 'undefined', globalThis: 'window' }
})
const game = readFileSync(join(output, 'game.js'), 'utf8')
if (/\b(localStorage|sessionStorage|XMLHttpRequest|WebSocket|WebAssembly|indexedDB|globalThis)\b|\b(fetch|eval|Function)\(/.test(game))
  throw Error('Unsupported Web API in the mini tool')
const files = ['index.html', 'game.js', 'fonts/licenses.json', ...copyScenery(output), ...XHS_TRACKS]
const licenses = {}
for (const font of fontFiles) {
  if (font.endsWith('.txt')) {
    licenses[font] = readFileSync(join(project, font), 'utf8')
    continue
  }
  const webFont = font.replace(/\.ttf$/, '.woff')
  execFileSync('fonttools', ['ttLib', '--flavor', 'woff', '--no-recalc-timestamp', '-o', join(output, webFont), join(project, font)])
  files.push(webFont)
}
writeFileSync(join(output, 'fonts/licenses.json'), JSON.stringify(licenses))
for (const path of XHS_TRACKS) copyFileSync(join(project, path), join(output, path))
rmSync(zip, { force: true })
execFileSync('zip', ['-q', '-X', zip, ...files], { cwd: output })
if (statSync(zip).size > ZIP_LIMIT) throw Error(`ZIP exceeds the ${ZIP_LIMIT} byte upload limit`)
console.log('小红书小工具', zip)
