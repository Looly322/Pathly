import {normalizePace} from '../data/travelPace.js';
import {constrainedOrdering} from './constrainedOrdering.js';
import {lowValueAutomaticPlace,requestedPlace,sightseeingEligible} from './attractionEligibility.js';
import {visitDuration,withVisitProfile,verifiedProfile,collapseContained,containedBy} from './visitDuration.js';
import {assignRestaurants,mealDuration} from './dining.js';
import {recommendationValue,visitFamily,visitTimingPenalty} from './recommendationValue.js';
import {evaluatePlan} from './planQuality.js';
import {dedupePlaces,samePlace} from './identity.js';
import {repairLongCommutes} from './commuteRepair.js';
import {improveDays} from './improveDays.js';
import {travelBetween} from './travel.js';
import {preservesLocks,openingSlot,validateEvents} from './feasibility.js';
import {eventWeather} from './weatherRisk.js';
import {haversineDistance} from '../utils/geo.js';
import {orderDailyRoute} from './routeOrdering.js';
import {validPlace} from './place.js';
import {regionOwners} from './regionAssignment.js';
export const PACES={relaxed:{max:6,targetVisit:180,minVisit:1,maxVisit:239,stay:1.15,buffer:20,rest:30,fatigue:58},efficient:{max:7,targetVisit:390,minVisit:241,maxVisit:Infinity,stay:.9,buffer:10,rest:20,fatigue:80}};
export const SCORE_WEIGHTS={interest:45,diversity:24,wish:500,distance:7,fatigue:1.2,value:10};
export const minutes=time=>time.split(':').reduce((h,m)=>Number(h)*60+Number(m));
export const clock=value=>`${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`;
export const roundStart=value=>Math.ceil(value/15)*15;
const distance=(a,b)=>a&&b?haversineDistance(a,b):0;
export function preferenceScore(place,settings,selected=[]){
  const reviewedPriority=({S:340,A:200,B:70,C:0})[place.tourismReview?.tier];
  const classicPriority=reviewedPriority!=null?(settings.classicMode?reviewedPriority:reviewedPriority*.65):
   settings.classicMode?(place.webDiscovery?240:Number.isInteger(place.recommendationRank)?Math.max(70,190-place.recommendationRank*12):place.research?.evidence?90:0):0;
  const familyPriority=settings.interests?.includes('FAMILY')?({themePark:190,zoo:115,aquarium:95,cityPark:28}[place.visit?.type]||0):0;
  const modelPreference=Number.isInteger(place.recommendationRank)?Math.max(6,24-place.recommendationRank):0;
  return recommendationValue(place,settings,selected).score+10+classicPriority+familyPriority+modelPreference+(settings.mustIds?.includes(place.id)?500:0)+(place.tourismReview?.tier==='S'&&settings.repairPriorityIds?.includes(place.id)?95:0)-Math.min(30,travelBetween(selected.at(-1)||settings.hotel,place,settings).minutes*.3);
}
export function fatigueCost(events){
  let continuous=0,longest=0,walking=0,travel=0,large=0,activities=0,backtracking=0;
  const places=[];
  for(const e of events){
    travel+=e.travel?.minutes||0;walking+=e.travel?.walking||0;
    if(e.kind!=='ACTIVITY'){continuous=0;continue;}
    activities++;large+=e.place.large?1:0;continuous+=e.duration+(e.travel?.minutes||0);longest=Math.max(longest,e.internalBreaks?Math.min(150,e.duration):continuous);if(e.internalBreaks)continuous=0;
    walking+=e.place.category==='NATURE'?1.5:e.place.large?1:e.place.category==='SHOPPING'?1:.5;
    places.push(e.place);
  }
  for(let i=2;i<places.length;i++) if(distance(places[i-2],places[i])<1.5&&distance(places[i-1],places[i])>4) backtracking++;
  const hasRest=events.some(e=>e.kind==='REST'||e.internalBreaks);
  const factors={activities:activities*5,walking:walking*3,travel:travel*.1,large:large*4,
    continuous:Math.max(0,longest-180)*.2,backtracking:backtracking*12,missingRest:!hasRest&&activities>2?12:0};
  const raw=Object.values(factors).reduce((sum,points)=>sum+points,0);
  const score=Math.min(100,Math.round(raw));
  const restMinutes=events.filter(e=>e.kind==='REST').reduce((sum,e)=>sum+e.duration,0);
  return {score,factors,raw,restMinutes,walking:+walking.toFixed(1),travel,large,longest,backtracking,activities};
}
export function mealWindows(settings){
  const start=minutes(settings.start),end=minutes(settings.end);
  return [{slot:'LUNCH',start:690,end:810,preferred:720},{slot:'DINNER',start:1050,end:1200,preferred:1080}]
    .map(w=>{
      const manual=settings.mealTimesByDate?.[settings.planningDate||settings.date]?.[w.slot];
      if(manual?.start){
        const arrival=minutes(manual.start);
        const duration=manual.end?minutes(manual.end)-arrival:mealDuration(settings.assignedMeals?.[w.slot],settings);
        return {...w,start:arrival,end:arrival+duration,preferred:arrival,fixed:true,duration};
      }
      const hold=settings.mealHolds?.[w.slot];
      if(hold){
        return {...w,start:hold.fixed?hold.start:Math.max(start,Math.min(w.start,hold.start)),end:hold.fixed?hold.start+hold.duration:end,preferred:hold.start,fixed:hold.fixed,duration:hold.duration};
      }
      const custom=settings.mealWindows?.[w.slot];const a=custom?.start?minutes(custom.start):w.start,b=custom?.end?minutes(custom.end):w.end+(settings.assignedMeals?.[w.slot]?Math.max(0,mealDuration(settings.assignedMeals[w.slot],settings)-60):0);return {...w,start:Math.max(a,start),end:Math.min(b,end)};}).filter(w=>w.fixed||w.end-w.start>=30).sort((a,b)=>a.start-b.start);
}
function needsDedicatedDay(item,settings,pace){
 const place=item.place||item;
 return Boolean(place.visit?.fullDay)&&
   (pace!=='efficient'||visitDuration(place,settings,pace,item)>=360);
}
export function scheduleDay(items,settings,pace,foodPlaces=[]){
  const scheduleConflicts=[];if(items.length>1&&items.some(item=>needsDedicatedDay(item,settings,pace)))scheduleConflicts.push('dedicatedDay');const style=PACES[normalizePace(pace)],events=[],end=minutes(settings.end),windows=mealWindows(settings),usedFood=new Set(items.map(i=>(i.place||i).id));
  let cursor=minutes(settings.start),last=settings.hotel||settings.origin||null,continuous=0,restDone=false;
  const push=(event,start,duration,exact=false)=>{if(!exact)start=roundStart(start);events.push({...event,start,end:start+duration,duration});cursor=start+duration;};
  const durationForWindow=w=>w.duration??mealDuration(settings.assignedMeals?.[w.slot],settings,pace);
  // A partial day ending at the opening of a meal window need not include that meal.
  for(let index=windows.length-1;index>=0;index--){
    const window=windows[index];
    if(!window.fixed&&!settings.assignedMeals?.[window.slot]&&!settings.mealWindows?.[window.slot]
      &&(window.end-window.start<durationForWindow(window)||window.slot==='LUNCH'&&end-window.start<durationForWindow(window)+30))windows.splice(index,1);
  }
  const rest=()=>{
    const window=windows[0], assigned=window&&settings.assignedMeals?.[window.slot];
    const mealTravel=assigned?travelBetween(last,assigned,settings).minutes:0;
    if(window&&roundStart(roundStart(cursor)+style.rest+mealTravel)+durationForWindow(window)>window.end)meal(windows.shift());
    push({id:'rest-'+events.length,kind:'REST',activityType:'REST',reason:'rest',travel:{minutes:0}},cursor,style.rest);continuous=0;restDone=true;
  };
  function meal(w,near=null){
    let duration=durationForWindow(w);
    const assigned=settings.assignedMeals?.[w.slot];let candidate=assigned||null,route={minutes:0,km:0,walking:0,estimated:true};
    if(assigned)route=travelBetween(last,assigned,settings);
    // If dining at the last stop would prevent a timely return, dine near the hotel.
    // Never relocate a user-specified restaurant. The return journey is still charged.
    if(!assigned&&settings.hotel&&w.slot==='DINNER'&&roundStart(Math.max(w.start,cursor+route.minutes))+duration+travelBetween(candidate||last,settings.hotel,settings).minutes>end){candidate=null;near=settings.hotel;duration=durationForWindow(w);}
    if(!candidate) route=near?travelBetween(last,near,settings):{minutes:0,km:0,walking:0,estimated:true};
    const returnMinutes=settings.hotel&&w.slot==='DINNER'?travelBetween(candidate||near||last,settings.hotel,settings).minutes:0;
    const latest=Math.min(w.end,end-returnMinutes-(w.slot==='LUNCH'?30:0));
    let start=roundStart(Math.max(cursor+route.minutes,w.start,Math.min(near?Math.max(w.start,cursor+route.minutes):w.preferred,latest-duration)));
    if(w.fixed){
      start=w.start;
      if(cursor+route.minutes>start)scheduleConflicts.push('mealWindow');
    }else if(candidate)start=roundStart(openingSlot(candidate,settings.planningDate||settings.date,start,duration).start);
    push({id:w.slot,kind:'MEAL',activityType:'FOOD',slot:w.slot,place:candidate||null,mealType:assigned?'specified':candidate?'recommended':'reservation',foodCandidate:{category:'FOOD',near:(near||last)?{id:(near||last).id,name:(near||last).name,latitude:(near||last).latitude,longitude:(near||last).longitude}:null,matchedId:candidate?.id||null},reason:settings.interests.includes('FOOD')?'foodMeal':'meal',travel:route,window:w},start,duration,w.fixed);
    if(candidate){usedFood.add(candidate.id);last=candidate;}else if(near)last=near;continuous=0;
    if(w.slot==='LUNCH'){
      push({id:'lunch-rest',kind:'REST',activityType:'REST',reason:'lunchRest',travel:{minutes:0}},cursor,30,w.fixed);
      restDone=true;
    }
  }
  if(settings.hotel)push({id:'hotel-departure',kind:'HOTEL',activityType:'HOTEL',place:settings.hotel,travel:{minutes:0},reason:'hotelDeparture'},cursor,0);
  for(const item of items){
    const place=item.place||item;
    let duration=visitDuration(place,settings,pace,item);
    const internal=place.visit?.internalBreaks||verifiedProfile(place)?.key==='xiangshan'||(duration>=240&&['majorMuseum','museum','historicComplex'].includes(place.visit?.type));
    let route=travelBetween(last,place,settings);
    if(!internal&&continuous+duration+route.minutes>180&&continuous>0){rest();route=travelBetween(last,place,settings);}
    while(windows.length&&(!internal||settings.lockedSlots?.[place.id]||windows[0].start<=cursor)){
      const window=windows[0], upcoming=roundStart(Math.max(cursor,place.category==='NIGHTLIFE'?1080:cursor)+route.minutes+(last?style.buffer:0));
      const mealPlace=settings.assignedMeals?.[window.slot];
      const pin=settings.lockedSlots?.[place.id];
      const visitStart=pin?.start??roundStart(openingSlot(place,settings.planningDate||settings.date,upcoming,duration).start);
      const afterVisit=(window.fixed&&pin?pin.end:visitStart+duration)+(mealPlace?travelBetween(place,mealPlace,settings).minutes:0);
      if((window.fixed?afterVisit:roundStart(afterVisit))+durationForWindow(window)>window.end){
        meal(windows.shift(),events.some(e=>e.kind==='ACTIVITY')?null:place);
        route=travelBetween(last,place,settings);
        if(!window.fixed)break;
      }else break;
    }
    if(place.category==='NIGHTLIFE')cursor=Math.max(cursor,1080);
    let start=roundStart(cursor+route.minutes+(last?style.buffer:0));
    const slot=openingSlot(place,settings.planningDate||settings.date,start,internal&&!settings.lockedSlots?.[place.id]?Math.min(duration,15):duration);start=roundStart(slot.start);
    const pinned=settings.lockedSlots?.[place.id];if(pinned){if(start>pinned.start)scheduleConflicts.push('transport');start=pinned.start;duration=pinned.end-pinned.start;}
    const matches=place.subcategories.filter(i=>settings.interests.includes(i));
    const activity={id:place.id,kind:'ACTIVITY',activityType:place.category,place,travel:route,matches,reason:settings.mustIds?.includes(place.id)?'must':matches.length?'interest':'nearby'};
    let remaining=duration, part=0;
    while(internal&&!pinned&&windows.length){
      const w=windows[0], assigned=settings.assignedMeals?.[w.slot];
      const outbound=assigned?travelBetween(place,assigned,settings).minutes:0;
      const mealStart=w.fixed?w.start:Math.min(w.preferred,w.end-durationForWindow(w));
      const splitAt=mealStart-outbound;
      if(splitAt>=start+remaining)break;
      if(splitAt<=start){
        meal(windows.shift(),assigned?null:place);
        route=travelBetween(last,place,settings);
        start=roundStart(openingSlot(place,settings.planningDate||settings.date,cursor+route.minutes,Math.min(remaining,15)).start);
        continue;
      }
      const segment=Math.min(remaining,splitAt-start);
      push({...activity,id:part?place.id+'-visit-'+part:place.id,kind:part?'VISIT_CONTINUATION':'ACTIVITY',visitOf:place.id,travel:route},start,segment,true);
      remaining-=segment;part++;last=place;
      meal(windows.shift(),assigned?null:place);
      route=travelBetween(last,place,settings);
      start=roundStart(openingSlot(place,settings.planningDate||settings.date,cursor+route.minutes,Math.min(remaining,15)).start);
    }
    if(remaining>0)push({...activity,id:part?place.id+'-visit-'+part:place.id,kind:part?'VISIT_CONTINUATION':'ACTIVITY',visitOf:place.id,travel:route},start,remaining,part>0);
    continuous=part?remaining:continuous+duration+route.minutes;last=place;
  }
  if(items.length&&!restDone)rest();
  for(const w of windows)meal(w);
  if(settings.hotel){const route=travelBetween(last,settings.hotel,settings);push({id:'hotel-return',kind:'HOTEL',activityType:'HOTEL',place:settings.hotel,travel:route,reason:'hotelReturn'},cursor+route.minutes,0);}
  const fatigue=fatigueCost(events);
  const validation=validateEvents(events,settings);const conflicts=[...validation.conflicts,...scheduleConflicts];
  if(cursor>end)conflicts.push('time');
  if(events.some(e=>e.window?.fixed&&(e.start<e.window.start||e.end>e.window.end)))conflicts.push('mealWindow');
  const walkingLimit={low:4,medium:7,high:11}[settings.walking]||7;
  if(fatigue.walking>walkingLimit)validation.warnings.push({code:'walking'});
  if(fatigue.score>style.fatigue||fatigue.longest>210)validation.warnings.push({code:'fatigue'});
  if(items.length>style.max)validation.warnings.push({code:'count'});
  const available=end-minutes(settings.start);
  const occupied=events.reduce((sum,e)=>sum+e.duration+(e.travel?.minutes||0),0);
  const gaps=events.slice(1).map((event,index)=>({start:events[index].end,end:event.start-(event.travel?.minutes||0)})).filter(g=>g.end-g.start>=60);
  const free=Math.max(0,end-cursor)+gaps.reduce((sum,g)=>sum+g.end-g.start,0);
  const stability=Math.max(0,Math.min(100,Math.round(100-fatigue.score*.45-conflicts.length*15+Math.min(10,free/20))));
  return {gaps,mealAssignments:settings.assignedMeals||{},events,fatigue,warnings:validation.warnings,conflicts:[...new Set(conflicts)],overflow:Math.max(0,cursor-end),free,stability,usedFood:[...usedFood],items:items.map(i=>({place:i.place||i,duration:events.filter(e=>e.visitOf===(i.place||i).id).reduce((sum,e)=>sum+e.duration,0)||i.duration}))};
}
// Try every insertion position against the same scheduler, including traffic, meals and locks.
const artTrip=settings=>settings.interests.includes('ART')&&settings.interests.every(i=>['ART','FOOD'].includes(i));
const urbanPark=place=>visitFamily(place)==='cityPark';
const parkRepetition=(place,selected,settings)=>settings.classicMode&&urbanPark(place)?selected.filter(urbanPark).length*70:0;
function includeMissingLandmarks(days,core,settings,pace){
 const landmark=place=>place.tourismReview?.tier==='S';
 const ranked=core.filter(place=>landmark(place)||place.tourismReview?.tier==='A'&&settings.repairPriorityIds?.includes(place.id)
  ||place.recommendationRank<8&&place.tourismReview?.role==='district'&&['A','B'].includes(place.tourismReview.tier));
 for(const candidate of ranked.slice(0,10)){
  if(days.some(day=>day.items.some(({place})=>samePlace(place,candidate))))continue;
  let best=null;
  for(const [index,day] of days.entries()){
   if(settings.preservedDays?.[day.date]||day.items.some(({place})=>place.visit?.fullDay))continue;
   const local={...settings,planningDate:day.date,assignedMeals:day.mealAssignments};
   const meals=day.events.filter(event=>event.kind==='MEAL'&&event.place).map(event=>event.place);
   const remove=[...day.items.keys()].filter(i=>{
    const place=day.items[i].place;
    return !landmark(place)&&!requestedPlace(place,settings)&&!settings.lockedSlots?.[place.id]&&!place.reservation&&!place.reservationRequired;
   });
   const choices=day.items.length<PACES[pace].max?[-1,...remove]:remove;
   for(const position of choices){
    const remaining=day.items.filter((_,i)=>i!==position).map(item=>item.place);
    if(remaining.length&&Math.min(...remaining.map(place=>travelBetween(place,candidate,local).minutes))>35)continue;
    for(let slot=0;slot<=remaining.length;slot++){
     const items=[...remaining];items.splice(slot,0,candidate);
     if(galleryLimit(items,settings)||items.length>1&&!artTrip(settings)&&new Set(items.map(visitFamily)).size===1)continue;
     const trial=scheduleDay(items,local,pace,meals);
     if(trial.conflicts.length||(!fitsVisitTarget(trial,pace)&&!requestedPlace(candidate,settings))||!preservesLocks(day,trial,local)||trial.fatigue.travel>Math.max(day.fatigue.travel+25,65))continue;
     const weather=settings.weather?trial.events.filter(event=>event.kind==='ACTIVITY').reduce((total,event)=>total+eventWeather(event,day.date,settings.weather).score,0):0;
     const score=trial.fatigue.travel-day.fatigue.travel+weather+(position<0?0:45+preferenceScore(day.items[position].place,settings)*.12);
     if(!best||score<best.score)best={index,trial,score};
    }
   }
  }
  if(best)days[best.index]={...days[best.index],...best.trial,diversityConflict:false};
 }
}
function galleryLimit(places,settings){
 if(artTrip(settings))return false;
 return places.filter(place=>visitFamily(place)==='museum'&&!requestedPlace(place,settings)).length>2;
}
export function visitMinutes(day){
 return day.events.reduce((sum,event)=>sum+(['ACTIVITY','VISIT_CONTINUATION'].includes(event.kind)?Math.max(0,event.duration-(event.internalMeals?.length||0)*60-(event.internalMeals?.includes('LUNCH')?30:0)):0),0);
}
export function comparePaces(plans){
 const relaxed=plans.find(plan=>plan.id==='relaxed'), efficient=plans.find(plan=>plan.id==='efficient');
 if(!relaxed||!efficient)return null;
 const easyPlaces=relaxed.days.flatMap(day=>day.items.map(item=>item.place));
 const extra=efficient.days.flatMap(day=>day.items.map(item=>item.place)).filter(place=>!easyPlaces.some(easy=>samePlace(easy,place)));
 const average=plan=>plan.days.reduce((total,day)=>total+visitMinutes(day),0)/Math.max(1,plan.days.length);
 const gap=average(efficient)-average(relaxed);
 return {extra:extra.map(place=>place.id),gap,distinct:extra.length>0};
}
function fitsVisitTarget(trial, pace){
 const minutes=visitMinutes(trial);
 return minutes<=PACES[pace].maxVisit;
}
export function fillDay(day,candidates,settings,pace,food=[],{repair=false}={}){
 let next=day;
 if(next.conflicts.length||next.items.some(item=>needsDedicatedDay(item,settings,pace)))return next;
 const local={...settings,planningDate:day.date,assignedMeals:day.mealAssignments};
 const pool=dedupePlaces(candidates,settings.mustIds).filter(p=>validPlace(p)&&sightseeingEligible(p,settings)&&!p.isOutskirts&&!['FOOD','CAFE'].includes(p.category));
 while(next.items.length<PACES[pace].max&&visitMinutes(next)<PACES[pace].targetVisit){
  let best=null;
  for(const p of pool){
   if(galleryLimit([...next.items.map(item=>item.place),p],settings))continue;
   if(repair&&next.items.length&&!artTrip(settings)&&next.items.every(item=>visitFamily(item.place)===visitFamily(p)))continue;
   if(next.items.some(i=>samePlace(i.place,p)||containedBy(p,i.place)||containedBy(i.place,p)))continue;
   for(let index=0;index<=next.items.length;index++){
    const items=[...next.items];items.splice(index,0,{place:p});
    const trial=scheduleDay(items,local,pace,food);
    if(!fitsVisitTarget(trial,pace)||trial.conflicts.length||!preservesLocks(next,trial,local))continue;
    if(repair&&next.events.some(event=>(event.kind==='MEAL'||event.reason==='lunchRest')&&
      !trial.events.some(other=>other.id===event.id&&other.duration>=event.duration&&other.place?.id===event.place?.id)))continue;
    const addedTravel=trial.fatigue.travel-next.fatigue.travel;
    if(next.items.length&&addedTravel>(pace==='relaxed'?60:90))continue;
    const weather=trial.events.filter(e=>e.kind==='ACTIVITY').reduce((n,e)=>n+(settings.weather?eventWeather(e,day.date,settings.weather).score:0),0);
    const diverse=next.items.length&&next.items.every(i=>i.place.category===next.items[0].place.category)&&p.category!==next.items[0].place.category?55:0;
    const repetitive=next.items.filter(i=>visitFamily(i.place)===visitFamily(p)).length;
    const selected=next.items.map(i=>i.place);
    const paceGain=pace==='relaxed'?0:Math.abs(PACES[pace].targetVisit-visitMinutes(next))-Math.abs(PACES[pace].targetVisit-visitMinutes(trial));
    const score=paceGain*.65+diverse-(repetitive>=2&&!settings.interests.every(i=>['ART','FOOD'].includes(i))?repetitive*25:0)+preferenceScore(p,settings,selected)-parkRepetition(p,selected,settings)-Math.max(0,addedTravel)*.5-weather-visitTimingPenalty(trial.events);
    if(score<=0&&!settings.mustIds?.includes(p.id)&&!(repair&&visitMinutes(trial)>visitMinutes(next)))continue;
    if(!best||score>best.score)best={...trial,score};
   }
  }
  if(!best)break;
  const {score,...schedule}=best;next={...next,...schedule};
 }
 return {...next,underfilled:next.items.length<2&&!next.items.some(item=>needsDedicatedDay(item,settings,pace))};
}
export function generateItineraries(candidatePlaces,settings,proposedDays=null,report=()=>{}){
  const proposal=Array.isArray(proposedDays)?null:proposedDays;
  if(proposal)proposedDays=proposal.days;
  const originalSettings=settings;
  settings={...settings,origin:settings.hotel||settings.origin};
  const deduped=dedupePlaces(candidatePlaces.map(p=>p.visit||!p.source?p:withVisitProfile(p)).filter(p=>validPlace(p)&&(p.planningEligible!==false||settings.mustIds?.includes(p.id))),[...Object.keys(settings.lockedSlots||{}),...(settings.mustIds||[])]);
 const {places:unique,covered}=collapseContained(deduped,settings.mustIds||[]);
 const originalMust=(settings.mustIds||[]).map(id=>deduped.find(p=>p.duplicateIds.includes(id))?.id||id);
 const canonicalId=id=>deduped.find(p=>p.duplicateIds.includes(id))?.id||id;
 proposedDays=Array.isArray(proposedDays)?proposedDays.map(ids=>Array.isArray(ids)?ids.map(canonicalId):ids):null;
 settings={...settings,mustIds:[...new Set(originalMust.map(id=>covered.find(c=>c.id===id)?.parentId||id))]};
  const dates=Array.from({length:Number(settings.days)},(_,index)=>{
    const date=new Date(settings.date+'T12:00:00Z');
    date.setUTCDate(date.getUTCDate()+index);
    return date.toISOString().slice(0,10);
  });
  const plans=Object.keys(PACES).map(pace=>{
    const used=new Set(),days=[],food=unique.filter(p=>p.category==='FOOD'&&!lowValueAutomaticPlace(p)&&!settings.mustIds?.includes(p.id));
    const artFocused=artTrip(settings);
    const core=unique.filter(p=>(pace!=='relaxed'||visitDuration(p,settings,pace)<=PACES.relaxed.maxVisit||requestedPlace(p,settings)||settings.lockedSlots?.[p.id]||p.reservation||p.reservationRequired)&&sightseeingEligible(p,settings)&&(!p.isOutskirts||settings.mustIds?.includes(p.id))&&(p.category!=='FOOD'||settings.mustIds?.includes(p.id))&&(p.category!=='CAFE'||settings.interests.includes('FOOD')||settings.mustIds?.includes(p.id)));
    const classics=core.filter(place=>place.research?.evidence||Number.isInteger(place.recommendationRank));
    const webClassics=classics.filter(place=>place.webDiscovery&&dates.some(date=>!scheduleDay([place],{...settings,planningDate:date},pace).conflicts.length));
    const classicTarget=Math.min(classics.length,Number(settings.days));
    const useProposal=!settings.tourismGate&&pace===settings.pace&&Array.isArray(proposedDays)&&proposedDays.length===Number(settings.days)&&!Object.keys(settings.preservedDays||{}).length
      &&settings.mustIds.every(id=>proposedDays.some(ids=>Array.isArray(ids)&&ids.includes(id)))
      &&proposedDays.every(ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=Math.max(PACES[pace].max,settings.mustIds.length)&&ids.every(id=>core.some(p=>p.id===id))&&!galleryLimit(ids.map(id=>core.find(p=>p.id===id)),settings))
      &&new Set(proposedDays.flat()).size===proposedDays.flat().length
      &&(!settings.classicMode||(classics.filter(place=>proposedDays.flat().includes(place.id)).length>=classicTarget
        &&webClassics.filter(place=>proposedDays.flat().includes(place.id)).length>=Math.min(webClassics.length,dates.length)));
    if(!settings.tourismGate&&proposedDays&&pace===settings.pace&&!useProposal)report('validation_failed','day_count_or_candidate_ids');
    // Reserve one feasible attraction per day before any day can consume optional stops.
    let seeds=new Map(), owners=new Map();
    const reservedPlaces=Object.values(settings.preservedDays||{}).flatMap(day=>day.items.map(item=>item.place));
    if(settings.tourismGate&&dates.length>1){
      ({owners,seeds}=regionOwners(core,dates,settings,pace,
       (place,date)=>{
        const trial=scheduleDay([place],{...settings,planningDate:date},pace);
        const event=trial.events.find(event=>event.kind==='ACTIVITY');
        return {fits:!trial.conflicts.length&&(requestedPlace(place,settings)||fitsVisitTarget(trial,pace)),risk:settings.weather&&event?eventWeather(event,date,settings.weather).score:0};
       },
       place=>preferenceScore(place,settings),pace===settings.pace?proposedDays:null));
    }else if(!useProposal && dates.length>1){
      const ranked=core.filter(place=>!reservedPlaces.some(other=>samePlace(place,other)))
        .sort((a,b)=>preferenceScore(b,settings)-preferenceScore(a,settings));
      const options=dates.map(date=>settings.preservedDays?.[date]?[]:ranked.slice(0,Math.max(40,dates.length*5))
        .filter(place=>{
          const trial=scheduleDay([place],{...settings,planningDate:date},pace);
          return !trial.conflicts.length&&(requestedPlace(place,settings)||fitsVisitTarget(trial,pace));
        }));
      function reserve(day,seen){
        for(const place of options[day]){
          if(seen.has(place.id))continue;
          seen.add(place.id);
          const owner=owners.get(place.id);
          if(owner===undefined||reserve(owner,seen)){
            owners.set(place.id,day);
            seeds.set(day,place);
            return true;
          }
        }
        return false;
      }
      const indices=dates.map((_,index)=>index).sort((a,b)=>options[a].length-options[b].length);
      for(const index of indices){
        const free=options[index].find(place=>!owners.has(place.id));
        if(free){owners.set(free.id,index);seeds.set(index,free);}
        else reserve(index,new Set());
      }
    }
    for(let day=0;day<settings.days;day++){
      const date=new Date(settings.date+'T12:00:00');date.setDate(date.getDate()+day);
      const dayDate=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
      const daySettings={...settings,planningDate:dayDate};
      if(useProposal){
        const selected=proposedDays[day].map(id=>core.find(p=>p.id===id));
        const schedule=scheduleDay(selected,daySettings,pace,food.filter(p=>!used.has(p.id)));
        schedule.usedFood.forEach(id=>used.add(id));
        days.push({...schedule,day:day+1,date:dayDate,underfilled:selected.length<2&&!selected.some(p=>p.visit?.fullDay)});
        continue;
      }
      const preserved=settings.preservedDays?.[dayDate];
      if(preserved){const fixed=scheduleDay(preserved.items.filter(({place})=>!lowValueAutomaticPlace(place)||requestedPlace(place,settings)||settings.lockedSlots?.[place.id]),{...daySettings,assignedMeals:preserved.mealAssignments},pace,food.filter(p=>!used.has(p.id)));fixed.events.filter(e=>e.place).forEach(e=>used.add(e.place.id));days.push({...fixed,day:day+1,date:dayDate,underfilled:fixed.fatigue.activities<2});continue;}
      const reserved=Object.values(settings.preservedDays||{}).flatMap(d=>d.events.filter(e=>e.kind==='ACTIVITY'&&e.place).map(e=>e.place));
      const available=core.filter(p=>!used.has(p.id)&&(owners.get(p.id)===undefined||owners.get(p.id)===day)&&!reserved.some(place=>samePlace(p,place)));
      // 将有限候选分配到各天，避免第一天耗尽候选、后续重复景点。
      const requiredCount=available.filter(p=>settings.mustIds?.includes(p.id)).length;
      const limit=settings.tourismGate?available.length:Math.ceil(available.length/(settings.days-day));
      const max=Math.max(Math.min(PACES[pace].max,limit),Math.ceil(requiredCount/(settings.days-day)));
      let selected=seeds.has(day)?[seeds.get(day)]:[],schedule=scheduleDay(selected,daySettings,pace,food);
      while(selected.length<max){
        if(visitMinutes(schedule)>=PACES[pace].targetVisit&&!available.some(p=>settings.mustIds.includes(p.id)&&!selected.some(q=>q.id===p.id)))break;
        const ranked=available.filter(p=>!selected.some(s=>s.id===p.id)&&(settings.mustIds?.includes(p.id)||p.category!=='CAFE'||!selected.some(s=>s.category==='CAFE'))).map(p=>({p,score:preferenceScore(p,settings,selected)})).sort((a,b)=>b.score-a.score);
        let best=null;const hasMust=ranked.some(e=>settings.mustIds?.includes(e.p.id));
        for(const entry of ranked){
          // 以当日首站为空间锚点聚类；下一天从未选候选中重新取种子。
          if(!settings.mustIds?.includes(entry.p.id)&&['installation','wall_painting','sculptures','fountains'].includes(entry.p.featureType)&&selected.some(p=>['installation','wall_painting','sculptures','fountains'].includes(p.featureType)))continue;
          if(selected.length&&travelBetween(selected.at(-1),entry.p,daySettings).minutes>(settings.tourismGate?(pace==='relaxed'?40:60):pace==='relaxed'?60:90)&&!settings.mustIds?.includes(entry.p.id))continue;
          if(galleryLimit([...selected,entry.p],settings))continue;
          const trial=scheduleDay([...selected,entry.p],daySettings,pace,food.filter(p=>!used.has(p.id)));
          if(!requestedPlace(entry.p,settings)&&!fitsVisitTarget(trial,pace))continue;
          if(trial.conflicts.length)continue;
          const weatherPenalty=settings.weather?trial.events.filter(e=>e.kind==='ACTIVITY').reduce((n,e)=>n+eventWeather(e,dayDate,settings.weather).score,0):0;
          const mixBonus=selected.length&&selected.every(p=>p.category===selected[0].category)&&entry.p.category!==selected[0].category?35:0;
          const repeats=selected.filter(p=>visitFamily(p)===visitFamily(entry.p)).length;
          const paceGain=Math.abs(PACES[pace].targetVisit-visitMinutes(schedule))-Math.abs(PACES[pace].targetVisit-visitMinutes(trial));
          const value=entry.score+paceGain*.65+mixBonus-parkRepetition(entry.p,selected,settings)-(repeats>=2&&!artFocused?repeats*25:0)-visitTimingPenalty(trial.events)-trial.fatigue.score*SCORE_WEIGHTS.fatigue-(pace==='relaxed'?trial.fatigue.travel*.8+trial.fatigue.walking*5:0)-weatherPenalty+(hasMust&&settings.mustIds?.includes(entry.p.id)?100000:0);
          if(value<0&&!settings.mustIds?.includes(entry.p.id))continue;
          if(!best||value>best.value)best={place:entry.p,schedule:trial,value};
        }
        if(!best)break;
        selected.push(best.place);schedule=best.schedule;
      }
      const ordered=orderDailyRoute(selected,{cost:(a,b)=>travelBetween(a,b,daySettings).minutes,origin:settings.hotel});
      const optimized=scheduleDay(ordered,daySettings,pace,food.filter(p=>!used.has(p.id)));
      if(!optimized.conflicts.length){selected=ordered;schedule=optimized;}
      // Optimize the executable schedule, not just geographic distance. Keep the
      // complete stop set and feed every trial through the existing constraints.
      const constrained=constrainedOrdering(selected,{
        evaluate:items=>scheduleDay(items,daySettings,pace,food.filter(p=>!used.has(p.id))),
        score:trial=>trial.fatigue.travel+visitTimingPenalty(trial.events),
        accept:(before,after)=>preservesLocks(before,after,daySettings),
        maxEvaluations:720,
      });
      selected=constrained.items;schedule=constrained.schedule;
      selected.forEach(p=>used.add(p.id));schedule.usedFood.forEach(id=>used.add(id));
      days.push({...schedule,day:day+1,date:`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`,underfilled:selected.length<2&&!selected.some(p=>p.visit?.fullDay),availableCount:available.length});
    }
    improveDays(days,settings,pace,scheduleDay,eventWeather,pace==='relaxed'?undefined:{...PACES[pace],minutes:visitMinutes});
    const unplacedRestaurants=assignRestaurants(days,settings.restaurants,settings,pace,scheduleDay,preferenceScore);
    for(let index=0;index<days.length;index++){
      if(settings.preservedDays?.[days[index].date])continue;
      const taken=days.flatMap(d=>d.events.filter(e=>e.place).map(e=>e.place));
      const nearby=place=>!settings.tourismGate||owners.get(place.id)===index||
       days[index].items.some(item=>travelBetween(item.place,place,settings).minutes<=22);
      days[index]=fillDay(days[index],core.filter(p=>nearby(p)&&!taken.some(place=>samePlace(p,place))),settings,pace,food.filter(p=>!taken.some(place=>samePlace(p,place))));
    }
    improveDays(days,settings,pace,scheduleDay,eventWeather,pace==='relaxed'?undefined:{...PACES[pace],minutes:visitMinutes});
    for(let index=0;index<days.length;index++){
      const day=days[index];
      if(day.items.length)continue;
      if(settings.preservedDays?.[day.date]){day.emptyReasons=['locked'];continue;}
      const taken=days.flatMap(d=>d.items.map(item=>item.place));
      const available=core.filter(p=>!taken.some(q=>samePlace(p,q)||containedBy(p,q)||containedBy(q,p)));
      const schedule=items=>scheduleDay(items,{...settings,planningDate:day.date,assignedMeals:day.mealAssignments},pace);
      const trials=available.map(p=>schedule([p]));
      const feasible=trials.filter(trial=>!trial.conflicts.length&&(requestedPlace(trial.items[0].place,settings)||fitsVisitTarget(trial,pace))).sort((a,b)=>
        (b.items[0].place.research?.evidence?30:0)-(a.items[0].place.research?.evidence?30:0)+a.fatigue.travel-b.fatigue.travel);
      if(feasible.length){days[index]={...day,...feasible[0]};continue;}
      days[index]={...day,emptyReasons:available.length?[...new Set(trials.flatMap(t=>t.conflicts))]:['noCandidates']};
    }
    for(let index=0;index<days.length;index++){
      const day=days[index], items=day.items;
      if(artFocused||items.length<2||new Set(items.map(item=>visitFamily(item.place))).size>1||settings.preservedDays?.[day.date])continue;
      const taken=days.flatMap(d=>d.items.map(item=>item.place));
      const alternatives=core.filter(p=>visitFamily(p)!==visitFamily(items[0].place)&&!taken.some(q=>samePlace(p,q)||containedBy(p,q)||containedBy(q,p)));
      let best=null;
      for(const [i,item] of items.entries()){
        if((settings.classicMode&&(item.place.research?.evidence||Number.isInteger(item.place.recommendationRank)))||settings.mustIds?.includes(item.place.id)||settings.lockedSlots?.[item.place.id]||item.place.reservation||item.place.reservationRequired)continue;
        const near=p=>Math.min(...items.filter((_,j)=>i!==j).map(other=>travelBetween(other.place,p,settings).minutes));
        for(const p of [...alternatives].sort((a,b)=>near(a)-near(b)).slice(0,12)){
          const trial=scheduleDay(items.map((value,j)=>i===j?p:value),{...settings,planningDate:day.date,assignedMeals:day.mealAssignments},pace);
          if(!trial.conflicts.length&&fitsVisitTarget(trial,pace)&&preservesLocks(day,trial,settings)&&trial.fatigue.travel<=day.fatigue.travel+20&&(!best||trial.fatigue.travel<best.fatigue.travel))best=trial;
        }
      }
      if(best)days[index]={...day,...best};
    }
    const planned=new Set(days.flatMap(d=>d.events.filter(e=>e.place).map(e=>e.place.id)));
    const included=covered.filter(p=>planned.has(p.parentId));for(const child of included)planned.add(child.id);
    const unplacedMust=(settings.mustIds||[]).filter(id=>!planned.has(id));
    const unplacedDetails=unplacedMust.map(id=>{const p=unique.find(p=>p.id===id);return {id,name:p?.name||id,attempts:days.map(d=>{if(!p)return {date:d.date,conflicts:['missingPlace'],overflow:0};const trial=scheduleDay([p],{...settings,planningDate:d.date},pace,[]);return {date:d.date,conflicts:trial.conflicts.length?trial.conflicts:['capacity'],overflow:trial.overflow};})};});
    const plan={id:pace,days,included,unplacedRestaurants,unplacedMust,unplacedDetails,unused:unique.filter(p=>!planned.has(p.id))};
    plan.quality=evaluatePlan(plan,settings);
    if(useProposal&&(unplacedMust.length||unplacedRestaurants.length||plan.quality.issues.some(issue=>issue.severity==='error'))){
      report('validation_failed',unplacedMust.length?'missing_must':unplacedRestaurants.length?'missing_meals':'schedule_conflict',{returned:proposedDays.flat().length,adopted:0});
      return generateItineraries(candidatePlaces,originalSettings).find(variant=>variant.id===pace);
    }
    repairLongCommutes(days,settings,pace,scheduleDay,core.filter(p=>!covered.some(c=>c.parentId===p.id)),pace==='relaxed'?undefined:{minutes:visitMinutes,minVisit:PACES[pace].minVisit});
    {
      for(const [index,day] of days.entries()){
        if(day.items.length<2||settings.preservedDays?.[day.date])continue;
        const family=visitFamily(day.items[0].place);
        if(!day.items.every(item=>visitFamily(item.place)===family))continue;
        const taken=days.flatMap(other=>other.items.map(item=>item.place));
        const alternatives=core.filter(place=>visitFamily(place)!==family&&!taken.some(other=>samePlace(place,other)||containedBy(place,other)||containedBy(other,place)));
        const local={...settings,planningDate:day.date,assignedMeals:day.mealAssignments};
        const fixed=place=>requestedPlace(place,settings)||settings.lockedSlots?.[place.id]||place.reservation||place.reservationRequired;
        const meals=day.events.filter(event=>event.kind==='MEAL'&&event.place).map(event=>event.place);
        let best=null;
        for(const [slot,{place}] of day.items.entries()){
          if(fixed(place)||(place.tourismReview?place.tourismReview.tier==='S':place.webDiscovery))continue;
          const nearby=[...alternatives].sort((a,b)=>travelBetween(place,a,local).minutes-travelBetween(place,b,local).minutes).slice(0,18);
          for(const candidate of nearby){
            const trial=scheduleDay(day.items.map((item,i)=>i===slot?candidate:item),local,pace,meals);
            if(trial.conflicts.length||!preservesLocks(day,trial,local)||trial.fatigue.travel>day.fatigue.travel+20)continue;
            const score=preferenceScore(candidate,settings)-trial.fatigue.travel;
            if(!best||score>best.score)best={trial,score};
          }
        }
        if(best){days[index]={...day,...best.trial};continue;}
        // Preserve specialized itineraries of historical sites or similar landmarks
        // when no feasible mix exists. Repetitive parks, museums and shops stay restricted.
        if(family!=='cityPark'&&family!=='museum'&&family!=='viewpoint'&&!day.items.every(({place})=>place.category==='SHOPPING'))continue;
        const fixedItems=day.items.filter(({place})=>fixed(place)||(place.tourismReview?place.tourismReview.tier==='S':place.webDiscovery));
        const strongest=[...day.items].sort((a,b)=>preferenceScore(b.place,settings)-preferenceScore(a.place,settings))[0];
        const retained=fixedItems.length?fixedItems:[strongest];
        if(retained.length===1){
          const trial=fillDay({...day,...scheduleDay(retained,local,pace,meals)},alternatives,settings,pace,meals);
          if(!trial.conflicts.length&&preservesLocks(day,trial,local)){
            days[index]=trial;
            continue;
          }
        }
        day.diversityConflict=true;
      }
    }
    if(settings.tourismGate&&settings.classicMode)includeMissingLandmarks(days,core,settings,pace);
    for(const [index,day] of days.entries()){
      if(settings.preservedDays?.[day.date]||visitMinutes(day)>=PACES[pace].minVisit||!day.items.length)continue;
      const taken=days.flatMap(other=>other.items.map(item=>item.place));
      const nearby=core.filter(place=>day.items.some(item=>travelBetween(item.place,place,settings).minutes<=45)
        &&!taken.some(other=>samePlace(place,other)||containedBy(other,place)||containedBy(place,other)));
      const filled=fillDay(day,nearby,settings,pace,day.events.filter(event=>event.kind==='MEAL'&&event.place).map(event=>event.place),{repair:pace==='efficient'});
      if(pace!=='relaxed'&&visitMinutes(filled)<PACES[pace].minVisit){
        for(const [donorIndex,donor] of days.entries()){
          if(donorIndex===index||settings.preservedDays?.[donor.date]||visitMinutes(donor)<=PACES[pace].minVisit)continue;
          for(const item of donor.items){
            const id=item.place.id;
            if(requestedPlace(item.place,settings)||settings.lockedSlots?.[id]||item.place.reservation||item.place.reservationRequired)continue;
            if(!day.items.some(other=>travelBetween(other.place,item.place,settings).minutes<=45))continue;
            const trimmed=scheduleDay(donor.items.filter(other=>other!==item),{...settings,planningDate:donor.date,assignedMeals:donor.mealAssignments},pace,donor.events.filter(e=>e.kind==='MEAL'&&e.place).map(e=>e.place));
            if(trimmed.conflicts.length||visitMinutes(trimmed)<PACES[pace].minVisit||!preservesLocks(donor,trimmed,settings))continue;
            const moved=fillDay(filled,[item.place],settings,pace,[],{repair:true});
            if(moved.items.length===filled.items.length||new Set(moved.items.map(other=>visitFamily(other.place))).size<2)continue;
            if(trimmed.items.length>1&&new Set(trimmed.items.map(other=>visitFamily(other.place))).size<2)continue;
            days[donorIndex]={...donor,...trimmed};
            days[index]=moved;
            break;
          }
          if(days[index]!==day)break;
        }
        if(days[index]!==day)continue;
      }
      const diverse=new Set(filled.items.map(item=>visitFamily(item.place))).size>1;
      if(visitMinutes(filled)>visitMinutes(day)&&(diverse||filled.items.length<=1))days[index]=filled;
    }
    if(pace==='relaxed')for(const [index,original] of days.entries()){
      if(settings.preservedDays?.[original.date]||visitMinutes(original)<=PACES.relaxed.maxVisit)continue;
      const local={...settings,planningDate:original.date,assignedMeals:original.mealAssignments};
      const meals=original.events.filter(event=>event.kind==='MEAL'&&event.place).map(event=>event.place);
      let day=original;
      while(day.items.length>1&&visitMinutes(day)>PACES.relaxed.maxVisit){
        const optional=day.items.filter(({place})=>!requestedPlace(place,settings)&&!settings.lockedSlots?.[place.id]
          &&!place.reservation&&!place.reservationRequired).sort((a,b)=>preferenceScore(a.place,settings)-preferenceScore(b.place,settings));
        const next=optional.map(item=>day.items.filter(other=>other!==item)).filter(items=>
          items.length===1||new Set(items.map(({place})=>visitFamily(place))).size>1)
          .map(items=>scheduleDay(items,local,pace,meals)).find(trial=>!trial.conflicts.length&&preservesLocks(original,trial,local)
            &&visitMinutes(trial)<visitMinutes(day));
        if(!next)break;
        day={...day,...next};
      }
      if(visitMinutes(day)>PACES.relaxed.maxVisit){
        const protectedItems=day.items.filter(({place})=>requestedPlace(place,settings)||settings.lockedSlots?.[place.id]||place.reservation||place.reservationRequired);
        const used=days.filter(other=>other.date!==day.date).flatMap(other=>other.items.map(item=>item.place));
        const replacements=core.filter(place=>!day.items.some(item=>samePlace(place,item.place))
          &&!used.some(other=>samePlace(place,other)||containedBy(place,other)||containedBy(other,place)))
          .sort((a,b)=>preferenceScore(b,settings)-preferenceScore(a,settings));
        const trial=replacements.map(place=>scheduleDay([...protectedItems,place],local,pace,meals))
          .find(candidate=>!candidate.conflicts.length&&fitsVisitTarget(candidate,pace)&&preservesLocks(original,candidate,local));
        if(trial)day={...day,...trial,diversityConflict:false};
      }
      days[index]=day;
    }
    const finalIds=new Set(days.flatMap(day=>day.events.filter(event=>event.place).map(event=>event.place.id)));
    plan.included=covered.filter(child=>finalIds.has(child.parentId));
    if(settings.classicMode){
      plan.unplacedClassics=core.filter(place=>!finalIds.has(place.id)&&(place.research?.evidence||Number.isInteger(place.recommendationRank)))
        .slice(0,16).map(place=>{
          const attempts=dates.filter(date=>!settings.preservedDays?.[date]).map(planningDate=>scheduleDay([place],{...settings,planningDate},pace).conflicts);
          return {id:place.id,name:place.name,reasons:!attempts.length?['locked']:attempts.some(conflicts=>!conflicts.length)?[]:[...new Set(attempts.flat())]};
        });
    }
    plan.unused=unique.filter(place=>!finalIds.has(place.id)&&!plan.included.some(child=>child.id===place.id));
    plan.quality=evaluatePlan(plan,settings);
    if(useProposal){
      plan.researchSources=proposal?.sources||[];
      const suggested=proposedDays.flat();
      const retained=suggested.filter(id=>finalIds.has(id));
      for(const [index, day] of days.entries()){
        if(day.items.every(item=>proposedDays[index].includes(item.place.id))&&day.items.length===proposedDays[index].length&&typeof proposal?.themes?.[index]==='string'){
          day.theme=proposal.themes[index].slice(0,80);
        }
      }
      report(retained.length?'adopted':'validation_failed',retained.length===suggested.length?'schedule_accepted':retained.length?'partially_repaired':'no_model_stops_retained',
        {returned:suggested.length,adopted:retained.length,ids:retained});
    }
    return plan;
  });
  const pairing=comparePaces(plans);
  if(pairing&&(!pairing.distinct||pairing.gap<120)){
    const relaxed=plans.find(plan=>plan.id==='relaxed');
    const efficient=plans.find(plan=>plan.id==='efficient');
    const easy=relaxed.days.flatMap(day=>day.items.map(item=>item.place));
    let pool=(efficient.unused||[]).filter(place=>!easy.some(other=>samePlace(other,place)));
    for(const [index,day] of efficient.days.entries()){
      if(!pool.length||settings.preservedDays?.[day.date]||day.diversityConflict||!day.items.length)continue;
      const nearby=pool.filter(place=>day.items.some(item=>travelBetween(item.place,place,settings).minutes<=25));
      const meals=day.events.filter(event=>event.kind==='MEAL'&&event.place).map(event=>event.place);
      const filled=fillDay(day,nearby,settings,'efficient',meals);
      if(visitMinutes(filled)<=visitMinutes(day)||new Set(filled.items.map(item=>visitFamily(item.place))).size<2)continue;
      efficient.days[index]=filled;
      pool=pool.filter(place=>!filled.items.some(item=>samePlace(item.place,place)));
    }
    efficient.unused=efficient.unused.filter(place=>!efficient.days.some(day=>day.items.some(item=>samePlace(item.place,place))));
    efficient.quality=evaluatePlan(efficient,settings);
  }
  return plans;
}
