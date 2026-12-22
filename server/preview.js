import {createServer} from 'node:http'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {config} from './config.js'
import {applySources, json, readSiteSources, serveStatic} from './static.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const {host, port, publicUrl} = config()
applySources(readSiteSources(resolve(root, 'dist')))
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== new URL(publicUrl).host) return json(res, 403, {error: 'Unrecognized host. Open the address set in AWAKER_PUBLIC_URL, or change it to the one you use.'})
    let pathname
    try { ({pathname} = new URL(req.url, publicUrl)) } catch { return json(res, 400, {error: 'Malformed request address.'}) }
    if (pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) return json(res, 200, {status: 'ok'})
    await serveStatic(req, res, resolve(root, 'dist'), pathname)
  } catch (error) {
    json(res, error.status || 500, {error: error.status ? error.message : 'Request failed.'})
  }
})
server.requestTimeout = 30000
server.headersTimeout = 15000
server.listen(port, host, () => {
  console.log(`Awaker dashboard: ${publicUrl}`)
  console.log('Set SLEEPER_USERNAME to also run scheduled reports and notifications for that account.')
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close())
