import {preservesLocks} from './feasibility.js';

export function mealDuration(place, settings, pace) {
 const types=[place?.category,place?.type,...(place?.categories||[]).map(category=>category.name)];
 if(types.some(type=>/^(CAFE|café|coffee shop|fast[_ ]food|简餐|快餐|咖啡厅)$/i.test(type||'')))return 30;
 const people=Number(settings.people)||1;
 if(people>=6||(settings.party==='seniors'&&pace==='relaxed'))return 90;
 return people>=3||settings.party==='friends'||settings.party==='seniors'||pace==='relaxed'?75:60;
}
// Place requested meals into the same scheduler; never invent opening hours.
export function assignRestaurants(days,restaurants,settings,pace,scheduleDay,score){
 const missing=[];
 for(const restaurant of restaurants||[]){if(days.some(d=>d.events.some(e=>e.kind==='MEAL'&&e.place?.id===restaurant.id)))continue;let best=null;
  for(let d=0;d<days.length;d++)for(const slot of ['LUNCH','DINNER']){
   if(settings.preservedDays?.[days[d].date])continue;
   if(restaurant.mealPreference&&restaurant.mealPreference!==slot||days[d].mealAssignments?.[slot])continue;
   const assignments={...days[d].mealAssignments,[slot]:restaurant};let items=[...days[d].items],removed=[];
   for(;;){const trial=scheduleDay(items,{...settings,planningDate:days[d].date,assignedMeals:assignments},pace,[]);
    if(!trial.conflicts.length&&preservesLocks(days[d],trial,settings)&&trial.events.some(e=>e.slot===slot&&e.place?.id===restaurant.id)){
     const cost=removed.length*10000+trial.fatigue.travel-days[d].fatigue.travel;
     if(!best||cost<best.cost)best={d,trial,cost,removed};break;
    }
    let index=-1;
    for(let i=items.length-1;i>=0;i--){
     const place=items[i].place;
     if(settings.mustIds?.includes(place.id)||settings.lockedSlots?.[place.id])continue;
     if(index<0||(score&&score(place,settings)<score(items[index].place,settings)))index=i;
    }
    if(index<0)break;
    removed.push(items[index].place.name);items.splice(index,1);
   }
  }
  if(best)days[best.d]={...days[best.d],...best.trial,deferredRecommendations:[...(days[best.d].deferredRecommendations||[]),...best.removed]};
  else missing.push({id:restaurant.id,name:restaurant.name,reason:'无法在用餐窗口、往返交通和已知开放时间内安排；请调整日期、用餐偏好或每日时间。',reasonEn:'No feasible meal window with travel and known opening hours. Adjust dates, meal preference or daily hours.'});
 }
 return missing;
}
