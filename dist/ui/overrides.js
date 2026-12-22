// Where the owner's corrections are kept in the browser, and the one lens the whole page reads them
// through.
//
// This module holds no markup on purpose. Everything that draws an override is in
// dist/ui/override-editor.js, which imports this; this imports only the state and the tier one
// adapter, so core.js can read the lens without a cycle.
//
// The lens is attached to S.data rather than passed down. S.data is the one object already threaded
// into every engine, and a correction has to take effect without a provider refresh, so syncOverrides
// runs at the top of each render and replaces the lens whenever the list or the season moved. It is
// defined non-enumerable, so the spread that builds the service payload and every identity() check
// over the data ignore it.
import {createOverrides} from '../overrides.js';
import {S} from './state.js';
import {named} from './core.js';

export const STORAGE_KEY='sunday-overrides';
// Stored records are trusted in shape only. normalise() in the adapter drops bad fields, so a list
// that is not a list is the only thing to guard here.
export function readOverrides(raw){
 if(!raw)return [];
 try{const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed:[]}catch{return []}
}
let cached=null,cachedKey='';
export function lens(){
 const key=`${S.overridesRev}:${S.data?.nfl?.season??''}`;
 if(!cached||cachedKey!==key){cached=createOverrides({overrides:S.overrides||[],season:S.data?.nfl?.season??null});cachedKey=key}
 return cached;
}
export function syncOverrides(){
 const o=lens();
 if(S.data&&S.data.overrides!==o)Object.defineProperty(S.data,'overrides',{value:o,configurable:true,enumerable:false});
 return o;
}
// Every cache key for a derived number carries this. It is not folded into seasonKey() or
// leagueSeasonKey(), which decide whether the loaded outlook and schedule are still the right ones:
// a correction must not throw away a season of fetched weeks.
export const overrideStamp=()=>lens().fingerprint;
export const overrideFor=(id,week=S.data?.week)=>lens().find(id,week);
export const activeOverrides=(week=S.data?.week)=>lens().active(week);
export const overrideCount=(week=S.data?.week)=>lens().count(week);
// The player row as the engines see it: Sleeper's, with the owner's designation written over it.
export const overridden=(id,week=S.data?.week)=>lens().player(S.data.players,id,week)||S.data.players[id];

// Results computed from a projection and then held in page state, rather than in a memo keyed on the
// stamp. They have to go when a correction lands, or the page would show a number the override has
// already moved.
function dropDerived(){S.tradeSuggestions=null;S.shopResult=null}

// Whose record this is. An agent writes through the service and its records arrive with the data, so
// the browser holds two kinds and must never confuse them: the owner's are this browser's to replace,
// an agent's are the service's and are only ever taken back one call at a time.
export const isOwn=record=>(record?.source||'owner')==='owner';
export const ownRecords=(list=S.overrides||[])=>list.filter(isOwn);
export const agentRecords=(list=S.overrides||[])=>list.filter(record=>!isOwn(record));
function applied(list){S.overrides=list;S.overridesRev=(S.overridesRev||0)+1;cached=null;dropDerived();syncOverrides()}

// What the service has not yet confirmed, by player: the record to store, or null to take it back.
// Only a change is sent, never the whole list, so a tab that has been open since this morning cannot
// delete a correction written elsewhere since by not knowing it existed. A change the service did not
// answer for stays here, is laid over the next refresh and is sent again before it.
const unsent=new Map();
export const forgetUnsent=()=>unsent.clear();
// One request at a time, so two quick edits cannot arrive in the wrong order.
let line=Promise.resolve();
const inLine=task=>{const run=line.then(task,task);line=run.catch(()=>{});return run};
const request=(path,options)=>fetch(path,{...options,headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});
// The service reads at most 64 KB a request, and a record with a full note and reason is under two.
const PER_REQUEST=25,REFUSED=[400,409,413,422];
export function sendOverrides(){
 return inLine(async()=>{
  const waiting=[...unsent];let warning=null;
  for(let i=0;i<waiting.length;i+=PER_REQUEST){
   const batch=waiting.slice(i,i+PER_REQUEST);let response;
   const body=JSON.stringify({set:batch.filter(([,c])=>c.record).map(([,c])=>c.record),remove:batch.filter(([,c])=>!c.record).map(([id])=>id)});
   try{response=await request('/api/v1/overrides',{method:'PUT',body})}catch{response=null}
   const refused=REFUSED.includes(response?.status);
   if(!response?.ok&&!refused)return named('Your override was applied here but could not be saved to the Awaker service. It will be sent again at the next refresh.');
   // Only what was sent: an edit made while this was on its way is a newer entry and still waits.
   for(const [id,change] of batch)if(unsent.get(id)===change)unsent.delete(id);
   if(refused){const reason=(await response.json().catch(()=>null))?.error;warning=`${named('The Awaker service refused this correction.')}${reason?` ${reason}`:''}`}
  }
  return warning;
 });
}
// A refresh sends what is waiting, then notes what is still unsent. Its answer was read by the service
// before anything done here since, so an edit made in between keeps the list on the page.
export async function beforeRefresh(){
 await (unsent.size?sendOverrides():line);
 return {held:[...unsent],rev:S.overridesRev};
}
export function takeServiceOverrides(list,{held,rev}){
 if(S.overridesRev!==rev)return;
 const changed=new Map(held);
 S.overrides=[...list.filter(r=>{const change=changed.get(String(r.player));return !change||!change.record&&!isOwn(r)}),...held.map(([,change])=>change.record).filter(Boolean)];
 S.overridesRev++;
}
// localStorage is written first so a static host and a service both keep working, and the service
// call is what makes the corrections visible to the digest, the alerts and an agent. An agent's
// records are the service's and are never sent back. The demo's corrections are for trying the page
// out and are kept nowhere.
export function writeOverrides(list){
 const before=ownRecords(),own=ownRecords(list);
 applied(list);
 if(S.data?.demo)return Promise.resolve(null);
 let warning=null;
 try{localStorage.setItem(STORAGE_KEY,JSON.stringify(own))}catch{warning='Browser storage is unavailable; this override will be lost when you close the page.'}
 if(!S.serviceMode)return Promise.resolve(warning);
 const had=new Set(before),players=new Set(own.map(r=>String(r.player)));
 for(const r of before)if(!players.has(String(r.player)))unsent.set(String(r.player),{record:null});
 for(const r of own)if(!had.has(r))unsent.set(String(r.player),{record:r});
 return unsent.size?sendOverrides().then(failure=>failure??warning):Promise.resolve(warning);
}
// One owner record per player, so editing in place is the normal path and two of the owner's own can
// never disagree. An agent's record on the same player goes, here and in the service, because the
// owner has the last word on their own roster.
export function setOverride(record){
 if(!record?.player)return Promise.resolve('That override has no player.');
 const kept=(S.overrides||[]).filter(r=>String(r.player)!==String(record.player)),season=Number(S.data?.nfl?.season)||null;
 return writeOverrides([...kept,{season,...record,player:String(record.player),source:'owner',at:Date.now()}]);
}
export function removeOverride(id){
 return writeOverrides((S.overrides||[]).filter(r=>String(r.player)!==String(id)||!isOwn(r)));
}
export function clearOverrides(){return writeOverrides(agentRecords())}

// Taking back an agent's correction, one record or all of them. Both are service calls of their own
// rather than a whole-list save, because the list the browser holds is not the authority on them.
function service(path,options,failure){
 if(!S.serviceMode||S.data?.demo)return Promise.resolve(null);
 return inLine(()=>request(path,options)).then(r=>{if(!r.ok)throw Error();return null}).catch(()=>failure);
}
export function removeAgentOverride(id,league=null){
 applied((S.overrides||[]).filter(r=>isOwn(r)||String(r.player)!==String(id)||(r.league??null)!==(league??null)));
 return service('/api/v1/overrides/set',{method:'POST',body:JSON.stringify({playerId:String(id),...(league?{leagueId:league}:{}),remove:true})},
  'That correction is hidden here, but the service could not be told to remove it.');
}
export function clearAgentOverrides(){
 applied(ownRecords());
 return service('/api/v1/overrides/agents',{method:'DELETE'},'Those corrections are hidden here, but the service could not be told to remove them.');
}
