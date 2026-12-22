// The one tool the page offers a browser agent, for a browser that supports it. The tool's name is
// part of its contract and stays the same on every host. The description is prose, so it carries the
// name the host chose, like the rest of the page.
import {aggregateWatch} from '../engine.js';
import {S} from './state.js';
import {named,pname} from './core.js';

export function watchroomTool(){
 return {name:'read_awaker_watchroom',description:named('Read tracked fantasy players, league-specific points, and game status currently available in Awaker.'),inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},
  execute(input){if(Object.keys(input||{}).length)throw Error('This tool takes no arguments.');return {demo:S.data.demo,week:S.data.week,updatedAt:S.data.updatedAt,players:aggregateWatch(S.data.leagues,S.data.players,S.data.games).map(p=>({name:pname(p.id),number:p.player.number,team:p.player.team,status:p.game?.state||'unknown',leagues:p.appearances}))}}};
}
