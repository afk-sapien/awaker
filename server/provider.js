import {defenseWeeks} from '../dist/defenses.js';
import {STAT_FALLBACKS} from '../dist/engine.js';
import {sourceEnabled} from '../dist/sources.js';
import * as api from '../dist/api.js';
// The dashboard reads a handful of fields for a few thousand relevant players. Sleeper's directory is
// about 15 MB of everyone who ever played, and it used to ride along on every 45 second refresh.
// The condition fields ride along because the news feed reads them, and because they were already
// being fetched and then dropped on the way to the browser: the slim directory carried injury_status
// alone, so a body part or a note Sleeper had sent reached nobody. espn_id is here for the same
// reason: it is the exact key from an ESPN article to a player, and it cannot be recovered later.
// Measured on the live directory, the seven added fields cost about 170 KB raw across 3300 players,
// most of it news_updated, against a file that was already near 500 KB.
// player_id repeats the key of the row it sits on, which is what lets a row carry its own identity
// once it has been handed to a function on its own: an owner's override is found by id, and the
// injury pill is drawn from a player object with no id beside it in a dozen places.
const FIELDS=['player_id','full_name','first_name','last_name','position','fantasy_positions','team','number','injury_status','active',
 'espn_id','news_updated','injury_body_part','injury_notes','injury_start_date','practice_participation','practice_description'];
// status is Active for 2876 of 3317 and names a retirement for most of the rest, so it is kept only
// where it says something about a player who could be picked up: on a team, and not Active.
const rosterStatus=p=>p.team&&p.status&&p.status!=='Active'?p.status:null;
const FANTASY=new Set(['QB','RB','WR','TE','K','DEF']);
const slimCache=new WeakMap();
export function leagueFailure(league,error){
 const label=league.name?`${league.name} (${league.league_id})`:`League ${league.league_id}`
 return `${label}: ${error?.code==='LEAGUE_DATA'?error.message:'league refresh failed. Try Refresh.'}`
}
// The one shape of players.json, whether scripts/slim-players.js writes it or a running service
// answers with the directory from its last refresh. The browser checks generatedAt before using it.
export function playerFile(players,at){
 if(!players||typeof players!=='object'||Array.isArray(players))throw Error('The player directory must be an object keyed by player id.')
 return {generatedAt:new Date(at).toISOString(),count:Object.keys(players).length,players}
}
export function slimPlayers(players,leagues=[]){
 if(!slimCache.has(players)){
  const base={};
  for(const [id,p]of Object.entries(players)){
   if(!p||!(FANTASY.has(p.position)||(p.fantasy_positions||[]).some(x=>FANTASY.has(x)))||(p.active===false&&!p.team))continue;
   base[id]=Object.fromEntries([...FIELDS.filter(k=>p[k]!==undefined&&p[k]!==null).map(k=>[k,p[k]]),...(rosterStatus(p)?[['status',p.status]]:[])]);
  }
  slimCache.set(players,base);
 }
 // Anyone on a roster is kept even if Sleeper calls him inactive, so names never go missing.
 const out={...slimCache.get(players)};
 for(const l of leagues)for(const r of l.rosters||[])for(const id of [...(r.players||[]),...(r.reserve||[]),...(r.taxi||[])])if(!out[id]&&players[id])out[id]=Object.fromEntries([...FIELDS.filter(k=>players[id][k]!=null).map(k=>[k,players[id][k]]),...(rosterStatus(players[id])?[['status',players[id].status]]:[])]);
 return out;
}
// The last scoreboard read, for when ESPN does not answer. Who plays whom and when does not change, but
// the states were true when it was read, so a kickoff that has passed since then is not still to come.
const GAME=5*3600000;
export function heldGames(games,now){
 if(!games||!Object.keys(games).length)return null;
 return Object.fromEntries(Object.entries(games).map(([team,g])=>{
  const since=now-Date.parse(g.start);
  return [team,g.state!=='post'&&since>=0?{...g,state:since<GAME?'in':'post'}:g];
 }));
}
export function createProvider(store){
 api.setPersistence((key,value)=>value===undefined?store.get(`cache:${key}`):store.set(`cache:${key}`,value));
 const provider=async(settings,{outlook=false,force=false}={})=>{
  // Read once per refresh, because the owner can switch it between two of them, and told to api so
  // that no caller anywhere reaches ESPN for game status while it is off.
  const gameStatus=sourceEnabled('espnScoreboard',settings.sources);
  api.allowGameStatus(gameStatus);
  const found=await api.discover(settings.username),week=Math.max(1,Math.min(18,Number(found.nfl.week)||1)),season=found.nfl.season;
  // Leagues that are switched off or not drafted yet stay listed, so they can be switched back on,
  // but they are never analysed and cannot hold up the leagues that are in season.
  const leagues=found.leagues.filter(l=>l.status!=='complete');
  const sources=[],errors=[],now=Date.now();
  const source=(name,key,ttl)=>{const at=store.at(`cache:${key}`);sources.push({name,fetchedAt:at,sourceUpdatedAt:null,maxAgeMs:ttl,stale:!at||now-at>ttl})};
  const directory=await api.loadPlayers();source('players','directory',86400000);
  const jobs=await Promise.allSettled(leagues.map(l=>api.leagueDetails(l,found.user.user_id,week,{force})));
  const details=jobs.flatMap((result,i)=>{
   if(result.status==='rejected'){
    errors.push(leagueFailure(leagues[i],result.reason))
    return []
   }
   for(const [tail,ttl] of [['rosters',900000],['users',3600000],[`matchups/${week}`,900000]]){
    source(`${leagues[i].league_id}/${tail}`,`https://api.sleeper.app/v1/league/${leagues[i].league_id}/${tail}`,ttl)
   }
   const league=result.value,undrafted=['pre_draft','drafting'].includes(league.status)
   return [{...league,enabled:league.enabled&&!settings.disabled.includes(league.league_id)&&!undrafted,inactive:undrafted?'Not drafted yet':null}]
  })
  const players=slimPlayers(directory,details);
  const data={user:found.user,nfl:found.nfl,week,players,leagues:details,projections:{},games:{},schedules:{},trends:[],updatedAt:now,playersAt:store.at('cache:directory'),demo:false,errors,notes:[],sources};
  const jobsExtra=defenseWeeks(week).flatMap(w=>[...(gameStatus?[{name:`schedule/${w}`,key:`games:${season}:${w}`,ttl:w===week?900000:3600000,week:w,type:'schedule',run:api.scoreboard(season,w,{force,ttl:w===week?30000:3600000})}]:[]),{name:`projections/${w}`,key:`projections:${season}:${w}`,ttl:3600000,week:w,type:'projection',run:api.projections(season,w,{force})}]);
  jobsExtra.push({name:'trends',key:'https://api.sleeper.app/v1/players/nfl/trending/add?lookback_hours=24&limit=100',ttl:900000,type:'trends',run:api.trends({force})});
  const results=await Promise.allSettled(jobsExtra.map(j=>j.run));
  results.forEach((r,i)=>{const j=jobsExtra[i];if(r.status==='rejected'){errors.push(`${j.name} unavailable`);const held=j.type==='schedule'&&heldGames(store.get(`cache:${j.key}`)?.value,now);if(!held)return;r={value:held}}source(j.name,j.key,j.ttl);if(j.type==='schedule'){data.schedules[j.week]=r.value;if(j.week===week)data.games=r.value}if(j.type==='projection'){data.projections[j.week]=r.value;const times=Object.values(r.value).map(p=>Number(p.updated_at)).filter(Number.isFinite);if(times.length)sources.at(-1).sourceUpdatedAt=Math.max(...times)}if(j.type==='trends')data.trends=r.value});
  // With game status off there is no kickoff, quarter or score to be had, but who plays whom is in
  // Sleeper's projections, so the weeks ahead still know their matchups and their byes. games stays
  // empty on purpose: anything reading it is asking whether a game has started, and nothing here knows.
  if(!gameStatus)for(const w of defenseWeeks(week))if(data.projections[w])data.schedules[w]=api.weekSchedule(data.projections[w]);
  const seenKeys=new Set(Object.values(data.projections[week]||{}).flatMap(p=>Object.keys(p.stats||{})));
  // A category the projections bucket differently is still projected, so it is not a missing one.
  const projectedKeys=new Set([...seenKeys,...Object.entries(STAT_FALLBACKS).filter(([,alts])=>alts.some(a=>seenKeys.has(a))).map(([key])=>key)]);
  // Rare-event scoring such as long field goals and points-allowed tiers is never itemised in
  // projections. Nearly every league has some, so it is a footnote and must not pause analysis.
  for(const league of details){const missing=Object.entries(league.scoring_settings||{}).filter(([key,value])=>value!==0&&!projectedKeys.has(key)).map(([key])=>key);if(missing.length)data.notes.push(`${league.name}: not projected ${missing.join(', ')}`)}
  if(outlook){const end=Math.max(settings.preferences.tradeEndWeek||17,settings.preferences.waiverEndWeek||17),weeks=Array.from({length:Math.max(0,end-week)},(_,i)=>week+1+i);data.outlook=await api.tradeOutlook(season,weeks);for(const w of weeks)source(`outlook/${w}`,`outlook:${season}:${w}`,3600000);if(data.outlook.errors.length)errors.push(`Future weeks unavailable: ${data.outlook.errors.join(', ')}`)}
  return data;
 };
 // Past weeks are only read by the recap, so they never ride along on a refresh.
 provider.history=api.leagueHistory;
 return provider;
}
