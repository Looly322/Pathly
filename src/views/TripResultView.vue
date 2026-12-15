<script setup>
import SharedTripBar from '../components/SharedTripBar.vue';
import {isConfigured as cloudConfigured} from '../vendor/cairn/client.js';
import {planWithTourismResearch,tourismFailureMessage} from '../services/tourismPlanning.js';
import {translatePlaces,translatedNames} from '../services/placeTranslation.js';
import DayEditor from '../components/DayEditor.vue';
import ScheduleError from '../components/ScheduleError.vue';
import {fingerprint} from '../assistant/session.js';
import './workbench.css';
import {replaceMealInPlace,createDayDraft,recalculateDay} from '../planner/dayDraft.js';
import {openingSlot} from '../planner/feasibility';
import {collectPlanningRoutes,collectAlternativeRoutes} from '../services/planningTransport';
import {downloadItinerary} from '../services/itineraryExport.js';
import {routeKey,travelBetween} from '../planner/travel';
import {nearbyRouteCandidates} from '../planner/routeCandidates';
import {discoverAlongRoute} from '../services/routeDiscovery';
import {evaluatePlan} from '../planner/planQuality';
import {visitProfile,parentProfile,containedBy} from '../planner/visitDuration';
import PlacePicker from '../components/PlacePicker.vue';
import FavoriteButton from '../components/FavoriteButton.vue';
import {saveHistory,saveMealWorkingCopy} from '../services/travelLibrary';
import {samePlace} from '../planner/identity';
import {computed,ref,watch,onBeforeUnmount,onMounted} from 'vue';
import {t,language} from '../i18n';
import {generateItineraries,scheduleDay,fillDay,visitMinutes,PACES,comparePaces,clock,mealWindows} from '../planner/planner';
import JourneyCover from '../components/JourneyCover.vue';
import {destinationQuote,destinationTitle} from '../data/destinationQuotes.js';
import {forecastForDate,weatherKind} from '../services/weatherService';
import UnifiedTripMap from '../components/UnifiedTripMap.vue';
import TripTransport from '../components/TripTransport.vue';
import {placeName} from '../utils/globalLabels';
import {loadPlacePresentation,safeWebsite} from '../services/placePresentation';
import PlaceDescription from '../components/PlaceDescription.vue';
import OfficialHours from "../components/OfficialHours.vue";
import ActivityImage from '../components/ActivityImage.vue';
import TouristReviews from '../components/TouristReviews.vue';
const props=defineProps({cloudSaving:Boolean,cloudSaveMessage:String,initialVariants:Array,readOnly:Boolean,sharedTrip:Boolean,restored:Object,settings:Object,destination:Object,places:Array,pending:Array});
const emit=defineEmits(['back','snapshot','edited','save-cloud','view-cloud','fork']);
const archiveMode=ref(Boolean(props.restored)),showHotelPicker=ref(false),routeId=ref(props.restored?.routeId||crypto.randomUUID());
const routeCandidates=ref([]);
const reviewedPool=ref(null);
const eligible=computed(()=>[...new Map([...(reviewedPool.value||props.places),...routeCandidates.value].map(p=>[p.id,p])).values()]);
const settings=ref({...props.settings,mustIds:[...(props.settings.mustIds||[])]});
function restoreVariants(saved){
 const original=structuredClone(JSON.parse(JSON.stringify(saved.plan)));
 const stored=(saved.variants||[]).filter(plan=>plan.id!==original.id&&PACES[plan.id]);
 const alternatives=stored.length?stored:generateItineraries(saved.places||[],settings.value)
  .filter(plan=>plan.id!==original.id&&plan.days.every(day=>day.items.length&&!day.conflicts?.length&&!day.diversityConflict));
 return [original,...alternatives];
}
const variants=ref(props.restored?restoreVariants(props.restored):props.initialVariants||generateItineraries(eligible.value,settings.value)),pace=ref(props.restored?.plan.id||props.settings.pace),dayIndex=ref(0),active=ref(''),history=ref([]),notice=ref('');
const routePaths=ref([]);
const photoEvents=computed(()=>day.value.events.filter(e=>e.place&&!['HOTEL','VISIT_CONTINUATION'].includes(e.kind)));
const verifiedCoverQuote=computed(()=>destinationQuote(props.destination));
const rejectedCoverQuote=ref(null);
const coverQuote=computed(()=>{
 const quote=verifiedCoverQuote.value;
 return quote&&quote!==rejectedCoverQuote.value&&(quote.lang==='zh-CN'||quote.translation)?quote:null;
});
const weatherSummary=computed(()=>current.value.days.map(d=>forecastForDate(weatherState.value.data,d.date)).filter(Boolean));
const travelTitle=computed(()=>language.value==='zh'?`${displayName.value}，${settings.value.days===3?'三':settings.value.days}日漫游。`:`${displayName.value}, ${settings.value.days} days to explore.`);
function scrollToJourney(){document.getElementById('journey-route')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
function orderOf(event){return mapPlaces.value.find(p=>p.id===event.place?.id)?.sequence||'';}

function switchPace(id){
 if(id===pace.value)return;
 const config=settings.value;
 if(!props.readOnly&&Object.keys(config.lockedSlots||{}).length){
  const preservedDays=Object.fromEntries(current.value.days.filter(day=>day.events.some(event=>config.lockedSlots[event.id])).map(day=>[day.date,day]));
  const rebuilt=generateItineraries(eligible.value,{...config,preservedDays}).find(plan=>plan.id===id);
  const updated=variants.value.map(plan=>plan.id===id?rebuilt:plan);
  if(!rebuilt||rebuilt.days.some(day=>!day.items.length||day.conflicts?.length||day.diversityConflict)||comparePaces(updated)?.distinct===false){
   scheduleError.value=language.value==='zh'?'当前锁定时段下无法切换到另一种独立方案。':'The locked time slots prevent switching to a distinct plan.';
   return;
  }
  snapshot();variants.value=updated;
 }else if(!props.readOnly)snapshot();
 active.value='';pace.value=id;
}
const current=computed(()=>variants.value.find(p=>p.id===pace.value));
const pacePair=computed(()=>comparePaces(variants.value));
const visiblePaces=computed(()=>pacePair.value?.distinct===false?variants.value.filter(plan=>plan.id===pace.value):variants.value);
watch(()=>[language.value,current.value],()=>{
 const places=current.value?.days.flatMap(day=>day.events.flatMap(event=>[event.place,event.foodCandidate?.near]).filter(Boolean))||[];
 places.push(...[settings.value.hotel,...(settings.value.restaurants||[])].filter(Boolean));
 void translatePlaces(places,props.destination);
},{immediate:true});
watch(verifiedCoverQuote,async (quote,_,onCleanup)=>{
 rejectedCoverQuote.value=null;
 if(!quote)return;
 const controller=new AbortController();
 onCleanup(()=>controller.abort());
 try{
  const response=await fetch('/api/itinerary/cover',{method:'POST',headers:{'Content-Type':'application/json'},
   signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9500)]),
   body:JSON.stringify({city:props.destination.displayName||props.destination.city,quote})});
  if(!response.ok)return;
  const result=await response.json();
  if(!controller.signal.aborted&&result.choice==='none')rejectedCoverQuote.value=quote;
 }catch{}
},{immediate:true});
const day=computed(()=>current.value.days[dayIndex.value]);
const quality=computed(()=>evaluatePlan(current.value,settings.value));
const weatherState=ref({status:settings.value.weather?'ready':'loading',data:settings.value.weather||null});
const editFeedback=ref(''),transportLoading=ref(false);let transportVersion=0;
function rescheduleDay(d){
 let items=[...d.items];const otherMeals=current.value.days.filter(other=>other!==d).flatMap(other=>other.events.filter(e=>e.kind==='MEAL'&&e.place).map(e=>e.place));const food=eligible.value.filter(p=>p.category==='FOOD'&&!otherMeals.some(q=>samePlace(p,q)));let mealCandidates=food;const run=()=>scheduleDay(items,{...settings.value,planningDate:d.date,assignedMeals:d.mealAssignments},pace.value,mealCandidates);let next=run();let deferred=false;
 // Optional restaurant detours must not displace visits, especially manual edits.
 if(next.conflicts.length){mealCandidates=[];next=run();}
 while(next.conflicts.length&&!d.userEdited){const index=items.findLastIndex(i=>!settings.value.mustIds.includes(i.place.id)&&!settings.value.lockedSlots?.[i.place.id]);if(index<0)break;deferred=true;items.splice(index,1);next=run();}
 const paceRepair=pace.value==='efficient'&&visitMinutes(next)<PACES.efficient.minVisit;
 if(!d.userEdited&&(deferred||!d.transportReviewed||paceRepair)){
 d.transportReviewed=true;
 const taken=current.value.days.filter(other=>other!==d).flatMap(other=>other.events.filter(e=>e.place).map(e=>e.place));
 const rejected=new Set([...(d.transportRejected||[]),...d.items.filter(i=>!items.includes(i)).map(i=>i.place.id)]);
 d.transportRejected=[...rejected];
 next=fillDay({...d,...next},eligible.value.filter(p=>!taken.some(q=>samePlace(p,q)||containedBy(p,q)||containedBy(q,p))&&!rejected.has(p.id)&&!eligible.value.some(q=>q!==p&&containedBy(p,q))&&(!paceRepair||items.some(i=>travelBetween(i.place,p,settings.value).minutes<=45))),settings.value,pace.value,food,{repair:paceRepair});
 }
 return {...d,...next,underfilled:next.items.length<2&&!next.items.some(i=>i.place.visit?.fullDay),conflictOrigin:'transport'};
}
function syncTrafficPaths(){const points=[settings.value.origin,...day.value.events.filter(e=>e.place).map(e=>e.place)].filter(Boolean);routePaths.value=points.slice(1).flatMap((p,i)=>settings.value.routes?.[routeKey(points[i],p,settings.value.transport||'transit')]?.segments||[]).filter(s=>s.path?.length>=2);}
async function refreshTransport(){if(props.readOnly)return;
 const token=++transportVersion;transportLoading.value=true;const target=day.value;
 const isCurrent=()=>token===transportVersion&&!disposed&&!props.readOnly&&day.value===target;
 try{
  if(!settings.value.tourismGate&&!target.discoveryReviewed){
   const extra=await discoverAlongRoute(target,props.destination,isCurrent);if(!isCurrent())return;
   routeCandidates.value=[...new Map([...routeCandidates.value,...extra].map(p=>[p.id,p])).values()];
  }
  let routes=await collectPlanningRoutes(target,props.destination,settings.value,isCurrent);
  if(!isCurrent())return;
  if(!target.transportReviewed){
   const taken=new Set(current.value.days.filter(d=>d!==target).flatMap(d=>d.events.filter(e=>e.place).map(e=>e.place.id)));
   const routeSettings={...settings.value,pace:pace.value,routes:{...settings.value.routes,...routes}};
   const preview=scheduleDay(target.items,{...routeSettings,planningDate:target.date,assignedMeals:target.mealAssignments},pace.value,[]);
   const candidates=nearbyRouteCandidates({...target,...preview},eligible.value.filter(p=>!taken.has(p.id)),routeSettings);
   const extra=await collectAlternativeRoutes(target,candidates,props.destination,routeSettings,isCurrent);
   routes={...routes,...extra};
  }
  if(!isCurrent())return;
  if(Object.keys(routes).length){
   snapshot();
   settings.value={...settings.value,routes:{...settings.value.routes,...routes}};
   Object.assign(target,rescheduleDay(target));
   target.discoveryReviewed=true;
   archiveMode.value=false;
  }else{
   console.debug('Pathly route refresh: no verified legs');
  }
  // Do not recursively regenerate all variants when a real route remains infeasible.
  // Keep the exact conflict visible, with the existing explicit regenerate action.
  syncTrafficPaths();
 }catch{
  if(isCurrent())console.debug('Pathly route refresh: estimates retained');
 }finally{if(isCurrent())transportLoading.value=false;}
}
const presentation=ref({});
const present=p=>p?{...p,...presentation.value[p.id]}:null;
const mapPlaces=computed(()=>{let n=0;return [...new Map(day.value.events.filter(e=>e.place&&e.kind!=='VISIT_CONTINUATION').map(e=>[e.place.id,{...present(e.place),sequence:e.kind==='HOTEL'?'H':++n}])).values()];});
const transportPlaces=computed(()=>day.value.events.filter(e=>e.place).map(e=>present(e.place)));
let disposed=false,presentationBatch=0;
const jobs=new Set();
function loadNearbyPhoto(p){if(!p.image&&!p.photo&&!p.photos?.length)void enrichDay(false,p.id,'photo');}
async function enrichDay(force=false,onlyId=null,onlyPart=null){
 const priority=++presentationBatch;

 const items=day.value.events.filter(e=>e.place&&e.kind!=='HOTEL'&&(!onlyId||e.place.id===onlyId)).map(e=>e.place);
 await Promise.all(items.flatMap(p=>(onlyPart?[onlyPart]:p.source==='amap'?(p.image||p.photos?.length?[]:['photo']):p.source==='opentripmap'?['text','photo']:['text','photo']).map(async part=>{
  const key=p.id+':'+part,status=part+'Status';
  if(part==='text'&&p.nameZh&&!force)return;
  if(jobs.has(key)||(!force&&presentation.value[p.id]?.[status]&&!(['error','missing'].includes(presentation.value[p.id][status])&&Date.now()-(presentation.value[p.id][status+'At']||0)>60000)))return;
  jobs.add(key);presentation.value[p.id]={...presentation.value[p.id],[status]:'loading'};
  try{
   const data=await loadPlacePresentation(present(p),props.destination.city,null,force,{part,priority});
   // 各通道仅更新自己的字段，慢图片响应不能覆盖已获得的译名。
   const fields=part==='photo'?['photo','photoStatus']:part==='text'?['translatedNameZh','nameTranslationSource','nameZh','nameZhSourceId','nameEnglish','descriptionZh','descriptionZhSource','website','description','descriptionLanguage']:['description','descriptionLanguage','website','sourceUrl'];
   const update=Object.fromEntries(fields.filter(k=>data[k]!=null).map(k=>[k,data[k]]));
   if(!disposed)presentation.value[p.id]={...presentation.value[p.id],...update,...(part==='photo'?{photoRevision:(presentation.value[p.id]?.photoRevision||0)+1}:{}),[status+'At']:Date.now(),[status]:data.status==='error'?'error':part==='photo'?(data.photoStatus||'missing'):'ready'};
  }catch{if(!disposed)presentation.value[p.id]={...presentation.value[p.id],[status]:'error',[status+'At']:Date.now()};}
  finally{jobs.delete(key);}
 })));
}
watch(()=>day.value.events.filter(e=>e.place).map(e=>e.place.id).join('|'),()=>enrichDay(false,null,'text'),{immediate:true});
watch([pace,dayIndex],()=>{++transportVersion;transportLoading.value=false;syncTrafficPaths();});
onBeforeUnmount(()=>{disposed=true;++transportVersion;});

const displayName=computed(()=>destinationTitle(props.destination,language.value));
const nameFor=id=>props.places.find(p=>p.id===id)?.name||id;
function reason(event){
 if(event.kind==='HOTEL')return event.reason==='hotelDeparture'?(language.value==='zh'?'从住宿出发':'Depart accommodation'):(language.value==='zh'?'返回住宿':'Return to accommodation');
 if(event.reason==='interest')return t('planner.interestReason',{interests:event.matches.map(i=>t('planner.interests.'+i)).join(' / ')});
 return t('planner.'+({foodMeal:'foodReason',meal:'mealReason',rest:'restReason',must:'mustReason',nearby:'nearbyReason'}[event.reason]));
}
function title(event){if(event.kind==='MEAL'&&event.place?.userMealName)return event.place.userMealName;if(event.kind==='VISIT_CONTINUATION')return placeName(present(event.place))+(language.value==='zh'?' · 继续游览':' · continued');if(event.kind==='MEAL'&&!event.place)return language.value==='zh'?(event.slot==='LUNCH'?'午餐 · 待选择餐厅':'晚餐 · 待选择餐厅'):(event.slot==='LUNCH'?'Lunch · restaurant to choose':'Dinner · restaurant to choose');if(event.kind==='HOTEL')return (event.reason==='hotelDeparture'?(language.value==='zh'?'出发 · ':'Depart · '):(language.value==='zh'?'返回 · ':'Return · '))+placeName(event.place);if(event.reason==='lunchRest')return language.value==='zh'?'午休':'Lunch break';const p=event.place&&present(event.place);return (p?(language.value==='zh'&&!p.nameZh&&!translatedNames.has(p.id)&&p.translatedNameZh?p.translatedNameZh+'（机器参考译名）':placeName(p)):null)||t('planner.'+(event.kind==='REST'?'rest':event.slot==='LUNCH'?(settings.value.interests.includes('FOOD')?'foodLunch':'lunch'):(settings.value.interests.includes('FOOD')?'foodDinner':'dinner')));}
watch([pace,dayIndex],()=>{editFeedback.value='';});
function conflictText(schedule,subject=''){return `${day.value.date} ${subject}: `+schedule.conflicts.map(c=>c==='time'?`${language.value==='zh'?'超出每日结束时间':'Past daily end'} ${schedule.overflow||0} min (${schedule.events.filter(e=>e.end>Number(settings.value.end.slice(0,2))*60+Number(settings.value.end.slice(3))).map(e=>e.place?.name||title(e)).join(' / ')})`:c==='dedicatedDay'?(language.value==='zh'?'大型园区需独立游玩日，请移走其他城市景点':'Large park needs a dedicated day; move other attractions'):c==='parkMeal'?(language.value==='zh'?'外部餐厅与园区活动重叠；请换日期或改为游园结束后用餐，离园再入园规则需核实':'External meal overlaps the park visit. Move it to another day or after the visit; re-entry rules need checking'):c==='openingHours'?`${language.value==='zh'?'开放时间不符':'Outside opening hours'}: ${schedule.events.filter(e=>e.place&&(()=>{const slot=openingSlot(e.place,day.value.date,e.start,e.duration);return slot.status==='closed'||slot.start!==e.start;})()).map(e=>e.place.name).join(' / ')}`:t('planner.conflicts.'+c)).join(' / ')+(language.value==='zh'?'。请减少停留、调整顺序或修改旅行时间。':'. Shorten visits, reorder or change daily hours.');}
function snapshot(mealEdit=false){++transportVersion;transportLoading.value=false;emit('edited');history.value.push(JSON.stringify({variants:variants.value,settings:settings.value,mealEdit,pace:pace.value}));notice.value='';}
function undo(){
 if(props.readOnly)return;
 const h=history.value.at(-1);
 if(!h)return;
 const data=JSON.parse(h);
 try{
  if(data.mealEdit)persistMealEdit(data.variants.find(plan=>plan.id===(data.pace||pace.value)),data.settings);
 }catch(error){scheduleError.value=error.message;return;}
 emit('edited');history.value.pop();editFeedback.value='';
 ++transportVersion;transportLoading.value=false;
 variants.value=data.variants;settings.value=data.settings;if(data.pace)pace.value=data.pace;syncTrafficPaths();
}
const mealEditor=ref(null), dayEditor=ref(false), scheduleError=ref('');
const operationError=ref('');
const schedulingProblem=computed(()=>{
 const selected=day.value;
 if(selected.conflicts?.length)return conflictText(selected);
 const incomplete=current.value.days.find(d=>d.emptyReasons?.length);
 if(!incomplete){
  const sameType=current.value.days.find(d=>d.diversityConflict&&!archiveMode.value);
  if(sameType)return language.value==='zh'
   ?`${sameType.date} 无法搭配不同类型的景点。请调整必去地点或当天的游览时间。`
   :`Different types of attractions could not be scheduled on ${sameType.date}. Adjust your required stops or visiting hours.`;
  return '';
 }
 const why=incomplete.emptyReasons.map(code=>code==='noCandidates'
  ?(language.value==='zh'?'没有可用且未重复的候选景点':'No unused attractions were available')
  :t('planner.conflicts.'+code)).join(' · ');
 return language.value==='zh'?`${incomplete.date} 未能安排景点。原因是${why}。`:`No attractions could be scheduled for ${incomplete.date}. ${why}.`;
});
watch(schedulingProblem,message=>{if(message)scheduleError.value=message;},{immediate:true});
function legTime(event){
 const duration=language.value==='zh'?`移动 ${event.travel.minutes} 分钟`:`${event.travel.minutes} min travel`;
 return event.travel.estimated?duration+(language.value==='zh'?'（估算）':' (estimated)'):duration;
}
let editorBase;
watch([pace,dayIndex],()=>{dayEditor.value=false;mealEditor.value=null;});
function openDayEditor(){
 if(props.readOnly)return;
 mealEditor.value=null;
 ++transportVersion;transportLoading.value=false;
 scheduleError.value='';
 editorBase=fingerprint(current.value,settings.value);
 dayEditor.value=true;
}
function persistMealEdit(plan,config){
 if(!props.sharedTrip)saveMealWorkingCopy({...exportSnapshot(),plan,settings:{...config,pace:plan.id}});
}
function commitDayEdit(next,mealEdit){
 if(mealEdit)persistMealEdit(next.plan,next.settings);
 snapshot(mealEdit);
 settings.value=next.settings;
 variants.value=variants.value.map(plan=>plan.id===pace.value?next.plan:plan);
 active.value='';
 syncTrafficPaths();
 dayEditor.value=false;
 mealEditor.value=null;
 editFeedback.value='行程已更新，时间轴和地图已同步。';
}
function saveDayDraft(draft, base){
 if(props.readOnly){scheduleError.value='当前没有编辑这趟旅行的权限，餐厅安排尚未保存。';return;}
 try{
  if(base && base!==fingerprint(current.value,settings.value))throw Error('行程已更新。请关闭弹窗并重新打开，以当前安排为准。');
  const baseline=createDayDraft(day.value,settings.value);
  const changed=['LUNCH','DINNER'].filter(slot=>JSON.stringify(baseline.meals[slot]||null)!==JSON.stringify(draft.meals[slot]||null));
  const timingChanged=JSON.stringify(baseline.mealTimes)!==JSON.stringify(draft.mealTimes);
  const mealEdit=changed.length>0||timingChanged;
  const stopsUnchanged=!draft.moves.length&&JSON.stringify(baseline.items)===JSON.stringify(draft.items);
  if(changed.length&&!timingChanged&&stopsUnchanged){
   let updated=day.value;
   for(const slot of changed){
    updated=replaceMealInPlace(updated,settings.value,slot,draft.meals[slot]||null);
    if(!updated)break;
   }
   if(updated){
    commitDayEdit({plan:{...current.value,days:current.value.days.map(entry=>entry.date===updated.date?updated:entry)},settings:settings.value},true);
    return;
   }
  }
  let next;
  try{
   next=recalculateDay(current.value,settings.value,day.value.date,draft);
  }catch(error){
   if(!draft.restaurantReplacement&&!(mealEdit&&stopsUnchanged))throw error;
   const source=day.value.date;
   const config=settings.value;
   let trials=0;
   for(const other of current.value.days){
    if(other.date===source||other.userEdited||other.events.some(event=>config.lockedSlots?.[event.id]))continue;
    for(const item of [...draft.items].reverse()){
     if(item.locked||item.keepBoth||item.place.reservation||item.place.reservationRequired||config.mustIds?.includes(item.place.id))continue;
     if(trials++>=12)break;
     const attempt={...draft,items:draft.items.filter(entry=>entry!==item),moves:[{from:source,to:other.date,item}]};
     if(!attempt.items.length)continue;
     try{
      const trial=recalculateDay(current.value,config,source,attempt);
      if(!confirm(`为保留用餐和已锁定安排，建议将「${item.place.name}」从 ${source} 移至 ${other.date}。确认应用这两天的调整吗？`))return;
      next=trial;
      break;
     }catch{/* Try another date or activity within the bounded search. */}
    }
    if(next||trials>=12)break;
   }
   if(!next)throw error;
  }
  commitDayEdit(next,mealEdit);
 }catch(error){
  scheduleError.value=error.message;
 }
}
function renameMeal(event){
 const name=window.prompt(language.value==='zh'?'餐厅名称':'Restaurant name',event.place.userMealName||event.place.name)?.trim();
 if(name&&name!==(event.place.userMealName||event.place.name))replaceMeal(event.slot,{...event.place,userMealName:name});
}
function replaceMeal(slot,restaurant){
 if(props.readOnly){scheduleError.value='当前没有编辑这趟旅行的权限，餐厅安排尚未保存。';return;}
 const draft=createDayDraft(day.value,settings.value);
 draft.meals[slot]=restaurant;
 draft.restaurantReplacement=true;
 saveDayDraft(draft);
}
function durationProfile(event){return event.place.visit||visitProfile(event.place);}
const additions=ref(false);watch(()=>props.places.length,(n,o)=>{if(n>o)additions.value=true;});
const replanning=ref(false);
async function replan(){
 if(props.readOnly||replanning.value)return;
 const original=current.value, config={...settings.value,pace:pace.value};
 const base=fingerprint(original,settings.value);
 config.preservedDays=Object.fromEntries(original.days.filter(d=>d.events.some(e=>config.lockedSlots?.[e.id])).map(d=>[d.date,d]));
 replanning.value=true;
 try{
  const isCurrent=()=>!disposed&&!props.readOnly&&fingerprint(current.value,settings.value)===base;
  const result=await planWithTourismResearch(props.destination,config,
   {trace:'regenerate-'+crypto.randomUUID(),isCurrent,weather:weatherState.value.data,previous:eligible.value});
  if(!result||!isCurrent())return;
  archiveMode.value=false;additions.value=false;snapshot();
  settings.value=result.settings;
  reviewedPool.value=result.places;routeCandidates.value=[];
  variants.value=result.variants;
  pace.value=result.settings.pace;
  if(schedulingProblem.value)scheduleError.value=schedulingProblem.value;
 }catch(error){
  if(!disposed)scheduleError.value=error.message?.startsWith('TOURISM_')?tourismFailureMessage(error,language.value):
   language.value==='zh'?'重新生成失败，请稍后重试。原行程已保留。':'Regeneration failed. Your itinerary is still available. Try again shortly.';
 }finally{replanning.value=false;}
}
function select(id){active.value=id;document.getElementById('stop-'+id)?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});}

function exportSnapshot(){return JSON.parse(JSON.stringify({version:1,routeId:routeId.value,destination:props.destination,settings:{...settings.value,pace:pace.value,weather:weatherState.value.data},places:[...new Map([...props.places,...current.value.days.flatMap(day=>day.items.map(item=>item.place))].map(place=>[place.id,place])).values()],plan:{...current.value,quality:quality.value},variants:variants.value,presentation:presentation.value,savedAt:new Date().toISOString()}));}
const exportMessage=ref(''), exportingPdf=ref(false);
async function exportPdf(){
 if(exportingPdf.value)return;
 const snapshot=exportSnapshot(), names=Object.fromEntries(translatedNames);
 const zh=language.value==='zh';
 exportingPdf.value=true;
 exportMessage.value=zh?'正在准备 PDF…':'Preparing PDF…';
 try{
  const {itineraryPdf}=await import('../services/itineraryPdf.js');
  const file=await itineraryPdf(snapshot,{names,onProgress:(day,total)=>{
   exportMessage.value=zh?`正在导出第 ${day} / ${total} 天…`:`Exporting day ${day} of ${total}…`;
  }});
  downloadItinerary(file);
  exportMessage.value=zh?'PDF 已生成。':'PDF ready.';
 }catch{
  exportMessage.value='';
  operationError.value=zh?'PDF 导出失败，请重试。':'PDF export failed. Please try again.';
 }finally{
  exportingPdf.value=false;
 }
}
function persist(){try{saveHistory(exportSnapshot());}catch(error){operationError.value=error.message;}}
function changeHotel(hotel){if(props.readOnly)return;if(settings.value.hotelLocked){operationError.value=language.value==='zh'?'酒店已锁定，请先解锁。':'Unlock the hotel before changing it.';return;}if(!confirm(language.value==='zh'?'更换酒店并重新计算往返路线与行程？原历史快照不会覆盖。':'Change hotel and replan? Original history will remain unchanged.'))return;snapshot();settings.value={...settings.value,hotel,origin:hotel};archiveMode.value=false;const preservedDays=Object.fromEntries(current.value.days.filter(d=>d.events.some(e=>settings.value.lockedSlots?.[e.id])).map(d=>[d.date,d]));variants.value=generateItineraries(eligible.value,{...settings.value,preservedDays});showHotelPicker.value=false;persist();}
let autoSaved=false;function saveGenerated(){if(!autoSaved&&!props.restored&&!transportLoading.value){autoSaved=true;persist();}}
watch(transportLoading,saveGenerated);
onMounted(()=>{if(props.restored){presentation.value=props.restored.presentation||{};syncTrafficPaths();}saveGenerated();emit('snapshot',exportSnapshot());});
watch(()=>[current.value,settings.value,presentation.value],()=>emit('snapshot',exportSnapshot()),{deep:true});
defineExpose({exportSnapshot,persist});

</script>
<template><main class="trip-result travel-journal"><button class="text-button back-to-brief" @click="$emit('back')">← {{t('planner.back')}}</button>
<section class="journey-cover"><div class="journey-cover-copy"><span class="section-kicker">YOUR PERSONAL JOURNEY</span><h1 :lang="language==='zh'?'zh-CN':'en'"><template v-if="language==='zh'"><span class="cover-title-line">{{displayName}}，</span><span class="cover-title-line">{{settings.days===3?'三':settings.days}}日漫游。</span></template><template v-else>{{travelTitle}}</template></h1><p class="cover-dates">{{settings.date}} — {{current.days.at(-1)?.date}} · {{settings.days}} {{language==='zh'?'天':'DAYS'}}</p><p>{{settings.interests.map(i=>t('planner.interests.'+i)).join(' / ')}}</p><p v-if="coverQuote" class="journey-introduction destination-quote"><span :lang="coverQuote.lang">「{{coverQuote.text}}」</span><span v-if="coverQuote.translation" lang="zh-CN">译文：{{coverQuote.translation}}</span><a :href="coverQuote.source" target="_blank" rel="noopener noreferrer">—— {{coverQuote.author}}《{{coverQuote.work}}》</a></p><button class="primary explore-journey" @click="scrollToJourney">{{language==='zh'?'探索我的旅程':'Explore my journey'}} ↗</button></div><JourneyCover :destination="destination"/></section>
<section class="data-notice"><p v-if="archiveMode">{{language==='zh'?'正在查看原始快照；天气、交通与营业信息可能过期。编辑不会覆盖原记录。':'Viewing original snapshot. Weather, transport and hours may be outdated. Edits do not overwrite it.'}}</p><p v-if="editFeedback" role="status">{{editFeedback}}</p><FavoriteButton type="route" :data="{id:routeId,name:displayName,city:destination.city}" :snapshot="exportSnapshot"/><p v-if="settings.hotel">H · {{settings.hotel.name}} · {{settings.hotel.address}} <FavoriteButton type="hotel" :data="{...settings.hotel,destination}"/></p><button class="text-button" @click="showHotelPicker=!showHotelPicker">{{language==='zh'?'设置 / 修改酒店':'Set / change hotel'}}</button><PlacePicker :resolved-destination="destination" v-if="showHotelPicker" :city="destination.canonicalName||destination.city" kind="hotel" @choose="changeHotel"/><details v-if="current.included?.length"><summary>{{language==='zh'?'景区内游览建议':'Within-site suggestions'}}</summary><p v-for="child in current.included" :key="child.id">{{child.name}} · {{language==='zh'?'已纳入整体游览：':'Included within: '}}{{child.parentName}}</p></details><p v-for="r in current.unplacedRestaurants" :key="r.id">{{r.name}} · {{language==='zh'?r.reason:r.reasonEn}}</p></section><section class="journal-weather" aria-label="每日天气"><p v-for="forecast in weatherSummary" :key="forecast.date">{{forecast.date}} · {{t('weather.'+weatherKind(forecast.code))}} · {{forecast.high??'—'}}° / {{forecast.low??'—'}}°</p><p v-if="!weatherSummary.length">{{language==='zh'?'当前旅行日期暂无每日预报':'Daily forecast unavailable for these dates'}}</p></section>
<DayEditor v-if="dayEditor" :day="day" :days="current.days" :candidates="eligible.filter(p=>!['FOOD','CAFE','HOTEL'].includes(p.category) && p.planningEligible!==false)" :settings="settings" :destination="destination" @close="dayEditor=false" @confirm="saveDayDraft($event,editorBase)"/>
<ScheduleError v-if="scheduleError || operationError" :message="scheduleError || operationError" :heading="!scheduleError && operationError ? (language==='zh'?'操作未完成':'Action incomplete') : undefined" @close="scheduleError='';operationError=''"/>
<section v-if="cloudConfigured" class="cloud-actions" aria-label="云端旅行操作">
 <button v-if="!readOnly" class="outline" :disabled="cloudSaving" @click="$emit('save-cloud')">保存到云端</button>
 <span v-if="cloudSaveMessage" role="status">{{cloudSaveMessage}}</span>
 <button v-if="sharedTrip" class="text-button" @click="$emit('view-cloud')">查看我的旅行</button>
</section>
<SharedTripBar v-if="cloudConfigured&&sharedTrip" @fork="$emit('fork')"/>
<section class="trip-export" aria-label="行程导出">
 <button type="button" class="primary" :disabled="exportingPdf" @click="exportPdf">{{language==='zh'?'导出图文行程（PDF）':'Export illustrated itinerary (PDF)'}}</button>
 <p v-if="exportMessage" role="status">{{exportMessage}}</p>
</section>
<section id="journey-route" class="journey-route"><header class="journal-section-heading"><div><span class="section-kicker">YOUR JOURNEY</span><h2>{{language==='zh'?'旅行路线':'Your route'}}</h2></div><div v-if="eligible.length" class="trip-actions"><button v-if="settings.hotel" class="outline" :disabled="readOnly" @click="snapshot();settings={...settings,hotelLocked:!settings.hotelLocked}">{{settings.hotelLocked?'解锁酒店':'锁定酒店'}}</button><button class="primary" v-if="!readOnly" :disabled="replanning" @click="replan">{{t('planner.replan')}}</button></div></header>
<p v-if="places.some(p=>p.source==='opentripmap')" class="data-notice"><a href="https://opentripmap.com" target="_blank" rel="noopener">OpenTripMap · ODbL</a></p><p class="data-notice" v-if="pending.length">{{t('planner.pending')}} {{pending.join(' / ')}}</p>
<p v-if="places.some(p=>p.source==='openstreetmap')" class="data-notice"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors · ODbL</a></p><div class="trip-paces"><button v-for="plan in visiblePaces" :key="plan.id" :class="{selected:pace===plan.id}" :aria-pressed="pace===plan.id" @click="switchPace(plan.id)">{{t('planner.paces.'+plan.id)}}</button></div>

<details v-if="current.unplacedMust.length" class="data-notice" open><summary>{{t('planner.unplaced')}} {{current.unplacedMust.map(nameFor).join(' / ')}}</summary><p v-for="item in current.unplacedDetails" :key="item.id">{{item.name}} · {{item.attempts.map(a=>a.date+': '+a.conflicts.map(c=>c==='capacity'?(language==='zh'?'剩余时段不足，请增加天数或减少其他必去景点':'Insufficient remaining slots; add days or reduce other must-visits'):c==='missingPlace'?(language==='zh'?'地点数据无效，请重新选择':'Invalid place data; select again'):t('planner.conflicts.'+c)).join(', ')+(a.overflow?' +'+a.overflow+' min':'')).join(' / ')}}</p></details>
<nav class="trip-days"><button v-for="(d,i) in current.days" :key="d.day" :aria-pressed="dayIndex===i" :class="{selected:dayIndex===i}" @click="dayIndex=i;active=''">DAY {{String(d.day).padStart(2,'0')}}<small>{{d.date}}</small></button></nav>
<p v-if="additions" role="status">{{language==='zh'?'已补充餐饮候选，点击“重新生成”可纳入行程。':'Additional dining options are ready. Regenerate to include them.'}}</p>
<div class="day-layout"><section class="journey-timeline" :aria-label="language==='zh'?'每日时间线':'Daily timeline'"><div class="timeline-heading"><h3>{{t('planner.day',{n:day.day})}}<small v-if="day.theme"> · {{day.theme}}</small></h3><button v-if="!readOnly" type="button" class="outline" @click="openDayEditor">重排这一天</button><button class="text-button" :disabled="!history.length" @click="undo">↶ {{t('planner.undo')}}</button></div><div v-for="event in day.events" :key="event.id" :id="'stop-'+event.id" class="journey-stop" :class="{selected:active===event.id,support:event.kind!=='ACTIVITY','meal-stop':event.kind==='MEAL','meal-stop-with-image':event.kind==='MEAL'&&event.place}"><time>{{clock(event.start)}}<small v-if="event.duration">{{clock(event.end)}}</small></time><button v-if="event.place" type="button" class="stop-select" :aria-pressed="active===event.id" @click="active=event.id"><span class="stop-number">{{event.kind==='HOTEL'?'H':String(orderOf(event)).padStart(2,'0')}}</span><span><strong>{{title(event)}}</strong><small><template v-if="event.kind!=='HOTEL'">{{t('planner.stay',{n:event.duration})}}</template><template v-if="event.travel.minutes"> · {{legTime(event)}}</template></small><small v-if="event.kind==='MEAL'">{{event.mealType==='specified'?(language==='zh'?'用户指定餐厅':'Your selected restaurant'):(language==='zh'?'附近餐厅推荐 · 营业情况待核实':'Nearby restaurant · verify hours')}}</small><small v-if="event.place?.reservationRequired">{{language==='zh'?'需预约，未核实票额；节假日开放安排请查官网':'Reservation required; ticket availability and holiday hours unverified'}}</small><small v-if="event.internalMeals?.length">{{language==='zh'?'含景区内用餐与休息预留 · 餐厅待选择':'Includes on-site meal and rest allowance · restaurant not selected'}}</small></span></button><div v-else class="support-copy"><strong>{{title(event)}}</strong><small><template v-if="event.kind!=='HOTEL'">{{t('planner.stay',{n:event.duration})}}</template><template v-if="event.travel.minutes"> · {{legTime(event)}}</template></small><small v-if="event.foodCandidate?.near?.name">{{language==='zh'?'用餐范围：':'Dining area: '}}{{placeName(event.foodCandidate.near)}}{{language==='zh'?'附近':''}}</small></div><div v-if="event.kind==='MEAL'&&!readOnly" class="meal-stop-actions"><button class="text-button" @click="mealEditor=mealEditor===event.slot?null:event.slot">{{event.place?'换餐厅':'搜索或自定义餐厅'}}</button><button v-if="event.place" type="button" class="text-button" @click="renameMeal(event)">{{language==='zh'?'修改餐厅名称':'Rename restaurant'}}</button><button v-if="event.place" type="button" class="text-button" @click="replaceMeal(event.slot,null)">恢复预留用餐</button></div><PlacePicker v-if="event.kind==='MEAL'&&!readOnly&&mealEditor===event.slot" class="meal-stop-picker" :city="destination.displayName||destination.city" :resolved-destination="destination" kind="restaurant" @choose="replaceMeal(event.slot,$event)"/><ActivityImage v-if="event.place&&event.kind!=='HOTEL'" :place="present(event.place)" @retry="enrichDay(true,event.place.id,'photo')" @nearby="loadNearbyPhoto(event.place)"/></div></section><aside><UnifiedTripMap :key="destination.id+day.day" :destination="destination" :places="mapPlaces" :itinerary-route="transportPlaces" :active="active" :route-paths="routePaths" @select="select"/><p>{{t('planner.free',{n:day.free})}} · {{t('planner.estimatedWalking',{n:day.fatigue.walking})}} · {{t('planner.travel',{n:day.fatigue.travel})}}{{day.events.some(e=>e.travel?.minutes && e.travel.estimated)?(language==='zh'?'（含估算）':' (includes estimates)'):''}}</p><TripTransport :key="pace+'-'+dayIndex" :saved-routes="archiveMode ? settings.routes : undefined" :initial-mode="settings.transport||'transit'" :places="transportPlaces" :destination="destination" @paths="routePaths=$event"/></aside></div></section><section class="journal-places"><header class="journal-section-heading"><div><span class="section-kicker">PLACES ALONG THE WAY</span><h2>{{language==='zh'?'沿途风景':'Places along the way'}}</h2></div><div><span>DAY {{String(day.day).padStart(2,'0')}}</span><button class="text-button" v-if="!readOnly" @click="openDayEditor">＋ 添加景点</button></div></header><section class="daily-timeline"><div class="timeline-heading"><h2>{{t('planner.day',{n:day.day})}}</h2><button class="text-button" :disabled="!history.length" @click="undo">↶ {{t('planner.undo')}}</button></div><p v-if="notice" role="status">{{t(notice)}}</p><p v-if="!mealWindows(settings).length" class="data-notice">{{t('planner.noMealWindow')}}</p>
 <article v-for="event in photoEvents"  :key="event.id" :id="'event-'+event.id" class="trip-event" :class="{selected:active===event.id,'support-event':event.kind!=='ACTIVITY'}"><p class="event-time">{{clock(event.start)}} — {{clock(event.end)}}<span>{{t('planner.stay',{n:event.duration})}}</span></p><div class="event-body" @click="event.place&&(active=event.id)"><ActivityImage v-if="event.place&&event.kind!=='HOTEL'" :place="present(event.place)" @retry="enrichDay(true,event.place.id,'photo')" @nearby="loadNearbyPhoto(event.place)"/><div><small class="place-index">{{String(orderOf(event)).padStart(2,'0')}}<template v-if="event.kind==='ACTIVITY'&&durationProfile(event).type!=='unknown'"> / {{language==='zh'?durationProfile(event).label:durationProfile(event).en}}</template></small><h3>{{title(event)}}</h3><p v-if="event.place && title(event)!==event.place.name" class="original-name">{{event.place.name}}</p><p v-if="event.place?.address">{{event.place.address}}</p><OfficialHours v-if="event.kind==='ACTIVITY'&&event.place" :place="event.place" :city="destination.canonicalName||destination.displayName||destination.city" :date="day.date"/><a v-if="safeWebsite(present(event.place)?.website)" :href="safeWebsite(present(event.place)?.website)" target="_blank" rel="noopener noreferrer" @click.stop>{{t('global.website')}} ↗</a><FavoriteButton v-if="event.place" :type="event.kind==='MEAL'?'restaurant':'attraction'" :data="{...present(event.place),destination}"/><TouristReviews v-if="event.place" :place="present(event.place)" :destination="destination"/><PlaceDescription v-if="event.place" :place="present(event.place)"/><p>{{reason(event)}}</p><details v-if="event.kind==='ACTIVITY'" class="duration-reference"><summary>{{language==='zh'?'游览时间参考（估算）':'Visit duration (estimate)'}}<template v-if="durationProfile(event).type!=='unknown'"> · {{language==='zh'?durationProfile(event).label:durationProfile(event).en}}</template></summary><p>{{durationProfile(event).range[0]}}–{{durationProfile(event).range[2]}} min · {{language==='zh'?'按游览范围估算，不是官方规定时长；排队、内部交通及开放情况需核实。':'Estimated scope, not official duration; verify queues, internal travel and opening information.'}}</p><p v-if="event.internalBreaks">{{language==='zh'?'已包含现场简餐、休息与内部移动预留；不重复插入城市午餐，用餐设施需另行确认。':'Includes on-site meal, rest and internal travel allowances.'}}</p><p v-if="parentProfile(event.place)">{{language==='zh'?'可能属于大型园区内项目；请核实入园门票、预约和交通条件。':'Likely an attraction inside a larger site; verify park admission, reservations and access.'}}</p><a v-for="url in durationProfile(event).sources" :key="url" :href="url" target="_blank" rel="noopener">{{language==='zh'?'资料来源（核验类型与活动）':'Source (type and activities)'}} ↗</a><small v-if="durationProfile(event).reviewedAt"> · {{durationProfile(event).reviewedAt}}</small></details><p v-if="event.travel.minutes">↳ {{legTime(event)}}</p><small v-if="event.kind==='MEAL'&&!event.place">{{t('planner.unmatchedFood')}}</small></div></div></article>
</section></section></main></template>
<style scoped>
.trip-export{margin:12px 0}.trip-export p{margin:6px 0 0}
.trip-result{max-width:1400px;padding:30px 3%;margin:auto}.trip-heading{display:flex;justify-content:space-between;gap:20px;align-items:center;margin:22px 0}.trip-heading h1{font-size:34px;margin:10px 0}.trip-heading p{color:var(--text-secondary);font-size:13px}.trip-actions{display:flex;gap:10px}.data-notice{background:var(--primary-soft);padding:12px 16px;border-radius:8px;font-size:13px;line-height:1.7}.trip-paces{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:22px 0}.trip-paces button,.trip-days button{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:18px;text-align:left}.trip-paces button{padding:12px 8px;text-align:center}.trip-days small{display:block;margin-top:6px;font-size:12px;color:var(--text-secondary)}.trip-days{display:flex;gap:10px;overflow:auto;margin:22px 0}.trip-days button{flex-shrink:0;padding:12px 20px}.selected{border-color:var(--primary)!important;background:var(--primary-soft)!important}.day-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:26px;align-items:start;margin-top:24px}.day-layout aside{position:sticky;top:12px;min-width:0}.day-layout aside>p{font-size:12px;color:var(--text-secondary)}.day-layout :deep(.world-map){margin:0}.timeline-heading{display:flex;justify-content:space-between;align-items:center}.trip-event{border:1px solid var(--border);border-radius:14px;margin-bottom:18px;overflow:hidden;scroll-margin-top:15px}.event-time{padding:14px 16px;border-bottom:1px solid var(--border);margin:0;font-weight:600}.event-time span{float:right;color:var(--text-secondary);font-size:12px;font-weight:400}.event-body{display:flex;gap:16px;padding:16px;overflow-wrap:anywhere}.event-body h3{margin:6px 0;font-size:18px}.event-body p,.event-body small{font-size:12px;line-height:1.7;color:var(--text-secondary)}.event-controls{display:flex;gap:8px;padding:10px 14px;flex-wrap:wrap;border-top:1px solid var(--border)}.event-controls button{padding:6px;font-size:12px}.support-event{background:var(--primary-soft)}@media(max-width:760px){.day-layout{grid-template-columns:1fr}.day-layout aside{position:static}.trip-heading{flex-direction:column;align-items:start}.trip-heading h1{font-size:26px}.trip-paces{gap:6px}.trip-paces button{padding:12px 8px}.event-time span{float:none;display:block;margin-top:5px}.event-body{gap:10px}}
</style>
<style scoped src="./tripJournal.css"></style>
