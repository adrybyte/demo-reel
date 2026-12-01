#!/usr/bin/env node
/**
 * Render the GitHub social preview from assets/logo-wordmark.svg.
 *
 * GitHub requires a raster image (1280x630, PNG/JPG) for the repository social
 * preview, so the SVG is rendered with the same installed Chrome the recorder
 * uses — no extra dependencies. Run it again whenever the logo changes.
 *
 * Usage: node scripts/render-social.mjs [--cwd .]
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import pngjs from 'pngjs'
import { chromium } from 'playwright-core'

const { PNG } = pngjs

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WIDTH = 1280
const HEIGHT = 630

const { values } = parseArgs({
  options: { cwd: { type: 'string', default: SKILL_ROOT } },
})

const cwd = resolve(values.cwd)
const svgPath = join(cwd, 'assets', 'logo-wordmark.svg')
const outPath = join(cwd, 'assets', 'social-preview.png')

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

function page(svg) {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; }
  body {
    background: #f8fafc;
    color: #0f172a;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 34px;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    border-top: 10px solid #1e293b;
  }
  .mark { width: 760px; height: 190px; }
  .tagline { font-size: 31px; color: #475569; letter-spacing: -0.4px; }
  .foot { position: absolute; bottom: 44px; font-size: 20px; color: #94a3b8; letter-spacing: 0.4px; }
</style></head>
<body>
  <div class="mark">${svg}</div>
  <div class="tagline">Record a web app demo. Ship the GIF in your README.</div>
  <div class="foot">OpenCode skill · Playwright · no external binaries</div>
</body></html>`
}

function inspect(file) {
  const png = PNG.sync.read(readFileSync(file))
  const colors = new Set()
  let sum = 0
  let sumSquares = 0
  let count = 0

  for (let i = 0; i < png.data.length; i += 4 * 11) {
    const luma = 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2]
    sum += luma
    sumSquares += luma * luma
    count++
    if (colors.size < 4000) {
      colors.add((png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2])
    }
  }

  const mean = sum / count
  const std = Math.sqrt(Math.max(0, sumSquares / count - mean * mean))
  return { width: png.width, height: png.height, colors: colors.size, std }
}

async function main() {
  if (!existsSync(svgPath)) throw new Error(`missing ${svgPath}`)

  const svg = readFileSync(svgPath, 'utf8')
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<svg /, '<svg style="width:100%;height:100%" ')

  const markPath = join(cwd, 'assets', 'logo.svg')
  if (!existsSync(markPath)) throw new Error(`missing ${markPath}`)
  const mark = readFileSync(markPath, 'utf8').replace(/<\?xml[^>]*\?>/g, '')

  const { browser, engine } = await launchBrowser()
  let result
  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    })
    const tab = await context.newPage()

    // Inline SVG may fail silently, so parse each file explicitly as image/svg+xml.
    const badSvg = await tab.evaluate((marks) => {
      for (const [name, markup] of Object.entries(marks)) {
        const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
        const error = doc.querySelector('parsererror')?.textContent?.split('\n')[0]
        if (error) return `${name}: ${error}`
      }
      return ''
    }, { 'logo.svg': mark, 'logo-wordmark.svg': svg })
    if (badSvg) throw new Error(`invalid SVG -> ${badSvg}`)

    await tab.setContent(page(svg), { waitUntil: 'load' })
    await tab.evaluate(() => document.fonts.ready)
    await tab.screenshot({ path: outPath })
    result = inspect(outPath)
    await context.close()
  } finally {
    await browser.close().catch(() => {})
  }

  const problems = []
  if (result.width !== WIDTH || result.height !== HEIGHT) {
    problems.push(`expected ${WIDTH}x${HEIGHT}, got ${result.width}x${result.height}`)
  }
  if (result.std < 4 || result.colors < 10) {
    problems.push(`image looks blank (std=${result.std.toFixed(1)}, colors=${result.colors})`)
  }
  if (statSync(outPath).size > 1024 * 1024) {
    problems.push('over 1 MB, GitHub may reject it')
  }

  console.log(`rendered ${outPath}`)
  console.log(`  engine    ${engine}`)
  console.log(`  canvas    ${result.width}x${result.height}`)
  console.log(`  colors    ${result.colors}`)
  console.log(`  size      ${(statSync(outPath).size / 1024).toFixed(0)} KB`)

  if (problems.length) {
    for (const problem of problems) console.error(`  problem   ${problem}`)
    process.exit(1)
  }
  console.log('  checks    passed')
}

main().catch((error) => {
  console.error(`render-social: ${error.message}`)
  process.exit(1)
})
