// Awaker watchroom: every tracked player across leagues, live scoring and score alerts.
import {aggregateWatch} from '../../engine.js';
import {S} from '../state.js';
import {$,adjustedMark,colors,empty,esc,fmt,gameStatusEnabled,injury,leagueOptions,named,pageHead,playerPortrait,playerLink,pname,scoring,signed,sleeperValue,teamColors,value} from '../core.js';
import {ensureNews,rosterNewsHTML} from '../news.js';
import {scoreKey,trackScores} from '../outlook.js';
import {render} from '../render.js';

export function observeScores(){
 const scope=`${S.data.demo?'demo':S.data.user.user_id}:${S.data.nfl?.season}:${S.data.week}`;
 if(scope!==S.scoreScope){S.scoreScope=scope;S.scoreEvents=[];S.previewPlayer=null}
 const changes=trackScores(aggregateWatch(S.data.leagues,S.data.players,S.data.games),scope);
 if(changes.length){const now=Date.now();S.scoreEvents=[...changes.map(a=>({...a,at:now,key:scoreKey(a.id,a)})),...S.scoreEvents].slice(0,40);scheduleScoreCleanup()}
}
export function scheduleScoreCleanup(){clearTimeout(S.scoreTimer);S.scoreTimer=setTimeout(()=>{S.previewPlayer=null;if(S.view==='watch')render()},12000)}
export function recentScore(id,a){return S.scoreEvents.find(e=>e.key===scoreKey(id,a)&&Date.now()-e.at<12000)}
export function scoreActivity(){const events=S.scoreEvents.filter(e=>(S.watchLeague==='all'||e.leagueId===S.watchLeague)&&(S.watchRole==='both'||e.side===S.watchRole)&&(e.starter||S.bench));return `<details class="score-activity"><summary>${events.length?`${events.length} recent score updates · ${playerLink(events[0].id)} ${signed(events[0].delta)}`:'Score activity · Waiting for the next update'}</summary><div>${events.slice(0,8).map(e=>`<p><time>${new Date(e.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}</time><strong>${playerLink(e.id)}</strong> <span class="${e.side==='opponent'?'attention':'gain'}">${signed(e.delta)}</span> <span>${esc(e.league)}${e.delta<0?' · score correction':''}</span></p>`).join('')||'<p>Score changes appear here after a refresh. Your first sync sets the baseline.</p>'}</div></details>`}
export function leagueCards(){return `<div class="league-grid">${S.data.leagues.filter(l=>l.enabled).map((l,i)=>{const m=l.matchups.find(m=>m.roster_id===l.mine.roster_id),opp=m?.matchup_id==null?null:l.matchups.find(x=>x.matchup_id===m.matchup_id&&x.roster_id!==m.roster_id),r=l.rosters.find(r=>r.roster_id===opp?.roster_id),user=l.users.find(u=>u.user_id===r?.owner_id),playing=(m?.starters||l.mine.starters||[]).filter(id=>S.data.games[S.data.players[id]?.team]?.state==='in').length;const mineNow=m?.custom_points??m?.points,theirsNow=opp?.custom_points??opp?.points,standing=!opp||!(mineNow||theirsNow)?'':mineNow>theirsNow?'winning':mineNow<theirsNow?'trailing':'';return `<article class="league-card ${standing}" style="--league:${colors[i%colors.length]}" ${S.data.demo?'':`data-my-game="${esc(l.league_id)}" role="button" tabindex="0" title="Open both lineups"`}><div class="league-title"><span>${esc(l.name)}</span><small>${scoring(l)}</small></div><div class="match-score"><strong>${fmt(m?.custom_points??m?.points,2)}</strong><span>vs</span><strong class="opponent">${fmt(opp?.custom_points??opp?.points,2)}</strong></div><div class="league-foot"><span>${standing?`<b class="card-standing">${standing==='winning'?'Ahead':'Behind'} by ${fmt(Math.abs(mineNow-theirsNow))}</b> · `:''}vs ${esc(user?.metadata?.team_name||user?.display_name||'No matchup yet')}</span><span>${playing} in live games</span></div></article>`}).join('')}</div>`}
// The feed is fetched once and the page is drawn again when it lands, and only then: the key is what
// was last drawn, so a render that finds nothing new does not ask for another one.
let drawnNews=null;
function ensureNewsDrawn(){ensureNews().then(news=>{const key=`${news.state}:${news.at||0}`;if(key===drawnNews)return;drawnNews=key;if(S.view==='watch')render()})}
// Four of the six filters sort players by the state of their game, so with no game status source they
// can never match and are not offered. What is left is what the app does know: who has points, who has
// none yet, and whose team has no game this week. A filter saved from the other mode resolves to the
// nearest one here rather than leaving the grid empty with no button lit.
const ON_FILTERS=['auto','live','all','upcoming','done','pinned'],OFF_FILTERS=['all','scored','quiet','bye','pinned'];
export function watchFilter(){const on=gameStatusEnabled();return (on?ON_FILTERS:OFF_FILTERS).includes(S.filter)?S.filter:on?'auto':'all'}
// Counted the same way the cards label themselves, so the buttons cannot disagree with the grid. A
// team missing from the week's pairings is on bye, and a week with no pairings at all has no byes to
// count rather than every team on one.
export function watchTally(pool){
 const pairings=S.data.schedules?.[S.data.week],paired=!!(pairings&&Object.keys(pairings).length);
 let scored=0,quiet=0,bye=0;
 for(const p of pool){
  if(paired&&p.player.team&&!pairings[p.player.team])bye++;
  else if(p.appearances.some(a=>a.points>0))scored++;
  else quiet++;
 }
 return {scored,quiet,bye};
}
export function watchroom(){const pool=watchedPlayers(),live=pool.filter(p=>p.game?.state==='in').length,known=gameStatusEnabled(),f=watchFilter(),t=known?null:watchTally(pool);ensureNewsDrawn();return pageHead(esc(named('Awaker watchroom')),`${known?`${live} playing now`:`${t.scored} with points so far`} · Every team, one screen.`,`<div class="filters"><button class="secondary" id="score-effects" aria-pressed="${S.prefs.scoreEffects!==false}">Highlights ${S.prefs.scoreEffects===false?'off':'on'}</button><button class="secondary" id="focus">⛶ ${S.focus?'Exit focus':'Focus mode'}</button></div>`)+leagueCards()+`<div class="watch-controls"><div class="filters">${(known?[['auto','Game day'],['live',`Playing now (${live})`],['all','All players'],['upcoming','Up next'],['done','Final'],['pinned','Pinned']]:[['all','All players'],['scored',`With points (${t.scored})`],['quiet',`No points yet (${t.quiet})`],...(t.bye||f==='bye'?[['bye',`On bye (${t.bye})`]]:[]),['pinned','Pinned']]).map(([id,label])=>`<button class="filter ${f===id?'active':''}" data-filter="${id}" aria-pressed="${f===id}">${label}</button>`).join('')}<span class="watch-count"><span id="player-count"></span> shown</span></div><div class="watch-selectors"><select class="select" aria-label="Watchroom league" id="watch-league">${leagueOptions(S.watchLeague,true)}</select><select class="select" id="watch-role" aria-label="Players to follow">${[['both','My players + opponents'],['mine','My players only'],['opponent','Opponents only']].map(([v,t])=>`<option value="${v}" ${S.watchRole===v?'selected':''}>${t}</option>`).join('')}</select><input class="search" id="search" value="${esc(S.query)}" placeholder="Player or team…" aria-label="Search players"><select class="week-selector" aria-label="NFL week" id="week">${Array.from({length:18},(_,i)=>`<option value="${i+1}" ${S.data.week===i+1?'selected':''}>Week ${i+1}</option>`).join('')}</select><button class="secondary" id="refresh" ${S.busy?'disabled':''}>${S.busy?'Refreshing…':'↻ Refresh'}</button><label class="checkline"><input type="checkbox" id="bench" ${S.bench?'checked':''}>Show my bench</label></div></div><div class="watch-context"><span>${f==='auto'?(live?'Live games · Points / pregame projection':'No live games · Up next · Points / pregame projection'):'Actual points / pregame projection · league scoring'}</span><button class="inline-btn" id="preview-score">Preview highlight</button></div><div class="watch-grid" id="players">${watchCards(pool)}</div>${rosterNewsHTML(pool.map(p=>p.id))}${scoreActivity()}<p class="watch-footnote">Projections are pregame estimates, not live forecasts. Highlights show changes since the last refresh (about 45s). ${known?'Game live means the NFL game is in progress.':'With NFL game status off, points come from your league and byes come from Sleeper.'}</p>`}
export function watchedPlayers(){
 const pool=aggregateWatch(S.data.leagues,S.data.players,S.data.games);
 if(S.filter==='pinned')for(const id of S.pins)if(S.data.players[id]&&!pool.some(p=>p.id===id))pool.push({id,player:S.data.players[id],game:S.data.games[S.data.players[id].team],appearances:S.data.leagues.filter(l=>l.enabled).map(l=>({leagueId:l.league_id,league:l.name,side:'watch',starter:true,points:null}))});
 return pool.map(p=>({...p,appearances:p.appearances.filter(a=>(S.watchLeague==='all'||a.leagueId===S.watchLeague)&&(S.watchRole==='both'||a.side===S.watchRole||a.side==='watch')&&(a.starter||S.bench))})).filter(p=>p.appearances.length);
}
export function watchCards(pool=watchedPlayers()){
 const autoState=pool.some(p=>p.game?.state==='in')?'in':pool.some(p=>p.game?.state==='pre')?'pre':null,f=watchFilter();
 // With game status switched off there is no state to show, but Sleeper still named each player's
 // opponent, so the card says who he plays and stops short of the clock rather than claiming he has
 // no game at all. Nothing is looked up here when ESPN is on: games already holds the better answer.
 const pairings=gameStatusEnabled()?null:S.data.schedules[S.data.week];
 // Either source names every game of the week, ESPN's scoreboard or the pairings read off the
 // projections, so a team that appears in neither is on bye rather than a hole in the data. A week
 // that received neither cannot tell those two apart, and that is the only case that says so.
 const paired=Object.keys(S.data.games).length>0||!!(pairings&&Object.keys(pairings).length);
 // The three filters that stand in for game state when there is none read the same two facts the card
 // prints, so a player counted under With points is the player shown there.
 const byeOf=p=>paired&&!!p.player.team&&!(p.game||pairings?.[p.player.team]),scoredOf=p=>p.appearances.some(a=>a.points>0);
 const cards=pool.filter(p=>(f==='all'||f==='auto'&&(!autoState||p.game?.state===autoState)||f==='pinned'&&S.pins.has(p.id)||f==='live'&&p.game?.state==='in'||f==='upcoming'&&p.game?.state==='pre'||f==='done'&&p.game?.state==='post'||f==='bye'&&byeOf(p)||f==='scored'&&!byeOf(p)&&scoredOf(p)||f==='quiet'&&!byeOf(p)&&!scoredOf(p))&&`${pname(p.id)} ${p.player.team} ${p.player.number||''} ${p.player.position}`.toLowerCase().includes(S.query.toLowerCase())).sort((a,b)=>(S.pins.has(b.id)-S.pins.has(a.id))||(byeOf(a)-byeOf(b))||({in:0,pre:1,post:2}[a.game?.state]??3)-({in:0,pre:1,post:2}[b.game?.state]??3)||pname(a.id).localeCompare(pname(b.id)));
 queueMicrotask(()=>{if($('#player-count'))$('#player-count').textContent=cards.length});
 return cards.map(({id,player:p,game:g,appearances})=>{
  const state=g?.state,live=state==='in',pairing=g||pairings?.[p.team]||null,bye=!pairing&&paired&&!!p.team;
  const label=live?'LIVE':state==='pre'?'UP NEXT':state==='post'?'FINAL':pairing?'SCHEDULED':bye?'BYE':'NO GAME';
  const where=pairing?`${typeof pairing.home==='boolean'?`${pairing.home?'vs':'@'} `:''}${esc(pairing.opponent)}${pairing.detail?` · ${esc(pairing.detail)}`:''}${pairing.channel?' · '+esc(pairing.channel):''}`:bye?'On bye this week':p.team?'Schedule unavailable':'No NFL team';
  const changes=appearances.map(a=>recentScore(id,a)).filter(Boolean),increase=changes.some(e=>e.delta>0),against=changes.filter(e=>e.delta>0).every(e=>e.side==='opponent'),preview=S.previewPlayer===id,effect=S.prefs.scoreEffects!==false&&(increase||preview);
  return `<article class="player-card compact-card ${effect?'score-up':''} ${effect&&against&&!preview?'opponent-update':''}" data-player-id="${esc(id)}" style="--team:${teamColors[p.team]||'#567587'}"><div class="compact-player"><div class="player-main">${playerPortrait(id,p)}<div class="player-identity"><div class="player-name" title="${esc(pname(id))}">${playerLink(id)}</div><div class="player-meta">${esc(p.team||'FA')} · ${esc(p.position)}${injury(p)}</div></div></div><button class="pin ${S.pins.has(id)?'on':''}" data-pin="${esc(id)}" aria-label="${S.pins.has(id)?'Unpin':'Pin'} ${esc(pname(id))}" aria-pressed="${S.pins.has(id)}">${S.pins.has(id)?'★':'☆'}</button></div><div class="compact-game"><span class="game-status ${live?'is-live':''}">${label}</span><span title="${esc(g?.detail||(pairing?'Kickoff time comes from NFL game status, which is off for this site':bye?`${p.team} has no game this week`:p.team?'Schedule unavailable':'He is not on an NFL team'))}">${where}</span>${preview?'<span class="score-change">PREVIEW</span>':''}</div><div class="compact-score-head"><span>LEAGUE</span><span>PTS / PROJ</span></div>${appearances.map(a=>{
   const l=S.data.leagues.find(l=>l.league_id===a.leagueId),projection=value(id,l),change=recentScore(id,a),progress=Number.isFinite(a.points)&&projection>0?Math.min(100,Math.max(0,a.points/projection*100)):null;
   return `<div class="compact-score-row ${a.side==='opponent'?'against':''}"><div class="compact-league"><span class="role-dot" title="${a.side==='opponent'?'Opponent':a.side==='watch'?'Watchlist':a.starter?'Starter':'Bench'}"></span><span title="${esc(a.league)}">${esc(a.league)}</span>${!a.starter?'<small>BN</small>':''}${a.side==='opponent'?'<small>OPP</small>':''}</div><div class="compact-points">${change?`<span class="score-change ${change.delta<0?'correction':''}" title="${change.delta<0?'Score correction':'Since previous refresh'}">${signed(change.delta)}</span>`:''}<strong title="${esc(a.league)} actual points">${fmt(a.points,2)}</strong><span title="Pregame projection for ${esc(a.league)}"> / ${fmt(projection)}${adjustedMark(id,sleeperValue(id,l))}</span></div>${progress!==null?`<div class="projection-progress" aria-hidden="true"><span style="width:${progress}%"></span></div>`:''}</div>`;
  }).join('')}</article>`;
 }).join('')||empty('No players in this view',f==='live'?'No tracked games are live right now. Try Game day or All players.':f==='scored'?'Nobody you follow has points yet. Try All players.':f==='quiet'?'Everybody you follow has points. Try All players.':'Try another filter or include your bench.');
}
