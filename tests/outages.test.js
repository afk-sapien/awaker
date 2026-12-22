// What the app says when a source is missing, late or wrong: it keeps what it knows, says what it does
// not know, and never fills the gap with a guess.
import test from 'node:test'
import assert from 'node:assert/strict'

const node = () => ({innerHTML: '', textContent: '', value: '', hidden: false, style: {}, dataset: {}, classList: {toggle() {}, add() {}, remove() {}, contains: () => false}, setAttribute() {}, removeAttribute() {}, focus() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => []})
const app = node()
globalThis.localStorage = {getItem: () => null, setItem() {}}
globalThis.document = {activeElement: null, hidden: false, querySelector: s => s === '#app' ? app : null, querySelectorAll: () => [], body: {classList: {toggle() {}}}, documentElement: {style: {setProperty() {}}}, addEventListener() {}}
globalThis.location = {search: '', href: 'http://127.0.0.1/'}
globalThis.history = {replaceState() {}}
globalThis.window = {scrollTo() {}}

const {S} = await import('../dist/ui/state.js')
const {demo} = await import('../dist/demo.js')
const {readPreferences, applyPreferences} = await import('../dist/ui/preferences.js')
const {render} = await import('../dist/ui/render.js')
const {value} = await import('../dist/ui/core.js')
const {ensureFutureWeeks, refresh} = await import('../dist/ui/session.js')
const {ensureNews, rosterNewsHTML, playerNewsHTML} = await import('../dist/ui/news.js')
const {watchTally} = await import('../dist/ui/pages/watchroom.js')
const O = await import('../dist/ui/overrides.js')
const api = await import('../dist/api.js')
const {futurePoints} = await import('../dist/trades.js')
const {adjust, createOverrides} = await import('../dist/overrides.js')
const {playerIndex, resolveAthlete, readNews, condition} = await import('../dist/news.js')
const {lineupComparisons} = await import('../dist/lineup.js')
const {openStore} = await import('../server/store.js')
const {createService} = await import('../server/service.js')
const {createProvider, heldGames} = await import('../server/provider.js')

const answer = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}})
// Nothing here may reach the network, including a retry that outlives the test that started it.
const real = globalThis.fetch = async () => answer({}, 503)
function start(change = () => {}) {
  const data = demo()
  change(data)
  S.data = data; S.busy = false; S.serviceMode = false; S.serviceSettings = null; S.news = null
  S.overrides = []; S.overridesRev++
  applyPreferences(readPreferences(null))
  const l = data.leagues.find(x => x.enabled)
  S.leagueId = l.league_id
  O.syncOverrides()
  return {data, l}
}
const draw = view => { S.view = view; render(); return app.innerHTML }
const off = {espnScoreboard: false}
async function withService(change, run) {
  const store = openStore(':memory:'), data = demo(), at = Date.now()
  data.updatedAt = at
  data.sources = [{name: 'fixture', fetchedAt: at, maxAgeMs: 3600000, sourceUpdatedAt: null}]
  data.outlook = {weeks: [3, 4], data: Object.fromEntries([3, 4].map(w => [w, {projections: data.projections[w], games: data.games}])), loadedAt: at, errors: []}
  change(data)
  const service = createService({store, provider: async () => data})
  service.saveSettings({username: 'example', sources: {espnNews: false}})
  try { return await run(service, data, data.leagues.find(l => l.enabled)) } finally { store.close() }
}

test('without game status, start and sit says it cannot tell which games have started', async () => {
  const cannot = /cannot tell which games have started/
  start()
  assert.doesNotMatch(draw('lineup'), cannot)
  start(d => { d.games = {} })
  assert.match(draw('lineup'), cannot)
  S.data.nfl = {...S.data.nfl, week: S.data.week + 1}
  assert.doesNotMatch(draw('lineup'), cannot, 'a week that is not being played needs no warning')
  await withService(d => { d.games = {} }, async (service, data, l) => {
    const opportunities = await service.opportunities()
    assert.match(opportunities.limitations.join(' '), /cannot tell which games have started/)
    assert.equal(opportunities.complete, true, 'a switch the owner set does not pause every report')
    // Two starters sat down for whoever is left, so there is something to recommend.
    const matchup = l.matchups.find(m => m.roster_id === l.mine.roster_id)
    matchup.starters = matchup.starters.map((id, i) => i < 2 ? '0' : id)
    service.saveOverrides([])
    const digest = await service.digest(), lineup = digest.actions.find(a => a.type === 'lineup')
    assert.ok(lineup, JSON.stringify(digest.actions))
    assert.match(lineup.text, /check which games have started/i)
  })
  await withService(() => {}, async service => assert.deepEqual((await service.opportunities()).limitations, []))
})

test('an ESPN outage leaves the service the schedule it last read, and says so', async () => {
  const store = openStore(':memory:'), week = 5, games = {KC: {opponent: 'BUF', home: true, state: 'pre', start: new Date(Date.now() + 86400000).toISOString()}, BUF: {opponent: 'KC', home: false, state: 'pre', start: new Date(Date.now() + 86400000).toISOString()}}
  store.set('cache:games:2031:' + week, {at: Date.now() - 86400000, value: games})
  globalThis.fetch = async url => {
    url = String(url)
    if (url.includes('espn.com')) return answer({}, 503)
    if (url.includes('/state/nfl')) return answer({week, season: '2031', league_season: '2031', season_type: 'regular', display_week: week})
    if (/\/user\/[^/]+$/.test(url)) return answer({user_id: 'u1', username: 'someone'})
    if (url.includes('/leagues/nfl/')) return answer([{league_id: 'l1', name: 'League', status: 'in_season', season: '2031', roster_positions: ['QB', 'BN'], scoring_settings: {pass_yd: 0.04}}])
    if (url.endsWith('/rosters')) return answer([{roster_id: 1, owner_id: 'u1', players: ['1'], starters: ['1']}])
    if (url.endsWith('/users')) return answer([{user_id: 'u1', display_name: 'someone'}])
    if (url.includes('/matchups/')) return answer([{roster_id: 1, matchup_id: 1, players: ['1'], starters: ['1'], points: 0}])
    if (url.includes('/players/nfl/trending')) return answer([])
    if (url.includes('/players/nfl')) return answer({1: {full_name: 'A Player', position: 'QB', team: 'KC', active: true}})
    if (url.includes('/projections/')) return answer([{player_id: '1', team: 'KC', opponent: 'BUF', stats: {pass_yd: 200}}])
    return answer([])
  }
  try {
    const data = await createProvider(store)({username: 'someone', disabled: [], preferences: {}, sources: {}}).catch(e => e)
    if (data instanceof Error) throw data
    assert.deepEqual(data.games, games)
    assert.deepEqual(data.schedules[week], games)
    assert.ok(data.errors.includes('schedule/5 unavailable'))
  } finally { globalThis.fetch = real; api.setPersistence?.(async () => null); store.close() }
})

test('a held schedule does not say a game that has kicked off is still to come', () => {
  const now = Date.parse('2026-12-20T20:00:00Z'), at = (start, state) => heldGames({KC: {start, state}}, now).KC.state
  assert.equal(at('2026-12-21T01:00:00Z', 'pre'), 'pre')
  assert.equal(at('2026-12-20T18:00:00Z', 'pre'), 'in')
  assert.equal(at('2026-12-20T10:00:00Z', 'in'), 'post')
  assert.equal(at('2026-12-20T18:00:00Z', 'post'), 'post')
  assert.equal(heldGames({}, now), null)
  assert.equal(heldGames(undefined, now), null)
})

test('later weeks that failed to load are asked for again', async () => {
  start(d => { d.demo = false; d.nfl = {...d.nfl, season: '2032'} })
  let asked = 0
  globalThis.fetch = async url => { if (String(url).includes('scoreboard')) asked++; return answer({}, 503) }
  try {
    await ensureFutureWeeks()
    const first = asked
    assert.ok(first > 0)
    await ensureFutureWeeks()
    assert.ok(asked > first)
  } finally { globalThis.fetch = real }
})

test('a week that failed to load does not claim to be showing its previous scores', async () => {
  const {data} = start(d => { d.demo = false; d.nfl = {...d.nfl, season: '2033'}; d.leagues.forEach(l => { l.matchups = [] }) })
  globalThis.fetch = async () => answer({}, 503)
  try {
    await refresh()
    const errors = data.errors.join(' ')
    assert.match(errors, /refresh failed; no scores loaded for week 2\./)
    assert.doesNotMatch(errors, /showing previous scores/)
  } finally { globalThis.fetch = real }
})

test('a player ruled out for one week costs that week, not his whole season', () => {
  const players = {a: {position: 'WR', team: 'KC'}}, scoring = {rec: 1}, week = {projections: {a: {team: 'KC', stats: {rec: 8}}}, games: {KC: {opponent: 'BUF'}}}
  const lens = createOverrides({overrides: [{player: 'a', status: 'Out', from: 5, until: 5}]})
  assert.equal(futurePoints('a', week, players, scoring, lens, 5), 0)
  assert.equal(futurePoints('a', week, players, scoring, lens, 6), 8)
  assert.equal(futurePoints('a', {...week, games: null}, players, scoring, lens, 5), null, 'a week that did not load is still unknown')
})

test('taking points off a small projection stops at zero', () => {
  assert.equal(adjust(3, {points: {delta: -10}}), 0)
  assert.equal(adjust(-1, {points: {delta: -2}}), -3, 'a projection that was already negative may go lower')
})

test('start and sit names the designation a correction set, not only Sleeper’s', async () => {
  const {l} = start(), id = l.mine.starters.find(x => Number(value(x, l)) > 0 && S.data.games[S.data.players[x].team]?.state === 'pre')
  try {
    await O.setOverride({player: id, status: 'Out'})
    assert.match(draw('lineup'), / · ruled out</)
  } finally { await O.removeOverride(id) }
})

test('with game status off a starter on bye is named as one', () => {
  const players = {a: {position: 'WR', team: 'KC'}, b: {position: 'WR', team: 'BUF'}}
  const league = {roster_positions: ['WR', 'BN'], scoring_settings: {rec: 1}, matchups: [], mine: {roster_id: 1, starters: ['a'], players: ['a', 'b']}}
  const data = {week: 5, nfl: {week: 5}, players, games: {}, schedules: {5: {BUF: {opponent: 'NYJ'}}}, projections: {5: {b: {stats: {rec: 6}}}}}
  assert.equal(lineupComparisons(data, league).starters[0].projection, 0)
  const {data: page, l} = start(d => { d.games = {} }), id = l.mine.starters.find(x => page.players[x]?.team), team = page.players[id].team
  page.schedules[page.week] = {XXX: {opponent: 'YYY'}}
  for (const other of Object.values(page.players)) if (other.team && other.team !== team) page.schedules[page.week][other.team] = {opponent: 'XXX'}
  assert.match(draw('lineup'), / · no game this week</)
})

test('a free agent is on no team, which is not a bye', () => {
  const {data} = start(d => { d.games = {}; d.demo = false })
  S.serviceSettings = {sources: {...off, espnNews: false}}
  try {
    data.schedules[data.week] = {KC: {opponent: 'BUF'}}
    const free = {id: 'x', player: {position: 'WR', team: null, full_name: 'Free Agent'}, appearances: [{points: null}]}
    assert.deepEqual(watchTally([free]), {scored: 0, quiet: 1, bye: 0})
    const l = data.leagues.find(x => x.enabled), id = l.mine.starters.find(x => data.players[x])
    data.players[id] = {...data.players[id], team: null}
    S.filter = 'all'
    const card = draw('watch').split('data-player-id="' + id + '"')[1].split('</article>')[0]
    assert.match(card, /No NFL team/)
    assert.doesNotMatch(card, /bye/i)
  } finally { S.serviceSettings = null }
})

test('a saved bye filter keeps its button when nobody is on bye', () => {
  const {data} = start(d => { d.games = {}; d.demo = false })
  S.serviceSettings = {sources: {...off, espnNews: false}}
  try {
    data.schedules[data.week] = Object.fromEntries(Object.values(data.players).filter(p => p.team).map(p => [p.team, {opponent: 'KC'}]))
    S.filter = 'bye'
    assert.match(draw('watch'), /class="filter active" data-filter="bye"/)
  } finally { S.serviceSettings = null; S.filter = 'auto' }
})

test('the banner says whose corrections are in the numbers', async () => {
  const {l} = start(), [a, b] = l.mine.starters
  try {
    await O.writeOverrides([{player: a, points: {delta: 1}, source: 'agent:scout', at: 1}])
    assert.match(draw('lineup'), /One correction by an agent is in these numbers/)
    await O.writeOverrides([{player: a, points: {delta: 1}, source: 'agent:scout', at: 1}, {player: b, points: {delta: 1}, source: 'owner', at: 1}])
    assert.match(draw('lineup'), /2 corrections, 1 by an agent, are in these numbers/)
  } finally { await O.writeOverrides([]) }
})

test('a name match is refused when both sides carry an ESPN id and the ids differ', () => {
  const index = playerIndex({1: {full_name: 'Same Name', team: 'KC', espn_id: 11}, 2: {full_name: 'No Id', team: 'KC'}})
  assert.equal(resolveAthlete(index, {espnId: '99', name: 'Same Name'}), null)
  assert.deepEqual(resolveAthlete(index, {name: 'Same Name'}), {id: '1', match: 'name'})
  assert.deepEqual(resolveAthlete(index, {espnId: '99', name: 'No Id'}), {id: '2', match: 'name'})
})

const article = (n, published = '2026-12-20T12:00:00Z') => ({id: n, headline: 'Headline ' + n, published, type: 'Story', links: {web: {href: 'https://www.espn.com/nfl/story/' + n}}, categories: [{type: 'athlete', athlete: {id: 11, description: 'Same Name'}}]})
test('news limits, dates and undated conditions are taken as they are', () => {
  const players = {1: {full_name: 'Same Name', team: 'KC', espn_id: 11, injury_status: 'Out'}}, feed = {articles: [article(1), article(2)]}
  assert.equal(readNews({players, feed, ids: ['1'], limit: 0}).counts.articles, 0)
  const undated = readNews({players, feed, ids: ['1'], now: 5e12}).items.find(i => i.kind === 'condition')
  assert.equal(undated.published, null, 'a record with no date is not news from this minute')
  for (const bad of [8.7e15, 1e300, 1, -5]) assert.equal(condition({injury_status: 'Out', news_updated: bad}).updatedAt, null, String(bad))
  assert.equal(readNews({players, feed: {articles: [article(1, 9e15)]}, ids: ['1']}).counts.articles, 0)
})

test('a roster full of designations leaves room for the headlines', () => {
  start(d => { d.demo = false; d.players = {...Object.fromEntries(Array.from({length: 40}, (_, i) => ['h' + i, {full_name: 'Hurt ' + i, team: 'KC', position: 'WR', injury_status: 'Out'}])), 1: {full_name: 'Same Name', team: 'KC', position: 'WR', espn_id: 11}} })
  S.news = {state: 'ready', feed: {articles: [article(1), article(2)]}, at: Date.now()}
  const html = rosterNewsHTML(Object.keys(S.data.players))
  assert.match(html, /Headline 1/)
  assert.match(html, /Headline 2/)
})

test('a failed news refresh keeps the headlines it had and waits before asking again', async () => {
  start(d => { d.demo = false; d.players = {1: {full_name: 'Same Name', team: 'KC', position: 'WR', espn_id: 11}} })
  const feed = {articles: [article(1)]}
  S.news = {state: 'ready', feed, at: Date.now() - 3600000}
  let asked = 0
  globalThis.fetch = async () => { asked++; return answer({}, 503) }
  try {
    await ensureNews()
    assert.equal(S.news.feed, feed)
    assert.match(playerNewsHTML('1'), /Headline 1/)
    assert.match(playerNewsHTML('1'), /could not be refreshed/)
    const once = asked
    assert.ok(once > 0)
    await ensureNews()
    assert.equal(asked, once)
    await ensureNews(true)
    assert.ok(asked > once, 'asking on purpose still asks')
  } finally { globalThis.fetch = real; S.news = null }
})

test('a snapshot withholds a ruled-out player, dates its projections and keeps the opponent', async () => {
  const at = Date.now() - 1800000
  let id, playing
  await withService(d => {
    const l = d.leagues.find(x => x.enabled)
    ;[id, playing] = l.mine.starters.filter(x => d.projections[d.week][x] && d.players[x]?.team)
    d.players[id].injury_status = 'Out'
    d.games[d.players[id].team] = {...d.games[d.players[id].team], state: 'pre'}
    d.sources.push({name: 'projections/' + d.week, fetchedAt: at, maxAgeMs: 3600000, sourceUpdatedAt: null})
  }, async (service, d) => {
    const snapshot = await service.leagueSnapshot(), row = snapshot.players[id]
    assert.equal(row.projection.points, null)
    assert.equal(row.projection.ruledOut, true)
    assert.ok(row.projection.sleeperPoints > 0)
    assert.ok(!('ruledOut' in snapshot.players[playing].projection))
    assert.equal(snapshot.ages.projections.at, at)
    d.games[d.players[id].team].state = 'post'
    assert.ok((await service.leagueSnapshot()).players[id].projection.points > 0, 'once he has played, the pregame number stands')
  })
  await withService(d => {
    playing = d.leagues.find(x => x.enabled).mine.starters.find(x => d.players[x]?.team)
    d.schedules = {[d.week]: {[d.players[playing].team]: {opponent: 'BUF', source: 'sleeper'}}}
    d.games = {}
  }, async service => assert.deepEqual((await service.leagueSnapshot()).players[playing].game, {opponent: 'BUF', home: null, state: null}))
})
