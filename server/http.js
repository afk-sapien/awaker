import {createServer} from 'node:http'
import {timingSafeEqual, randomBytes} from 'node:crypto'
import {contracts, validate} from './contracts.js'
import {bad} from './settings.js'
import {publicOrigin} from './config.js'
import {json, serveJson, serveStatic} from './static.js'
import {playerFile} from './provider.js'
// The browser only trusts the file while it is as fresh as a live fetch would have been, and it is
// the browser's rule, so the window is read from the module the browser reads it from.
import {SLIM_MAX_AGE} from '../dist/api.js'

const equal = (a, b) => typeof a === 'string' && typeof b === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const sessionCookie = req => req.headers.cookie?.split(';').map(part => part.trim())
  .find(part => part.startsWith('awaker_session='))?.slice('awaker_session='.length)

export function createHttpServer({service, worker, ntfy, adminToken, agentToken, publicUrl, dist, now = Date.now}) {
  // No tokens means no login, which suits a single owner on a trusted network.
  // Setting both turns on owner and agent roles for a service reachable more widely.
  const open = !adminToken && !agentToken
  if (!open && (![adminToken, agentToken].every(token => typeof token === 'string' && token.length >= 32 && /^[\x21-\x7e]+$/.test(token)) || equal(adminToken, agentToken))) {
    throw Error('Set distinct AWAKER_ADMIN_TOKEN and AWAKER_AGENT_TOKEN of at least 32 printable ASCII characters.')
  }
  const origin = publicOrigin(publicUrl)
  const sessions = new Map()
  const rates = new Map()
  let activeRequests = 0
  let testAt = -Infinity
  const cookie = (token, maxAge) => `awaker_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${origin.startsWith('https:') ? '; Secure' : ''}`

  async function body(req) {
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw bad('Content-Type must be application/json.', 415)
    }
    const chunks = []
    let size = 0
    // Do not destroy the socket before the client can receive the 413 response.
    for await (const chunk of req.iterator({destroyOnReturn: false})) {
      size += chunk.length
      if (size > 65536) throw bad('Request too large.', 413)
      chunks.push(chunk)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }
    catch { throw bad('Invalid JSON.') }
  }

  // Who is asking, by name. An agent that may write a correction has to be identifiable in the
  // record it writes, and the name is the client's own, so it is sanitised to exactly what an
  // override source accepts and never trusted for anything but a label. An agent token with no name
  // is still an agent, and so is a name that cannot be used. A request with no name at all and owner
  // access is the owner: the dashboard sends no such header, and an MCP client always does. With no
  // tokens set there is no owner access to go by, so a write that did not come from a page, which
  // always names its origin, is an agent too.
  const agentName = (req, auth) => {
    const raw = req.headers['x-awaker-agent']
    if (raw === undefined) return auth === 'agent' || (open && req.method !== 'GET' && !req.headers.origin) ? 'unnamed' : null
    const name = String(raw).trim().slice(0, 40)
    return /^[\w .-]{1,40}$/.test(name) ? name : 'unnamed'
  }

  function role(req) {
    if (open) return 'admin'
    // An explicit credential must never inherit owner access from a cookie.
    if (req.headers.authorization !== undefined) {
      const bearer = req.headers.authorization.startsWith('Bearer ') ? req.headers.authorization.slice(7) : ''
      if (equal(bearer, adminToken)) return 'admin'
      if (equal(bearer, agentToken)) return 'agent'
      return null
    }
    const token = sessionCookie(req)
    const expires = sessions.get(token)
    if (expires > now()) return 'admin'
    sessions.delete(token)
    return null
  }

  async function compute(res, operation) {
    if (activeRequests >= 4) {
      res.setHeader('Retry-After', '5')
      throw bad('Analysis is busy. Retry shortly.', 503)
    }
    activeRequests++
    try { return await operation() }
    finally { activeRequests-- }
  }

  const server = createServer(async (req, res) => {
    try {
      if (req.headers.host !== new URL(origin).host) throw bad('Unrecognized host. Open the address set in AWAKER_PUBLIC_URL, or change it to the one you use.', 403)
      if (req.headers.origin && req.headers.origin !== origin) throw bad('Unrecognized origin.', 403)
      let path
      try { path = new URL(req.url, origin).pathname } catch { throw bad('Malformed request address.') }
      if (path === '/healthz' && ['GET', 'HEAD'].includes(req.method)) {
        json(res, 200, {status: 'ok'})
        return
      }
      // A service already holds the slimmed directory from its last refresh, so it answers with that
      // instead of the generated file and there is no window where the file on disk is the older of
      // the two. Reading the snapshot never starts a refresh, so anonymous traffic cannot reach
      // Sleeper through this. A stale snapshot falls through to the file, which may be newer.
      if (path === '/players.json' && ['GET', 'HEAD'].includes(req.method)) {
        const current = service.playerDirectory?.()
        if (current && now() - current.at < SLIM_MAX_AGE) {
          serveJson(req, res, 'players.json', String(current.at), () => playerFile(current.players, current.at))
          return
        }
      }
      if (path.startsWith('/api/')) {
        // Behind a reverse proxy every client shares one address, so a credential gets its own
        // bucket and anonymous traffic cannot lock the owner or agent out. Anonymous requests
        // share a smaller allowance per address. Sign-in counts only failed attempts, in a bucket of
        // their own: guessing is slowed, but nobody can use up the owner's allowance with bad tokens.
        const auth = role(req)
        const principal = !open && auth
        const login = path === '/api/v1/session' && req.method === 'POST'
        const window = Math.floor(now() / 60000)
        for (const [name, value] of rates) if (value.window !== window) rates.delete(name)
        const limit = (key, max) => {
          if (!principal && !rates.has(key) && rates.size >= 1000) throw bad('Too many requests.', 429)
          const rate = rates.get(key) || {window, count: 0}
          rates.set(key, rate)
          if (++rate.count > max) {
            res.setHeader('Retry-After', '60')
            throw bad('Too many requests.', 429)
          }
        }
        if (!login) limit(principal ? `role:${auth}` : `ip:${req.socket.remoteAddress}`, principal || open ? 120 : 30)
        if (login) {
          if (req.headers.origin !== origin) throw bad('Same-origin login required.', 403)
          if (open) throw bad('This service has no owner token, so there is nothing to sign in to.', 409)
          const input = await body(req)
          if (!equal(input?.token, adminToken)) {
            limit(`login:${req.socket.remoteAddress}`, 30)
            throw bad('Invalid owner token.', 401)
          }
          for (const [key, until] of sessions) if (until <= now()) sessions.delete(key)
          if (sessions.size >= 100) sessions.delete(sessions.keys().next().value)
          const token = randomBytes(32).toString('hex')
          sessions.set(token, now() + 8 * 3600000)
          res.setHeader('Set-Cookie', cookie(token, 28800))
          json(res, 200, {connected: true})
          return
        }
        if (!auth) throw bad('Authorization required.', 401)
        const contract = contracts.find(item => path === `/api/v1${item.path}` && req.method === item.method)
        // A browser names its origin on every write, and a wrong one was refused above. No origin at all
        // is a program, and with no tokens set a program has no credential to show, so the tools answer
        // it. Settings and the owner's own list are still only the page's to write.
        const tool = open && contract && !req.headers.origin
        if (!req.headers.authorization && req.method !== 'GET' && req.headers.origin !== origin && !tool) {
          throw bad('Same-origin request required.', 403)
        }
        if (contract) {
          const input = validate(req.method === 'GET' ? Object.fromEntries(new URL(req.url, origin).searchParams) : await body(req), contract.inputSchema)
          const caller = {role: auth, agent: agentName(req, auth)}
          json(res, 200, await compute(res, () => service[contract.call](input, {caller})))
          return
        }
        if (auth !== 'admin') throw bad('Owner access required.', 403)
        if (path === '/api/v1/session' && req.method === 'DELETE') {
          sessions.delete(sessionCookie(req))
          res.setHeader('Set-Cookie', cookie('', 0))
          json(res, 200, {connected: false})
          return
        }
        if (path === '/api/v1/settings' && req.method === 'GET') {
          json(res, 200, {settings: service.settings(), worker: worker.status(), notifications: ntfy?.describe() || null, authRequired: !open})
          return
        }
        if (path === '/api/v1/settings' && req.method === 'PUT') {
          json(res, 200, {settings: service.saveSettings(await body(req))})
          return
        }
        // The owner's corrections are read and replaced as a whole list, exactly as the settings are.
        // The list this replaces is the owner's own: an agent's records are held by the service and
        // merged back, so an old tab cannot delete one by not knowing it existed. Writing one
        // correction at a time is a contract above, which is the only write an agent has.
        if (path === '/api/v1/overrides' && req.method === 'GET') {
          json(res, 200, {overrides: service.overrides()})
          return
        }
        if (path === '/api/v1/overrides' && req.method === 'PUT') {
          json(res, 200, {overrides: service.saveOverrides(await body(req))})
          return
        }
        // One control for taking back everything the agents wrote, since the whole-list save above
        // deliberately cannot.
        if (path === '/api/v1/overrides/agents' && req.method === 'DELETE') {
          json(res, 200, {overrides: service.clearAgentOverrides()})
          return
        }
        if (path === '/api/v1/client' && req.method === 'GET') {
          json(res, 200, await compute(res, () => service.client(false, new URL(req.url, origin).searchParams.get('players'))))
          return
        }
        if (path === '/api/v1/refresh' && req.method === 'POST') {
          json(res, 200, await compute(res, () => service.client(true, new URL(req.url, origin).searchParams.get('players'))))
          return
        }
        // The ntfy token is write-only. Responses describe the connection without it.
        if (path === '/api/v1/notifications' && ['PUT', 'DELETE'].includes(req.method) && ntfy) {
          json(res, 200, {notifications: req.method === 'PUT' ? ntfy.save(await body(req)) : ntfy.reset()})
          return
        }
        if (path === '/api/v1/notifications/test' && req.method === 'POST') {
          if (!ntfy?.configured()) throw bad('Choose an ntfy topic and save it first.', 409)
          if (now() - testAt < 10000) throw bad('Wait a few seconds between test messages.', 429)
          testAt = now()
          try {
            await ntfy.publish({type: 'test', title: 'Awaker notification test', message: 'Your Awaker notification connection is working.', url: `${origin}/integrations.html`})
          } catch (error) {
            throw bad(error.message, 502)
          }
          json(res, 200, {accepted: true, deviceDelivery: 'unconfirmed'})
          return
        }
        if (path === '/api/v1/scan' && req.method === 'POST') {
          json(res, 200, {worker: await compute(res, () => worker.scan())})
          return
        }
        throw bad('Endpoint not found.', 404)
      }
      await serveStatic(req, res, dist, path)
    } catch (error) {
      if (!req.complete) res.setHeader('Connection', 'close')
      // Expected refusals carry a status. Anything else is a fault the browser only hears about in general terms.
      if (!error.status) console.error('Request failed:', error?.stack || error)
      json(res, error.status || 500, {error: error.status ? error.message : 'Service request failed. Check provider availability or server configuration.'})
    }
  })
  server.requestTimeout = 30000
  server.headersTimeout = 15000
  return server
}
