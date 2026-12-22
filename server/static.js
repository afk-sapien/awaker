import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {readFile, realpath} from 'node:fs/promises'
import {resolve, extname, sep} from 'node:path'
import {bad} from './settings.js'
// The page's own declaration of what it reaches, so the policy below cannot fall behind the code.
import {originsFor, requiredOrigins} from '../dist/origins.js'
import {SITE_FILE, SITE_LIMIT, siteConfig} from '../dist/site.js'

const policy = origins => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  `img-src 'self' ${origins.img.join(' ')}`,
  `connect-src 'self' ${origins.connect.join(' ')}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ')

export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': policy(requiredOrigins)
}

// A deployment with every source for an origin switched off reaches that origin for nothing, so the
// browser stops being handed permission to go there: a request that slipped through a switch is then
// a refused request rather than a quiet one. Called at startup and again whenever the settings are
// saved; every response spreads this object as it is written, so the next one carries the new policy.
export const applySources = sources => {
  securityHeaders['Content-Security-Policy'] = policy(originsFor(sources))
}

// What this deployment's own site.json switches off. The browser reads the same file through the same
// siteConfig, so a host that says no to a source is heard by the page and by the service behind it.
// Read once at startup, like the rest of the configuration. No file, or a broken one, is no opinion.
export function readSiteSources(dist) {
  try {
    const text = readFileSync(resolve(dist, SITE_FILE), 'utf8')
    return siteConfig(text.length > SITE_LIMIT ? null : JSON.parse(text)).sources
  } catch { return {} }
}

export function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value))
  // League data is a few megabytes of repetitive JSON, and it is fetched every 45 seconds.
  const gzip = body.length > 4096 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''))
  res.writeHead(status, {...securityHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding', ...(gzip ? {'Content-Encoding': 'gzip'} : {})})
  res.end(gzip ? gzipSync(body, {level: 4}) : body)
}

export async function serveStatic(req, res, dist, path) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD')
    throw bad('Method not allowed.', 405)
  }
  let decoded
  try { decoded = decodeURIComponent(path) } catch { throw bad('Invalid URL encoding.') }
  if (decoded.includes('\0') || decoded.split(/[\\/]/).some(part => part.startsWith('.'))) {
    throw bad('Not found.', 404)
  }
  const root = await realpath(dist)
  let filename
  try { filename = await realpath(resolve(root, '.' + (decoded === '/' ? '/index.html' : decoded))) }
  catch { throw bad('Not found.', 404) }
  if (!filename.startsWith(root + sep)) throw bad('Not found.', 404)
  const type = types[extname(filename)]
  if (!type) throw bad('Not found.', 404)
  let file
  try { file = await readFile(filename) } catch { throw bad('Not found.', 404) }
  // Files are revalidated on every load (no-cache) and answered with 304 when unchanged, so a new release is picked up without versioned URLs.
  const gzip = compressible.has(extname(filename)) && file.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))
  const etag = `"${createHash('sha256').update(file).digest('base64url').slice(0, 27)}${gzip ? '-gz' : ''}"`
  const headers = {...securityHeaders, 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, ...(compressible.has(extname(filename)) ? {Vary: 'Accept-Encoding'} : {})}
  const match = String(req.headers['if-none-match'] || '').split(',').map(tag => tag.trim().replace(/^W\//, ''))
  if (match.includes(etag) || match.includes('*')) { res.writeHead(304, headers); return res.end() }
  const body = gzip ? gzipCached(filename, etag, file) : file
  res.writeHead(200, {...headers, ...(gzip ? {'Content-Encoding': 'gzip'} : {}), 'Content-Length': body.length})
  res.end(req.method === 'HEAD' ? undefined : body)
}

// A JSON body the service holds in memory rather than on disk, revalidated and compressed like a
// file. Both are kept until the version changes, so reloads never rebuild half a megabyte of
// player directory, and an anonymous caller cannot make the service compress it over and over.
const computed = new Map()
export function serveJson(req, res, name, version, build) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD')
    throw bad('Method not allowed.', 405)
  }
  let held = computed.get(name)
  if (held?.version !== version) {
    const file = Buffer.from(JSON.stringify(build()))
    held = {version, file, hash: createHash('sha256').update(file).digest('base64url').slice(0, 27)}
    computed.set(name, held)
  }
  const gzip = held.file.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))
  const etag = `"${held.hash}${gzip ? '-gz' : ''}"`
  const headers = {...securityHeaders, 'Content-Type': types['.json'], 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding'}
  const match = String(req.headers['if-none-match'] || '').split(',').map(tag => tag.trim().replace(/^W\//, ''))
  if (match.includes(etag) || match.includes('*')) { res.writeHead(304, headers); return res.end() }
  const body = gzip ? gzipCached(name, etag, held.file) : held.file
  res.writeHead(200, {...headers, ...(gzip ? {'Content-Encoding': 'gzip'} : {}), 'Content-Length': body.length})
  res.end(req.method === 'HEAD' ? undefined : body)
}

// .json is here for the slimmed player directory scripts/slim-players.js writes into dist.
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'}
const compressible = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt'])
const gzipped = new Map()
function gzipCached(filename, etag, file) {
  const hit = gzipped.get(filename)
  if (hit?.etag === etag) return hit.body
  const body = gzipSync(file, {level: 6})
  gzipped.set(filename, {etag, body})
  return body
}
