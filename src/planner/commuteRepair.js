import {visitFamily} from './recommendationValue.js';
import {travelBetween} from './travel.js';
import {samePlace} from './identity.js';
import {hasLongCommute} from './planQuality.js';

const minutes=day=>day.events.reduce((total,event)=>total+(event.travel?.minutes||0),0);
const activities=day=>day.events.filter(event=>event.kind==='ACTIVITY');
const visiting=day=>activities(day).reduce((total,event)=>total+event.duration,0);
const fixed=(place,settings)=>settings.mustIds?.includes(place.id)||settings.lockedSlots?.[place.id]
 ||place.reservation||place.reservationRequired;
const pinned=(day,settings)=>settings.preservedDays?.[day.date]||activities(day).some(event=>
 settings.lockedSlots?.[event.id]||event.reservation||event.place.reservation||event.place.reservationRequired);

export function repairLongCommutes(days,settings,pace,scheduleDay,candidates,paceTarget){
 const artTrip=settings.interests?.includes('ART')&&settings.interests.every(i=>['ART','FOOD'].includes(i));
 const galleries=places=>places.filter(place=>visitFamily(place)==='museum'&&!settings.mustIds?.includes(place.id)).length;
 const long=day=>hasLongCommute(minutes(day),settings);
 if(!days.some(long))return;
 const score=group=>group.reduce((total,day)=>total+minutes(day)+(long(day)?720:0),0);
 function tryDay(day,places){
  if(!artTrip&&galleries(places)>Math.max(2,galleries(day.items.map(item=>item.place))))return null;
  const meals=day.events.filter(e=>e.kind==='MEAL');
  const local={...settings,planningDate:day.date,assignedMeals:day.mealAssignments};
  const oldActivity=activities(day);
  const orderings=[places,[...places].reverse()];
  if(places.length>2)orderings.push([...places.slice(1),places[0]]);
  const results=orderings.map(order=>({...day,...scheduleDay(order,local,pace,meals.filter(e=>e.place).map(e=>e.place))}));
  return results.filter(next=>!next.conflicts.length
   &&activities(next).length===places.length
   &&visiting(next)>=Math.min(visiting(day),180)
   &&(!paceTarget||paceTarget.minutes(next)>=Math.min(paceTarget.minutes(day),paceTarget.minVisit))
   &&activities(next).length>=Math.min(oldActivity.length,2)
   &&activities(next).every(e=>e.duration>=(days.flatMap(activities).find(old=>old.id===e.id)?.duration||0))
   && meals.map(e=>[e.slot,e.place?.id,e.duration].join(':')).join('|')===
     next.events.filter(e=>e.kind==='MEAL').map(e=>[e.slot,e.place?.id,e.duration].join(':')).join('|')
  ).sort((a,b)=>minutes(a)-minutes(b))[0];
 }
 let budget=150;
 for(let pass=0;pass<2&&budget>0;pass++){
  for(let i=0;i<days.length&&budget>0;i++){
   const a=days[i];
   if(!long(a)||pinned(a,settings))continue;
   let best=null;
   for(let j=0;j<days.length&&budget>0;j++){
    const b=days[j];
    if(i===j||pinned(b,settings))continue;
    const left=a.items.map(x=>x.place),right=b.items.map(x=>x.place);
    for(let x=0;x<left.length&&budget>0;x++)for(let y=-1;y<right.length&&budget>0;y++){
     budget--;
     const l=left.filter((_,k)=>k!==x),r=[...right];
     if(y<0){if(l.length<Math.min(left.length,2))continue;r.push(left[x]);}
     else{l.splice(x,0,right[y]);r[y]=left[x];}
     const first=tryDay(a,l),second=tryDay(b,r);
     if(!first||!second||minutes(first)+minutes(second)>minutes(a)+minutes(b)||long(second)&&!long(b))continue;
     const gain=score([a,b])-score([first,second]);
     if(gain>1&&(!best||gain>best.gain))best={first,second,j,gain};
    }
   }
   if(best){days[i]=best.first;days[best.j]=best.second;}
  }
 }
 for(let i=0;i<days.length;i++){
  const day=days[i];if(!long(day)||pinned(day,settings))continue;
  const taken=days.flatMap(d=>d.events.map(e=>e.place).filter(Boolean));
  const places=day.items.map(item=>item.place);
  const matches=candidates.filter(p=>p.subcategories?.some(tag=>settings.interests.includes(tag))
   &&!taken.some(existing=>samePlace(existing,p)));
  let best=day;
  for(let j=0;j<places.length;j++){
   if(fixed(places[j],settings)||settings.classicMode&&(places[j].tourismReview?.tier==='S'||!places[j].tourismReview&&places[j].webDiscovery))continue;
   const anchors=places.filter((_,k)=>k!==j);
   if(!anchors.length&&settings.hotel)anchors.push(settings.hotel);
   if(!anchors.length)continue;
   const cost=p=>Math.min(...anchors.map(a=>travelBetween(a,p,settings).minutes));
   for(const candidate of [...matches].sort((a,b)=>cost(a)-cost(b)).slice(0,8)){
    if(cost(candidate)>=cost(places[j]))continue;
    const next=tryDay(day,places.map((p,k)=>k===j?candidate:p));
    if(next&&score([next])+1<score([best]))best=next;
   }
  }
  days[i]=best;
 }
}
