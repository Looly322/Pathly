import {travelBetween} from './travel.js';
import {visitFamily} from './recommendationValue.js';

export function regionOwners(core, dates, settings, pace, assessment, priority,modelDays) {
 const availableDays=dates.map((date,index)=>({date,index})).filter(({date})=>!settings.preservedDays?.[date]);
 const choices=core.filter(place=>!Object.values(settings.preservedDays||{}).some(day=>day.items.some(item=>item.place.id===place.id)));
 const checks=new Map(choices.map(place=>[place.id,new Map(availableDays.map(({date,index})=>[index,assessment(place,date)]))]));
 const canFit=new Map(choices.map(place=>[place.id,availableDays.filter(({index})=>checks.get(place.id).get(index).fits).map(({index})=>index)]));
 const owners=new Map(),anchors=[];
 const modelDay=new Map(modelDays?.flatMap((day,index)=>day.map(id=>[id,index]))||[]);
 const duration=(a,b)=>Math.max(travelBetween(a,b,settings).minutes,travelBetween(b,a,settings).minutes);
 const rank=place=>priority(place);
 const sorted=[...availableDays].sort((a,b)=>choices.filter(p=>canFit.get(p.id).includes(a.index)).length-choices.filter(p=>canFit.get(p.id).includes(b.index)).length);
 for(const {index} of sorted){
  const possible=choices.filter(place=>!owners.has(place.id)&&canFit.get(place.id).includes(index));
  if(!possible.length)continue;
  function seedValue(place){
   const spread=anchors.length?Math.min(...anchors.map(anchor=>duration(anchor.place,place))):0;
   const hotel=settings.hotel?duration(settings.hotel,place):0;
   const risk=checks.get(place.id).get(index).risk;
   return rank(place)+Math.min(75,spread*1.7)-hotel*(pace==='relaxed'?.35:.15)-risk+(modelDay.get(place.id)===index?12:0);
  }
  const place=possible.sort((a,b)=>seedValue(b)-seedValue(a))[0];
  anchors.push({index,place,places:[place]});
  owners.set(place.id,index);
 }
 for(const place of choices.sort((a,b)=>rank(b)-rank(a))){
  if(owners.has(place.id))continue;
  const possible=anchors.filter(anchor=>canFit.get(place.id).includes(anchor.index));
  if(!possible.length)continue;
  function cost(anchor){
   const same=anchor.places.filter(other=>visitFamily(other)===visitFamily(place)).length;
   return duration(anchor.place,place)*(settings.regionalRepair?1.5:1)+same*7+Math.max(0,anchor.places.length-2)*9+checks.get(place.id).get(anchor.index).risk
    -(modelDay.get(place.id)===anchor.index?10:0);
  }
  const best=possible.sort((a,b)=>cost(a)-cost(b))[0];
  best.places.push(place);owners.set(place.id,best.index);
 }
 return {owners,seeds:new Map(anchors.map(({index,place})=>[index,place]))};
}
