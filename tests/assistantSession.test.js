import test from 'node:test';import assert from 'node:assert/strict';
import {createSession,runAssistant,fingerprint,validateDraft} from '../src/assistant/session.js';
import {scheduleDay} from '../src/planner/planner.js';
import {compareDay} from '../src/planner/optimizationComparison.js';
import {compareTrip} from '../src/planner/tripComparison.js';
import {routeKey} from '../src/planner/travel.js';
import {normalizePlace} from '../src/planner/place.js';
const settings={date:'2026-12-02',days:2,start:'09:00',end:'20:00',budget:1000,interests:['CULTURE'],walking:'medium',mustIds:[]};
const pool=['甲馆','乙馆','丙馆','丁馆'].map((name,i)=>normalizePlace({id:'p'+i,name,latitude:31.31+i*.002,longitude:120.56,category:'CULTURE',subcategories:['CULTURE'],estimatedDuration:60}));
const fixture=()=>({id:'balanced',days:['2026-12-02','2026-12-03'].map((date,i)=>({...scheduleDay([{place:pool[i]}],{...settings,planningDate:date},'balanced'),date}))});
test('whole-trip comparison groups nearby stops and preserves reserved days',()=>{
 const points=[116.29,116.42,116.291,116.421,116.36,116.361].map((longitude,i)=>({
  ...pool[0],id:'bj'+i,name:'北京测试景点'+i,latitude:39.92,longitude,estimatedDuration:60,minimumDuration:45,
 }));
 points[4].reservationRequired=true;
 const routes={};
 for(const a of points)for(const b of points)if(a!==b){
  const distance=Math.abs(a.longitude-b.longitude);
  routes[routeKey(a,b)]={seconds:(distance<.005?5:45)*60,meters:distance*85000,fetchedAt:Date.now(),mode:'transit',source:'amap'};
 }
 const dates=['2026-12-02','2026-12-03','2026-12-04'];
 const config={...settings,days:3,routes,mustIds:points.map(p=>p.id)};
 const days=[[0,1],[2,3],[4,5]].map((ids,i)=>({
  ...scheduleDay(ids.map(id=>({place:points[id],duration:60})),{...config,planningDate:dates[i]},'balanced'),date:dates[i],
 }));
 const lock=days[2].events.find(e=>e.id==='bj5');
 config.lockedSlots={bj5:{date:dates[2],start:lock.start,end:lock.end}};
 const baseline={id:'balanced',days};
 const {alternatives,baseline:metrics}=compareTrip(baseline,config);
 assert.ok(alternatives.length>0&&alternatives.length<=3);
 assert.ok(alternatives[0].metrics.minutes<metrics.minutes);
 assert.ok(alternatives[0].plan.days.some(d=>['bj0','bj2'].every(id=>d.items.some(i=>i.place.id===id))));
 for(const row of alternatives){
  assert.equal(row.plan.days.length,3);
  assert.deepEqual(row.plan.days[2],days[2]);
  assert.deepEqual(row.plan.days.flatMap(d=>d.items.map(i=>i.place.id)).sort(),config.mustIds);
  assert.ok(row.moved.length&&row.plan.days.every(d=>!d.conflicts.length));
  assert.ok(validateDraft(row.plan,config,baseline,config).valid);
 }
});
test('all edits execute on a draft; add, replace, move, lock and validate',async()=>{
 const plan=fixture(),base=fingerprint(plan,settings),s=createSession(plan,settings,pool);
 await s.execute('add_place',{placeId:'p2',dayIndex:0,position:1});
 await s.execute('replace_place',{placeId:'p2',replacementId:'p3'});
 await s.execute('move_place',{placeId:'p3',dayIndex:1,position:1});
 await s.execute('lock_place',{placeId:'p3'});
 await assert.rejects(s.execute('remove_place',{placeId:'p3'}),/LOCKED/);
 assert.ok((await s.execute('validate_plan')).valid);assert.equal(fingerprint(plan,settings),base);
 assert.ok(s.settings.mustIds.includes('p3'));
});
test('invalid IDs, duplicates and invalid arguments are rejected atomically',async()=>{
 const s=createSession(fixture(),settings,pool),before=fingerprint(s.plan,s.settings);
 for(const [name,args] of [['add_place',{placeId:'fake',dayIndex:0,position:0}],['add_place',{placeId:'p0',dayIndex:0,position:0}],['move_place',{placeId:'p0',dayIndex:-1,position:0}],['remove_place',{placeId:'p0',url:'unsafe'}]])await assert.rejects(s.execute(name,args));
 assert.equal(fingerprint(s.plan,s.settings),before);
});
test('must visit cannot be deleted or replaced by assistant',async()=>{
 const s=createSession(fixture(),{...settings,mustIds:['p0']},pool);
 await assert.rejects(s.execute('remove_place',{placeId:'p0'}),/MUST_VISIT/);
});
test('model loop executes tools and final deterministic validation (explicit test model)',async()=>{
 const responses=[{type:'tool_call',tool_name:'get_current_plan',arguments:{}},{type:'tool_call',tool_name:'move_place',arguments:{placeId:'p0',dayIndex:1,position:1}},{type:'final_answer',content:'测试模型：请预览'}];
 const plan=fixture(),result=await runAssistant({task:'测试移动',plan,settings,candidates:pool,step:async()=>({modelUsed:true,action:responses.shift()})});
 assert.equal(result.plan.days[0].items.length,0);assert.equal(plan.days[0].items.length,1);assert.ok(result.validation.valid);
});
test('unconfirmed model execution and exhausted loop cannot produce preview',async()=>{
 await assert.rejects(runAssistant({task:'x',plan:fixture(),settings,candidates:pool,step:async()=>({modelUsed:false})}),/MODEL_EXECUTION/);
 let count=0;await assert.rejects(runAssistant({task:'x',plan:fixture(),settings,candidates:pool,step:async()=>{count++;return {modelUsed:true,action:{type:'tool_call',tool_name:'get_current_plan',arguments:{}}}}}),/STEP_LIMIT/);assert.equal(count,8);
});
test('comparison retains identical stops and durations and never reports false improvement',()=>{
 const plan=fixture(),d=plan.days[0],r=compareDay(d,settings,'balanced');
 assert.deepEqual([...r.before.ids].sort(),[...r.after.ids].sort());assert.ok(r.after.minutes<=r.before.minutes);assert.equal(r.before.km,r.after.km);assert.ok(r.elapsedMs>=0);
});
test('independent validation catches altered hotel and impossible transport',()=>{
 const plan=fixture(),next=structuredClone(plan);next.days[0].events[0].travel.minutes=999;
 assert.equal(validateDraft(next,settings,plan,settings).valid,false);
 assert.equal(validateDraft(plan,{...settings,hotel:{id:'other'}},plan,settings).valid,false);
});
test('weather failure remains explicit and indoor search uses existing exposure rules',async()=>{
 const candidates=[...pool,{...pool[2],environment:'indoor'}].slice(-1);
 const s=createSession(fixture(),settings,candidates,{weather:async()=>{throw Error('WEATHER_UNAVAILABLE')}});
 await assert.rejects(s.execute('get_weather'),/WEATHER_UNAVAILABLE/);
 assert.equal((await s.execute('search_alternatives',{query:'室内'}))[0].id,'p2');
 await s.execute('add_place',{placeId:'p2',dayIndex:0,position:1});
 assert.equal(s.plan.unused.length,0);
});
test('four-stop comparison uses identical durations, computed metrics and a feasible non-increasing result',()=>{
 const cfg={...settings,start:'08:00',end:'22:00',transport:'walking'};
 const items=[0,3,1,2].map(i=>({place:pool[i],duration:30}));
 const d={...scheduleDay(items,{...cfg,planningDate:cfg.date},'balanced'),date:cfg.date};
 const copy=JSON.stringify(d),r=compareDay(d,cfg,'balanced');
 assert.equal(r.outcome,'better');assert.ok(r.savings.length);
 assert.equal(JSON.stringify(d),copy);assert.equal(r.before.conflicts.length,0);
 assert.deepEqual(r.after.ids.toSorted(),r.before.ids.toSorted());
 assert.ok(r.after.minutes<r.before.minutes);assert.ok(r.after.km<r.before.km);
 assert.equal(r.after.minutes,r.schedule.events.reduce((n,e)=>n+e.travel.minutes,0));
 assert.deepEqual(r.schedule.items.map(i=>i.duration),d.items.map(i=>i.duration));
 assert.ok(r.evaluations<=720);assert.ok(r.applicable);
});
test('圆明园 → 颐和园 merges identical comparison results',()=>{
 const cfg={...settings,start:'08:00',end:'20:00'};
 const stops=[{...pool[0],name:'圆明园',latitude:40.007,longitude:116.303},
  {...pool[1],name:'颐和园',latitude:39.999,longitude:116.275}];
 const day={...scheduleDay(stops,cfg,'balanced'),date:cfg.date};
 const result=compareDay(day,cfg,'balanced');
 assert.equal(result.outcome,'same');
 assert.deepEqual(result.before,result.after);
 assert.deepEqual(result.savings,[]);
});
