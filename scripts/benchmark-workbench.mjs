// Reproducible synthetic comparison. No model or remote transport API is invoked.
import {normalizePlace} from '../src/planner/place.js';
import {scheduleDay} from '../src/planner/planner.js';
import {compareDay} from '../src/planner/optimizationComparison.js';
const settings={date:'2026-12-02',start:'08:00',end:'22:00',budget:1000,interests:['CULTURE'],walking:'medium',mustIds:[],transport:'walking'};
const places=['A','B','C','D'].map((name,i)=>normalizePlace({id:name,name,latitude:31.31+i*.002,longitude:120.56,category:'CULTURE',subcategories:['CULTURE']}));
const items=[0,3,1,2].map(i=>({place:places[i],duration:30}));
const day={...scheduleDay(items,{...settings,planningDate:settings.date},'balanced'),date:settings.date};
const {schedule,...metrics}=compareDay(day,settings,'balanced');
console.log(JSON.stringify({basis:'合成坐标 / 相同四景点 / 全部交通为估算，非真实城市收益',settings,durations:items.map(i=>({id:i.place.id,minutes:i.duration})),metrics},null,2));
