#!/usr/bin/env node
/**
 * Insert or refresh demo images in a README.
 *
 * Each demo owns a marker pair, so several GIFs can coexist:
 *   <!-- demo:start -->     ... <!-- demo:end -->        (default demo)
 *   <!-- demo:checkout:start --> ... <!-- demo:checkout:end -->
 *
 * With --all it writes a gallery of every demo*.yaml in the repo.
 *
 * Usage:
 *   node scripts/embed-readme.mjs --cwd . --name checkout --image docs/demo-checkout.gif
 *   node scripts/embed-readme.mjs --cwd . --all
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import YAML from 'yaml'

const { values } = parseArgs({
  options: {
    cwd: { type: 'string' },
    file: { type: 'string', default: 'README.md' },
    name: { type: 'string', default: 'demo' },
    image: { type: 'string' },
    alt: { type: 'string' },
    all: { type: 'boolean', default: false },
    title: { type: 'string', default: 'Demos' },
  },
})

const cwd = resolve(values.cwd ?? process.cwd())
const readmePath = join(cwd, values.file)

function markers(name) {
  const suffix = name === 'demo' ? '' : `:${name}`
  return {
    start: `<!-- demo${suffix}:start -->`,
    end: `<!-- demo${suffix}:end -->`,
  }
}

function toPosix(path) {
  return path.replace(/\\/g, '/')
}

function deriveName(file) {
  const base = basename(file).replace(/\.ya?ml$/i, '')
  if (base === 'demo') return 'demo'
  return base.replace(/^demo[-_]/, '') || 'demo'
}

function defaultOutput(name) {
  return name === 'demo' ? 'docs/demo.gif' : `docs/demo-${name}.gif`
}

function upsert(content, block, startMark, endMark) {
  const startIndex = content.indexOf(startMark)
  const endIndex = content.indexOf(endMark)

  if (startIndex !== -1 && endIndex !== -1 && endIndex > startIndex) {
    return content.slice(0, startIndex) + block + content.slice(endIndex + endMark.length)
  }

  const lines = content.split('\n')
  const h1 = lines.findIndex((line) => /^#\s/.test(line))
  const insertAt = h1 === -1 ? 0 : h1 + 1
  lines.splice(insertAt, 0, '', block)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}

function readDemos() {
  return readdirSync(cwd)
    .filter((file) => /^demo.*\.ya?ml$/i.test(file))
    .map((file) => {
      let raw = {}
      try {
        raw = YAML.parse(readFileSync(join(cwd, file), 'utf8').replace(/^\uFEFF/, '')) ?? {}
      } catch {
        raw = {}
      }
      const name = String(raw.name ?? deriveName(file))
      return {
        name,
        title: String(raw.description ?? raw.title ?? name),
        image: toPosix(String(raw.output ?? defaultOutput(name))),
        order: Number(raw.order ?? (name === 'demo' ? 0 : 100)),
      }
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
}

function write(content, action) {
  writeFileSync(readmePath, content)
  console.log(`${action} ${readmePath}`)
}

if (!existsSync(readmePath)) {
  writeFileSync(readmePath, `# ${basename(cwd)}\n`)
}

const current = readFileSync(readmePath, 'utf8')

if (values.all) {
  const demos = readDemos()
  if (!demos.length) {
    console.error('error: no demo*.yaml found in this repo')
    process.exit(1)
  }

  const block = [
    '<!-- demo:gallery:start -->',
    `## ${values.title}`,
    '',
    ...demos.flatMap((demo) => [`### ${demo.title}`, `![${demo.title}](${demo.image})`, '']),
    '<!-- demo:gallery:end -->',
  ].join('\n')

  write(upsert(current, block, '<!-- demo:gallery:start -->', '<!-- demo:gallery:end -->'), 'updated gallery in')
  process.exit(0)
}

const image = toPosix(values.image ?? defaultOutput(values.name))
const alt = values.alt ?? values.name
const { start, end } = markers(values.name)
const block = [start, `![${alt}](${image})`, end].join('\n')

const hasBlock = current.includes(start) && current.includes(end)
write(upsert(current, block, start, end), hasBlock ? 'updated demo block in' : 'inserted demo block in')
