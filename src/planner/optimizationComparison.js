import {scheduleDay} from './planner.js';
import {orderDailyRoute} from './routeOrdering.js';
import {constrainedOrdering} from './constrainedOrdering.js';
import {preservesLocks} from './feasibility.js';
import {travelBetween} from './travel.js';

export function compareDay(day,settings,pace){
 // Freeze the same stop set, durations, hotel, meals, routes and date for all runs.
 const local={...settings,planningDate:day.date,assignedMeals:{...day.mealAssignments}};
 for(const e of day.events)if(e.kind==='MEAL'&&e.place)local.assignedMeals[e.slot]=e.place;
 const evaluate=items=>scheduleDay(items,local,pace,[]);
 const baseline=evaluate(day.items);
 const cost=(a,b)=>travelBetween(a.place||a,b.place||b,local).minutes;
 const ordered=orderDailyRoute(day.items,{cost,origin:settings.hotel});
 const heuristic=evaluate(ordered);
 const start=performance.now();
 const optimized=constrainedOrdering(day.items,{evaluate,score:s=>s.fatigue.travel,
  accept:(_,trial)=>preservesLocks(day,trial,local),maxEvaluations:720});
 const elapsed=performance.now()-start;
 const timeConflicts=s=>{let previous=Number(settings.start.slice(0,2))*60+Number(settings.start.slice(3));const end=Number(settings.end.slice(0,2))*60+Number(settings.end.slice(3));let count=0;for(const e of s.events){if(e.start<previous+(e.travel?.minutes||0)||e.end>end||e.end<e.start)count++;previous=e.end;}return count;};
 const metric=s=>({timeConflicts:timeConflicts(s),minutes:s.events.reduce((n,e)=>n+(e.travel?.minutes||0),0),km:s.events.reduce((n,e)=>n+(e.travel?.km||0),0),
  conflicts:[...new Set([...s.conflicts,...(!preservesLocks(day,s,local)?['locked']:[])])],
  estimatedLegs:s.events.filter(e=>e.travel?.minutes&&e.travel.estimated).length,
  order:s.items.map(i=>i.place.name),ids:s.items.map(i=>i.place.id)});
 const before=metric(baseline);
 const options=[optimized.schedule,heuristic].map(schedule=>({schedule,metrics:metric(schedule)}))
  .filter(({metrics})=>JSON.stringify(metrics.ids)!==JSON.stringify(before.ids)&&!metrics.conflicts.length&&!metrics.timeConflicts);
 const gains=after=>[+(before.km-after.km).toFixed(2),before.minutes-after.minutes,
  before.timeConflicts-after.timeConflicts,before.conflicts.length-after.conflicts.length];
 const best=options.find(({metrics})=>gains(metrics).every(gain=>gain>=0)&&gains(metrics).some(gain=>gain>0));
 const chosen=best||options[0];
 const savings=best?gains(best.metrics).map((gain,i)=>gain>0?[
  `节省 ${gain} km`,`节省 ${gain} 分钟`,`减少 ${gain} 个时间冲突`,`减少 ${gain} 类约束冲突`
 ][i]:null).filter(Boolean):[];
 return {date:day.date,before,heuristic:metric(heuristic),after:chosen?.metrics||before,evaluations:optimized.evaluations,
  elapsedMs:elapsed,exhausted:optimized.exhausted,schedule:chosen?.schedule||baseline,
  outcome:best?'better':chosen?'alternative':'same',savings,applicable:Boolean(chosen)};
}
