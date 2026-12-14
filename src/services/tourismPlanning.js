import {apiJson} from './apiClient.js';
import {applyDiscoveredRecommendations,discoverRecommendations,recommendOverseas,verifyOverseasLandmarks} from './overseasRecommendations.js';
import {itineraryDiagnostic,requestItinerarySuggestion} from './itinerarySuggestion.js';
import {collectRoutePairs} from './planningTransport.js';
import {generateItineraries,preferenceScore,visitMinutes,PACES,comparePaces,fillDay} from '../planner/planner.js';
import {requestedPlace,sightseeingEligible} from '../planner/attractionEligibility.js';
import {collapseVisitOverlaps,dedupePlaces,matchWish,samePlace} from '../planner/identity.js';
import {travelBetween} from '../planner/travel.js';
import {visitProfile,VISIT_TYPES,containedBy} from '../planner/visitDuration.js';
import {assessWeather} from '../planner/weatherRisk.js';

const verifiedByTrip=new Map(),assessmentCache=new Map(),assessmentPending=new Map();
const roleTypes={district:'district',viewpoint:'viewpoint',garden:'cityPark',religious_site:'religious',museum:'museum',historic_site:'historicBuilding',landmark:'landmark',market:'district'};

export function tourismFailureMessage(error,lang){
 if(error.message==='TOURISM_CANDIDATES_UNAVAILABLE')return lang==='zh'
  ?'暂时无法核实目的地的可靠景点，行程未生成。请稍后重试。'
  :'Reliable attractions could not be verified right now. Please try again shortly.';
 const date=error.cause?.date;
 return lang==='zh'?`${date?date+' ':''}无法在当前日期、开放时间和交通条件下排出合格的游览安排。请调整时间或必去地点。`
  :`${date?date+': ':''}No suitable itinerary fits the current dates, hours and travel constraints. Adjust your hours or required stops.`;
}

function profileReviewed(place,review){
 const inferred=place.visit||visitProfile(place);
 const target=roleTypes[review.role];
 if(!target||inferred.profileId||inferred.fullDay||inferred.type!=='unknown'&&!(target==='historicBuilding'&&inferred.type==='district'))return {...place,tourismReview:review};
 const facts=VISIT_TYPES[target], visit={...inferred,...facts,type:target,basis:'visitor-role-estimate'};
 return {...place,tourismReview:review,visit,estimatedDuration:facts.range[1],minimumDuration:facts.range[0],large:facts.range[1]>=180};
}

async function existingRoutes(places,destination,settings,isCurrent){
 const ranked=[...places].sort((a,b)=>preferenceScore(b,settings)-preferenceScore(a,settings)).slice(0,22);
 const pairs=[];
 for(const from of ranked){
  const near=ranked.filter(to=>to!==from).sort((a,b)=>travelBetween(from,a,settings).minutes-travelBetween(from,b,settings).minutes);
  if(near.length)pairs.push([from,near[0]]);
 }
 if(settings.hotel)for(const place of ranked.slice(0,4))pairs.unshift([settings.hotel,place],[place,settings.hotel]);
 return collectRoutePairs(pairs,destination,settings,isCurrent,{budget:12000,maxRequests:18});
}

function describeDays(plan){
 return plan.days.map(day=>({date:day.date,travelMinutes:day.fatigue.travel,estimatedLegs:day.events.filter(event=>event.travel?.estimated&&event.travel.minutes).length,
  activities:day.items.map(({place,duration})=>[place.id,duration,place.visit?.type]),
  timing:day.events.map(event=>[event.id,event.start,event.end,event.travel?.minutes])}));
}

const feasible=plan=>plan.days.every(day=>day.items.length&&!day.conflicts?.length&&!day.diversityConflict);
const namedKey=name=>String(name||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const namesOf=row=>[row.name,row.nameZh,...(row.aliases||[])].map(namedKey).filter(Boolean);

function durationEvidence(place){
 return {id:place.id,name:place.name,originalName:place.nameLocal,description:String(place.description||place.discoveryEvidence||'').slice(0,480),
  category:place.visit?.type||place.category,role:place.tourismReview?.role,reference:place.visit?.sources,
  existingEstimate:place.durationAssessment,openingHours:place.openingHoursByDate||place.openingHours||place.openingHoursText,
  aliases:place.aliases?.slice(0,6),address:place.address,source:place.source,
  parent:place.parentName||place.parentId,reservation:place.reservationRequired||Boolean(place.reservation),coordinates:[place.latitude,place.longitude]};
}
async function reviewVisit(phase,details){
 try{return await apiJson('/api/itinerary/recommend',{method:'POST',body:{phase,...details},timeout:19000});}
 catch{return {status:'unavailable'};}
}
const paceGap=(plan)=>plan?.days.reduce((total,day)=>{
 const actual=visitMinutes(day),pace=PACES[plan.id];
 return total+Math.max(0,pace.minVisit-actual,actual-pace.maxVisit);
},0)??Infinity;

export async function planWithTourismResearch(destination,config,{trace,isCurrent=()=>true,weather,previous=[],onStage=()=>{}}={}){
 const timings=[],metrics={verificationHits:0,verificationLookups:0,assessmentHits:0,assessmentRequests:0};
 const started=performance.now();
 const measure=async (phase,run)=>{
  const at=performance.now();
  try{return await run();}finally{timings.push([phase,Math.round(performance.now()-at)]);}
 };
 const mapMetrics=({hits,lookups})=>{metrics.verificationHits+=hits;metrics.verificationLookups+=lookups;};
 let computed;
 const calculate=(places,settings,proposal)=>{
  if(!proposal&&computed?.places===places&&computed.settings===settings&&computed.routes===settings.routes)return computed.plans;
  const at=performance.now(),plans=generateItineraries(places,settings,proposal);
  timings.push(['schedule',Math.round(performance.now()-at)]);
  if(!proposal)computed={places,settings,routes:settings.routes,plans};
  return plans;
 };
 onStage('recommend');
 const discovery=await measure('recommend',()=>discoverRecommendations(config,destination));
 if(!isCurrent())return null;
 const manualNames=(config.wishlist||[]).map(name=>({name,nameZh:name,aliases:[],manual:true}));
 onStage('verify');
 const verification=await measure('verify',()=>verifyOverseasLandmarks(destination,[...manualNames,...discovery.recommendations],{isCurrent,onMetrics:mapMetrics}));
 if(!isCurrent())return null;
 const known=dedupePlaces([...(config.mustPlaces||[]),...previous.filter(place=>requestedPlace(place,config))],config.mustIds);
 const unresolved=[];
 for(const item of manualNames){
  const verified=verification.get(item)?.place;
  if(verified)known.push(verified);
  else if(matchWish(known,item.name).length!==1)unresolved.push(item.name);
 }
 const must=dedupePlaces(known,config.mustIds);
 const settings={...config,...discovery.config,weather:await weather||config.weather||null,currency:'CNY',
  origin:config.hotel||null,mustIds:[...new Set([...(config.mustIds||[]),...must.map(place=>place.id)])],mustPlaces:must};
 const key=JSON.stringify([destination.id,settings.interests,settings.classicMode]);
 const saved=verifiedByTrip.get(key);
 const prior=saved&&Date.now()-saved.at<3_600_000?saved.places:[];
 function join(...groups){
  return dedupePlaces([...must,...groups.flat()],settings.mustIds).filter(place=>sightseeingEligible(place,settings));
 }
 function candidates(batch,results){
  return applyDiscoveredRecommendations([],batch,settings.mustIds,results).map(place=>profileReviewed(place,place.tourismReview));
 }
 const first=candidates(discovery,verification);
 let places=join(first,prior);
 console.debug('Pathly candidate stages',{research:settings.destinationResearch.status,
  returned:discovery.modelCount,lookups:verification.size,verified:first.length,eligible:places.length,
  excluded:first.filter(place=>!sightseeingEligible(place,settings)).map(place=>({name:place.name,reason:place.tourismReview?.tier==='C'?'interest_only':'provider_role'}))});
 const attempted=new Set(discovery.recommendations.flatMap(namesOf));
 const attemptedNames=new Set(discovery.recommendations.map(row=>row.name));
 let supplementCount=0;
 const assessed=new Map(),durationAudit=[],overlaps=[];
 async function assessPlaces(){
  onStage('duration');
  const pending=places.filter(place=>!assessed.has(place.id)).sort((a,b)=>a.id.localeCompare(b.id));
  const batches=Array.from({length:Math.ceil(pending.length/18)},(_,index)=>pending.slice(index*18,index*18+18));
  let index=0;
  async function worker(){
   while(index<batches.length&&isCurrent()){
    const batch=batches[index++],candidates=batch.map(durationEvidence);
    const cacheable=batch.every(place=>['amap','geoapify'].includes(place.source)&&!requestedPlace(place,settings));
    const cacheKey=cacheable?JSON.stringify([destination.id,candidates]):null;
    const saved=cacheKey&&assessmentCache.get(cacheKey);
    let response;
    if(saved&&saved.until>Date.now()){metrics.assessmentHits+=batch.length;response=saved.response;}
    else{
     let job=cacheKey&&assessmentPending.get(cacheKey);
     if(!job){
      metrics.assessmentRequests++;
      job=measure('duration',()=>reviewVisit('durations',{trace,city:destination.displayName,candidates}));
      if(cacheKey){
       assessmentPending.set(cacheKey,job);
       job.then(result=>{
        assessmentPending.delete(cacheKey);
        if(result.status!=='ready'||result.durations?.length!==batch.length)return;
        if(assessmentCache.size>=100)assessmentCache.delete(assessmentCache.keys().next().value);
        assessmentCache.set(cacheKey,{response:result,until:Date.now()+86400000});
       });
      }
     }else metrics.assessmentHits+=batch.length;
     response=await job;
    }
    if(!isCurrent())return;
    overlaps.push(...(response.overlaps||[]));
    const rows=new Map((response.durations||[]).map(row=>[row.id,row]));
    for(const place of batch)assessed.set(place.id,rows.get(place.id)||null);
    durationAudit.push({status:response.status,requested:batch.length,returned:rows.size});
   }
  }
  await Promise.all([worker(),worker()]);
  places=collapseVisitOverlaps(places.map(place=>assessed.get(place.id)?{...place,durationAssessment:assessed.get(place.id)}:place),
   overlaps,place=>requestedPlace(place,settings)||Boolean(settings.lockedSlots?.[place.id]));

 }
 async function supplement({nearbyAreas,limit=1}={}){
  if(supplementCount>=limit||!isCurrent())return [];
  supplementCount++;
  onStage('supplement');
  const returned=await measure('supplement',()=>recommendOverseas({...settings,destinationResearch:{sources:[]}},destination,fetch,{
   exclude:[...new Set([...places.map(place=>place.name),...attemptedNames])],
   nearbyAreas,
   limit:Math.max(5,Math.min(12,Number(settings.days)*2)),
  }));
  if(!isCurrent())return;
  for(const row of returned)attemptedNames.add(row.name);
  const recommendations=returned.filter(row=>{
   const names=namesOf(row);
   if(names.some(name=>attempted.has(name)))return false;
   names.forEach(name=>attempted.add(name));return true;
  });
  const results=await measure('verify',()=>verifyOverseasLandmarks(destination,recommendations,{isCurrent,timeout:15000,onMetrics:mapMetrics}));
  const added=candidates({config:{...discovery.config},recommendations},results).filter(place=>!places.some(existing=>samePlace(existing,place)));
  const previous=places.length;
  places=join(places,added);
  console.debug('Pathly supplemental candidates',{returned:returned.length,lookups:results.size,verified:added.length,added:places.length-previous,total:places.length});
  return added;
 }

 if(!isCurrent())return null;
 await assessPlaces();
 if(!isCurrent())return null;
 onStage('schedule');
 let initial=calculate(places,settings);
 if(!supplementCount&&(!initial.every(feasible)||!comparePaces(initial)?.distinct)){
  await supplement();
  if(!isCurrent())return null;
  await assessPlaces();
  if(!isCurrent())return null;
  initial=calculate(places,settings);
 }
 if(!isCurrent())return null;
 if(!places.length)throw Error('TOURISM_CANDIDATES_UNAVAILABLE');
 if(!initial.some(feasible)){
  const day=initial.find(plan=>plan.id===settings.pace)?.days.find(day=>!day.items.length||day.conflicts?.length||day.diversityConflict);
  throw Error('TOURISM_SCHEDULE_UNAVAILABLE',{cause:{date:day?.date}});
 }
 const report=(status,reason,details)=>itineraryDiagnostic(trace,status,reason,details);
 const paceIds=Object.keys(PACES);
 onStage('routes');
 const [proposals,routes]=await Promise.all([
  measure('proposal',()=>requestItinerarySuggestion(places,settings,fetch,trace,destination,{bothPaces:true})),
  measure('routes',()=>existingRoutes(places,destination,settings,isCurrent)),
 ]);
 if(!isCurrent())return null;
 const routeSettings=Object.keys(routes).length?{...settings,routes:{...settings.routes,...routes}}:settings;
 onStage('schedule');
 let variants=calculate(places,routeSettings);
 settings.routes=routeSettings.routes;
 const rank=plan=>{
  const items=plan.days.flatMap(day=>day.items.map(item=>item.place));
  const pacePenalty=plan.id==='relaxed'?0:plan.days.reduce((sum,day)=>{
   const minutes=visitMinutes(day),pace=PACES[plan.id];
   return sum+Math.max(0,pace.minVisit-minutes,minutes-pace.maxVisit)*8+Math.abs(minutes-pace.targetVisit);
  },0);
  return Number(feasible(plan))*100000-pacePenalty+items.filter(place=>place.tourismReview?.tier==='S').length*5000+items.length*20
   -plan.days.reduce((sum,day)=>sum+day.fatigue.travel+Math.max(0,day.fatigue.travel-80)*2,0)
   -(settings.weather?assessWeather(plan,settings.weather).score:0);
 };
 const allowed=new Set(places.map(place=>place.id));
 const options=new Map(variants.map(plan=>[plan.id,[plan]]));
 const byPace=new Map();
 for(const pace of paceIds){
  const proposal=proposals?.[pace];
  if(!proposal||!Array.isArray(proposal.days)||proposal.days.length!==Number(settings.days)||
     !proposal.days.every(day=>Array.isArray(day)&&day.every(id=>allowed.has(id)))||
     new Set(proposal.days.flat()).size!==proposal.days.flat().length)continue;
  byPace.set(pace,proposal);
  const proposed=calculate(places,{...settings,pace},proposal).find(plan=>plan.id===pace);
  if(proposed&&feasible(proposed))options.get(pace).push(proposed);
 }
 const pairs=options.get('relaxed').flatMap(relaxed=>options.get('efficient').map(efficient=>[relaxed,efficient]));
 const pair=pairs.filter(plans=>plans.every(feasible)&&comparePaces(plans)?.distinct)
  .sort((a,b)=>a.reduce((total,plan)=>total+paceGap(plan),0)-b.reduce((total,plan)=>total+paceGap(plan),0)
     ||b.reduce((total,plan)=>total+rank(plan),0)-a.reduce((total,plan)=>total+rank(plan),0))[0];
 variants=pair||variants.map(plan=>options.get(plan.id).slice().sort((a,b)=>rank(b)-rank(a))[0]);
 report(pair?'adopted':'validation_failed',pair?'distinct_pace_pair':'distinct_pace_pair_unavailable');
 const lowDays=plan=>plan.days.filter(day=>visitMinutes(day)<PACES.efficient.minVisit&&!settings.preservedDays?.[day.date]);
 const maxBatches=Number(settings.days)>=8?4:3;
 for(let batch=1;batch<maxBatches&&supplementCount<maxBatches;batch++){
  const efficient=variants.find(plan=>plan.id==='efficient');
  if(!efficient||!lowDays(efficient).length)break;
  const anchors=lowDays(efficient).flatMap(day=>day.items.map(item=>item.place));
  const added=await supplement({nearbyAreas:[...new Set(anchors.map(place=>place.name))],limit:maxBatches});
  if(!isCurrent())return null;
  if(!added?.length)continue;
  const newPool=places.filter(place=>added.some(row=>row.id===place.id));
  const pairs=anchors.flatMap(anchor=>newPool.slice().sort((a,b)=>travelBetween(anchor,a,settings).minutes-travelBetween(anchor,b,settings).minutes)
     .slice(0,2).flatMap(place=>[[anchor,place],[place,anchor]]));
  const [,addedRoutes]=await Promise.all([
   assessPlaces(),
   measure('routes',()=>collectRoutePairs(pairs,destination,settings,isCurrent,{budget:10000,maxRequests:12})),
  ]);
  if(!isCurrent())return null;
  settings.routes={...settings.routes,...addedRoutes};
  const days=[...efficient.days];
  for(const [index,day] of days.entries()){
   if(!lowDays({days:[day]}).length||!day.items.length)continue;
   const used=days.flatMap(other=>other.items.map(item=>item.place));
   const pool=places.filter(place=>!used.some(other=>samePlace(place,other)||containedBy(place,other)||containedBy(other,place))
     &&day.items.some(item=>travelBetween(item.place,place,settings).minutes<=45));
   const updated=fillDay(day,pool,settings,'efficient',day.events.filter(e=>e.kind==='MEAL'&&e.place).map(e=>e.place),{repair:true});
   if(visitMinutes(updated)>visitMinutes(day))days[index]=updated;
  }
  const local={...efficient,days,unused:places.filter(place=>!days.some(day=>day.items.some(item=>samePlace(item.place,place))))};
  const retry=calculate(places,{...settings,pace:'efficient'},byPace.get('efficient')).find(plan=>plan.id==='efficient');
  const relaxed=variants.find(plan=>plan.id==='relaxed');
  const candidates=[local,retry].filter(plan=>plan&&feasible(plan)&&comparePaces([relaxed,plan].filter(Boolean))?.distinct!==false)
   .sort((a,b)=>lowDays(a).length-lowDays(b).length||paceGap(a)-paceGap(b));
  const better=candidates[0];
  if(better&&(lowDays(better).length<lowDays(efficient).length||
    lowDays(better).length===lowDays(efficient).length&&paceGap(better)<paceGap(efficient)))
   variants=variants.map(plan=>plan.id==='efficient'?better:plan);
 }
 const active=variants.find(plan=>plan.id===settings.pace&&feasible(plan))||variants.find(feasible);
 let finalAudit={status:'unavailable'};
 if(active){
  const scheduled=[...new Map(active.days.flatMap(day=>day.items.map(({place})=>[place.id,place]))).values()];
  const batches=Array.from({length:Math.ceil(scheduled.length/26)},(_,index)=>scheduled.slice(index*26,index*26+26));
  onStage('review');
  const reviews=await Promise.all(batches.map(batch=>measure('review',()=>reviewVisit('final',{trace,city:destination.displayName,
   settings:{pace:active.id,...PACES[active.id]},candidates:batch.map(durationEvidence),
   days:active.days.map(day=>({date:day.date,minutes:visitMinutes(day),free:day.free,travel:day.fatigue.travel,
    visits:day.items.map(({place,duration})=>[place.id,duration])}))}))));
  if(!isCurrent())return null;
  const issues=reviews.flatMap(response=>response.issues||[]);
  const adjustments=new Map();
  for(const issue of issues){
   const place=scheduled.find(candidate=>candidate.id===issue.id), range=place?.durationAssessment?.range;
   if(issue.code==='duration'&&range&&issue.suggestedMinutes>=range[0]&&issue.suggestedMinutes<=range[2]
      &&issue.suggestedMinutes!==range[1]&&!requestedPlace(place,settings)&&!settings.lockedSlots?.[issue.id]
      &&!settings.visitPreferences?.[issue.id])adjustments.set(issue.id,issue.suggestedMinutes);
  }
  let applied=false;
  if(adjustments.size){
   const revisedPlaces=places.map(place=>adjustments.has(place.id)?{...place,durationAssessment:{...place.durationAssessment,
    range:[place.durationAssessment.range[0],adjustments.get(place.id),place.durationAssessment.range[2]]}}:place);
   const revised=calculate(revisedPlaces,{...settings,pace:active.id},byPace.get(active.id)).find(plan=>plan.id===active.id);
   if(revised&&feasible(revised)&&paceGap(revised)<=paceGap(active)&&rank(revised)>=rank(active)&&comparePaces(variants.map(plan=>plan.id===active.id?revised:plan))?.distinct!==false){
    variants=variants.map(plan=>plan.id===active.id?revised:plan);applied=true;
   }
  }
  finalAudit={status:reviews.every(response=>response.status==='ready')?'ready':'incomplete',issues,applied};
 }
 const available=variants.filter(feasible);
 const selected=available.find(plan=>plan.id===settings.pace)||available.find(plan=>plan.id==='relaxed')||available[0];
 if(!selected){
  const day=variants.find(plan=>plan.id===settings.pace)?.days.find(day=>!day.items.length||day.conflicts?.length||day.diversityConflict);
  throw Error('TOURISM_SCHEDULE_UNAVAILABLE',{cause:{date:day?.date}});
 }
 settings.pace=selected.id;
 if(verifiedByTrip.size>=30)verifiedByTrip.delete(verifiedByTrip.keys().next().value);
 verifiedByTrip.set(key,{at:Date.now(),places:places.filter(place=>!requestedPlace(place,settings))});
 console.debug('Pathly itinerary final review',{status:'ready',actualLegs:Object.keys(routes).length,days:describeDays(selected),durationAudit,finalAudit,paceComparison:comparePaces(available),paceDays:selected.days.map(day=>({date:day.date,minutes:visitMinutes(day),
  places:day.items.map(({place,duration})=>({name:place.name,duration,assessment:place.durationAssessment}))}))});
 console.debug('Pathly performance',{trace,total:Math.round(performance.now()-started),timings,metrics,supplementCount});
 return {variants:available,places,settings,must,unresolved};
}
