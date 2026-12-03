'use strict'

// Standalone release builder. Compiles the engine-free TypeScript sources to
// CommonJS with tsc, fuses them into one self-contained game.js bundle, and
// emits the WeChat mini-game package plus a browser preview package. The
// former Cocos Creator build path is retired; nothing here needs the editor.
//
// The WeChat package also carries the open data domain as its own bundle: the
// friend-ranking code runs in a separate context and must not load anything
// from the game, so it is bundled from its own entry alone.

const { execFileSync } = require('node:child_process')
const { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const project = resolve(__dirname, '..')
const packageVersion = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')).version
const outputName = process.argv[2] || `wechat-${packageVersion.replace(/\./g, '-')}`
if (!/^[a-zA-Z0-9._-]+$/.test(outputName) || ['.', '..', 'web-preview'].includes(outputName)) {
  throw new Error(`Invalid output name: ${outputName}`)
}
const musicFiles = [
  'game.js', 'bgm.mp3', 'grid-pressure.mp3', 'grid-runner-pulse.mp3', 'gravity-coin.mp3', 'gravity-coin-alt.mp3',
  'violet-orbit.mp3', 'phosphor-pulse.mp3', 'amber-vector.mp3', 'emerald-current.mp3',
  'magenta-reactor.mp3', 'cyan-phase-shift.mp3', 'pixel-surge.mp3', 'nebula-pursuit.mp3'
]
const fontFiles = ['fonts/DingTalk-JinBuTi.ttf', 'fonts/LICENSE-NOTE.txt']
// WeChat loads this directory as the open data domain (game.json's
// openDataContext). It is a top-level folder, never a subpackage.
const OPEN_DATA_DIRECTORY = 'open-data'
const OPEN_DATA_ENTRY = 'open-data-main'
// 5:4 card image for shares and invites.
const SHARE_IMAGE = 'art/share.png'
const sourcesDirectory = join(project, 'assets', 'scripts')
const stageDirectory = join(project, 'temp', 'standalone-stage')
const distDirectory = join(project, 'temp', 'standalone-dist')
const buildRoot = join(project, 'build')
const wechatOutput = join(buildRoot, outputName)
const webOutput = join(buildRoot, 'web-preview')
// WeChat Mini Game limits: main <= 4 MiB, main + ordinary subpackages <= 30 MiB.
// https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html
const MAIN_PACKAGE_LIMIT = 4 * 1024 * 1024
const TOTAL_PACKAGE_LIMIT = 30 * 1024 * 1024

function stageSources() {
  rmSync(stageDirectory, { recursive: true, force: true })
  rmSync(distDirectory, { recursive: true, force: true })
  mkdirSync(stageDirectory, { recursive: true })
  for (const name of readdirSync(sourcesDirectory)) {
    if (!name.endsWith('.ts')) continue
    const source = readFileSync(join(sourcesDirectory, name), 'utf8').replace(/from '([^']+)\.ts'/g, "from '$1'")
    writeFileSync(join(stageDirectory, name), source)
  }
}

function compileTypeScript() {
  const config = {
    compilerOptions: {
      target: 'ES2018',
      module: 'CommonJS',
      moduleResolution: 'node',
      lib: ['ES2020', 'DOM'],
      strict: true,
      noImplicitOverride: true,
      outDir: distDirectory,
      rootDir: stageDirectory,
      sourceMap: false,
      declaration: false,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true
    },
    include: [join(stageDirectory, '*.ts')]
  }
  const configPath = join(project, 'temp', 'tsconfig.standalone.json')
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`)
  execFileSync(process.execPath, [join(project, 'node_modules', 'typescript', 'bin', 'tsc'), '--project', configPath], { stdio: 'inherit' })
}

// Compiled modules in dependency-first order. With `includeRemaining`, modules
// no root reaches are appended too (minus `excluded`), which keeps the game
// bundle's contents independent of import graph details.
function moduleClosure(dist, roots, includeRemaining, excluded) {
  const emitted = readdirSync(dist).filter((name) => name.endsWith('.js')).map((name) => name.replace(/\.js$/, ''))
  const requiresOf = {}
  for (const name of emitted) {
    if (excluded.has(name)) continue
    const code = readFileSync(join(dist, `${name}.js`), 'utf8')
    const specifiers = []
    for (const match of code.matchAll(/require\("([^"]+)"\)/g)) {
      if (match[1].startsWith('./')) specifiers.push(match[1].replace(/^\.\//, ''))
    }
    requiresOf[name] = specifiers
  }
  const order = []
  const visited = new Set()
  const visit = (name) => {
    if (visited.has(name) || excluded.has(name)) return
    visited.add(name)
    for (const dependency of requiresOf[name] || []) visit(dependency)
    order.push(name)
  }
  for (const root of roots) visit(root)
  if (includeRemaining) for (const name of emitted) visit(name)
  for (const root of roots) {
    if (!order.includes(root)) throw new Error(`bundle root ${root} was not emitted`)
  }
  return order
}

function bundle(order, entry) {
  const parts = [
    '(function () {',
    "'use strict';",
    'var __modules = {};',
    'var __cache = {};',
    'function __def(name, factory) { __modules[name] = factory }',
    'function __require(name) {',
    '  var cached = __cache[name];',
    '  if (cached) return cached.exports;',
    '  var factory = __modules[name];',
    "  if (!factory) throw new Error('missing module: ' + name);",
    '  var module = { exports: {} };',
    '  __cache[name] = module;',
    '  factory(module, module.exports);',
    '  return module.exports;',
    '}'
  ]
  for (const name of order) {
    const code = readFileSync(join(distDirectory, `${name}.js`), 'utf8')
      .replace(/^"use strict";\r?\n/, '')
      .replace(/require\("\.\/([^"]+)"\)/g, "__require('$1')")
    parts.push(`__def('${name}', function (module, exports) {\n${code}\n});`)
  }
  parts.push(`__require('${entry}');`)
  parts.push('})();')
  return parts.join('\n')
}

function writeWeChatPackage(bundleSource, openDataBundle, openDataOrder) {
  rmSync(wechatOutput, { recursive: true, force: true })
  mkdirSync(wechatOutput, { recursive: true })
  writeFileSync(join(wechatOutput, 'game.js'), `${bundleSource}\n`)
  const gameConfig = { deviceOrientation: 'portrait', networkTimeout: { request: 5000, connectSocket: 5000, uploadFile: 5000, downloadFile: 500000 }, subpackages: [{ name: 'music', root: 'music' }], openDataContext: OPEN_DATA_DIRECTORY }
  writeFileSync(join(wechatOutput, 'game.json'), `${JSON.stringify(gameConfig)}\n`)
  const projectConfig = JSON.parse(readFileSync(join(project, 'project.config.json'), 'utf8'))
  if (typeof projectConfig.appid !== 'string' || !projectConfig.appid.startsWith('wx')) {
    throw new Error('Missing release AppID in project.config.json')
  }
  writeFileSync(join(wechatOutput, 'project.config.json'), `${JSON.stringify(projectConfig)}\n`)
  const musicDirectory = join(wechatOutput, 'music')
  mkdirSync(musicDirectory, { recursive: true })
  for (const musicFile of musicFiles) copyFileSync(join(project, 'music', musicFile), join(musicDirectory, musicFile))
  copyFontFiles(wechatOutput)
  copyFileSync(join(project, SHARE_IMAGE), join(wechatOutput, 'share.png'))
  const openDataDirectory = join(wechatOutput, OPEN_DATA_DIRECTORY)
  mkdirSync(openDataDirectory, { recursive: true })
  writeFileSync(join(openDataDirectory, 'index.js'), `${openDataBundle}\n`)
  // The open data domain is exactly its entry and what the entry imports. The
  // game, the renderer and the platform must not leak into it.
  for (const name of openDataOrder) {
    if (name !== OPEN_DATA_ENTRY && name !== 'open-data') throw new Error(`open data bundle pulls in the game module "${name}"`)
  }
}

function copyFontFiles(output) {
  mkdirSync(join(output, 'fonts'), { recursive: true })
  for (const fontFile of fontFiles) copyFileSync(join(project, fontFile), join(output, fontFile))
}

function checkPackageSize() {
  function directoryBytes(directory) {
    return readdirSync(directory, { withFileTypes: true }).reduce((total, entry) => {
      const path = join(directory, entry.name)
      return total + (entry.isDirectory() ? directoryBytes(path) : statSync(path).size)
    }, 0)
  }
  const totalBytes = directoryBytes(wechatOutput)
  const musicBytes = directoryBytes(join(wechatOutput, 'music'))
  const mainBytes = totalBytes - musicBytes
  if (mainBytes > MAIN_PACKAGE_LIMIT) {
    throw new Error(`WeChat main package exceeds 4 MiB: ${mainBytes} bytes`)
  }
  if (totalBytes > TOTAL_PACKAGE_LIMIT) {
    throw new Error(`WeChat total package exceeds 30 MiB: ${totalBytes} bytes`)
  }
  process.stdout.write(`Package sizes (bytes): ${JSON.stringify({ main: mainBytes, music: musicBytes, total: totalBytes, mainLimit: MAIN_PACKAGE_LIMIT, totalLimit: TOTAL_PACKAGE_LIMIT })}\n`)
}

function writeWebPackage(bundleSource) {
  rmSync(webOutput, { recursive: true, force: true })
  mkdirSync(webOutput, { recursive: true })
  writeFileSync(join(webOutput, 'game.js'), `${bundleSource}\n`)
  copyFontFiles(webOutput)
  writeFileSync(join(webOutput, 'index.html'), `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>几何空战</title>
<style>
html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000006; overflow: hidden; }
canvas { position: fixed; inset: 0; }
</style>
</head>
<body>
<canvas id="game"></canvas>
<script src="game.js"></script>
</body>
</html>
`)
}

stageSources()
compileTypeScript()
const gameOrder = moduleClosure(distDirectory, ['main'], true, new Set([OPEN_DATA_ENTRY]))
const openDataOrder = moduleClosure(distDirectory, [OPEN_DATA_ENTRY], false, new Set())
const bundleSource = bundle(gameOrder, 'main')
writeWeChatPackage(bundleSource, bundle(openDataOrder, OPEN_DATA_ENTRY), openDataOrder)
checkPackageSize()
writeWebPackage(bundleSource)
for (const required of [join(wechatOutput, 'game.js'), join(wechatOutput, 'game.json'), join(wechatOutput, 'project.config.json'), join(wechatOutput, OPEN_DATA_DIRECTORY, 'index.js'), join(wechatOutput, 'share.png'), join(wechatOutput, 'music', 'bgm.mp3'), join(wechatOutput, 'fonts', 'DingTalk-JinBuTi.ttf'), join(webOutput, 'index.html'), join(webOutput, 'game.js'), join(webOutput, 'fonts', 'DingTalk-JinBuTi.ttf')]) {
  if (!existsSync(required) || !statSync(required).isFile()) throw new Error(`build product missing: ${required}`)
}
process.stdout.write(`Standalone release ready: ${wechatOutput}\nBrowser preview ready: ${webOutput}\n`)
