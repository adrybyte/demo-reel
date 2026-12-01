#!/usr/bin/env node
/**
 * Verify the last recording.
 *
 * Runs automatic checks on the preview frames (blank page, frozen recording),
 * the size budget and the runtime issues collected while recording. Works
 * without image input, but still lists the frames so a vision-capable model can
 * look at them.
 *
 * Usage:
 *   node scripts/inspect-gif.mjs [--cwd .] [--name demo]
 *   node scripts/inspect-gif.mjs [--cwd .] --all
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import pngjs from 'pngjs'

const { PNG } = pngjs

const { values } = parseArgs({
  options: {
    cwd: { type: 'string' },
    name: { type: 'string', default: 'demo' },
    file: { type: 'string' },
    all: { type: 'boolean', default: false },
    'allow-issues': { type: 'boolean', default: false },
  },
})

const cwd = resolve(values.cwd ?? process.cwd())
const allowIssues = values['allow-issues']

function readMeta(name) {
  const metaPath = join(cwd, '.demo', name, 'meta.json')
  if (!existsSync(metaPath)) return null
  try {
    return { metaPath, meta: JSON.parse(readFileSync(metaPath, 'utf8')) }
  } catch {
    return null
  }
}

function analyze(file) {
  const png = PNG.sync.read(readFileSync(file))
  const { data } = png
  const colors = new Set()
  let sum = 0
  let sumSquares = 0
  let count = 0
  let nonWhite = 0

  for (let i = 0; i < data.length; i += 4 * 7) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sum += luma
    sumSquares += luma * luma
    count++
    if (r < 244 || g < 244 || b < 244) nonWhite++
    if (colors.size < 4000) colors.add((r << 16) | (g << 8) | b)
  }

  const mean = sum / count
  const variance = Math.max(0, sumSquares / count - mean * mean)
  return {
    file,
    colors: colors.size,
    mean: Number(mean.toFixed(1)),
    std: Number(Math.sqrt(variance).toFixed(1)),
    inkRatio: Number((nonWhite / count).toFixed(3)),
    signature: `${Math.round(mean)}:${Math.round(Math.sqrt(variance))}:${colors.size}`,
  }
}

function inspect(name) {
  const found = readMeta(name)
  if (!found) {
    console.log(`error   ${name}: no .demo/${name}/meta.json — record it first`)
    return { name, ok: false }
  }

  const { meta } = found
  const gifPath = resolve(cwd, values.file ?? meta.outputPath ?? meta.output ?? 'docs/demo.gif')
  const problems = []

  if (!existsSync(gifPath)) {
    console.log(`error   ${name}: GIF not found at ${gifPath}`)
    return { name, ok: false }
  }

  const header = readFileSync(gifPath).subarray(0, 6).toString('ascii')
  if (header !== 'GIF87a' && header !== 'GIF89a') {
    console.log(`error   ${name}: ${gifPath} is not a GIF (header: ${header})`)
    return { name, ok: false }
  }

  const sizeMb = statSync(gifPath).size / (1024 * 1024)
  console.log('')
  console.log(`demo    ${name}`)
  console.log(`  file      ${gifPath}`)
  console.log(`  size      ${sizeMb.toFixed(2)} MB`)
  console.log(`  canvas    ${meta.width}x${meta.height}`)
  console.log(`  frames    ${meta.frames} (${meta.capturedFrames} captured, ${meta.mergedFrames} merged)`)
  console.log(`  duration  ${(meta.durationMs / 1000).toFixed(1)}s`)

  if (sizeMb > 5) problems.push(`GIF is ${sizeMb.toFixed(2)} MB, over the 5 MB budget`)

  const previewFiles = (meta.preview ?? [])
    .map((file) => resolve(cwd, file))
    .filter((file) => existsSync(file))
  const stats = previewFiles.map(analyze)

  for (const stat of stats) {
    const file = stat.file.split(/[\\/]/).pop()
    console.log(
      `  frame     ${file}  std=${stat.std}  colors=${stat.colors}  ink=${stat.inkRatio}`,
    )
    if (stat.std < 4 || stat.colors < 10) {
      problems.push(`${file} looks blank (std=${stat.std}, colors=${stat.colors})`)
    }
  }

  if (stats.length >= 2) {
    const first = stats[0]
    const last = stats[stats.length - 1]
    if (first.signature === last.signature) {
      problems.push('first and last preview frames are identical — the recording may be frozen')
    }
  }

  const issues = meta.issues ?? []
  if (issues.length) {
    const blocking = meta.blocking ? issues : issues.filter((issue) => issue.level === 'fail')
    console.log(`  issues    ${issues.length} (${blocking.length} blocking)`)
    for (const issue of issues) {
      console.log(`    ${issue.level.padEnd(4)} ${issue.kind.padEnd(9)} ${issue.text}`)
    }
    if (blocking.length && !allowIssues) {
      problems.push(
        `${blocking.length} blocking runtime issue(s); fix the app or pass --allow-issues`,
      )
    }
  } else {
    console.log('  issues    none')
  }

  if (problems.length) {
    console.log('  problems')
    for (const problem of problems) console.log(`    - ${problem}`)
    console.log('')
    console.log('  Fix demo.yaml or the app, then record again.')
  } else {
    console.log('  checks    passed')
  }

  console.log('  preview frames:')
  for (const file of previewFiles) console.log(`    ${file}`)

  return { name, ok: problems.length === 0 }
}

function listDemos() {
  const root = join(cwd, '.demo')
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(join(root, name, 'meta.json')))
}

const names = values.all ? listDemos() : [values.name]

if (!names.length) {
  console.log(`error   no recorded demos in ${join(cwd, '.demo')} — run record-web.mjs first`)
  process.exit(1)
}

const results = names.map(inspect)
const failed = results.filter((result) => !result.ok)

if (results.length > 1) {
  console.log('')
  console.log('summary')
  for (const result of results) {
    console.log(`  ${result.ok ? 'ok  ' : 'fail'}  ${result.name}`)
  }
}

if (failed.length) process.exit(1)
