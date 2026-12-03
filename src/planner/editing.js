import {moveStop} from '../vendor/trip-planner/moveStop.js';
import {scheduleDay} from './planner.js';
import {preservesLocks} from './feasibility.js';
// Atomic edit: reschedule both days; never partly commit a failed move.
export function moveActivity(plan,settings,pace,fromDay,placeId,toDay,toIndex){
 const index=plan.days[fromDay]?.items.findIndex(i=>i.place.id===placeId);
 if(index==null||index<0)throw new Error('MISSING_ACTIVITY');
 if(settings.lockedSlots?.[placeId])throw new Error('LOCKED_ACTIVITY');
 const next=moveStop(plan,fromDay,index,toDay,toIndex);
 for(const d of new Set([fromDay,toDay])){
  if(settings.preservedDays?.[plan.days[d].date])throw new Error('LOCKED_DAY');
  const old=plan.days[d],local={...settings,planningDate:old.date,assignedMeals:old.mealAssignments};
  const food=old.events.filter(e=>e.kind==='MEAL'&&e.place).map(e=>e.place);
  const schedule=scheduleDay(next.days[d].items,local,pace,food);
  if(schedule.conflicts.length)throw new Error('MOVE_CONFLICT: '+schedule.conflicts.join(', '));
  if(!preservesLocks(old,schedule,local))throw new Error('LOCKED_ACTIVITY');
  next.days[d]={...old,...schedule,userEdited:true,transportReviewed:false};
 }
 return next;
}
