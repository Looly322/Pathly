<script setup>
import {loadPersonal} from './services/personalCloud.js';
import {normalizePace} from './data/travelPace.js';
import {normalizeInterests,normalizePreferences} from './data/travelInterests.js';
import CloudAccount from './components/CloudAccount.vue';
import AccountView from './views/AccountView.vue';
import PlaceSearchPanel from './components/PlaceSearchPanel.vue';
import {user as cloudUser} from './vendor/cairn/auth.js';
import {shared,openShared,stopShared,createShared,saveShared,markSharedEdited,receiveSharedSnapshot,currentDraft,cloudMessage} from './collaboration/session.js';
import {tripDraft,updateDraft,newDraft} from './state/tripDraft';
import LibraryView from './views/LibraryView.vue';
import {dedupePlaces,matchWish} from './planner/identity';
import {ref,computed,watch,nextTick,onBeforeUnmount} from 'vue';
import {getWeather} from './services/weatherService';
import {searchErrorKey} from './services/apiClient';
import {t,language} from './i18n';
import BrandLogo from './components/BrandLogo.vue';
import LanguageSelector from './components/LanguageSelector.vue';
import ThemeSelector from './components/ThemeSelector.vue';
import HomeView from './views/HomeView.vue';
import ScheduleError from './components/ScheduleError.vue';
import TripResultView from './views/TripResultView.vue';
import {planWithTourismResearch,tourismFailureMessage} from './services/tourismPlanning.js';
import UnifiedTripMap from './components/UnifiedTripMap.vue';
import {resolveDestinations} from './providers/destinationResolver';
import {mapPlaceName} from './utils/mapStyle.js';
import {translatePlaces} from './services/placeTranslation.js';
import {getCandidatePlaces} from './providers/placeProvider';
import {normalizePlace} from './planner/place';
import {haversineDistance} from './utils/geo';
const page=ref('home'),settings=ref(JSON.parse(JSON.stringify(tripDraft))),selectedCity=ref(tripDraft.selectedCity),destination=ref(null),candidates=ref([]),places=ref([]),busy=ref(false),error=ref(''),limited=ref(false),pending=ref([]),must=ref([]),active=ref(''),pickNotice=ref(false);
const headerEntered=ref(false),accountControl=ref(null);
function openAccount(){returnPage.value=page.value==='result'?'result':'home';page.value='account';window.scrollTo(0,0);}
const cloudTripId=ref(null),cloudError=ref('');
const cloudSaving=ref(false),cloudSaveMessage=ref('');
let pendingCloudSave=null;
const restored=ref(null),latestSnapshot=ref(null),resultKey=ref(0),returnPage=ref('home');
let version=0,action='generate';
const reviewedVariants=ref(null),generationMessage=ref(''),generationStage=ref('');
const destinationName=city=>language.value==='zh'?city.displayName:city.canonicalName;
function changeCity(value){
 const normalize=city=>city.trim().toLocaleLowerCase();
 const changed=normalize(value)!==normalize(tripDraft.selectedCity||'');
 const next={...tripDraft,selectedCity:value};
 if(changed){
  cancel();
  for(const key of ['origin','routes','weather','lockedSlots','hotelLocked','preservedDays'])next[key]=null;
  Object.assign(next,{hotel:null,restaurants:[],wishlist:[],mustPlaces:[],mustIds:[],visitPreferences:{}});
  destination.value=null;places.value=[];must.value=[];pending.value=[];active.value='';
  error.value='';generationMessage.value='';limited.value=false;pickNotice.value=false;
  latestSnapshot.value=null;restored.value=null;
  settings.value=next;
 }
 if(value!==tripDraft.selectedCity)updateDraft(next);
 selectedCity.value=value;
}
function cancel(){++version;busy.value=false;candidates.value=[];}
async function begin(form,intent='generate'){stopShared();cloudTripId.value=null;
 if(busy.value)return;
 reviewedVariants.value=null;generationMessage.value='';
 restored.value=null;resultKey.value++;action=intent;updateDraft(form);settings.value=form;selectedCity.value=form.selectedCity;must.value=form.mustPlaces||[];busy.value=true;error.value='';
 const token=++version;
 generationStage.value='destination';
 const started=performance.now();
 try{
  const found=await resolveDestinations(form.selectedCity);
  console.debug('Pathly performance',{phase:'destination',ms:Math.round(performance.now()-started)});
  if(token!==version)return;
  if(found.length===1)await choose(found[0],token);else candidates.value=found;
 }catch(e){if(token===version)error.value=searchErrorKey(e,'planner.resolveFailed');}
 finally{if(token===version)busy.value=false;}
}
async function choose(city,token=version){
 candidates.value=[];busy.value=true;error.value='';destination.value=city;
 try{
  const weatherJob=getWeather(city).catch(()=>null);
  // 地点来自另一城市时不继承坐标约束；名字仍作为待匹配要求。
  const previousMust=must.value;must.value=must.value.filter(p=>(!p.countryCode||p.countryCode===city.countryCode)&&haversineDistance(p,city)<100);
  pending.value=previousMust.filter(p=>!must.value.includes(p)).map(p=>p.name+(language.value==='zh'?'（与目的地距离过远或国家不符，请在地图重新选择）':' (outside destination area; select again on the map)'));
  if(action!=='map'){
   const result=await planWithTourismResearch(city,{...settings.value,mustPlaces:must.value,mustIds:must.value.map(p=>p.id)},
    {trace:'generate-'+crypto.randomUUID(),isCurrent:()=>token===version,weather:weatherJob,previous:places.value,onStage:stage=>{if(token===version)generationStage.value=stage;}});
   if(!result||token!==version)return;
   must.value=result.must;places.value=result.places;settings.value=result.settings;reviewedVariants.value=result.variants;
   pending.value.push(...result.unresolved);
   const rendering=performance.now();page.value='result';window.scrollTo(0,0);
   nextTick(()=>requestAnimationFrame(()=>console.debug('Pathly performance',{phase:'render',ms:Math.round(performance.now()-rendering)})));
   return;
  }
  const data=await getCandidatePlaces({...settings.value,manualSelection:true},city);
  if(token!==version)return;
  places.value=dedupePlaces([...data.places,...must.value],must.value.map(p=>p.id));limited.value=data.limited;
  for(const name of settings.value.wishlist){
   const hits=matchWish(places.value,name);
   if(hits.length===1&&!must.value.some(p=>p.id===hits[0].id))must.value.push(hits[0]);else if(hits.length!==1)pending.value.push(name);
  }
  settings.value={...settings.value,weather:await weatherJob,mustIds:must.value.map(p=>p.id),mustPlaces:must.value};
  if(token!==version)return;
  void translatePlaces(places.value,city);
  page.value='must';window.scrollTo(0,0);
  data.supplement?.then(extra=>{if(token===version&&destination.value.id===city.id&&extra.length)places.value=[...new Map([...places.value,...extra].map(p=>[p.id,p])).values()];});
}catch(e){
 if(token===version){
  if(e.message?.startsWith('TOURISM_')){generationMessage.value=tourismFailureMessage(e,language.value);return;}
  const reason=searchErrorKey(e);
  console.debug('Pathly place lookup failed',reason);
  error.value=reason.startsWith('planner.geoapify')?'planner.loadFailed':reason;
 }
}
 finally{if(token===version)busy.value=false;}
}
function syncMust(){settings.value={...settings.value,mustPlaces:must.value,mustIds:must.value.map(p=>p.id)};updateDraft({...tripDraft,mustPlaces:must.value});}
function previewMust(raw){const p=normalizePlace(raw,destination.value);if(!places.value.some(v=>v.id===p.id))places.value.push(p);active.value=p.id;}
function addMust(raw){const p=normalizePlace(raw,destination.value);if(!places.value.some(v=>v.id===p.id))places.value.push(p);if(!must.value.some(v=>v.id===p.id))must.value.push(p);active.value=p.id;syncMust();}
function toggleMust(p){if(must.value.some(v=>v.id===p.id))must.value=must.value.filter(v=>v.id!==p.id);else addMust(p);syncMust();}
function mapPick(point){const found=places.value.filter(p=>haversineDistance(p,point)<.25).sort((a,b)=>haversineDistance(a,point)-haversineDistance(b,point));if(found.length){active.value=found[0].id;document.getElementById('must-'+found[0].id)?.scrollIntoView({behavior:'smooth',block:'center'});}pickNotice.value=!found.length;}
function back(){stopShared();cloudTripId.value=null;cancel();if(page.value==='result'&&latestSnapshot.value){settings.value=latestSnapshot.value.settings;must.value=settings.value.mustPlaces||[];}settings.value={...settings.value,mustPlaces:must.value};updateDraft(settings.value);page.value='home';window.scrollTo(0,0);}
function openLibrary(kind){returnPage.value=page.value==='result'?'result':'home';page.value=kind;window.scrollTo(0,0);}
function openSnapshot(value,copy=false,fromCloud=false){if(!fromCloud){stopShared();cloudTripId.value=null;}const snap=JSON.parse(JSON.stringify(value));const {party,people,budget,...savedSettings}=snap.settings;snap.plan.id=normalizePace(snap.plan.id||savedSettings.pace);snap.settings={...savedSettings,pace:snap.plan.id,interests:normalizeInterests(savedSettings.interests)};if(copy)snap.routeId=crypto.randomUUID();restored.value=snap;latestSnapshot.value=snap;settings.value=snap.settings;destination.value=snap.destination;places.value=snap.places;must.value=snap.settings.mustPlaces||[];selectedCity.value=snap.destination.city;pending.value=[];resultKey.value++;page.value='result';window.scrollTo(0,0);}
function leaveLibrary(){if(returnPage.value==='result'&&latestSnapshot.value)openSnapshot(latestSnapshot.value,false,Boolean(cloudTripId.value));else page.value='home';}
function addFavorite(entry){const p=entry.data;if(!settings.value||!destination.value){settings.value={selectedCity:p.city,hotel:null,restaurants:[],mustPlaces:[],wishlist:[]};selectedCity.value=p.city;}else if((p.countryCode&&destination.value.countryCode!==p.countryCode)||haversineDistance(p,destination.value)>100){alert(language.value==='zh'?'请先创建同一目的地的旅行计划。':'Create a trip for this destination first.');return;}
 if(entry.type==='hotel')settings.value={...settings.value,hotel:p};else if(entry.type==='restaurant')settings.value={...settings.value,restaurants:dedupePlaces([...(settings.value.restaurants||[]),p])};else{must.value=dedupePlaces([...(settings.value.mustPlaces||[]),p]);settings.value={...settings.value,mustPlaces:must.value};}
 updateDraft(settings.value);page.value='home';restored.value=null;setTimeout(()=>document.getElementById('trip-planner')?.scrollIntoView(),0);
}
function receiveSnapshot(value){receiveSharedSnapshot(value);latestSnapshot.value=value;if(value.settings.visitPreferences)updateDraft({...tripDraft,visitPreferences:value.settings.visitPreferences});}
function exitTrip(){stopShared();cloudTripId.value=null;cancel();newDraft();settings.value=JSON.parse(JSON.stringify(tripDraft));selectedCity.value='';destination.value=null;places.value=[];must.value=[];pending.value=[];active.value='';error.value='';latestSnapshot.value=null;restored.value=null;limited.value=false;pickNotice.value=false;resultKey.value++;page.value='home';window.scrollTo(0,0);}
async function startNew(){if(!confirm(language.value==='zh'?'新建旅行草稿？历史和收藏将保留。':'Start a new draft? History and favorites will remain.'))return;exitTrip();
 const owner=cloudUser.value?.id;if(!owner)return;
 const baseline=JSON.stringify(tripDraft);
 try{const saved=(await loadPersonal('preferences')).find(row=>row.id==='default'&&!row.deleted);
 if(saved&&cloudUser.value?.id===owner&&baseline===JSON.stringify(tripDraft))updateDraft({...tripDraft,...normalizePreferences(saved.payload),interestsChosen:true});
 }catch{/* A new draft remains usable during a cloud outage. */}
}
async function loadCloudTrip(id){cloudError.value='';try{await openShared(id,snapshot=>{cloudTripId.value=id;openSnapshot(snapshot,false,true);});}catch(e){cloudError.value=cloudMessage(e);}}
async function saveCloudTrip(){
 if(!latestSnapshot.value||page.value!=='result'||cloudSaving.value||shared.saving)return;
 if(!cloudUser.value){pendingCloudSave=resultKey.value;cloudSaveMessage.value='请先登录，登录后将继续保存这份行程。';await accountControl.value.show();return;}
 const key=resultKey.value,owner=cloudUser.value.id;
 cloudSaving.value=true;cloudSaveMessage.value='';
 try{
  if(cloudTripId.value){
   if(shared.id!==cloudTripId.value){
    const snapshot=latestSnapshot.value;
    await openShared(cloudTripId.value,value=>{if(!cloudSaving.value)openSnapshot(value,false,true);});
    if(key!==resultKey.value||owner!==cloudUser.value?.id)return;
    markSharedEdited();receiveSharedSnapshot(snapshot);
   }
   if(!await saveShared())throw Error(shared.error||'SAVE_UNAVAILABLE');
  }else{
   const savedSnapshot=latestSnapshot.value;
   const doc=await createShared(savedSnapshot);
   if(key!==resultKey.value||owner!==cloudUser.value?.id)return;
   cloudTripId.value=doc.trip_id;
   await openShared(doc.trip_id,value=>{if(!cloudSaving.value)openSnapshot(value,false,true);});
   if(key!==resultKey.value||owner!==cloudUser.value?.id)return;
   if(shared.id!==doc.trip_id)throw Error('SAVE_UNAVAILABLE');
   if(savedSnapshot!==latestSnapshot.value){markSharedEdited();receiveSharedSnapshot(latestSnapshot.value);}
  }
  if(key===resultKey.value)cloudSaveMessage.value='已保存到我的旅行';
 }catch(e){if(key===resultKey.value)cloudError.value=shared.error||(language.value==='zh'?'保存失败，当前行程仍保留，请重试。':'Save failed. Your itinerary is still available. Try again.');}
 finally{cloudSaving.value=false;}
}
watch(resultKey,()=>{pendingCloudSave=null;cloudSaveMessage.value='';},{flush:'sync'});
function accountAfterLogin(){
 if(page.value==='result'&&pendingCloudSave===resultKey.value){
  pendingCloudSave=null;void saveCloudTrip();
 }else openAccount();
}
async function forkShared(){const snapshot=currentDraft();if(!snapshot)return;cloudError.value='';try{const doc=await createShared(snapshot);await loadCloudTrip(doc.trip_id);}catch(e){cloudError.value=cloudMessage(e);}}
watch(cloudUser,(next,previous)=>{if(next?.id!==previous?.id&&cloudTripId.value)exitTrip();});
// Existing app uses conditional views, not Vue Router. Record these transitions natively.
let navigating=false;
window.history.replaceState({...window.history.state,pathlyPage:'home'},'');
watch(page,value=>{if(!navigating)window.history.pushState({...window.history.state,pathlyPage:value},'');},{flush:'sync'});
function browserNavigate(event){cancel();navigating=true;const target=event.state?.pathlyPage||'home';if(target==='must'&&destination.value&&places.value.length)page.value='must';else if(target==='result'&&latestSnapshot.value)openSnapshot(latestSnapshot.value);else page.value=['history','favorites','account'].includes(target)?target:'home';navigating=false;}
window.addEventListener('popstate',browserNavigate);onBeforeUnmount(()=>window.removeEventListener('popstate',browserNavigate));
</script>
<template><header class="site-header" @animationend="headerEntered=true" @focusin="headerEntered=true" :class="{'home-header':page==='home','nav-ready':headerEntered}"><div class="header-brand"><BrandLogo/><span>{{t('subtitle')}}</span></div><nav v-if="page==='home'" class="home-nav" :aria-label="language==='zh'?'首页导航':'Home navigation'"><a href="#travel-interests">{{language==='zh'?'寻找灵感':'Inspiration'}}</a><a href="#travel-destinations">{{language==='zh'?'探索目的地':'Destinations'}}</a><a href="#trip-planner">{{language==='zh'?'规划旅程':'Plan a journey'}} ↗</a></nav><div class="header-controls"><button v-if="page!=='home'||tripDraft.selectedCity" class="text-button" @click="exitTrip">{{language==='zh'?'退出旅行，返回首页':'Exit trip · Home'}}</button><button class="text-button" @click="startNew">{{language==='zh'?'新建计划':'New trip'}}</button><button v-if="!cloudUser" class="text-button" @click="openAccount">个人中心</button><CloudAccount ref="accountControl" @account="accountAfterLogin" @open="loadCloudTrip"/><LanguageSelector/><ThemeSelector/></div></header>
<ScheduleError v-if="cloudError" :message="cloudError" :heading="language==='zh'?'云端操作未完成':'Cloud action incomplete'" @close="cloudError=''"/>
<AccountView v-if="page==='account'" @back="leaveLibrary" @new="startNew" @open="openSnapshot" @cloud="loadCloudTrip" @add="addFavorite" @login="accountControl.show()"/>
<HomeView v-if="page==='home'" :initial="settings" :selected-city="selectedCity" :busy="busy" :progress="generationStage" @generate="begin($event)" @open-map="begin($event,'map')" @cancel="cancel" @update:selected-city="changeCity"/>
<ScheduleError v-if="error || generationMessage" :message="generationMessage || t(error)" @close="error='';generationMessage=''"/>
<div v-if="candidates.length" class="destination-overlay" role="dialog" aria-modal="true" :aria-label="t('planner.chooseCity')"><section><h2>{{t('planner.chooseCity')}}</h2><p>{{t('planner.chooseHint')}}</p><button class="outline city-option" v-for="city in candidates" :key="city.id" @click="choose(city)">{{destinationName(city)}} · {{city.country}} · {{city.region}}</button><button class="text-button" @click="cancel">{{t('planner.close')}}</button></section></div>
<main v-if="page==='must'" class="must-page"><div class="must-heading"><div><h1>{{t('planner.pickTitle')}}</h1><p>{{t('planner.pickHint')}}</p></div><button class="primary" @click="back">{{t('planner.done')}}</button></div><p v-if="limited" class="data-notice">{{t('planner.snapshot')}}</p><p v-if="places.some(p=>p.source==='openstreetmap')"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors · ODbL</a></p><div class="must-layout"><UnifiedTripMap :destination="destination" :places="places" :active="active" selecting @select="active=$event" @add="addMust" @pick="mapPick"/><section><PlaceSearchPanel v-if="destination.countryCode==='CN'" :city="destination.displayName" :city-code="destination.adcode" :enabled="!busy" :selected-places="must" :wishlist="settings.wishlist" @view="previewMust" @add="addMust"/><p v-if="pickNotice">{{t('planner.noNearby')}}</p><h2>{{t('planner.candidate')}}</h2><article v-for="place in places" :key="place.id" :id="'must-'+place.id" :class="{selected:active===place.id}"><strong>{{mapPlaceName(place,language)}}</strong><p>{{place.address}}</p><small v-if="place.isOutskirts">{{t('planner.outskirts')}}</small><button class="outline" @click="toggleMust(place)">{{t(must.some(p=>p.id===place.id)?'planner.mustAdded':'planner.add')}}</button></article></section></div></main>
<LibraryView v-if="['history','favorites'].includes(page)" :key="page" :kind="page" @back="leaveLibrary" @open="openSnapshot" @add="addFavorite"/><TripResultView :initial-variants="reviewedVariants" :shared-trip="Boolean(cloudTripId)" :read-only="Boolean(cloudTripId)&&!['owner','editor'].includes(shared.role)" @edited="markSharedEdited" @save-cloud="saveCloudTrip" @view-cloud="openAccount()" :cloud-saving="cloudSaving||shared.saving" :cloud-save-message="cloudSaveMessage" @fork="forkShared" :key="resultKey" :restored="restored" @snapshot="receiveSnapshot" v-if="page==='result'" :settings="settings" :destination="destination" :places="places" :pending="pending" @back="back"/>
<footer class="site-footer"><span>© {{new Date().getFullYear()}} Pathly</span><span>{{t('saved')}}</span></footer></template>
<style>.destination-overlay{position:fixed;inset:0;z-index:2000;background:#0005;display:grid;place-items:center;padding:20px}.destination-overlay>section{background:var(--surface);padding:24px;border-radius:18px;max-width:650px;max-height:85vh;overflow:auto}.city-option{display:block;width:100%;text-align:left;margin:8px 0}.must-page{max-width:1400px;margin:auto;padding:30px 3%}.must-heading{display:flex;justify-content:space-between;align-items:center;gap:20px}.must-layout{display:grid;grid-template-columns:1fr 1fr;gap:24px}.must-layout article{padding:16px;border:1px solid var(--border);border-radius:12px;margin-bottom:12px}.must-layout article.selected{border-color:var(--primary);background:var(--primary-soft)}.must-layout p{color:var(--text-secondary);font-size:13px}.data-notice{font-size:13px;color:var(--text-secondary);line-height:1.7}@media(max-width:760px){.must-layout{grid-template-columns:1fr}.must-heading{flex-direction:column;align-items:start}}</style>

<style>.site-header.home-header{position:absolute;z-index:20;top:0;left:0;width:100%;height:100px;min-height:0;padding:0 5vw;border-bottom:1px solid #ffffff30;background:transparent;color:white}.home-header .header-brand>span:not(.brand){display:none}.home-header .brand{color:white}.home-header .home-nav{display:flex;gap:32px;margin-left:auto;margin-right:45px}.home-nav a{color:white;text-decoration:none;font-size:12px;letter-spacing:.06em}.home-header .header-controls{gap:20px}.home-header .language button{color:#fff9}.home-header .language button.active{color:white}.home-header .theme-trigger{color:white}.home-header .theme-popover{color:var(--text-primary)}@media(max-width:850px){.home-header .home-nav{gap:18px;margin-right:25px}.home-nav a{font-size:11px}}@media(max-width:700px){.site-header.home-header{height:82px;padding:0 6vw;flex-wrap:nowrap}.home-header .home-nav{display:none}.home-header .header-controls{margin-left:auto;gap:10px}.home-header .brand{font-size:26px}} </style>
<style>.home-header .brand svg,.home-header .brand-dot{color:#e5f1db}.home-header .language .active{color:#fff}.home-header .language span{color:#fff7}</style>

<style>
.site-header.home-header{animation:home-nav-enter .7s cubic-bezier(.22,1,.36,1) .8s both}
.site-header.home-header:focus-within{animation:none}
@keyframes home-nav-enter{from{opacity:0;transform:translateY(25px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.site-header.home-header{animation:none}}
</style>
<style>@media(max-width:700px){.header-controls>.text-button{font-size:11px;padding:3px;min-width:0}.site-header .header-controls{gap:3px;flex-wrap:wrap}.home-header .header-brand{flex-shrink:0}.site-header.home-header .brand{font-size:22px}}</style>

<style>.site-header.home-header.nav-ready{animation:none}</style>
