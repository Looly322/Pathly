import test from 'node:test';import assert from 'node:assert/strict';
import {moveActivity} from '../src/planner/editing.js';
import {scheduleDay} from '../src/planner/planner.js';
import {normalizePlace} from '../src/planner/place.js';
const settings={date:'2026-12-02',days:2,start:'09:00',end:'20:00',budget:500,interests:['CULTURE'],walking:'medium',mustIds:[]};
const p=id=>normalizePlace({id,name:id,latitude:31.31,longitude:120.56,category:'CULTURE',subcategories:['CULTURE'],estimatedDuration:60});
function fixture(){return {id:'balanced',days:['2026-12-02','2026-12-03'].map((date,i)=>({...scheduleDay([{place:p('p'+i)}],{...settings,planningDate:date},'balanced'),date}))};}
test('cross-day edit reschedules both days without mutating original or losing stops',()=>{
 const plan=fixture(),before=JSON.stringify(plan);const next=moveActivity(plan,settings,'balanced',0,'p0',1,1);
 assert.equal(JSON.stringify(plan),before);assert.equal(next.days[0].items.length,0);assert.equal(next.days[1].items.length,2);assert.ok(next.days.every(d=>!d.conflicts.length));
});
test('locked activity cannot move',()=>{const plan=fixture();assert.throws(()=>moveActivity(plan,{...settings,lockedSlots:{p0:{start:540,end:600,date:settings.date}}},'balanced',0,'p0',1,1),/LOCKED/)});
test('closure on target day rejects the entire edit',()=>{const plan=fixture();plan.days[0].items[0].place.openingHoursByDate={'2026-12-03':[]};const before=JSON.stringify(plan);assert.throws(()=>moveActivity(plan,settings,'balanced',0,'p0',1,1),/openingHours/);assert.equal(JSON.stringify(plan),before)});
test('invalid target and indices are rejected',()=>{assert.throws(()=>moveActivity(fixture(),settings,'balanced',0,'p0',99,0),/INVALID/)});
