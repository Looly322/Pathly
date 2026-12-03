// Adapted from dguywhoknows/trip-planner, src/core.js moveStop.
// MIT Copyright (c) 2026 dguywhoknows. See third_party/trip-planner-MIT.txt.
// Pathly adaptation: days.items, no invented 09:00 departure; strict indices.
export function moveStop(trip, fromDay, fromIdx, toDay, toIdx) {
  if (![fromDay,fromIdx,toDay,toIdx].every(Number.isInteger) ||
      !trip.days[fromDay] || !trip.days[toDay] ||
      fromIdx<0 || fromIdx>=trip.days[fromDay].items.length ||
      toIdx<0 || toIdx>trip.days[toDay].items.length) throw new Error('INVALID_MOVE');
  const t=JSON.parse(JSON.stringify(trip));
  const s=t.days[fromDay].items.splice(fromIdx,1)[0];
  t.days[toDay].items.splice(Math.min(toIdx,t.days[toDay].items.length),0,s);
  return t;
}
