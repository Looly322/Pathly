import {scheduleDay, PACES} from './planner.js';
import {constrainedOrdering} from './constrainedOrdering.js';
import {preservesLocks} from './feasibility.js';
import {evaluatePlan} from './planQuality.js';
import {travelBetween} from './travel.js';
import {orderDailyRoute} from './routeOrdering.js';
import {samePlace} from './identity.js';

const activities = day => day.events.filter(event => event.kind === 'ACTIVITY');
const assignmentKey = days => JSON.stringify(days.map(day => day.map(item => item.place.id).sort()));
const occupied = day => day.events.reduce((total, e) => total + e.duration + (e.travel?.minutes || 0), 0);

export function tripMetrics(plan) {
  const busiest = plan.days.reduce((a, b) => occupied(a) >= occupied(b) ? a : b);
  const legs = plan.days.flatMap(day => day.events.map(e => e.travel).filter(leg => leg?.minutes));
  return {
    minutes: legs.reduce((sum, leg) => sum + leg.minutes, 0),
    estimated: legs.filter(leg => leg.estimated).length,
    measured: legs.filter(leg => !leg.estimated).length,
    busiest: {date: busiest.date, minutes: occupied(busiest), stops: activities(busiest).length},
  };
}

export function compareTrip(plan, settings) {
  const original = plan.days.map(day => day.items);
  const baseline = tripMetrics(plan);
  const reasons = new Set();
  const seenPlaces = [];
  for (const item of original.flat()) {
    if (seenPlaces.some(place => samePlace(place, item.place))) {
      return {baseline, alternatives: [], reasons: ['duplicate']};
    }
    seenPlaces.push(item.place);
  }
  const fixed = plan.days.map(day => Boolean(settings.preservedDays?.[day.date])
    || activities(day).some(e => settings.lockedSlots?.[e.id] || e.place.reservationRequired
      || e.reservation || e.place.reservation));
  if (fixed.some(Boolean)) reasons.add('locked');
  const dateById = new Map(plan.days.flatMap(day => day.items.map(item => [item.place.id, day.date])));
  const originalKey = assignmentKey(original);
  const cache = plan.days.map(() => new Map());
  const limit = 160;
  let searched = 0;
  function schedule(index, items) {
    const day = plan.days[index];
    const key = JSON.stringify(items.map(item => item.place.id).sort());
    if (key === JSON.stringify(day.items.map(item => item.place.id).sort())) return day;
    if (cache[index].has(key)) return cache[index].get(key);
    if (items.length > Math.max(PACES[plan.id].max, day.items.length)) {
      reasons.add('count');
      return null;
    }
    const meals = Object.fromEntries(day.events.filter(e => e.kind === 'MEAL' && e.place).map(e => [e.slot, e.place]));
    const local = {...settings, planningDate:day.date, assignedMeals:{...day.mealAssignments,...meals}};
    const evaluate = order => scheduleDay(order, local, plan.id);
    const cost = (a,b) => travelBetween(a.place||a,b.place||b,local).minutes;
    const ordered = orderDailyRoute(items, {cost, origin:settings.hotel});
    const check = constrainedOrdering(ordered, {
      evaluate, score:s=>s.fatigue.travel, maxEvaluations:40,
    }).schedule;
    let result = {...day,...check,userEdited:true,transportReviewed:false};
    let previous = Number(local.start.slice(0,2))*60+Number(local.start.slice(3));
    const travelConflict = check.events.some(event=>{
      const conflict = event.start < previous + (event.travel?.minutes || 0);
      previous = event.end;
      return conflict;
    });
    if (travelConflict || check.conflicts.length || !preservesLocks(day,result,local)) {
      if(travelConflict)reasons.add('transport');
      check.conflicts.forEach(conflict=>reasons.add(conflict));
      result = null;
    } else if (occupied(result) > baseline.busiest.minutes
      || check.warnings.some(w=>['walking','fatigue'].includes(w.code)&&!day.warnings?.some(old=>old.code===w.code))) {
      reasons.add('load');
      result = null;
    }
    cache[index].set(key,result);
    return result;
  }
  const seen = new Set([originalKey]);
  const candidates = [];
  let frontier = [original];
  for (let round=0;round<2&&frontier.length&&searched<limit;round++) {
    const next = [];
    for (const state of frontier) {
      const changes = [];
      for (let a=0;a<state.length;a++) for (let b=0;b<state.length;b++) {
        if (a===b||fixed[a]||fixed[b]) continue;
        for (const item of state[a]) {
          const near = state[b].length ? Math.min(...state[b].map(other=>travelBetween(item.place,other.place,settings).minutes)) : 0;
          const move = state.slice();
          move[a] = state[a].filter(other=>other!==item);
          move[b] = [...state[b],item];
          if (move[a].length) changes.push({items:move,near});
          if (b<a) continue;
          for (const other of state[b]) {
            const swap=state.slice();
            swap[a]=state[a].map(x=>x===item?other:x);
            swap[b]=state[b].map(x=>x===other?item:x);
            const proximity=(place,group)=>group.length>1?Math.min(...group.filter(x=>x!==place).map(x=>travelBetween(place.place,x.place,settings).minutes)):0;
            changes.push({items:swap,near:proximity(other,swap[a])+proximity(item,swap[b])});
          }
        }
      }
      for (const {items} of changes.sort((a,b)=>a.near-b.near)) {
        if(searched>=limit*(round+1)/2) break;
        const key=assignmentKey(items);
        if(seen.has(key)) continue;
        seen.add(key);searched++;
        const days=items.map((group,index)=>schedule(index,group));
        if(days.some(day=>!day)) continue;
        const proposed={...plan,days};
        const quality=evaluatePlan(proposed,settings);
        if(quality.issues.some(issue=>issue.severity==='error')){
          quality.issues.filter(issue=>issue.severity==='error').forEach(issue=>reasons.add(issue.code));
          continue;
        }
        const metrics=tripMetrics(proposed);
        const moved=days.flatMap(day=>activities(day).filter(e=>dateById.get(e.id)!==day.date)
          .map(e=>({id:e.id,name:e.place.name,from:dateById.get(e.id),to:day.date})));
        const score=metrics.minutes+metrics.busiest.minutes*.25;
        const candidate={plan:{...proposed,quality},metrics,moved,score,items};
        candidates.push(candidate);
        next.push(candidate);
      }
    }
    frontier=next.sort((a,b)=>a.score-b.score).slice(0,5).map(result=>result.items);
  }
  if(searched>=limit) reasons.add('searchLimit');
  return {baseline, alternatives:candidates.sort((a,b)=>a.score-b.score).slice(0,3), reasons:[...reasons]};
}
