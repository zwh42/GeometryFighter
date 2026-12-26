'use strict'

const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { basename, dirname, join, resolve } = require('node:path')
const project = resolve(__dirname, '..')
const WEB_ICON = 'art/branding/新星裂隙-图标-144.png'
const fontFiles = [
  'fonts/ChakraPetch-BoldItalic.ttf', 'fonts/OFL-ChakraPetch.txt',
  'fonts/PixelifySans-SemiBold.ttf', 'fonts/OFL-PixelifySans.txt',
  'fonts/VT323-Regular.ttf', 'fonts/OFL-VT323.txt',
  'fonts/NotoSansSC-Game-Bold.ttf', 'fonts/OFL-NotoSansSC.txt'
]
function copyFontFiles(output) {
  mkdirSync(join(output, 'fonts'), { recursive: true })
  for (const fontFile of fontFiles) copyFileSync(join(project, fontFile), join(output, fontFile))
}

function finishWebPackage(output, zip, gameName, { extraFiles = [], wrapDirectory = false } = {}) {
  const html = readFileSync(join(__dirname, 'itch-demo.html'), 'utf8').replaceAll('{{GAME_NAME}}', gameName)
  writeFileSync(join(output, 'index.html'), html)
  copyFileSync(join(project, WEB_ICON), join(output, 'icon.png'))
  copyFontFiles(output)
  rmSync(zip, { force: true })
  const files = ['index.html', 'game.js', 'icon.png', ...fontFiles, ...extraFiles]
  // TapTap expects one top-level folder; itch requires index.html at the root.
  const paths = wrapDirectory ? files.map(file => join(basename(output), file)) : files
  execFileSync('zip', ['-q', '-X', zip, ...paths], { cwd: wrapDirectory ? dirname(output) : output, stdio: 'inherit' })
}

module.exports = { WEB_ICON, fontFiles, copyFontFiles, finishWebPackage }
