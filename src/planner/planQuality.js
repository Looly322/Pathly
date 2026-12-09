import {samePlace} from './identity.js';
import {containedBy} from './visitDuration.js';
import {validPlace} from './place.js';
import {validateEvents} from './feasibility.js';
import {eventWeather} from './weatherRisk.js';
// Independent diagnostics: hard failures cannot be concealed by an aggregate score.
export function hasLongCommute(travel,settings){
 const available=Math.max(1,toMinutes(settings.end)-toMinutes(settings.start));
 return travel>180||travel/available>.35;
}
export function evaluatePlan(plan,settings){
 const issues=[],seen=[];const available=Math.max(1,toMinutes(settings.end)-toMinutes(settings.start));
 const days=plan.days.map(d=>{
  const activities=d.events.filter(e=>e.kind==='ACTIVITY'),visiting=activities.reduce((n,e)=>n+e.duration,0);
  const travel=d.events.reduce((n,e)=>n+(e.travel?.minutes||0),0),legs=d.events.filter(e=>e.travel?.minutes>0);
  const unknownHours=activities.filter(e=>d.warnings?.some(w=>w.id===e.id&&w.code==='unknownHours')).length;
  const risk=activities.filter(e=>settings.weather&&eventWeather(e,d.date,settings.weather).affected).length;
  const meals=d.events.filter(e=>e.kind==='MEAL');
  for(const e of activities){
   const intentional=d.intentionalRepeats?.includes(e.id);
   if(seen.some(p=>(samePlace(p.place,e.place)&&(p.date===d.date||(!intentional&&!p.intentional)))||
    containedBy(p.place,e.place)||containedBy(e.place,p.place)))issues.push({code:'duplicate',date:d.date,name:e.place.name,severity:'error'});
   seen.push({place:e.place,date:d.date,intentional});
  }
  const errors=validateEvents(d.events,settings,d.date).conflicts;
  if(activities.some(e=>!validPlace(e.place)))errors.push('missingPlace');
  const lunch=meals.find(e=>e.slot==='LUNCH');
  if(meals.some(e=>e.duration<60))errors.push('mealWindow');
  if(lunch&&!d.events.some(e=>e.kind==='REST'&&e.reason==='lunchRest'&&e.start>=lunch.end&&e.duration>=30))errors.push('lunchRest');
  if(errors.length && !d.conflicts.length)issues.push({code:'constraints',date:d.date,severity:'error',details:[...new Set(errors)]});
  if(d.conflicts.length)issues.push({code:'constraints',date:d.date,severity:'error',details:d.conflicts});
  if(visiting<180&&!activities.some(e=>e.place.visit?.fullDay)&&available>=420)issues.push({code:'sparse',date:d.date,severity:'warning',minutes:visiting});
  let previous=null;
  const segments=[];
  for(const event of d.events){
   if(!event.place)continue;
   if(previous&&event.travel?.minutes)segments.push({from:previous.place.name,to:event.place.name,
    minutes:event.travel.minutes,estimated:event.travel.estimated,hotel:previous.kind==='HOTEL'||event.kind==='HOTEL',
    fixed:[previous,event].some(e=>e.kind==='HOTEL'&&settings.hotelLocked||settings.mustIds?.includes(e.id)
     ||settings.lockedSlots?.[e.id]||e.reservation||e.place.reservation||e.place.reservationRequired)});
   previous=event;
  }
  const hotelMinutes=segments.filter(s=>s.hotel).reduce((sum,s)=>sum+s.minutes,0);
  if(hasLongCommute(travel,settings))issues.push({code:'longTravel',date:d.date,severity:'warning',minutes:travel,
   segment:[...segments].sort((a,b)=>Number(b.fixed)-Number(a.fixed)||b.minutes-a.minutes)[0]});
  return {date:d.date,activities:activities.length,visiting,travel,distanceKm:+legs.reduce((km,e)=>km+(e.travel.km||0),0).toFixed(2),hotelMinutes,betweenMinutes:travel-hotelMinutes,utilization:Math.round((visiting+meals.reduce((n,e)=>n+e.duration,0)+travel)/available*100),travelShare:Math.round(travel/available*100),interestMatches:activities.filter(e=>(e.place.subcategories||[]).some(c=>settings.interests.includes(c))).length,unknownHours,weatherRisks:risk,realLegs:legs.filter(e=>!e.travel.estimated).length,estimatedLegs:legs.filter(e=>e.travel.estimated).length,meals:{specified:meals.filter(e=>e.mealType==='specified').length,recommended:meals.filter(e=>e.place&&e.mealType!=='specified').length,reserved:meals.filter(e=>!e.place).length},hotelRoundTrip:!settings.hotel||d.events[0]?.kind==='HOTEL'&&d.events.at(-1)?.kind==='HOTEL'};
 });
 const covered=new Set(plan.days.flatMap(d=>d.events.filter(e=>e.place).flatMap(e=>[e.id,...(e.place.duplicateIds||[])])));
 for(const child of plan.included||[])if(covered.has(child.parentId))covered.add(child.id);
 const missing=(settings.mustIds||[]).filter(id=>!covered.has(id));
 missing.forEach(id=>issues.push({code:'missingMust',id,severity:'error'}));
 return {basis:'planning-rule',days,issues,must:{total:(settings.mustIds||[]).length,covered:(settings.mustIds||[]).length-missing.length,missing},totalTravel:days.reduce((n,d)=>n+d.travel,0),visitSpread:days.length?Math.max(...days.map(d=>d.visiting))-Math.min(...days.map(d=>d.visiting)):0};
}
function toMinutes(t){const [h,m]=t.split(':').map(Number);return h*60+m;}