import {activeSlots,eligible,playableIds,projected} from './engine.js';
import {lockedLineup,unavailable} from './analysis.js';
import {lensFor} from './overrides.js';

// Compare pregame projections on the same scoring basis. An empty slot contributes zero, and so does a starter
// unlikely to play (the optimizer's rule: out, on IR, suspended or doubtful) before his game, or one whose team
// has no game this week, so benching him is measured against nothing. Other missing projections remain unknown.
export function lineupComparisons(data,league){
 const slots=activeSlots(league),{ids,locks}=lockedLineup(data,league),current=data.week===(data.nfl?.week??data.week);
 const o=lensFor(data),players=o.players(data.players,data.week);
 // With game status off the week's pairings still name every team that plays, so a bye is still known.
 const week=Object.keys(data.games||{}).length?data.games:data.schedules?.[data.week]||{},bye=id=>Object.keys(week).length>0&&!week[players[id]?.team];
 const projection=id=>!id||id==='0'||current&&unavailable.includes(players[id]?.injury_status)&&(data.games[players[id].team]?.state??'pre')==='pre'||bye(id)?0:o.project(projected(data.projections[data.week]?.[id]?.stats,league.scoring_settings),id,data.week);
 const starters=slots.map((slot,index)=>({slot,index,id:ids[index],projection:projection(ids[index]),locked:index in locks}));
 const baseline=starters.every(s=>Number.isFinite(s.projection))?Math.round(starters.reduce((sum,s)=>sum+s.projection,0)*100)/100:null;
 const bench=playableIds(league.mine).filter(id=>!ids.includes(id)).map(id=>{
  const player=players[id],game=data.games[player?.team],points=projection(id);
  const reason=!player?'Player details unavailable':game&&game.state!=='pre'?'Game started · locked':unavailable.includes(player.injury_status)?player.injury_status:!Number.isFinite(points)?'Projection unavailable':null;
  const options=reason?[]:starters.filter(s=>!s.locked&&eligible(player,s.slot)).map(s=>({...s,delta:Number.isFinite(s.projection)?Math.round((points-s.projection)*100)/100:null})).sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity)||a.index-b.index);
  return {id,projection:points,reason:reason||(options.length?null:'No unlocked eligible slot'),options};
 });
 return {starters,baseline,bench};
}
