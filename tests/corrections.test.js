// The write path for corrections, from both hands: an agent through MCP on a service with no tokens,
// and an owner in a browser that may be out of date, offline or looking at the demo. Each of these
// once lost or overwrote a record that belonged to somebody.
import {spawn} from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {openStore} from '../server/store.js'
import {createService} from '../server/service.js'
import {createWorker} from '../server/scheduler.js'
import {createHttpServer} from '../server/http.js'
import {contracts, validate} from '../server/contracts.js'
import {readSiteSources, securityHeaders, applySources} from '../server/static.js'
import {clientName} from '../server/mcp.js'
import {demo} from '../dist/demo.js'

function fixture(at = Date.now()) {
  const d = demo()
  d.updatedAt = at
  d.sources = [{name: 'fixture', fetchedAt: at, maxAgeMs: 3600000, sourceUpdatedAt: null}]
  d.outlook = {weeks: [3, 4], data: Object.fromEntries([3, 4].map(w => [w, {projections: d.projections[w], games: d.games}])), loadedAt: at, errors: []}
  return d
}
function setup({sources = {espnNews: false}, ...options} = {}) {
  const store = openStore(':memory:'), data = fixture()
  const service = createService({store, provider: async config => { setup.config = config; return data }, ...options})
  service.saveSettings({username: 'example', sources})
  return {store, service, data, week: data.week, season: Number(data.nfl.season), ids: data.leagues.find(l => l.enabled).mine.players}
}
const agent = name => ({caller: {role: 'agent', agent: name}})
const owner = {caller: {role: 'admin', agent: null}}
const status = fn => fn.then(() => 200, error => error.status ?? error)

async function openService(port, run) {
  const world = setup(), base = `http://127.0.0.1:${port}`
  const server = createHttpServer({service: world.service, worker: createWorker({store: world.store, service: world.service}), publicUrl: base, dist: resolve('dist')})
  await new Promise(done => server.listen(port, '127.0.0.1', done))
  try { await run({...world, base}) } finally { await new Promise(done => server.close(done)); world.store.close() }
}

test('with no tokens set, the MCP bridge can call every kind of tool and signs what it writes', async () => {
  await openService(18491, async ({service, base, ids}) => {
    const messages = [
      {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25', clientInfo: {name: 'my/agent', version: '1'}, capabilities: {}}},
      {jsonrpc: '2.0', method: 'notifications/initialized'},
      {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'get_snapshot', arguments: {}}},
      {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'set_override', arguments: {playerId: ids[0], points: {multiplier: .5}, reason: 'limited all week'}}}
    ]
    const env = {...process.env, AWAKER_API_URL: base}
    for (const key of ['AWAKER_AGENT_TOKEN', 'SUNDAY_AGENT_TOKEN', 'SUNDAY_API_URL']) delete env[key]
    const child = spawn(process.execPath, ['server/mcp.js'], {env, stdio: ['pipe', 'pipe', 'inherit']})
    let output = ''
    child.stdout.on('data', part => { output += part })
    child.stdin.end(messages.map(m => JSON.stringify(m)).join('\n') + '\n')
    await new Promise((done, fail) => { child.on('exit', done); child.on('error', fail) })
    const [, snapshot, written] = output.trim().split('\n').map(line => JSON.parse(line).result)
    assert.ok(!snapshot.isError, snapshot.content[0].text.slice(0, 200))
    assert.equal(snapshot.structuredContent.overrides.youAre, 'agent:my-agent')
    assert.ok(!written.isError, written.content[0].text.slice(0, 200))
    assert.deepEqual(service.overrides().map(r => r.source), ['agent:my-agent'])
  })
})

test('with no tokens set, only the dashboard is the owner and a nameless caller is an agent', async () => {
  await openService(18492, async ({service, base, ids}) => {
    const post = (headers, body) => fetch(base + '/api/v1/overrides/set', {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)})
    service.saveOverrides([{player: ids[0], status: 'Out', note: 'the owner knows'}])
    const take = {playerId: ids[0], points: {multiplier: 2}, reason: 'I disagree'}
    for (const headers of [{}, {'X-Awaker-Agent': 'bad/name'}, {'X-Awaker-Agent': '///'}, {'X-Awaker-Agent': 'scout'}]) {
      assert.equal((await post(headers, take)).status, 403, JSON.stringify(headers))
    }
    assert.equal((await post({'X-Awaker-Agent': 'bad/name'}, {...take, playerId: ids[1]})).status, 200)
    assert.equal(service.overrides().find(r => r.player === ids[1]).source, 'agent:unnamed')
    // The dashboard sends the origin every browser sends and no agent name, so it stays the owner.
    assert.equal((await post({Origin: base}, take)).status, 200)
    assert.equal(service.overrides().find(r => r.player === ids[0]).source, 'owner')
    // Reading without an origin is for tools. Settings and the owner's own list still need the page.
    assert.equal((await post({Origin: 'https://evil.example'}, take)).status, 403)
    const settings = await fetch(base + '/api/v1/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: '{}'})
    assert.equal(settings.status, 403)
    const list = await fetch(base + '/api/v1/overrides', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: '{"overrides":[]}'})
    assert.equal(list.status, 403)
  })
})

test('a client name becomes a label the store accepts, whatever the client called itself', () => {
  assert.equal(clientName({name: 'bad/name'}), 'bad-name')
  assert.equal(clientName({name: '@scope/tool (beta)'}), 'scope-tool -beta')
  for (const info of [{name: '日本'}, {name: '  '}, {}, null, {name: 7}]) assert.equal(clientName(info), 'unnamed', JSON.stringify(info))
  assert.ok(clientName({name: 'x'.repeat(90)}).length <= 40)
})

test('the owner can save one change without sending, or knowing, the rest of the list', () => {
  const {store, service, ids, season} = setup()
  service.saveOverrides([{player: ids[0], points: {delta: 1}}, {player: ids[1], points: {delta: 2}}])
  // A tab opened before the second record existed changes only what it means to change.
  service.saveOverrides({set: [{player: ids[2], points: {delta: 3}}], remove: [ids[0]]})
  assert.deepEqual(service.overrides().map(r => r.player).sort(), [ids[1], ids[2]].sort())
  assert.ok(service.overrides().every(r => r.source === 'owner'))
  assert.throws(() => service.saveOverrides({set: 'all'}), /list/)
  assert.throws(() => service.saveOverrides({set: [{note: 'nobody'}]}), /player id/)
  assert.throws(() => service.saveOverrides({}), /list/)
  assert.equal(service.overrides().length, 2, 'a refused save changes nothing')
  store.close()
})

test('a one-change save replaces an agent on that player only, and an old whole list replaces none it did not change', async () => {
  const {store, service, ids} = setup()
  const why = {points: {delta: -2}, reason: 'limited in practice'}
  await service.setOverride({playerId: ids[0], ...why}, agent('scout'))
  await service.setOverride({playerId: ids[1], ...why}, agent('scout'))
  service.saveOverrides({set: [{player: ids[0], points: {delta: 5}}], remove: [ids[1]]})
  assert.deepEqual(service.overrides().map(r => [r.player, r.source]).sort(), [[ids[0], 'owner'], [ids[1], 'agent:scout']].sort())
  store.close()
})

test('an owner record that has run out does not keep an agent off the player, and is not deleted', async () => {
  const {store, service, data, ids, season} = setup()
  data.week = 5; data.nfl.week = 5
  data.projections[5] = data.projections[2]
  service.saveOverrides([{player: ids[0], status: 'Out', until: 3, season, at: 1}, {player: ids[1], status: 'Out', season: season - 1, at: 1}, {player: ids[2], status: 'Out', season, at: 1}])
  const why = {points: {delta: -2}, reason: 'limited in practice'}
  assert.equal(await status(service.setOverride({playerId: ids[0], ...why}, agent('scout'))), 200)
  assert.equal(await status(service.setOverride({playerId: ids[1], ...why}, agent('scout'))), 200)
  assert.equal(await status(service.setOverride({playerId: ids[2], ...why}, agent('scout'))), 403)
  assert.equal(service.overrides().filter(r => r.source === 'owner').length, 3, 'the owner wrote them and may want them back')
  // Taking the agent's record back from the dashboard leaves the owner's old one alone.
  await service.setOverride({playerId: ids[0], remove: true}, owner)
  assert.deepEqual(service.overrides().filter(r => r.player === ids[0]).map(r => r.source), ['owner'])
  store.close()
})

test('an agent record that has run out stops counting against the limit', async () => {
  const {store, service, data, week, season} = setup()
  for (let i = 0; i < 60; i++) data.players[`9000${i}`] = {full_name: `Spare ${i}`, position: 'WR', team: 'BUF'}
  store.set('overrides', Array.from({length: 50}, (_, i) => ({player: `9000${i}`, points: {delta: 1}, reason: 'last week', season, until: week - 1, source: 'agent:scout', at: 1})))
  assert.equal(await status(service.setOverride({playerId: '900055', points: {delta: 1}, reason: 'this week'}, agent('scout'))), 200)
  assert.deepEqual(service.overrides().map(r => r.player), ['900055'], 'a dead agent record is cleared out on the way')
  store.close()
})

test('a correction the store would quietly change is refused with the reason', async () => {
  const {store, service, week, ids} = setup()
  const schema = contracts.find(c => c.name === 'set_override').inputSchema
  const input = extra => ({playerId: ids[0], reason: 'limited in practice', ...extra})
  assert.throws(() => validate(input({points: {multiplier: 9}}), schema), /out of range/)
  assert.throws(() => validate(input({points: {delta: -500}}), schema), /out of range/)
  assert.throws(() => validate(input({points: {multiplier: -1}}), schema), /out of range/)
  validate(input({points: {multiplier: 0, delta: -100}}), schema)
  await assert.rejects(service.setOverride(input({points: {delta: 1}, until: week - 1}), agent('scout')), /already over/)
  await assert.rejects(service.setOverride(input({points: {delta: 1}, from: week + 3, until: week + 1}), agent('scout')), /before/)
  const later = await service.setOverride(input({points: {delta: 1}, from: week + 2}), agent('scout'))
  assert.deepEqual([later.correction.from, later.correction.until], [week + 2, week + 2])
  assert.equal(await status(service.setOverride(input({playerId: 'constructor', points: {delta: 1}}), agent('scout'))), 404)
  store.close()
})

test('a saved correction belongs to the season it was written in', async () => {
  const {store, service, ids, season} = setup()
  await service.status()
  service.saveOverrides([{player: ids[0], points: {delta: 1}}])
  assert.equal(service.overrides()[0].season, season)
  store.close()
})

test('the owner is told which corrections are their own, and status reads the corrected designation', async () => {
  const {store, service, ids, data} = setup()
  const written = await service.setOverride({playerId: ids[0], status: 'Out', reason: 'ruled out at practice'}, owner)
  assert.equal(written.correction.mine, true)
  const row = (await service.status()).players.find(p => p.id === ids[0])
  assert.equal(row.injuryStatus, 'Out')
  assert.equal(row.sleeperInjuryStatus, data.players[ids[0]].injury_status || null)
  const other = (await service.status()).players.find(p => p.id !== ids[0])
  assert.ok(!('sleeperInjuryStatus' in other))
  store.close()
})

test('a source switched off in site.json is off for the service too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'awaker-site-')), original = globalThis.fetch
  try {
    assert.deepEqual(readSiteSources(dir), {}, 'no file is no opinion')
    writeFileSync(join(dir, 'site.json'), '{"sources":{"espnScoreboard":false,"espnNews":false}}')
    const siteSources = readSiteSources(dir)
    assert.deepEqual(siteSources, {espnScoreboard: false, espnNews: false})
    globalThis.fetch = async url => { throw Error(`asked ${url}`) }
    const {store, service} = setup({sources: {espnNews: true, espnScoreboard: true}, siteSources})
    assert.doesNotMatch(securityHeaders['Content-Security-Policy'], /espn/)
    const news = await service.news({})
    assert.ok(!news.warnings.some(w => /ESPN/.test(w)), news.warnings.join())
    assert.deepEqual([setup.config.sources.espnScoreboard, setup.config.sources.espnNews], [false, false])
    assert.equal(service.settings().sources.espnNews, true, 'the owner’s own setting is kept as it was')
    writeFileSync(join(dir, 'site.json'), 'not json')
    assert.deepEqual(readSiteSources(dir), {})
    store.close()
  } finally { globalThis.fetch = original; applySources({}); rmSync(dir, {recursive: true}) }
})
