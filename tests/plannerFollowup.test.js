import test from 'node:test';import assert from 'node:assert/strict';
import {nearbyRouteCandidates,candidateRoutePairs} from '../src/planner/routeCandidates.js';
import {collectRoutePairs} from '../src/services/planningTransport.js';
import {routeKey} from '../src/planner/travel.js';
import {scheduleDay,fillDay,generateItineraries,preferenceScore} from '../src/planner/planner.js';
import {applyDiscoveredRecommendations,discoverRecommendations,verifyOverseasLandmarks} from '../src/services/overseasRecommendations.js';
import {sightseeingEligible} from '../src/planner/attractionEligibility.js';
const p=(id,lon=121.46,duration=135,type='museum')=>({id,name:id,longitude:lon,latitude:31.23,category:'CULTURE',subcategories:['CULTURE'],estimatedDuration:duration,minimumDuration:duration,visit:{type,range:[duration,duration,duration]}});
const settings={date:'2026-11-20',start:'09:00',end:'20:00',interests:['CULTURE'],pace:'relaxed',walking:'medium',budget:1000,mustIds:[],hotel:p('hotel',121.1)};
const route=(seconds=1800)=>({seconds,meters:5000,mode:'transit',source:'amap',walkingMeters:200});
test('alternative shortlist accounts for visit scope, bounds count, excludes duplicates and whole-day parks',()=>{
 const a=p('a'),day={items:[{place:a}],gaps:[{start:945,end:1050}]};
 const b=p('short',121.48,75,'religious'),large=p('large',121.461,240),park={...p('park'),visit:{fullDay:true}};
 const chosen=nearbyRouteCandidates(day,[a,large,b,park],settings,1);assert.equal(chosen[0].id,'short');assert.equal(candidateRoutePairs(day,chosen,settings).length,4);
 assert.deepEqual(nearbyRouteCandidates({items:[{place:park}]},[b],settings),[]);
});
test('route queries dedupe edges, retain direction, use recent cache and enforce request cap',async()=>{
 const a=p('a'),b=p('b',121.48),c=p('c',121.49),calls=[];
 const routes=await collectRoutePairs([[a,b],[a,b],[b,a],[a,c]],{countryCode:'CN'},settings,()=>true,{maxRequests:2,query:async(from,to)=>{calls.push(from.id+'>'+to.id);return {options:[route()]};}});
 assert.deepEqual(calls,['a>b','b>a']);assert.equal(Object.keys(routes).length,2);
 await collectRoutePairs([[a,b]],{countryCode:'CN'},{...settings,routes},()=>true,{query:()=>{throw Error('cached edge was queried');}});
});
test('failed transit never silently becomes a five-hour walk; overseas/cancelled queries do not dispatch',async()=>{
 const pairs=[[p('a'),p('b',121.48)]];let count=0;const query=async()=>{count++;return {options:[{mode:'walking',meters:20000,seconds:18000}]};};
 assert.deepEqual(await collectRoutePairs(pairs,{countryCode:'CN'},settings,()=>true,{query}),{});
 await collectRoutePairs(pairs,{countryCode:'JP'},settings,()=>true,{query});await collectRoutePairs(pairs,{countryCode:'CN'},settings,()=>false,{query});assert.equal(count,1);
});
test('shortlisted real traffic unlocks a feasible second stop without shortening visits',async()=>{
 const hotel=p('hotel',121.05),museum=p('museum',121.46,120),temple=p('temple',121.445,60,'religious');
 const s={...settings,start:'08:00',end:'22:00',mealWindows:{LUNCH:{start:'11:30',end:'15:00'},DINNER:{start:'17:30',end:'21:30'}},hotel,routes:{[routeKey(hotel,museum)]:{...route(6360),fetchedAt:Date.now()},[routeKey(museum,hotel)]:{...route(6420),fetchedAt:Date.now()}}};
 const day={...scheduleDay([museum],s,'relaxed'),date:s.date};
 const extra=await collectRoutePairs(candidateRoutePairs(day,[temple],s),{countryCode:'CN'},s,()=>true,{query:async(a,b)=>({options:[route(a===hotel||b===hotel?6120:1620)]})});
 const filled=fillDay(day,[temple],{...s,routes:{...s.routes,...extra}},'relaxed');assert.equal(filled.items.length,2);assert.deepEqual(filled.conflicts,[]);assert.equal(filled.items.find(i=>i.place.id==='museum').duration,135);assert.equal(filled.items.find(i=>i.place.id==='temple').duration,75);
});
test('generic meals preserve actual journey minutes and an honest nearby-location hint',()=>{
 const s={...settings,hotel:p('hotel',121.05)},museum=p('museum',121.46,135);const day=scheduleDay([museum],s,'relaxed');const meal=day.events.find(e=>e.slot==='LUNCH');assert.ok(meal.travel.minutes>0);assert.equal(meal.place,null);assert.equal(meal.foodCandidate.near.name,museum.name);
});
test('route timeout and provider failure finish with labelled-estimate fallback data, not a stuck promise',async()=>{
 const pairs=[[p('a'),p('b',121.48)]];
 const before=Date.now();assert.deepEqual(await collectRoutePairs(pairs,{countryCode:'CN'},settings,()=>true,{budget:25,query:()=>new Promise(()=>{})}),{});assert.ok(Date.now()-before<500);
 assert.deepEqual(await collectRoutePairs(pairs,{countryCode:'CN'},settings,()=>true,{query:async()=>{throw Error('unavailable');}}),{});
});
test('results from a cancelled selection are discarded even if the API subsequently succeeds',async()=>{
 let current=true;const result=await collectRoutePairs([[p('a'),p('b',121.48)]],{countryCode:'CN'},settings,()=>current,{query:async()=>{current=false;return {options:[route()]};}});assert.deepEqual(result,{});
});


test('core coverage reserves a place for the day with only one feasible attraction',()=>{
 const first='2026-11-20',second='2026-11-21',third='2026-11-22';
 const hours=[{start:'09:00',end:'17:00'}];
 const a={...p('first-day classic'),research:{evidence:'Tourism office'},openingHoursByDate:{[first]:hours,[second]:[],[third]:[]}};
 const b={...p('second-day classic',121.47),research:{evidence:'Visitor guide'},openingHoursByDate:{[first]:hours,[second]:hours,[third]:[]}};
 const c={...p('third-day classic',121.48,60,'religious'),research:{evidence:'Visitor guide'},openingHoursByDate:{[first]:hours,[second]:hours,[third]:hours}};
 const config={...settings,hotel:null,date:first,days:3,classicMode:true};
 for(const plan of generateItineraries([a,b,c],config)){
  assert.deepEqual(plan.days.map(day=>day.items[0]?.place.id),[a.id,b.id,c.id]);
 }
});

test('family preference boosts theme parks and a larger group leaves more transfer time',()=>{
 const park={...p('park',121.46,420,'themePark'),visit:{type:'themePark',range:[360,420,480],fullDay:true}};
 assert.ok(preferenceScore(park,{...settings,party:'family'})>preferenceScore(park,{...settings,party:'solo'}));
 const places=[p('a',121.46,45,'religious'),p('b',121.461,45,'religious')];
 const config={...settings,hotel:null,start:'08:00'};
 const first=scheduleDay(places,{...config,people:1},'balanced');
 const group=scheduleDay(places,{...config,people:12},'balanced');
 assert.ok(group.events.find(event=>event.id==='b').start>first.events.find(event=>event.id==='b').start);
});

test('classic fallback replaces an all-park proposal with a feasible visit of another type',()=>{
 const parks=[p('Park A',121.46,75,'cityPark'),p('Park B',121.461,75,'cityPark')];
 const temple=p('Temple',121.462,60,'religious');
 const config={...settings,hotel:null,days:1,classicMode:true};
 const [plan]=generateItineraries([...parks,temple],config,[parks.map(place=>place.id)]);
 assert.ok(plan.days[0].items.some(({place})=>place.id===temple.id));
 assert.deepEqual(plan.days[0].conflicts,[]);
});

test('live landmark provenance requires both cited research and a fresh named map match',()=>{
 const source={url:'https://example.org/guide',checkedAt:'2026-12-10'};
 const castle={name:'大阪城',nameZh:'大阪城',sourceIndex:1}, temple={name:'四天王寺',nameZh:'四天王寺'};
 const discovery={config:{destinationResearch:{status:'ready',sources:[source]}},recommendations:[castle,temple]};
 const verified={...p('verified'),source:'geoapify',name:'大阪城'};
 const old={...p('old'),source:'geoapify',name:'四天王寺',recommendationRank:1,webDiscovery:source};
 const places=applyDiscoveredRecommendations([old],discovery,[],new Map([
  [castle,{status:'matched',place:verified}],[temple,{status:'mismatch'}],
 ]));
 assert.deepEqual(places.find(place=>place.id==='verified').webDiscovery,source);
 assert.equal(places.find(place=>place.id==='old').webDiscovery,undefined);
 assert.deepEqual(discovery.config.unverifiedClassics.map(({status})=>status),['mismatch']);
});

test('a guide outage still sends model names to the map, including Chinese and alternate local names',async()=>{
 const destination={id:'test',city:'Osaka',countryCode:'JP',latitude:34.69,longitude:135.5};
 const item={name:'Name in Japanese',nameZh:'中文通行名',aliases:['English alias','地元名'],tier:'S',reason:'Public museum'};
 const discovery=await discoverRecommendations({...settings,days:3},destination,{
  research:async()=>({status:'failed',sources:[]}),
  recommend:async()=>[item],
 });
 assert.deepEqual(discovery.recommendations,[item]);
 const names=[];
 const results=await verifyOverseasLandmarks(destination,discovery.recommendations,{
  read:async path=>{
   const name=new URL(path,'https://example.test').searchParams.get('name');
   names.push(name);
   return name==='地元名'?{status:'matched',places:[{id:'map-source-id',name,source:'geoapify',latitude:34.68,longitude:135.51,
    categories:[{name:'museum'}]}]}:{status:'empty',places:[]};
  },
 });
 assert.deepEqual(names,['Name in Japanese','English alias','中文通行名','地元名']);
 const [place]=applyDiscoveredRecommendations([],discovery,[],results);
 assert.ok(sightseeingEligible(place,{...settings,tourismGate:true}));
 assert.equal(place.webDiscovery,undefined);
 assert.equal(place.tourismReview.tier,'S');
});

test('regional tourism gate excludes unaudited facilities and keeps adjacent approved landmarks together',()=>{
 const reviewed=(name,lon,type)=>({...p(name,lon,75,type),tourismReview:{tier:'S'}});
 const narrow={...settings,hotel:null,days:2,tourismGate:true,classicMode:true};
 const sights=[reviewed('A museum',121.46,'museum'),reviewed('A temple',121.462,'religious'),
  reviewed('B viewpoint',121.61,'viewpoint'),reviewed('B historic district',121.612,'district')];
 const forbidden=p('Art company',121.461,60,'museum');
 const plan=generateItineraries([...sights,forbidden],narrow).find(plan=>plan.id==='balanced');
 assert.ok(plan.days.every(day=>day.items.length===2&&!day.conflicts.length));
 assert.ok(plan.days.every(day=>new Set(day.items.map(({place})=>place.id[0])).size===1));
 assert.ok(!plan.days.some(day=>day.items.some(({place})=>place.id===forbidden.id)));
});
