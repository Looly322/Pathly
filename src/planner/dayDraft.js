import {scheduleDay, clock, minutes} from './planner.js';
import {travelBetween} from './travel.js';
import {openingSlot} from './feasibility.js';
import {matchWish,samePlace} from './identity.js';
import {mealDuration} from './dining.js';
import {editMessage} from './editMessages.js';

export const mealSlots = [['LUNCH', '午餐'], ['DINNER', '晚餐']];

export function dayMeals(day) {
  return {
    ...Object.fromEntries(day.events.filter(e => e.kind === 'MEAL' && e.place).map(e => [e.slot, e.place])),
    ...day.mealAssignments,
  };
}

export function createDayDraft(day, settings) {
  return {
    items: day.items.map(item => ({
      ...item,
      locked: settings.lockedSlots?.[item.place.id]?.date === day.date,
      keepBoth: day.intentionalRepeats?.includes(item.place.id) || false,
    })),
    meals: dayMeals(day),
    mealTimes: Object.fromEntries(mealSlots.map(([slot])=>[slot,{...settings.mealTimesByDate?.[day.date]?.[slot]}])),
    moves: [],
    removedRequired: [],
  };
}

// Return null only when the replacement needs the scheduler.
export function replaceMealInPlace(day, settings, slot, place) {
  const index=day.events.findIndex(event=>event.kind==='MEAL'&&event.slot===slot);
  if(index<0)return null;
  const original=day.events[index];
  const manual=settings.mealTimesByDate?.[day.date]?.[slot];
  const unchangedLocation=original.place&&place&&Number.isFinite(place.latitude)&&Number.isFinite(place.longitude)
    &&original.place.latitude===place.latitude&&original.place.longitude===place.longitude;
  const rename=unchangedLocation&&original.place.id===place.id;
  if(!rename&&!manual?.end&&place&&mealDuration(place,settings)>original.duration)return null;
  if(place&&!rename){
    const hours=openingSlot(place,day.date,original.start,original.duration);
    if(hours.status==='closed'||hours.start!==original.start)return null;
  }
  const events=[...day.events];
  const meal={...original,place,mealType:place?'specified':'reservation',
    foodCandidate:{...original.foodCandidate,matchedId:place?.id||null}};
  events[index]=meal;
  if(!unchangedLocation){
    const previous=events.slice(0,index).findLast(event=>event.place)?.place||settings.hotel||settings.origin;
    const nextIndex=events.findIndex((event,i)=>i>index&&event.place);
    const next=events[nextIndex];
    const incoming=place?travelBetween(previous,place,settings):travelBetween(null,null,settings);
    const outgoing=next?travelBetween(place||previous,next.place,settings):null;
    if(original.start<(events[index-1]?.end??minutes(settings.start))+incoming.minutes)return null;
    if(next&&next.start<events[nextIndex-1].end+outgoing.minutes)return null;
    meal.travel=incoming;
    if(next)events[nextIndex]={...next,travel:outgoing};
  }
  const travel=events.reduce((sum,event)=>sum+(event.travel?.minutes||0),0);
  const walking=events.reduce((sum,event)=>sum+(event.travel?.walking||0),0);
  const mealAssignments={...day.mealAssignments};
  if(place)mealAssignments[slot]=place;else delete mealAssignments[slot];
  return {...day,events,mealAssignments,fatigue:{...day.fatigue,travel,walking},userEdited:true};
}

export function recalculateDay(plan, config, date, draft) {
  const current = plan.days.find(day => day.date === date);
  const affected = new Map([[date, draft.items]]);
  for (const {from, to, item} of draft.moves) {
    const otherDate = from === date ? to : from;
    const other = plan.days.find(day => day.date === otherDate);
    const items = affected.get(otherDate) || other.items;
    if (from !== date) affected.set(from, items.filter(entry => !samePlace(entry.place, item.place)));
    else {
      if (items.some(entry => samePlace(entry.place, item.place))) throw Error(otherDate + ' 已安排「' + item.place.name + '」。');
      affected.set(to, [...items, item]);
    }
  }

  const locks = {...config.lockedSlots};
  for (const item of current.items) {
    if (locks[item.place.id]?.date === date && !draft.items.some(e => e.place.id === item.place.id && e.locked)) delete locks[item.place.id];
  }

  const mealTimesByDate={...config.mealTimesByDate};
  if(draft.mealTimes){
    const times={};
    const validTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value||'');
    for(const [slot,label] of mealSlots){
      const {start,end}=draft.mealTimes[slot]||{};
      if(!start&&!end)continue;
      if(!validTime(start)||(end&&(!validTime(end)||minutes(end)-minutes(start)<60))){
        throw Error(date+' '+label+'请填写有效的到店时间，用餐时段至少 60 分钟。');
      }
      times[slot]={start,end:end||null};
    }
    mealTimesByDate[date]=times;
  }
  const updates = new Map();
  const visitPreferences = {...config.visitPreferences};
  for (const [dayDate, items] of affected) {
    const original = plan.days.find(day => day.date === dayDate);
    for (const item of items) {
      if (item.duration != null && item.duration !== '' && (!Number.isInteger(item.duration) || item.duration < 15 || item.duration > 1440)) {
        throw Error(dayDate + '「' + item.place.name + '」的游玩时长须为 15–1440 分钟。');
      }
    }
    const preferences = {...config.visitPreferences};
    for (const item of items) {
      if (Number.isInteger(item.duration)) preferences[item.place.id] = {minutes: item.duration};
    }
    if (dayDate === date) {
      for (const item of items) {
        if (Number.isInteger(item.duration) && !plan.days.some(day =>
          day.date !== date && (affected.get(day.date) || day.items).some(entry => samePlace(entry.place, item.place))
        )) visitPreferences[item.place.id] = preferences[item.place.id];
      }
    }
    const assignedMeals = dayDate === date ? draft.meals : dayMeals(original);
    const lockedSlots = Object.fromEntries(Object.entries(locks).filter(([, lock]) => lock.date === dayDate));
    for (const event of original.events) {
      if (event.kind === 'ACTIVITY' && (event.place.reservation || event.place.reservationRequired)) {
        lockedSlots[event.id] ||= {date: dayDate, start: event.start, end: event.end};
      }
    }
    const oldMeals=dayMeals(original);
    const changedSlots=mealSlots.filter(([slot])=>oldMeals[slot]?.id!==assignedMeals[slot]?.id
      ||JSON.stringify(config.mealTimesByDate?.[dayDate]?.[slot]||{})!==JSON.stringify(mealTimesByDate[dayDate]?.[slot]||{})).map(([slot])=>slot);
    const holds=Object.fromEntries(original.events.filter(event=>event.kind==='MEAL').map(event=>[event.slot,{
      start:event.start,
      duration:changedSlots.includes(event.slot)?mealDuration(assignedMeals[event.slot],config):event.duration,
      fixed:true,
    }]));
    const daySettings={
      ...config, mealTimesByDate, planningDate: dayDate, assignedMeals, lockedSlots, visitPreferences: preferences,
      separateLunchRest: true,
    };
    const stops=items.map(({place,duration})=>({place,duration:duration||undefined}));
    const run=(order,mealHolds)=>scheduleDay(order,{...daySettings,mealHolds},plan.id);
    const valid=schedule=>!schedule.conflicts.length&&mealSlots.every(([slot])=>
      !(holds[slot]||assignedMeals[slot]||mealTimesByDate[dayDate]?.[slot])||schedule.events.some(event=>event.slot===slot));
    let schedule=run(stops,holds);
    if(changedSlots.length&&!valid(schedule)){
      const flexible={...holds};
      for(const slot of changedSlots){
        if(flexible[slot])flexible[slot]={...flexible[slot],fixed:false};
      }
      const orders=[stops];
      for(let from=0;from<stops.length&&orders.length<48;from++){
        if(lockedSlots[stops[from].place.id])continue;
        for(let to=0;to<stops.length&&orders.length<48;to++){
          if(from===to)continue;
          const order=[...stops];
          order.splice(to,0,order.splice(from,1)[0]);
          orders.push(order);
        }
      }
      for(const mealHolds of [holds,flexible]){
        if(valid(schedule))break;
        for(const order of orders){
          const trial=run(order,mealHolds);
          if(valid(trial)){schedule=trial;break;}
        }
      }
    }

    const dateLabel=Number(dayDate.slice(5,7))+' 月 '+Number(dayDate.slice(8,10))+' 日';
    for(const meal of schedule.events.filter(event=>event.window?.fixed)){
      const mealName=meal.place?.name||mealSlots.find(([slot])=>slot===meal.slot)?.[1];
      const occupiedUntil=meal.end+(meal.slot==='LUNCH'?30:0);
      const clash=original.events.find(event=>lockedSlots[event.id]&&lockedSlots[event.id].start<occupiedUntil&&lockedSlots[event.id].end>meal.start);
      if(clash)throw Error(dateLabel+'，'+mealName+'的用餐'+(meal.slot==='LUNCH'?'及午休':'')+'时段 '+clock(meal.start)+'–'+clock(occupiedUntil)+' 与锁定活动「'+clash.place.name+'」重叠。');
      const minimum=60;
      if(meal.duration<minimum)throw Error(dateLabel+'，'+mealName+'至少需要 '+minimum+' 分钟，请延长用餐时段。');
    }
    const late=schedule.events.find(event=>event.end>minutes(config.end));
    if(late)throw Error(dateLabel+'，'+(late.place?.name||(late.reason==='lunchRest'?'午休':mealSlots.find(([slot])=>slot===late.slot)?.[1])||'最后一项活动')+'预计 '+clock(late.end)+' 结束，超出当天设定的结束时间 '+config.end+'。');
    const conflict = schedule.events.find(event => {
      if (!event.place || event.kind === 'HOTEL') return false;
      const slot = openingSlot(event.place, dayDate, event.start, event.duration);
      return slot.status === 'closed' || slot.start !== event.start;
    });
    if (conflict) throw Error(dayDate + '「' + conflict.place.name + '」在 ' + clock(conflict.start) + ' 无法按开放时段安排。请缩短停留、调整顺序或更换地点。');
    let previous = minutes(config.start);
    for (const event of schedule.events) {
      if(event.window?.fixed && event.start < previous + (event.travel?.minutes||0)) {
        const meal=event.place?.name||mealSlots.find(([slot])=>slot===event.slot)?.[1];
        throw Error(dateLabel+'，上一项活动后最早 '+clock(previous+(event.travel?.minutes||0))+' 能到达「'+meal+'」，赶不上指定的 '+clock(event.start)+'。');
      }
      if (event.travel?.minutes && event.start < previous + event.travel.minutes) {
        throw Error(dayDate + ' 前往「' + event.place?.name + '」预计需 ' + event.travel.minutes + ' 分钟，赶不上 ' + clock(event.start) + '。');
      }
      previous = event.end;
    }
    const unavailableMeal = mealSlots.find(([slot]) => {
      const event = schedule.events.find(entry => entry.slot === slot);
      return ((holds[slot]||mealTimesByDate[dayDate]?.[slot])&&!event)
        || (assignedMeals[slot] && event?.place?.id !== assignedMeals[slot].id)
        || (event?.window?.fixed && (event.start < event.window.start || event.end > event.window.end));
    });
    if (unavailableMeal) {
      const [slot, name] = unavailableMeal;
      const event = schedule.events.find(entry => entry.slot === slot);
      const range = event ? '（' + clock(event.start) + '–' + clock(event.end) + '）' : '';
      throw Error(dayDate + ' 的' + name + range + '排不进用餐窗口。请调整景点顺序、停留时长或餐厅。');
    }
    if (schedule.conflicts.includes('parkMeal')) {
      const park = schedule.events.find(event => event.kind === 'ACTIVITY' && event.internalBreaks);
      throw Error(dayDate + '「' + (park?.place.name || '大型景区') + '」的游览时段与正餐或午休重叠。请调整顺序或停留时长。');
    }
    if (schedule.conflicts.length) {
      throw Error(dateLabel+'，'+editMessage(schedule.conflicts.join(', ')));
    }
    if (dayDate === date) {
      for (const item of items.filter(entry => entry.locked)) {
        const id = item.place.id;
        if (locks[id] && locks[id].date !== date) throw Error('「' + item.place.name + '」已在 ' + locks[id].date + ' 锁定。');
        const {start, end} = schedule.events.find(event => event.kind === 'ACTIVITY' && event.id === id);
        locks[id] = {date, start, end};
      }
    }
    const intentionalRepeats = dayDate === date ? items.filter(item => item.keepBoth).map(item => item.place.id)
      : (original.intentionalRepeats || []).filter(id => items.some(item => item.place.id === id));
    updates.set(dayDate, {...original, ...schedule, intentionalRepeats, userEdited: true, transportReviewed: true, conflictOrigin: null});
  }
  const days=plan.days.map(day=>updates.get(day.date)||day);
  const removed=(draft.removedRequired||[]).filter(place=>!days.some(day=>day.items.some(item=>samePlace(item.place,place))));
  const removedIds=new Set(removed.flatMap(place=>[place.id,...(place.duplicateIds||[])]));
  const previousPlaces=plan.days.flatMap(day=>day.items.map(item=>item.place));
  const nextSettings=removed.length?{
    ...config,
    mustIds:(config.mustIds||[]).filter(id=>!removedIds.has(id)),
    mustPlaces:(config.mustPlaces||[]).filter(place=>!removed.some(other=>samePlace(place,other))),
    wishlist:(config.wishlist||[]).filter(name=>{
      const matches=matchWish(previousPlaces,name);
      return !matches.length||!matches.every(place=>removed.some(other=>samePlace(place,other)));
    }),
  }:config;
  return {
    plan: {...plan, days},
    settings: {...nextSettings, mealTimesByDate, lockedSlots: locks, visitPreferences},
  };
}
