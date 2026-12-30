'use strict'

const fs = require('node:fs')
const path = require('node:path')

const scriptsDir = path.resolve(__dirname, '../assets/scripts')
const files = fs.readdirSync(scriptsDir).filter((file) => file.endsWith('.ts')).sort()
const graph = new Map()

for (const file of files) {
  const source = fs.readFileSync(path.join(scriptsDir, file), 'utf8')
  const imports = new Set()
  for (const match of source.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)) {
    imports.add(match[1])
  }
  graph.set(file, [...imports])
}

const cycles = new Set()
function visit(node, stack, completed) {
  for (const next of graph.get(node) || []) {
    const index = stack.indexOf(next)
    if (index !== -1) {
      const cycle = stack.slice(index)
      const smallest = cycle.reduce((a, b) => (a < b ? a : b))
      const start = cycle.indexOf(smallest)
      const normalized = cycle.slice(start).concat(cycle.slice(0, start))
      cycles.add(`${normalized.join(' -> ')} -> ${normalized[0]}`)
    } else if (!completed.has(next)) {
      visit(next, stack.concat(next), completed)
    }
  }
  completed.add(node)
}

for (const file of files) visit(file, [file], new Set())

if (cycles.size > 0) {
  console.error(`Found ${cycles.size} circular import(s) in assets/scripts:`)
  for (const cycle of [...cycles].sort()) console.error(`  ${cycle}`)
  process.exit(1)
}

console.log(`Checked ${files.length} TypeScript modules: 0 circular imports.`)
