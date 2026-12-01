#!/usr/bin/env node
/**
 * Minimal static file server used for plain HTML projects.
 * Usage: node serve-static.mjs <port> <root>
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'

const port = Number(process.argv[2] ?? 4173)
const root = resolve(process.argv[3] ?? process.cwd())

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0])
  const target = resolve(join(root, normalize(decoded)))
  if (target !== root && !target.startsWith(root + sep)) return null
  return target
}

function sendFile(res, file) {
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  createReadStream(file).pipe(res)
}

const server = createServer((req, res) => {
  let target = safePath(req.url ?? '/')
  if (!target) {
    res.writeHead(403).end('forbidden')
    return
  }

  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html')

  if (existsSync(target)) {
    sendFile(res, target)
    return
  }

  // SPA fallback
  const fallback = join(root, 'index.html')
  if (existsSync(fallback)) {
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' })
    createReadStream(fallback).pipe(res)
    return
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found')
})

server.listen(port, () => {
  const actual = server.address().port
  console.error(`static server: http://localhost:${actual} -> ${root}`)
})

process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))
