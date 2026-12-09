import {scheduleDay,preferenceScore} from './planner.js';
import {openingRanges,preservesLocks} from './feasibility.js';
import {samePlace} from './identity.js';
import {sightseeingEligible} from './attractionEligibility.js';
import {travelBetween} from './travel.js';

export function previewDay(day,settings,pace,candidates,otherDays,assignedMeals=day.mealAssignments){
 const config={...settings,planningDate:day.date,assignedMeals};
 const fixed=p=>settings.mustIds?.includes(p.id)||settings.lockedSlots?.[p.id]||p.reservation||p.reservationRequired;
 const closed=p=>openingRanges(p,day.date)?.length===0;
 const blocked=day.items.find(({place})=>fixed(place)&&closed(place));
 if(blocked)return {closed:blocked.place.name};
 const reserved=otherDays.flatMap(d=>d.items.map(i=>i.place));
 const pool=candidates.filter(p=>!closed(p)&&sightseeingEligible(p,settings)&&
  !reserved.some(q=>samePlace(p,q))&&!day.items.some(i=>samePlace(p,i.place)));
 const valid=trial=>!trial.conflicts.length&&preservesLocks(day,trial,config)&&
  trial.events.every(e=>e.kind!=='MEAL'||e.duration>=60)&&
  Object.entries(assignedMeals||{}).every(([slot,p])=>trial.events.some(e=>e.slot===slot&&e.place?.id===p.id));
 const mixed=items=>items.length<2||new Set(items.map(i=>i.place.category)).size>=2;
 const evaluate=items=>scheduleDay(items,config,pace);
 let failure=evaluate(day.items);
 function bestOrder(items){
  let best=null,count=0;
  function visit(prefix,remaining){
   if(count>=120)return;
   if(!remaining.length){
    count++;
    const trial=evaluate(prefix);
    if(valid(trial)&&(!best||trial.fatigue.travel<best.fatigue.travel))best=trial;
    return;
   }
   for(const item of remaining){
    const original=day.items[prefix.length];
    if(original?.place.reservation||original?.place.reservationRequired||settings.lockedSlots?.[original?.place.id]){
     if(item.place.id!==original.place.id)continue;
    }
    visit([...prefix,item],remaining.filter(x=>x!==item));
   }
  }
  visit([],items);
  return best;
 }
 if(!day.items.some(i=>closed(i.place))&&mixed(day.items)){
  const trial=bestOrder(day.items);
  if(trial)return {day:{...day,...trial}};
 }
 let best=null;
 for(const [index,item] of day.items.entries()){
  if(fixed(item.place))continue;
  const others=day.items.filter((_,i)=>i!==index);
  const proximity=p=>Math.min(...(others.length?others.map(i=>i.place):[settings.hotel||settings.origin||item.place]).map(q=>travelBetween(q,p,settings).minutes));
  const replacements=pool.filter(p=>p.subcategories?.some(tag=>settings.interests.includes(tag))&&proximity(p)<=35)
   .sort((a,b)=>proximity(a)-proximity(b)||preferenceScore(b,settings)-preferenceScore(a,settings)).slice(0,10);
  for(const p of replacements){
   const items=day.items.map((value,i)=>i===index?{place:p}:value);
   if(!mixed(items)||items.some(i=>closed(i.place)))continue;
   const trial=bestOrder(items);
   if(trial&&(!best||trial.fatigue.travel<best.fatigue.travel))best=trial;
  }
 }
 return best?{day:{...day,...best}}:{failure,diversity:!mixed(day.items)};
}
