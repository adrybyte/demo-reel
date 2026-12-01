import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const FRAMEWORKS = [
  { dep: 'next', name: 'next', port: 3000 },
  { dep: 'nuxt', name: 'nuxt', port: 3000 },
  { dep: 'vite', name: 'vite', port: 5173 },
  { dep: 'astro', name: 'astro', port: 4321 },
  { dep: '@sveltejs/kit', name: 'sveltekit', port: 5173 },
  { dep: 'react-scripts', name: 'cra', port: 3000 },
  { dep: '@angular/cli', name: 'angular', port: 4200 },
  { dep: '@vue/cli-service', name: 'vue-cli', port: 8080 },
  { dep: 'remix', name: 'remix', port: 3000 },
]

const MANAGERS = [
  { lock: 'pnpm-lock.yaml', name: 'pnpm' },
  { lock: 'yarn.lock', name: 'yarn' },
  { lock: 'bun.lockb', name: 'bun' },
  { lock: 'bun.lock', name: 'bun' },
  { lock: 'package-lock.json', name: 'npm' },
]

const COMMON_PORTS = [5173, 3000, 4173, 4321, 8080, 4200]

function readPackage(dir) {
  const file = join(dir, 'package.json')
  if (!existsSync(file)) return null
  try {
    // Strip BOM: some Windows editors write UTF-8 with one.
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function detectManager(dir) {
  for (const entry of MANAGERS) {
    if (existsSync(join(dir, entry.lock))) return entry.name
  }
  return 'npm'
}

function runCommand(manager, script) {
  if (manager === 'npm') return `npm run ${script}`
  if (manager === 'pnpm') return `pnpm run ${script}`
  if (manager === 'yarn') return `yarn ${script}`
  if (manager === 'bun') return `bun run ${script}`
  return `npm run ${script}`
}

/**
 * Inspect a project directory and work out how to start it.
 * @param {string} dir absolute path of the app repo
 * @param {string} skillRoot absolute path of the demo-reel skill
 */
export function detectApp(dir, skillRoot = SKILL_ROOT) {
  const pkg = readPackage(dir)
  const manager = detectManager(dir)

  if (!pkg) {
    if (existsSync(join(dir, 'index.html'))) {
      return {
        mode: 'static',
        framework: 'static',
        packageManager: null,
        command: `"${process.execPath}" "${join(skillRoot, 'scripts', 'serve-static.mjs')}" {port} "${dir}"`,
        port: 0,
        ports: [],
      }
    }
    throw new Error(
      `No package.json and no index.html in ${dir}. Add a "start" and "url" to demo.yaml.`,
    )
  }

  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const framework = FRAMEWORKS.find((f) => deps[f.dep])
  const scripts = pkg.scripts ?? {}
  const port = framework?.port ?? 3000

  if (scripts.dev) {
    return {
      mode: 'dev',
      framework: framework?.name ?? 'node',
      packageManager: manager,
      command: runCommand(manager, 'dev'),
      port,
      ports: [port, ...COMMON_PORTS],
    }
  }

  if (scripts.preview) {
    return {
      mode: 'preview',
      framework: framework?.name ?? 'node',
      packageManager: manager,
      command: runCommand(manager, 'preview'),
      port: framework?.name === 'vite' ? 4173 : port,
      ports: [framework?.name === 'vite' ? 4173 : port, ...COMMON_PORTS],
    }
  }

  if (existsSync(join(dir, 'index.html'))) {
    return {
      mode: 'static',
      framework: 'static',
      packageManager: null,
      command: `"${process.execPath}" "${join(skillRoot, 'scripts', 'serve-static.mjs')}" {port} "${dir}"`,
      port: 0,
        ports: [],
    }
  }

  throw new Error(
    `No "dev" or "preview" script in package.json of ${dir}. Add a "start" and "url" to demo.yaml.`,
  )
}

const isMain =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isMain) {
  const dir = resolve(process.argv[2] ?? process.cwd())
  try {
    const info = detectApp(dir)
    console.log(JSON.stringify({ dir, ...info, url: `http://localhost:${info.port}` }, null, 2))
  } catch (error) {
    console.error(`error: ${error.message}`)
    process.exit(1)
  }
}
