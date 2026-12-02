#!/usr/bin/env node
/**
 * demo-reel recorder CLI.
 *
 * Thin wrapper around lib/engine.mjs: parses flags, prints the report and sets
 * the exit code. Usage:
 *   node scripts/record-web.mjs [--cwd .] [--config demo.yaml] [--out docs/demo.gif]
 *   node scripts/record-web.mjs [--cwd .] --all
 */
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import {
  discoverDemos,
  formatSize,
  killTree,
  launchBrowser,
  loadDemo,
  log,
  recordDemo,
  startApp,
} from '../lib/engine.mjs'

function printReport(meta, cfg) {
  log('')
  log(`demo-reel: ${meta.name}`)
  log(`  file      ${meta.outputPath}`)
  log(`  size      ${formatSize(meta)} (budget ${cfg.maxMb} MB)`)
  log(`  frames    ${meta.frames} GIF / ${meta.capturedFrames} captured`)
  log(`  duration  ${(meta.durationMs / 1000).toFixed(1)}s`)

  if (meta.issues.length) {
    const blocking = meta.strict
      ? meta.issues.length
      : meta.issues.filter((issue) => issue.level === 'fail').length
    log(`  issues    ${meta.issues.length} (${blocking} blocking)`)
    for (const issue of meta.issues) {
      log(`    ${issue.level.padEnd(4)} ${issue.kind.padEnd(9)} ${issue.text}`)
    }
  } else {
    log('  issues    none')
  }

  log(`  preview   ${meta.preview.join(', ')}`)
  if (meta.overBudget) {
    log('  warning   over budget: lower viewport.width or cut steps')
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', default: 'demo.yaml' },
      cwd: { type: 'string' },
      out: { type: 'string' },
      url: { type: 'string' },
      name: { type: 'string' },
      all: { type: 'boolean', default: false },
      strict: { type: 'boolean' },
    },
  })

  const cwd = resolve(values.cwd ?? process.cwd())
  const overrides = { out: values.out, name: values.name, strict: values.strict }

  const demos = values.all
    ? discoverDemos(cwd, overrides)
    : [loadDemo(resolve(cwd, values.config), cwd, overrides)]

  if (values.all) {
    log(`demo-reel: ${demos.length} demo(s): ${demos.map((demo) => demo.name).join(', ')}`)
  }

  const first = demos[0].cfg
  for (const demo of demos.slice(1)) {
    const customStart = demo.cfg.start && demo.cfg.start !== first.start
    const customUrl = demo.cfg.url && demo.cfg.url !== first.url
    if (customStart || customUrl) {
      log(
        `demo-reel: ${demo.name} declares its own start/url; --all reuses the first demo's server`,
      )
      break
    }
  }
  let server = { child: null, url: values.url ?? first.url }
  let browser = null
  const reports = []
  const failures = []

  try {
    server = await startApp(first, cwd, values.url ?? first.url)
    const started = await launchBrowser()
    browser = started.browser
    log(`demo-reel: recording with ${started.engine} at ${server.url}`)

    for (const demo of demos) {
      try {
        const meta = await recordDemo({
          browser,
          engine: started.engine,
          server,
          demo,
          overrides,
        })
        reports.push(meta)
        printReport(meta, demo.cfg)
      } catch (error) {
        failures.push({ name: demo.name, message: error.message })
        log('')
        log(`demo-reel: ${demo.name} failed`)
        log(`  ${error.message.split('\n').join('\n  ')}`)
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    await killTree(server.child)
  }

  if (demos.length > 1) {
    log('')
    log(`demo-reel: ${demos.length} demo(s)`)
    for (const report of reports) {
      const flag = report.blocking ? 'fail' : 'ok  '
      log(`  ${flag}  ${report.name.padEnd(12)} ${formatSize(report)}  ${report.output}`)
    }
    for (const failure of failures) {
      log(`  fail  ${failure.name.padEnd(12)} ${failure.message.split('\n')[0]}`)
    }
  }

  const blocking = reports.some((report) => report.blocking) || failures.length > 0
  if (blocking) process.exit(1)
}

main().catch((error) => {
  log(`demo-reel: ${error.message}`)
  process.exit(1)
})
