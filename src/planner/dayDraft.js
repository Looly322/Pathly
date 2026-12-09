import {scheduleDay, clock, minutes} from './planner.js';
import {openingSlot} from './feasibility.js';
import {samePlace} from './identity.js';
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
    moves: [],
  };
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
    const schedule = scheduleDay(items.map(({place, duration}) => ({place, duration: duration || undefined})), {
      ...config, planningDate: dayDate, assignedMeals, lockedSlots, visitPreferences: preferences,
      separateLunchRest: true,
    }, plan.id);

    const conflict = schedule.events.find(event => {
      if (!event.place || event.kind === 'HOTEL') return false;
      const slot = openingSlot(event.place, dayDate, event.start, event.duration);
      return slot.status === 'closed' || slot.start !== event.start;
    });
    if (conflict) throw Error(dayDate + '「' + conflict.place.name + '」在 ' + clock(conflict.start) + ' 无法按开放时段安排。请缩短停留、调整顺序或更换地点。');
    let previous = minutes(config.start);
    for (const event of schedule.events) {
      if (event.travel?.minutes && event.start < previous + event.travel.minutes) {
        throw Error(dayDate + ' 前往「' + event.place?.name + '」预计需 ' + event.travel.minutes + ' 分钟，赶不上 ' + clock(event.start) + '。');
      }
      previous = event.end;
    }
    const unavailableMeal = mealSlots.find(([slot]) => {
      const event = schedule.events.find(entry => entry.slot === slot);
      return (assignedMeals[slot] && event?.place?.id !== assignedMeals[slot].id)
        || (event && (event.start < event.window.start || event.end > event.window.end));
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
      const late = schedule.events.find(event => event.end > minutes(config.end));
      throw Error(dayDate + ' ' + (late ? '「' + (late.place?.name || '最后一项活动') + '」在 ' + clock(late.end) + ' 结束，超过当天结束时间 ' + config.end + '。' : editMessage(schedule.conflicts.join(', '))));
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
  return {
    plan: {...plan, days: plan.days.map(day => updates.get(day.date) || day)},
    settings: {...config, lockedSlots: locks, visitPreferences},
  };
}
