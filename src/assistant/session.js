import schemas from './tools.json' with { type: 'json' };
import {scheduleDay} from '../planner/planner.js';
import {validateEvents,preservesLocks} from '../planner/feasibility.js';
import {evaluatePlan} from '../planner/planQuality.js';
import {moveActivity} from '../planner/editing.js';
import {compareDay} from '../planner/optimizationComparison.js';
import {exposure} from '../planner/weatherRisk.js';
import {samePlace} from '../planner/identity.js';
import {sightseeingEligible} from '../planner/attractionEligibility.js';
const clone=value=>JSON.parse(JSON.stringify(value));
export const fingerprint=(plan,settings)=>JSON.stringify([plan,settings]);
export function summarize(plan,settings){return {constraints:{start:settings.start,end:settings.end,budget:settings.budget,interests:settings.interests,transport:settings.transport,walking:settings.walking},hotel:settings.hotel?{id:settings.hotel.id,name:settings.hotel.name}:null,
 days:plan.days.map(d=>({date:d.date,stops:d.events.filter(e=>e.kind==='ACTIVITY').map(e=>({id:e.id,name:e.place.name,start:e.start,end:e.end,locked:!!settings.lockedSlots?.[e.id],must:settings.mustIds?.includes(e.id),environment:exposure(e.place)}))}))};}
export function validateDraft(plan,settings,original=plan,originalSettings=settings){
 const errors=[];
 for(const d of plan.days){
  const checked=validateEvents(d.events,settings,d.date);
  errors.push(...checked.conflicts.map(c=>`${d.date}: ${c}`),...(d.conflicts||[]).map(c=>`${d.date}: ${c}`));
  let previous=Number(settings.start.slice(0,2))*60+Number(settings.start.slice(3));
  for(const e of d.events){if(e.start<previous+(e.travel?.minutes||0))errors.push(`${d.date}: transport`);previous=e.end;}
 }
 const q=evaluatePlan(plan,settings);
 errors.push(...q.issues.filter(i=>i.severity==='error').map(i=>i.code));
 for(const [id,lock] of Object.entries(originalSettings.lockedSlots||{})){
  const d=plan.days.find(d=>d.date===lock.date),old=original.days.find(d=>d.date===lock.date);
  if(!d||!old||!preservesLocks(old,d,originalSettings)||JSON.stringify(settings.lockedSlots?.[id])!==JSON.stringify(lock))errors.push('locked');
 }
 if(JSON.stringify(settings.hotel)!==JSON.stringify(originalSettings.hotel))errors.push('hotelLocked');
 return {valid:!errors.length,errors:[...new Set(errors)],warnings:plan.days.flatMap(d=>(d.warnings||[]).map(w=>`${d.date}: ${w.code}`))};
}
export function createSession(plan,settings,candidates,{weather=async()=>{throw Error('WEATHER_UNAVAILABLE')}}={}){
 const original=clone(plan),originalSettings=clone(settings);let draft=clone(plan),config=clone(settings);
 const pool=clone(candidates).filter(p=>sightseeingEligible(p,config));
 const locate=id=>{for(let day=0;day<draft.days.length;day++){const index=draft.days[day].items.findIndex(i=>i.place.id===id);if(index>=0)return {day,index,item:draft.days[day].items[index]};}throw Error('PLACE_NOT_IN_PLAN');};
 const getDay=index=>{if(!Number.isInteger(index)||!draft.days[index])throw Error('INVALID_DAY');return draft.days[index];};
 const candidate=id=>{const p=pool.find(p=>p.id===id);if(!p)throw Error('PLACE_NOT_IN_CANDIDATES');if(draft.days.some(d=>d.items.some(i=>samePlace(i.place,p))))throw Error('DUPLICATE_PLACE');return p;};
 function reschedule(index,items){const d=getDay(index);const meals={...d.mealAssignments};for(const e of d.events)if(e.kind==='MEAL'&&e.place)meals[e.slot]=e.place;
  const next=scheduleDay(items,{...config,planningDate:d.date,assignedMeals:meals},draft.id,[]);
  if(next.conflicts.length||!preservesLocks(d,next,config))throw Error('CONSTRAINT_CONFLICT: '+[...next.conflicts,'check locks'].join(', '));
  draft.days[index]={...d,...next,userEdited:true,transportReviewed:false};
 }
 return {
  get plan(){return clone(draft)},get settings(){return clone(config)},
  async execute(name,args={}){
   const schema=schemas.find(t=>t.name===name);if(!schema||!args||Array.isArray(args)||typeof args!=='object')throw Error('INVALID_TOOL');
   for(const key of Object.keys(args))if(!(key in schema.parameters))throw Error('UNKNOWN_ARGUMENT');
   for(const [key,type] of Object.entries(schema.parameters))if(type==='integer'?!Number.isInteger(args[key]):typeof args[key]!=='string'||!args[key].trim()||args[key].length>200)throw Error('INVALID_ARGUMENT: '+key);
   if(name==='get_current_plan')return summarize(draft,config);
   if(name==='get_weather')return weather();
   if(name==='search_alternatives')return pool.filter(p=>!draft.days.some(d=>d.items.some(i=>samePlace(i.place,p)))&&`${p.name} ${p.category} ${(p.subcategories||[]).join(' ')} ${exposure(p)==='indoor'?'室内 indoor':exposure(p)==='outdoor'?'室外 outdoor':''}`.toLowerCase().includes(args.query.toLowerCase())).slice(0,20).map(p=>({id:p.id,name:p.name,category:p.category,environment:exposure(p)}));
   if(name==='validate_plan')return validateDraft(draft,config,original,originalSettings);
   const saved=clone(draft),savedConfig=clone(config);
   try{
    if(name==='add_place'){
     const d=getDay(args.dayIndex);if(args.position<0||args.position>d.items.length)throw Error('INVALID_POSITION');
     const items=[...d.items];items.splice(args.position,0,{place:candidate(args.placeId)});reschedule(args.dayIndex,items);
    }else if(name==='optimize_day'){
     const d=getDay(args.dayIndex),result=compareDay(d,config,draft.id);if(!result.applicable)throw Error('NO_FEASIBLE_ORDER');draft.days[args.dayIndex]={...d,...result.schedule,userEdited:true,transportReviewed:false};
    }else{
     const found=locate(args.placeId);
     if(name==='lock_place'){
      const e=draft.days[found.day].events.find(e=>e.id===args.placeId);
      config.lockedSlots={...config.lockedSlots,[args.placeId]:{date:draft.days[found.day].date,start:e.start,end:e.end}};
      config.mustIds=[...new Set([...(config.mustIds||[]),args.placeId])];
     }else{
      if(config.lockedSlots?.[args.placeId])throw Error('LOCKED_ACTIVITY');
      if(name==='move_place')draft=moveActivity(draft,config,draft.id,found.day,args.placeId,args.dayIndex,args.position);
      else{
       if(config.mustIds?.includes(args.placeId))throw Error('MUST_VISIT_PROTECTED');
       const items=[...draft.days[found.day].items];
       if(name==='remove_place')items.splice(found.index,1);
       else if(name==='replace_place')items[found.index]={place:candidate(args.replacementId)};
       else throw Error('INVALID_TOOL');
       reschedule(found.day,items);
      }
     }
    }
    const check=validateDraft(draft,config,original,originalSettings);if(!check.valid)throw Error(check.errors.join(', '));
    // Keep legacy recommendations and missing-stop notices consistent with the edited plan.
    const covered=new Set(draft.days.flatMap(d=>d.events.filter(e=>e.place).flatMap(e=>[e.id,...(e.place.duplicateIds||[])])));
    for(const child of draft.included||[])if(covered.has(child.parentId))covered.add(child.id);
    draft.unplacedMust=(config.mustIds||[]).filter(id=>!covered.has(id));
    draft.unplacedDetails=(draft.unplacedDetails||[]).filter(p=>draft.unplacedMust.includes(p.id));
    draft.unused=pool.filter(p=>!covered.has(p.id)&&!draft.days.some(d=>d.items.some(i=>samePlace(i.place,p))));
    return {changed:true,plan:summarize(draft,config),validation:check};
   }catch(error){draft=saved;config=savedConfig;throw error;}
  }
 };
}
export async function runAssistant({task,plan,settings,candidates,step,weather,onTrace=()=>{},signal}){
 const session=createSession(plan,settings,candidates,{weather});const observations=[];let read=false;
 for(let i=0;i<8;i++){
  signal?.throwIfAborted();
  const response=await step({task,context:summarize(session.plan,session.settings),observations},signal);
  signal?.throwIfAborted();
  if(response.modelUsed!==true)throw Error('MODEL_EXECUTION_NOT_CONFIRMED');
  const action=response.action;
  if(action?.type==='final_answer'){
   if(!read)throw Error('MODEL_SKIPPED_PLAN_TOOL');
   const validation=await session.execute('validate_plan');onTrace({tool:'validate_plan',ok:validation.valid});
   if(!validation.valid)throw Error('INVALID_DRAFT: '+validation.errors.join(', '));
   return {plan:session.plan,settings:session.settings,validation,summary:action.content,observations};
  }
  if(action?.type!=='tool_call')throw Error('INVALID_MODEL_ACTION');
  const name=action.tool_name,args=action.arguments||{};let result;
  try{
   if(!read&&name!=='get_current_plan')throw Error('GET_CURRENT_PLAN_FIRST');
   result=await session.execute(name,args);if(name==='get_current_plan')read=true;
   onTrace({tool:name,ok:true});
  }catch(error){result={error:error.message};onTrace({tool:name,ok:false,error:error.message});}
  observations.push({tool:name,arguments:args,result});
 }
 throw Error('AI_STEP_LIMIT: 已停止，正式行程未修改。');
}
