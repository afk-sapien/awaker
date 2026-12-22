import test from 'node:test';
import assert from 'node:assert/strict';

// The browser's half of a correction: what it sends the service, what it keeps when the service does
// not answer, and what a refresh may and may not replace.
const node=()=>({innerHTML:'',textContent:'',value:'',hidden:false,style:{},dataset:{},classList:{toggle(){},add(){},remove(){},contains:()=>false},setAttribute(){},removeAttribute(){},focus(){},close(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]});
const app=node(),kept={};
globalThis.localStorage={getItem:k=>kept[k]??null,setItem(k,v){kept[k]=v}};
globalThis.document={activeElement:null,hidden:false,querySelector:()=>app,querySelectorAll:()=>[],body:{classList:{toggle(){}}},documentElement:{style:{setProperty(){}}},addEventListener(){}};
globalThis.location={search:'',href:'http://127.0.0.1/',replace(){}};globalThis.history={replaceState(){}};globalThis.window={scrollTo(){}};

const {S}=await import('../dist/ui/state.js');
const {demo}=await import('../dist/demo.js');
const {readPreferences,applyPreferences}=await import('../dist/ui/preferences.js');
const {refresh,connect}=await import('../dist/ui/session.js');
const api=await import('../dist/api.js');
const O=await import('../dist/ui/overrides.js');

const real=globalThis.fetch;
const answer=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
// A service with one list of corrections in it, the way the real one keeps them.
function service({overrides=[],sources}={}){
 const state={list:overrides,puts:[],fail:null,beforeClient:null,espn:0};
 globalThis.fetch=async(url,options={})=>{
  url=String(url);
  if(url.includes('/scoreboard')){state.espn++;return answer({events:[]})}
  if(url==='/api/v1/overrides'){
   const body=JSON.parse(options.body);state.puts.push(body);
   if(state.fail==='network')throw TypeError('offline');
   if(state.fail)return answer({error:state.fail.error},state.fail.status);
   const set=body.set||body.overrides||[],gone=new Set([...(body.remove||[]),...set.map(r=>r.player)]);
   state.list=[...(body.overrides?[]:state.list.filter(r=>!gone.has(r.player))),...set];
   return answer({overrides:state.list});
  }
  if(url.startsWith('/api/v1/client')){
   const list=state.list;await state.beforeClient?.();
   const data={...demo(),demo:false,playersAt:null};
   return answer({data,settings:{sources,disabled:[]},overrides:list});
  }
  return answer({});
 };
 return state;
}
function start({demoData=false}={}){
 delete kept[O.STORAGE_KEY];
 S.data={...demo(),demo:demoData};S.serviceSettings=null;S.serviceMode=true;S.busy=false;S.overrides=[];S.overridesRev=(S.overridesRev||0)+1;S.view='watch';
 applyPreferences(readPreferences(null));O.syncOverrides();O.forgetUnsent?.();
}
const end=()=>{globalThis.fetch=real;S.serviceMode=false;S.serviceSettings=null;api.allowGameStatus(true)};
const players=()=>S.overrides.map(r=>r.player).sort();

test('a save sends only what changed, so a tab opened this morning cannot undo a newer correction',async()=>{
 start();const s=service({overrides:[{player:'newer',status:'Out',source:'owner',at:5}]});
 try{
  S.overrides=[{player:'old',points:{delta:1},source:'owner',at:1}];S.overridesRev++;
  assert.equal(await O.setOverride({player:'mine',points:{delta:2}}),null);
  assert.deepEqual(s.puts.map(p=>[p.set.map(r=>r.player),p.remove,'overrides'in p]),[[['mine'],[],false]]);
  assert.ok(s.list.some(r=>r.player==='newer'),'the other browser’s correction is still there');
  assert.equal(await O.removeOverride('mine'),null);
  assert.deepEqual([s.puts[1].set,s.puts[1].remove],[[],['mine']]);
  assert.equal(await O.removeOverride('nobody'),null);
  assert.equal(s.puts.length,2,'nothing changed, so nothing was sent');
 }finally{end()}
});

test('a correction the service did not take survives the next refresh and is sent again',async()=>{
 start();const s=service();
 try{
  s.fail='network';
  assert.match(await O.setOverride({player:'p1',points:{delta:2}}),/could not be saved to the Awaker service/);
  await refresh();
  assert.deepEqual(players(),['p1'],'the refresh does not wipe it');
  s.fail=null;await refresh();
  assert.deepEqual(s.list.map(r=>r.player),['p1'],'and it reaches the service once that answers');
  assert.deepEqual(players(),['p1']);
  const sent=s.puts.length;await refresh();assert.equal(s.puts.length,sent,'and is not sent twice');
  s.fail={status:503,error:'busy'};await O.removeOverride('p1');await refresh();
  assert.deepEqual(players(),[],'a removal is held the same way');
  s.fail=null;await refresh();assert.deepEqual(s.list,[]);
 }finally{end()}
});

test('a correction the service refuses says why and is not sent for ever',async()=>{
 start();const s=service();
 try{
  s.fail={status:400,error:'Too many corrections.'};
  assert.match(await O.setOverride({player:'p1',points:{delta:2}}),/Too many corrections\./);
  s.fail=null;const sent=s.puts.length;await refresh();
  assert.equal(s.puts.length,sent);assert.deepEqual(players(),[],'the page shows what the service holds');
 }finally{end()}
});

test('a correction saved while a refresh is on its way is not replaced by the older answer',async()=>{
 start();const s=service();
 try{
  s.beforeClient=()=>O.setOverride({player:'p1',points:{delta:2}});
  await refresh();
  assert.deepEqual(players(),['p1']);assert.deepEqual(s.list.map(r=>r.player),['p1']);
 }finally{end()}
});

test('two quick edits reach the service in the order they were made',async()=>{
 start();const s=service(),inner=globalThis.fetch;let first=true;
 globalThis.fetch=async(url,options)=>{if(url==='/api/v1/overrides'&&first){first=false;await new Promise(done=>setTimeout(done,30))}return inner(url,options)};
 try{
  await Promise.all([O.setOverride({player:'p1',points:{delta:1}}),O.setOverride({player:'p1',points:{delta:9}})]);
  assert.equal(s.list.length,1);assert.equal(s.list[0].points.delta,9);
 }finally{end()}
});

test('a long list is sent in parts that fit in one request',async()=>{
 start();const s=service();
 try{
  await O.writeOverrides(Array.from({length:60},(_,i)=>({player:'p'+i,note:'x'.repeat(400),source:'owner',at:1})));
  assert.equal(s.list.length,60);
  assert.ok(s.puts.length>1&&s.puts.every(p=>JSON.stringify(p).length<64000));
 }finally{end()}
});

test('a correction carries the season it was written in',async()=>{
 start();service();
 try{await O.setOverride({player:'p1',points:{delta:1}});assert.equal(S.overrides[0].season,Number(S.data.nfl.season))}finally{end()}
});

test('corrections tried in the demo stay in the demo',async()=>{
 start({demoData:true});S.serviceMode=false;
 const mine=JSON.stringify([{player:'real',points:{delta:1},source:'owner',at:1}]);
 try{
  kept[O.STORAGE_KEY]=mine;
  assert.equal(await O.setOverride({player:'pretend',points:{delta:1}}),null);
  assert.equal(kept[O.STORAGE_KEY],mine,'the saved list is not touched');
  const user={user_id:'u1',username:'someone',display_name:'someone'};
  globalThis.fetch=async url=>{url=String(url);
   if(url.includes('/state/nfl'))return answer({week:2,season:'2026',league_season:'2026',season_type:'regular',display_week:2});
   if(/\/user\/[^/]+$/.test(url))return answer(user);
   if(url.includes('/leagues/nfl/'))return answer([{league_id:'L1',name:'One',season:'2026',status:'in_season',roster_positions:['QB'],scoring_settings:{},total_rosters:1}]);
   if(url.endsWith('/rosters'))return answer([{roster_id:1,owner_id:'u1',players:[],starters:[]}]);
   if(url.endsWith('/users'))return answer([user]);
   if(url.includes('/matchups/'))return answer([]);
   return answer({});
  };
  await connect('someone');
  assert.equal(S.data.demo,false,app.textContent);
  assert.deepEqual(players(),['real'],'and connecting reads the real ones back');
 }finally{end()}
});

test('a game status switch set in the service stops every ESPN schedule request from the browser',async()=>{
 start();const s=service({sources:{espnScoreboard:false}});
 try{
  await refresh();
  assert.deepEqual(await api.scoreboard('2026',3,{force:true}),{});
  assert.equal(s.espn,0);
 }finally{end()}
});
