#!/usr/bin/env node
/**
 * Checks that demo-reel can run on this machine and tells the user, in plain
 * language, what is missing and what to do about it.
 *
 *   node scripts/doctor.mjs            check the skill only
 *   node scripts/doctor.mjs ../my-app  also check the app start command
 *
 * Exit code: 0 when everything needed is present, 1 otherwise.
 */

import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES = ['playwright-core', 'gifenc', 'pngjs', 'yaml']
const APP_ARG = process.argv.slice(2).find((arg) => !arg.startsWith('-'))
const APP_ROOT = APP_ARG ? resolve(APP_ARG) : null

const failures = []
const warnings = []

function line(text = '') {
  console.log(text)
}

function ok(text) {
  line(`  [ok] ${text}`)
}

function warn(text) {
  warnings.push(text)
  line(`  [!!] ${text}`)
}

function fail(text) {
  failures.push(text)
  line(`  [xx] ${text}`)
}

function hint(text) {
  line(`       -> ${text}`)
}

async function checkNode() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 18) {
    fail(`Node.js v${process.versions.node} is too old. Version 18 or newer is required.`)
    hint('Download the LTS version from https://nodejs.org and run this again.')
    return false
  }
  ok(`Node.js v${process.versions.node}`)
  return true
}

function checkDependencies() {
  const missing = PACKAGES.filter((name) => !existsSync(resolve(SKILL_ROOT, 'node_modules', name)))
  if (missing.length > 0) {
    fail(`missing packages: ${missing.join(', ')}`)
    hint('Install the skill with the installer, or run this in the skill folder:')
    hint(`cd "${SKILL_ROOT}" && npm install --omit=dev`)
    return false
  }
  ok('dependencies installed')
  return true
}

async function checkBrowser() {
  let chromium
  try {
    ;({ chromium } = await import('playwright-core'))
  } catch {
    fail('could not load playwright-core, so the browser cannot be checked.')
    hint('Fix the dependencies above first.')
    return
  }

  const attempts = [
    { name: 'Google Chrome', options: { channel: 'chrome' } },
    { name: 'Microsoft Edge', options: { channel: 'msedge' } },
    { name: 'Playwright Chromium', options: {} },
  ]

  for (const attempt of attempts) {
    let browser
    try {
      browser = await chromium.launch({ headless: true, ...attempt.options })
      ok(`${attempt.name} found`)
      return
    } catch {
      // Try the next one.
    } finally {
      if (browser) await browser.close().catch(() => {})
    }
  }

  fail('no Chrome, Edge or Playwright Chromium was found.')
  hint('Install Google Chrome from https://www.google.com/chrome/ and run this again.')
}

async function checkApp() {
  if (!APP_ROOT) return

  line('')
  line(`  App: ${APP_ROOT}`)
  if (!existsSync(APP_ROOT)) {
    fail('that folder does not exist.')
    return
  }

  try {
    const { detectApp } = await import('./detect-app.mjs')
    const info = detectApp(APP_ROOT, SKILL_ROOT)
    ok(`detected ${info.framework} (${info.mode})`)
    hint(`start command: ${info.command}`)
    if (info.port) hint(`expected at http://localhost:${info.port}`)
  } catch (error) {
    warn(`could not detect how to start this app: ${error.message}`)
    hint('Set "start" and "url" in demo.yaml, then try the recording.')
  }
}

line('')
line('  Demo Reel doctor')
line('  ----------------')

const nodeOk = await checkNode()
if (nodeOk) {
  const depsOk = checkDependencies()
  if (depsOk) await checkBrowser()
}
await checkApp()

line('')
if (failures.length === 0) {
  ok('everything needed is ready.')
  line('')
  line('  Next:')
  line(APP_ROOT ? `    cd "${APP_ROOT}"` : '    cd path\\to\\your\\web\\app')
  line('    opencode')
  line('')
  line('  Then ask:')
  line('    Use demo-reel to record a GIF of this app and put it in the README')
  if (warnings.length > 0) {
    line('')
    line(`  Warnings: ${warnings.length}. The recording may still work; see above.`)
  }
  line('')
  process.exit(0)
}

line(`  ${failures.length} problem(s) found. Fix the items marked [xx] above.`)
line('')
process.exit(1)
