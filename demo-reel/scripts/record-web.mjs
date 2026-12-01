#!/usr/bin/env node
/**
 * demo-reel recorder.
 *
 * Starts the app, drives it with Playwright, captures frames and encodes an
 * optimized GIF. No external binaries: PNG decoding and GIF encoding are pure JS.
 *
 * Usage:
 *   node scripts/record-web.mjs [--cwd .] [--config demo.yaml] [--out docs/demo.gif]
 *   node scripts/record-web.mjs [--cwd .] --all
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import gifenc from 'gifenc'
import pngjs from 'pngjs'
import { chromium } from 'playwright-core'
import YAML from 'yaml'

import { detectApp } from './detect-app.mjs'
import { installOverlay } from './overlay.mjs'

const { GIFEncoder, applyPalette, quantize } = gifenc
const { PNG } = pngjs

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const COMMON_PORTS = [5173, 3000, 4173, 4321, 8080, 4200]

const DEFAULT_DOM_MARKERS = [
  'application error',
  'cannot read propert',
  'unhandled',
  'failed to fetch',
  'something went wrong',
  'this page could not be found',
]

const DEFAULT_CHECKS = {
  pageErrors: 'fail',
  serverErrors: 'fail',
  clientErrors: 'warn',
  consoleErrors: 'warn',
  dom: DEFAULT_DOM_MARKERS,
  ignore: [],
}

const DEFAULTS = {
  url: '',
  start: '',
  name: '',
  description: '',
  order: 100,
  output: '',
  strict: false,
  viewport: { width: 1000, height: 640 },
  colors: 256,
  maxMb: 5,
  maxSeconds: 25,
  maxFrames: 90,
  timeout: 60000,
  elementTimeout: 10000,
  settle: 900,
  stepDelay: 320,
  pointerDelay: 200,
  typeDelay: 45,
  checks: DEFAULT_CHECKS,
  steps: [],
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function log(message) {
  process.stderr.write(`${message}\n`)
}

function deriveName(configPath) {
  const base = basename(configPath).replace(/\.ya?ml$/i, '')
  if (base === 'demo') return 'demo'
  return base.replace(/^demo[-_]/, '') || 'demo'
}

function defaultOutput(name) {
  return name === 'demo' ? 'docs/demo.gif' : `docs/demo-${name}.gif`
}

function loadDemo(configPath, cwd, overrides) {
  if (!existsSync(configPath)) {
    throw new Error(`missing ${configPath}\nCopy templates/demo.yaml from the skill and edit it.`)
  }

  const raw = YAML.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '')) ?? {}
  const cfg = {
    ...DEFAULTS,
    ...raw,
    viewport: { ...DEFAULTS.viewport, ...(raw.viewport ?? {}) },
    checks: { ...DEFAULT_CHECKS, ...(raw.checks ?? {}) },
  }

  if (!Array.isArray(cfg.steps) || cfg.steps.length === 0) {
    throw new Error(`${configPath} has no steps`)
  }

  const name = String(raw.name ?? overrides.name ?? deriveName(configPath))
  const output = overrides.out ?? raw.output ?? defaultOutput(name)
  const outputPath = resolve(cwd, output)
  const workDir = join(cwd, '.demo', name)

  return {
    name,
    configPath,
    cfg,
    description: String(raw.description ?? ''),
    // The default demo always leads unless an explicit order says otherwise.
    order: Number(raw.order ?? (name === 'demo' ? 0 : DEFAULTS.order)),
    output,
    outputPath,
    workDir,
  }
}

function discoverDemos(cwd, overrides) {
  const files = readdirSync(cwd)
    .filter((file) => /^demo.*\.ya?ml$/i.test(file))
    .map((file) => resolve(cwd, file))

  if (!files.length) {
    throw new Error(
      `no demo*.yaml in ${cwd}\nCreate demo.yaml first, or pass --config <file>.`,
    )
  }

  return files
    .map((file) => loadDemo(file, cwd, overrides))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
}

async function killTree(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    await new Promise((resolvePromise) => {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
      killer.on('exit', resolvePromise)
      killer.on('error', resolvePromise)
    })
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
}

function joinUrl(base, path) {
  if (!path) return base
  if (/^https?:\/\//i.test(path)) return path
  return `${base.replace(/\/$/, '')}/${String(path).replace(/^\//, '')}`
}

async function launchBrowser() {
  const attempts = [
    { engine: 'chrome', options: { channel: 'chrome' } },
    { engine: 'msedge', options: { channel: 'msedge' } },
    { engine: 'chromium', options: {} },
  ]
  const errors = []
  for (const attempt of attempts) {
    try {
      const browser = await chromium.launch({ headless: true, ...attempt.options })
      return { browser, engine: attempt.engine }
    } catch (error) {
      errors.push(`  ${attempt.engine}: ${String(error.message).split('\n')[0]}`)
    }
  }
  throw new Error(
    `no usable browser found\n${errors.join('\n')}\n` +
      'Install Google Chrome, or run: npm i -D playwright && npx playwright install chromium',
  )
}

async function startApp(cfg, cwd, explicitUrl) {
  if (!cfg.start && explicitUrl) return { child: null, url: explicitUrl, command: null }

  const detected = cfg.start
    ? { command: cfg.start, port: null, ports: COMMON_PORTS, mode: 'custom' }
    : detectApp(cwd, SKILL_ROOT)

  const port = detected.port ?? 0
  const command = detected.command.replace('{port}', String(port))

  log(`demo-reel: starting "${command}"`)
  const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const logs = []
  let exitCode = null

  const absorb = (chunk) => {
    logs.push(chunk.toString())
    if (logs.length > 200) logs.shift()
  }
  child.stdout?.on('data', absorb)
  child.stderr?.on('data', absorb)
  child.on('exit', (code) => {
    exitCode = code
  })

  // URLs announced by the process win over guessed ports: a guessed port may be
  // held by a stale server from a previous run.
  const announced = new Set()
  const guessed = new Set()
  if (explicitUrl) {
    announced.add(explicitUrl)
  } else {
    if (port) guessed.add(`http://localhost:${port}`)
    for (const p of detected.ports ?? []) guessed.add(`http://localhost:${p}`)
  }

  const startedAt = Date.now()
  while (Date.now() - startedAt < cfg.timeout) {
    if (!explicitUrl) {
      for (const match of logs.join('').matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})/g)) {
        announced.add(`http://localhost:${match[1]}`)
      }
    }
    for (const url of [...announced, ...guessed]) {
      try {
        const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1500) })
        if (response.status < 500) {
          log(`demo-reel: app responding at ${url}`)
          return { child, url, command }
        }
      } catch {
        /* not up yet */
      }
    }
    if (exitCode !== null && exitCode !== 0) {
      await killTree(child)
      throw new Error(`start command exited with code ${exitCode}\n${logs.join('').slice(-2000)}`)
    }
    await sleep(300)
  }
  await killTree(child)
  throw new Error(
    `app not reachable after ${cfg.timeout}ms (tried ${[...announced, ...guessed].join(', ')})\n` +
      logs.join('').slice(-2000),
  )
}

/** Collects runtime problems while the demo is recorded. */
function createCollector(cfg) {
  const issues = []
  const seen = new Set()
  const patterns = (cfg.checks.ignore ?? []).map(
    (entry) => new RegExp(`^${String(entry).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`),
  )

  const ignored = (url) =>
    /favicon\.ico$/i.test(url) || /\.map$/i.test(url) || patterns.some((re) => re.test(url))

  const add = (kind, level, text) => {
    const key = `${kind}:${text}`
    if (seen.has(key)) return
    seen.add(key)
    issues.push({ kind, level, text })
  }

  return {
    issues,
    attach(page) {
      page.on('pageerror', (error) => {
        add('pageerror', cfg.checks.pageErrors, String(error.message).split('\n')[0])
      })
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        add('console', cfg.checks.consoleErrors, message.text().split('\n')[0])
      })
      page.on('requestfailed', (request) => {
        const reason = request.failure()?.errorText ?? 'failed'
        if (/ERR_ABORTED/i.test(reason) || ignored(request.url())) return
        add('network', cfg.checks.clientErrors, `${request.method()} ${request.url()} ${reason}`)
      })
      page.on('response', (response) => {
        const status = response.status()
        if (status < 400 || ignored(response.url())) return
        const level = status >= 500 ? cfg.checks.serverErrors : cfg.checks.clientErrors
        add('request', level, `${response.request().method()} ${response.url()} -> ${status}`)
      })
    },
    async scanDom(page) {
      const markers = cfg.checks.dom ?? []
      if (!markers.length) return
      const text = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '')
      const haystack = text.toLowerCase()
      for (const marker of markers) {
        if (haystack.includes(String(marker).toLowerCase())) {
          add('dom', 'warn', `page text contains "${marker}"`)
        }
      }
    },
  }
}

async function elementCenter(page, selector, timeout) {
  const locator = page.locator(selector).first()
  await locator.waitFor({ state: 'visible', timeout })
  await locator.scrollIntoViewIfNeeded().catch(() => {})
  const box = await locator.boundingBox()
  if (!box) throw new Error(`element has no box: ${selector}`)
  return { locator, x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function pointTo(page, selector, cfg) {
  const target = await elementCenter(page, selector, cfg.elementTimeout)
  await page.evaluate(([x, y]) => window.__demoReel?.move(x, y), [target.x, target.y])
  await sleep(cfg.pointerDelay)
  return target
}

async function runStep(page, step, cfg, baseUrl) {
  const { stepDelay } = cfg

  if (step.caption !== undefined) {
    await page.evaluate((text) => window.__demoReel?.caption(text), String(step.caption))
    await sleep(Math.max(stepDelay, 450))
    return
  }

  if (step.goto !== undefined) {
    await page.goto(joinUrl(baseUrl, step.goto), {
      waitUntil: 'domcontentloaded',
      timeout: cfg.timeout,
    })
    await page
      .waitForFunction(() => Boolean(window.__demoReel), null, { timeout: 10000 })
      .catch(() => {})
    await sleep(cfg.settle)
    return
  }

  if (step.click !== undefined) {
    const { locator, x, y } = await pointTo(page, step.click, cfg)
    await locator.click({ timeout: cfg.elementTimeout })
    await page.evaluate(([cx, cy]) => window.__demoReel?.click(cx, cy), [x, y])
    await sleep(stepDelay)
    return
  }

  if (step.type !== undefined) {
    const { locator, x, y } = await pointTo(page, step.type.selector, cfg)
    await locator.click({ timeout: cfg.elementTimeout })
    await page.evaluate(([cx, cy]) => window.__demoReel?.click(cx, cy), [x, y])
    await locator.fill('')
    await locator.pressSequentially(String(step.type.value), {
      delay: step.type.delay ?? cfg.typeDelay,
    })
    await sleep(stepDelay)
    return
  }

  if (step.fill !== undefined) {
    const { locator, x, y } = await pointTo(page, step.fill.selector, cfg)
    await locator.click({ timeout: cfg.elementTimeout })
    await page.evaluate(([cx, cy]) => window.__demoReel?.click(cx, cy), [x, y])
    await locator.fill(String(step.fill.value))
    await sleep(stepDelay)
    return
  }

  if (step.press !== undefined) {
    await page.keyboard.press(String(step.press))
    await sleep(stepDelay)
    return
  }

  if (step.hover !== undefined) {
    await pointTo(page, step.hover, cfg)
    await sleep(stepDelay)
    return
  }

  if (step.scroll !== undefined) {
    if (typeof step.scroll === 'number') {
      await page.mouse.wheel(0, step.scroll)
    } else {
      const { locator } = await elementCenter(page, step.scroll, cfg.elementTimeout)
      await locator.scrollIntoViewIfNeeded()
    }
    await sleep(stepDelay)
    return
  }

  if (step.wait !== undefined) {
    await sleep(Number(step.wait))
    return
  }

  if (step.expect !== undefined) {
    const timeout = step.timeout ?? 5000
    await page.locator(step.expect).first().waitFor({ state: 'visible', timeout })
    await sleep(stepDelay)
    return
  }

  throw new Error(`unknown step: ${JSON.stringify(step)}`)
}

function buildPalette(frameBuffers, colors, sampleFrames, sampleStride) {
  const stride = Math.max(1, Math.floor(frameBuffers.length / sampleFrames))
  const chunks = []
  for (let i = 0; i < frameBuffers.length; i += stride) {
    const png = PNG.sync.read(frameBuffers[i])
    const data = png.data
    const sample = new Uint8Array(Math.floor(data.length / sampleStride / 4) * 4)
    let out = 0
    for (let p = 0; p < data.length; p += 4 * sampleStride) {
      sample[out++] = data[p]
      sample[out++] = data[p + 1]
      sample[out++] = data[p + 2]
      sample[out++] = 255
    }
    chunks.push(sample)
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const combined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.length
  }
  return quantize(combined, colors, { format: 'rgb565' })
}

function encodeGif(frames, cfg) {
  const usable = frames.slice()
  const totalMs = usable[usable.length - 1].t

  const durations = []
  for (let i = 0; i < usable.length; i++) {
    const next = i + 1 < usable.length ? usable[i + 1].t : usable[i].t + 60
    durations.push(Math.min(400, Math.max(40, next - usable[i].t)))
  }

  let entries = usable.map((frame, i) => ({
    buffer: frame.buf,
    delay: durations[i],
  }))

  // Collapse huge frame counts instead of bloating the file.
  if (entries.length > cfg.maxFrames) {
    const keep = []
    const stride = Math.ceil(entries.length / cfg.maxFrames)
    for (let i = 0; i < entries.length; i += stride) {
      let delay = 0
      for (let j = i; j < Math.min(i + stride, entries.length); j++) delay += entries[j].delay
      keep.push({ ...entries[i], delay })
    }
    entries = keep
  }

  const palette = buildPalette(
    entries.map((entry) => entry.buffer),
    cfg.colors,
    10,
    32,
  )

  const gif = GIFEncoder()
  let previous = null
  let written = 0
  let skipped = 0
  let width = 0
  let height = 0

  for (const entry of entries) {
    const png = PNG.sync.read(entry.buffer)
    width = png.width
    height = png.height
    if (previous && previous.length === png.data.length && Buffer.compare(previous, png.data) === 0) {
      skipped++
      continue
    }
    previous = Buffer.from(png.data)
    const options = written === 0 ? { palette, delay: entry.delay } : { delay: entry.delay }
    gif.writeFrame(applyPalette(png.data, palette), png.width, png.height, options)
    written++
  }

  gif.finish()
  return { bytes: gif.bytes(), width, height, written, skipped, totalMs }
}

async function recordDemo({ browser, engine, server, demo, overrides }) {
  const { cfg, workDir, outputPath, output, name } = demo
  const previewDir = join(workDir, 'preview')

  rmSync(previewDir, { recursive: true, force: true })
  mkdirSync(previewDir, { recursive: true })

  const context = await browser.newContext({
    viewport: { width: cfg.viewport.width, height: cfg.viewport.height },
    deviceScaleFactor: 1,
    locale: 'en-US',
    reducedMotion: 'no-preference',
  })

  try {
    await installOverlay(context)
    const page = await context.newPage()
    const collector = createCollector(cfg)
    collector.attach(page)

    const steps = [...cfg.steps]
    const firstGoto = steps.length && steps[0].goto !== undefined ? steps.shift().goto : ''
    await page.goto(joinUrl(server.url, firstGoto), {
      waitUntil: 'domcontentloaded',
      timeout: cfg.timeout,
    })
    await page
      .waitForFunction(() => Boolean(window.__demoReel), null, { timeout: 15000 })
      .catch(() => log(`demo-reel: ${name}: overlay did not mount, no cursor`))
    await sleep(cfg.settle)

    const frames = []
    let capturing = true
    const captureStart = Date.now()

    const captureLoop = (async () => {
      while (capturing) {
        const at = Date.now() - captureStart
        try {
          frames.push({ t: at, buf: await page.screenshot({ type: 'png' }) })
        } catch {
          /* navigation in flight */
        }
        await sleep(35)
      }
    })()

    let failedStep = null
    for (let i = 0; i < steps.length; i++) {
      try {
        await runStep(page, steps[i], cfg, server.url)
      } catch (error) {
        failedStep = { index: i + 1, step: steps[i], error }
        break
      }
      if (Date.now() - captureStart > cfg.maxSeconds * 1000) {
        log(`demo-reel: ${name}: maxSeconds reached, stopping after step ${i + 1}`)
        break
      }
    }

    await sleep(400)
    capturing = false
    await captureLoop

    await collector.scanDom(page)

    if (failedStep) {
      const shot = join(workDir, 'failure.png')
      await page.screenshot({ path: shot }).catch(() => {})
      writeFileSync(
        join(workDir, 'issues.json'),
        `${JSON.stringify({ name, issues: collector.issues }, null, 2)}\n`,
      )
      throw new Error(
        `step ${failedStep.index} failed: ${JSON.stringify(failedStep.step)}\n` +
          `${failedStep.error.message}\n` +
          `screenshot written to ${shot}`,
      )
    }

    if (frames.length < 2) throw new Error('no frames captured')

    const result = encodeGif(frames, cfg)
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, Buffer.from(result.bytes))

    const previewIndexes = [
      0,
      Math.floor((frames.length - 1) / 3),
      Math.floor((2 * (frames.length - 1)) / 3),
      frames.length - 1,
    ]
    const preview = []
    for (const index of new Set(previewIndexes)) {
      const file = `frame-${String(index).padStart(4, '0')}.png`
      writeFileSync(join(previewDir, file), frames[index].buf)
      preview.push(join('.demo', name, 'preview', file))
    }

    const bytes = statSync(outputPath).size
    const sizeMb = bytes / (1024 * 1024)
    const strict = Boolean(overrides.strict ?? cfg.strict)
    const blocking = strict
      ? collector.issues.length > 0
      : collector.issues.some((issue) => issue.level === 'fail')

    const meta = {
      name,
      description: demo.description,
      order: demo.order,
      config: basename(demo.configPath),
      output,
      outputPath,
      bytes,
      sizeMb: Number(sizeMb.toFixed(2)),
      width: result.width,
      height: result.height,
      frames: result.written,
      mergedFrames: result.skipped,
      capturedFrames: frames.length,
      durationMs: Math.round(result.totalMs),
      engine,
      url: server.url,
      preview,
      issues: collector.issues,
      strict,
      blocking,
      overBudget: sizeMb > cfg.maxMb,
    }
    writeFileSync(join(workDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`)
    writeFileSync(
      join(workDir, 'issues.json'),
      `${JSON.stringify({ name, strict, blocking, issues: collector.issues }, null, 2)}\n`,
    )

    return meta
  } finally {
    await context.close().catch(() => {})
  }
}

function formatSize(meta) {
  if (meta.bytes < 100 * 1024) return `${Math.round(meta.bytes / 1024)} KB`
  return `${meta.sizeMb} MB`
}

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
