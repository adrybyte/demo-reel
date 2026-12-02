/**
 * demo-reel inspector.
 *
 * Pure checks over a finished recording: size budget, blank or frozen frames
 * and the runtime issues collected while recording. The CLI in
 * scripts/inspect-gif.mjs formats this data; the studio renders it in the UI.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import pngjs from 'pngjs'

const { PNG } = pngjs

export function readMeta(cwd, name) {
  const metaPath = join(cwd, '.demo', name, 'meta.json')
  if (!existsSync(metaPath)) return null
  try {
    return { metaPath, meta: JSON.parse(readFileSync(metaPath, 'utf8')) }
  } catch {
    return null
  }
}

/** Cheap statistics over a PNG, used to spot blank frames. */
export function analyzePng(file) {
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

/**
 * @returns {{
 *   name: string,
 *   ok: boolean,
 *   error: string | null,
 *   meta: object | null,
 *   gifPath: string | null,
 *   sizeMb: number | null,
 *   problems: string[],
 *   frames: object[],
 *   issues: object[],
 *   blockingIssues: object[],
 * } | { name: string, ok: false, error: string }}
 */
export function inspectDemo({ cwd, name, file, allowIssues = false }) {
  const found = readMeta(cwd, name)
  if (!found) {
    return { name, ok: false, error: `no .demo/${name}/meta.json — record it first`, problems: [], frames: [], issues: [], blockingIssues: [], meta: null, gifPath: null, sizeMb: null }
  }

  const { meta } = found
  const gifPath = resolve(cwd, file ?? meta.outputPath ?? meta.output ?? 'docs/demo.gif')
  const problems = []

  if (!existsSync(gifPath)) {
    return { name, ok: false, error: `GIF not found at ${gifPath}`, problems: [], frames: [], issues: [], blockingIssues: [], meta, gifPath, sizeMb: null }
  }

  const header = readFileSync(gifPath).subarray(0, 6).toString('ascii')
  if (header !== 'GIF87a' && header !== 'GIF89a') {
    return { name, ok: false, error: `${gifPath} is not a GIF (header: ${header})`, problems: [], frames: [], issues: [], blockingIssues: [], meta, gifPath, sizeMb: null }
  }

  const sizeMb = statSync(gifPath).size / (1024 * 1024)

  if (sizeMb > 5) problems.push(`GIF is ${sizeMb.toFixed(2)} MB, over the 5 MB budget`)

  const previewFiles = (meta.preview ?? [])
    .map((entry) => resolve(cwd, entry))
    .filter((entry) => existsSync(entry))
  const frames = previewFiles.map(analyzePng)

  for (const stat of frames) {
    const short = stat.file.split(/[\\/]/).pop()
    if (stat.std < 4 || stat.colors < 10) {
      problems.push(`${short} looks blank (std=${stat.std}, colors=${stat.colors})`)
    }
  }

  if (frames.length >= 2) {
    const first = frames[0]
    const last = frames[frames.length - 1]
    if (first.signature === last.signature) {
      problems.push('first and last preview frames are identical — the recording may be frozen')
    }
  }

  const issues = meta.issues ?? []
  const blockingIssues = meta.blocking
    ? issues
    : issues.filter((issue) => issue.level === 'fail')

  if (blockingIssues.length && !allowIssues) {
    problems.push(
      `${blockingIssues.length} blocking runtime issue(s); fix the app or allow issues`,
    )
  }

  return {
    name,
    ok: problems.length === 0,
    error: null,
    meta,
    gifPath,
    sizeMb: Number(sizeMb.toFixed(2)),
    problems,
    frames,
    issues,
    blockingIssues,
  }
}

/** Names of every demo with a finished recording in .demo/. */
export function listRecorded(cwd) {
  const root = join(cwd, '.demo')
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(join(root, name, 'meta.json')))
}
