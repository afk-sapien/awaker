import test from 'node:test'
import assert from 'node:assert/strict'
import {playerHistory,readSchedule,seasonSchedule} from '../dist/api.js'
import {projected} from '../dist/engine.js'
import {historyModel,historyChart,logSchedule,playerDetailsHTML,playerSeasons} from '../dist/ui/player-details.js'
import {playerChip,playerLink} from '../dist/ui/core.js'
import {S} from '../dist/ui/state.js'
import {demo,demoSeason} from '../dist/demo.js'

test('player logs normalize weekly responses, cache by player and season, and reject bad feeds',async()=>{
 const original=globalThis.fetch
 const calls=[]
 let response={'1':{stats:{gp:1,rec:3,pts_ppr:9,bad:'bad'},opponent:'BUF',is_away_team:true},'2':null,'3':{stats:{gp:1,pts_ppr:0}}}
 globalThis.fetch=async url=>{calls.push(url)
 return Response.json(response)}
 try{
  const first=await playerHistory('4035',2099)
  assert.equal(first[1].stats.rec,3)
  assert.equal(first[1].stats.bad,undefined)
  assert.equal(first[1].away,true)
  assert.equal(first[2],undefined)
  assert.equal(first[3].stats.pts_ppr,0)
  assert.equal(await playerHistory('4035',2099),first)
  assert.equal(calls.length,1)
  await playerHistory('BUF',2099)
  await playerHistory('4035',2098)
  assert.equal(calls.length,3)
  await playerHistory('4035',2099,{force:true})
  assert.equal(calls.length,4)
  response={error:'unavailable'}
  await assert.rejects(playerHistory('4035',2099,{force:true}),/unavailable/)
  response=[]
  await assert.rejects(playerHistory('4035',2099,{force:true}),/unavailable/)
  await assert.rejects(playerHistory('../4035',2099),/Invalid/)
  assert.equal(calls.length,6)
 }finally{globalThis.fetch=original}
})

test('scoring keeps zero and negative games, excludes missing weeks, and supports league settings',()=>{
 const rows={1:{stats:{gp:1,rec:4,rec_yd:50,pts_ppr:9,pts_std:5}},2:{stats:{gp:1,rec:0,rec_yd:0,pts_ppr:0}},4:{stats:{gp:1,fum_lost:1,pts_ppr:-2}},5:{stats:{gp:0,pts_ppr:0}}}
 const model=historyModel(rows,{rec:.5,rec_yd:.1,fum_lost:-2})
 assert.equal(model.weeks.length,18)
 assert.deepEqual(model.scored.map(w=>w.points),[7,0,-2])
 assert.equal(model.total,5)
 assert.equal(model.average,5/3)
 assert.equal(model.weeks[2].points,null)
 assert.equal(model.weeks[4].points,null)
 assert.equal(historyModel(rows,{},'ppr').total,7)
 assert.equal(historyModel(rows,{},'standard').total,5)
 assert.equal(historyModel({},{}).total,null)
 assert.equal(historyModel(rows,{},'ppr',2020).weeks.length,17)
 assert.match(historyChart(model),/Week 4: -2.0 points/)
 assert.match(historyChart(model),/Week 3: No stats/)
})

test('profiles escape provider text and show clear loading, empty, and failure states',()=>{
 S.data=demo()
 const id='4984'
 S.data.players[id].full_name='<img src=x onerror=alert(1)>'
 const state={id,season:2026,mode:'league',leagueId:S.data.leagues[0].league_id,rows:{},loading:false,error:false}
 assert.deepEqual(playerSeasons(S.data),[2026,2025,2024,2023,2022])
 assert.match(playerDetailsHTML(state),/No stats for this season/)
 assert.match(playerDetailsHTML({...state,loading:true}),/Loading weekly stats/)
 assert.match(playerDetailsHTML({...state,error:true}),/Stats are unavailable right now/)
 const html=playerDetailsHTML({...state,rows:{1:{stats:{gp:1,pass_yd:200,pass_td:1},opponent:'<script>'}}})
 assert.match(html,/200/)
 assert.match(html,/Illustrative sample stats/)
 assert.match(html,/current scoring settings/)
 assert.match(html,/&lt;script&gt;/)
 assert.doesNotMatch(html,/<img src=x/)
 assert.match(playerChip(id),/data-player="4984"/)
 assert.doesNotMatch(playerChip(id),/<img src=x/)
 assert.equal(playerLink('0'),'Empty slot')
 assert.match(playerLink('unknown'),/data-player="unknown"/)
})

test('the profile compares recent scoring with a projection on the same basis',()=>{
 // In the PPR, half and standard columns recent scoring is Sleeper's own pts_ppr, pts_half_ppr and
 // pts_std. Scoring the projection line ourselves instead compared two different bases and moved 51
 // of about 395 week 10 rows by up to 1.31 points, which can flip the note about recent scoring
 // running above the projection. The league column has no such total to read, so it stays computed.
 S.data=demo()
 S.data.demo=false
 S.data.nfl.season='2026'
 S.data.week=10
 const id='4984'
 S.data.players[id].position='QB'
 S.data.projections={10:{[id]:{stats:{rec:5,rec_yd:50,pts_ppr:20,pts_half_ppr:17.5,pts_std:15}}}}
 const rows=Object.fromEntries([7,8,9].map(week=>[week,{week,stats:{gp:1,rec:5,rec_yd:50,pts_ppr:20,pts_half_ppr:17.5,pts_std:15}}]))
 const state={id,season:2026,mode:'ppr',leagueId:S.data.leagues[0].league_id,rows,loading:false,error:false}
 const ppr=playerDetailsHTML(state)
 assert.match(ppr,/projection: 0.0/,'20.0 a game against a 20.0 projection is no gap at all')
 assert.doesNotMatch(ppr,/projection: \+10.0/,'and not the 10.0 the standard table scores that line at')
 assert.match(playerDetailsHTML({...state,mode:'standard'}),/projection: 0.0/)
 // A league column still scores both sides from the league's own settings.
 const scoring=S.data.leagues[0].scoring_settings
 assert.match(playerDetailsHTML({...state,mode:'league'}),/Recent scoring minus/)
 assert.ok(Number.isFinite(projected(S.data.projections[10][id].stats,scoring)))
})

test('a delayed profile response cannot overwrite another season or a newly opened player',async()=>{
 const {openPlayer,bindPlayerDetails}=await import('../dist/ui/player-details.js')
 const oldDocument=globalThis.document
 const oldFetch=globalThis.fetch
 const requests=[]
 const listeners={}
 const trigger={isConnected:true,focus(){}}
 const close={focus(){}}
 const dialog={innerHTML:'',scrollTop:0,contains:()=>false,showModal(){this.open=true},addEventListener(type,fn){listeners[type]=fn}}
 globalThis.document={activeElement:null,querySelector:s=>s==='#player-dialog'?dialog:close,querySelectorAll:()=>[],getElementById:()=>null}
 // The season's schedule is asked for beside the stats and is held back here on its own.
 const schedules=[]
 globalThis.fetch=url=>new Promise(resolve=>(url.includes('/schedule/')?schedules:requests).push({url,resolve}))
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 const reply=(request,points)=>request.resolve(Response.json({1:{stats:{gp:1,rec:points,pts_ppr:points},team:'BUF'},3:{stats:{gp:0},team:'BUF'}}))
 try{
  S.data=demo()
  S.data.demo=false
  // The news feed would put a request of its own into the queue this test counts by index, and the
  // race under test is the profile's own, so the headline source is switched off for it.
  S.site={...S.site,sources:{espnNews:false}}
  S.data.nfl.season='2090'
  S.leagueId=S.data.leagues[0].league_id
  S.view='lineup'
  bindPlayerDetails()
  openPlayer('4984',trigger)
  await flush()
  listeners.change({target:{id:'player-season',value:'2089'}})
  await flush()
  reply(requests[1],27)
  await flush()
  assert.match(dialog.innerHTML,/2089 regular season game log/)
  reply(requests[0],99)
  await flush()
  assert.match(dialog.innerHTML,/2089 regular season game log/)
  assert.doesNotMatch(dialog.innerHTML,/>99.0</)
  // The log is on the page before any schedule is, and the other season's schedule never reaches it.
  assert.equal(schedules.length,2)
  assert.doesNotMatch(dialog.innerHTML,/BYE|Upcoming/)
  schedules[0].resolve(Response.json(season({bye:{5:['BUF','MIA']}})))
  await flush()
  assert.doesNotMatch(dialog.innerHTML,/BYE|Upcoming/)
  schedules[1].resolve(Response.json(season({bye:{2:['BUF','MIA']},from:19})))
  await flush()
  assert.match(dialog.innerHTML,/<th scope="row">2<\/th><td>BYE<\/td>/)
  openPlayer('9509',trigger)
  await flush()
  listeners.close()
  openPlayer('4984',trigger)
  await flush()
  reply(requests[2],80)
  await flush()
  assert.match(dialog.innerHTML,/id="player-title">Josh Allen</)
  assert.doesNotMatch(dialog.innerHTML,/>80.0</)
 }finally{
  listeners.close?.()
  globalThis.fetch=oldFetch
  globalThis.document=oldDocument
  S.site={...S.site,sources:{}}
 }
})

const LEAGUE='ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS'.split(' ')
// A whole season in the shape the feed answers with. BUF is at home in even weeks.
function season({bye={7:['BUF','CAR']},from=16}={}){
 return Array.from({length:18},(_,i)=>i+1).flatMap(week=>{
  const teams=LEAGUE.filter(t=>!bye[week]?.includes(t)),half=teams.length/2
  return teams.slice(0,half).map((team,i)=>{
   const other=teams[half+i]
   return {week,home:week%2?other:team,away:week%2?team:other,status:week<from?'complete':'pre_game'}
  })
 })
}
const played=(weeks,team='BUF')=>Object.fromEntries(weeks.map(week=>[week,{week,stats:{gp:1,pts_ppr:10},team,opponent:'NYJ',away:false}]))
const log=(rows,options)=>logSchedule(historyModel(rows,{},'ppr',2026).weeks,options)

test('the season schedule keeps whole weeks only, in one spelling, and a real game beats a postponed one',async()=>{
 const rows=season()
 const read=readSchedule(rows)
 assert.equal(Object.keys(read).length,18)
 assert.equal(read[7].BUF,undefined)
 assert.equal(Object.keys(read[7]).length,30)
 assert.equal(read[16].BUF.home,true)
 assert.equal(read[17].BUF.home,false)
 assert.equal(read[16].BUF.state,'pre')
 // A week cut short and a week with an unreadable row are both dropped, because an absence in them proves nothing.
 assert.equal(readSchedule(rows.filter((g,i)=>g.week!==9||i%2))[9],undefined)
 assert.equal(readSchedule([...rows,{week:10,home:null,away:'KC'}])[10],undefined)
 const moved=readSchedule([{week:7,home:'BUF',away:'CAR',status:'postponed'},...rows,{week:16,home:'BUF',away:'JAC',status:'postponed'}])
 assert.equal(moved[7].BUF.state,'off')
 assert.equal(moved[16].BUF.state,'pre')
 assert.equal(readSchedule(rows.map(g=>({...g,home:g.home==='LAR'?'LA':g.home,away:g.away==='LAR'?'LA':g.away})))[1].LAR.opponent,read[1].LAR.opponent)
 for(const bad of [null,{},[],'x'])assert.deepEqual(readSchedule(bad),{})
 const original=globalThis.fetch
 try{
  globalThis.fetch=async()=>Response.json([])
  await assert.rejects(seasonSchedule(2097),/unavailable/)
  await assert.rejects(seasonSchedule('../2097'),/Invalid/)
 }finally{globalThis.fetch=original}
})

test('a week with no stat line says who is next or that the team is resting, and never guesses',()=>{
 const schedule=readSchedule(season())
 const rows=played([1,2,3,4,5,6,8,9,10,11,12,13,14])
 const weeks=log(rows,{schedule,team:'BUF',currentWeek:16})
 const at=n=>weeks[n-1]
 assert.equal(at(7).note,'bye')
 assert.equal(at(16).note,'upcoming')
 assert.equal(at(16).away,false)
 assert.equal(at(17).away,true)
 assert.ok(at(17).opponent)
 // Week 15 is over and he has no line in it: his team played, he did not, and nothing is upcoming.
 assert.equal(at(15).note,null)
 assert.ok(at(15).opponent)
 assert.equal(at(1),weeks.find(w=>w.week===1&&w.played),'a week he played is left as the feed gave it')

 const none=log(rows,{team:'BUF',currentWeek:16})
 assert.ok(none.filter(w=>!w.played).every(w=>!w.note&&!w.opponent),'no schedule means unknown')
 const {17:_,...partial}=schedule
 assert.equal(log(rows,{schedule:partial,team:'BUF',currentWeek:16})[16].note,undefined,'a week that did not load is not a bye')
 assert.equal(log(rows,{schedule,team:'XXX',currentWeek:16})[16].note,undefined,'nor is a team the schedule never names')
 assert.equal(log(rows,{schedule,team:null,currentWeek:16})[16].note,undefined,'a free agent has no next game')
})

test('a past week uses the team he was on then, and stays unknown where a trade leaves it open',()=>{
 const schedule=readSchedule(season({bye:{7:['BUF','CAR'],10:['KC','SEA']}}))
 const traded={...played([1,2,3,4,5,6,8],'BUF'),...played([11,12,13],'KC')}
 const weeks=log(traded,{schedule,team:'KC',currentWeek:16})
 assert.equal(weeks[6].note,'bye','BUF rested in week 7 and he was on BUF')
 assert.equal(weeks[9].note,undefined,'between two teams nobody can say whose week it was')
 assert.equal(weeks[13].opponent,schedule[14].KC.opponent)
 assert.equal(weeks[16].opponent,schedule[17].KC.opponent)
 // Moved since his last game, so the finished weeks after it could be either team's.
 assert.equal(log(played([1,2]),{schedule,team:'KC',currentWeek:16})[8].note,undefined)
})

test('weeks the dashboard already holds stand in when the season did not load',()=>{
 const pairs=readSchedule(season())
 // Without game status a pairing says who and not where, so neither vs nor @ is claimed.
 const bare=Object.fromEntries(Object.entries(pairs[17]).map(([team,g])=>[team,{opponent:g.opponent}]))
 const weeks=log(played([1]),{weeks:{17:bare,18:{BUF:{opponent:'NYJ'}},7:{}},team:'BUF',currentWeek:16})
 assert.equal(weeks[16].note,'upcoming')
 assert.equal(weeks[16].away,undefined)
 assert.equal(weeks[6].note,undefined)
 assert.equal(log(played([1]),{weeks:{18:{BUF:{opponent:'NYJ'}}},team:'KC',currentWeek:16})[17].note,undefined,'one game is not a week')
 // This week's scoreboard knows a kickoff the hourly schedule has not caught up with.
 const live={16:{...pairs[16],BUF:{...pairs[16].BUF,state:'in'}}}
 assert.equal(log(played([1]),{schedule:pairs,weeks:live,team:'BUF',currentWeek:16})[15].note,null)
})

test('the demo log names every week to come and one bye, and a past season has only the bye',()=>{
 S.data=demo()
 const id='4984',base={id,mode:'ppr',leagueId:S.data.leagues[0].league_id,loading:false,error:false}
 const now=playerDetailsHTML({...base,season:2026,rows:played([1,2]),schedule:demoSeason(S.data,2026)})
 assert.equal(now.match(/<td>BYE<\/td>/g).length,1)
 assert.equal(now.match(/>Upcoming</g).length,15)
 assert.match(now,/<td>vs [A-Z]+<\/td>/)
 assert.match(now,/<td>@ [A-Z]+<\/td>/)
 const then=playerDetailsHTML({...base,season:2025,rows:played([1,2,3,4,5,6,7,9,10,11,12,13,14,15,16,17,18]),schedule:demoSeason(S.data,2025)})
 assert.equal(then.match(/<td>BYE<\/td>/g).length,1)
 assert.doesNotMatch(then,/>Upcoming</)
 // Before week 1 there is a season to show even though nobody has played.
 assert.match(playerDetailsHTML({...base,season:2026,rows:{},schedule:demoSeason(S.data,2026)}),/game log/)
 assert.match(playerDetailsHTML({...base,season:2026,rows:{},schedule:null}),/No stats for this season/)
})
