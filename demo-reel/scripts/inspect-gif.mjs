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
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { inspectDemo, listRecorded } from '../lib/inspect.mjs'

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

function printResult(result) {
  if (result.error) {
    console.log(`error   ${result.name}: ${result.error}`)
    return
  }

  const { meta } = result
  console.log('')
  console.log(`demo    ${result.name}`)
  console.log(`  file      ${result.gifPath}`)
  console.log(`  size      ${result.sizeMb.toFixed(2)} MB`)
  console.log(`  canvas    ${meta.width}x${meta.height}`)
  console.log(
    `  frames    ${meta.frames} (${meta.capturedFrames} captured, ${meta.mergedFrames} merged)`,
  )
  console.log(`  duration  ${(meta.durationMs / 1000).toFixed(1)}s`)

  for (const stat of result.frames) {
    const file = stat.file.split(/[\\/]/).pop()
    console.log(
      `  frame     ${file}  std=${stat.std}  colors=${stat.colors}  ink=${stat.inkRatio}`,
    )
  }

  if (result.issues.length) {
    console.log(`  issues    ${result.issues.length} (${result.blockingIssues.length} blocking)`)
    for (const issue of result.issues) {
      console.log(`    ${issue.level.padEnd(4)} ${issue.kind.padEnd(9)} ${issue.text}`)
    }
  } else {
    console.log('  issues    none')
  }

  if (result.problems.length) {
    console.log('  problems')
    for (const problem of result.problems) console.log(`    - ${problem}`)
    console.log('')
    console.log('  Fix demo.yaml or the app, then record again.')
  } else {
    console.log('  checks    passed')
  }

  console.log('  preview frames:')
  for (const file of meta.preview ?? []) {
    console.log(`    ${resolve(cwd, file)}`)
  }
}

const names = values.all ? listRecorded(cwd) : [values.name]

if (!names.length) {
  console.log(`error   no recorded demos in ${join(cwd, '.demo')} — run record-web.mjs first`)
  process.exit(1)
}

const results = names.map((name) =>
  inspectDemo({
    cwd,
    name,
    file: values.file,
    allowIssues: values['allow-issues'],
  }),
)

for (const result of results) printResult(result)

const failed = results.filter((result) => !result.ok)

if (results.length > 1) {
  console.log('')
  console.log('summary')
  for (const result of results) {
    console.log(`  ${result.ok ? 'ok  ' : 'fail'}  ${result.name}`)
  }
}

if (failed.length) process.exit(1)
