<script setup>
import {ref,computed,watch,onBeforeUnmount} from 'vue';
import {placeName} from '../utils/globalLabels';
import {t,language} from '../i18n';
import {routeKey} from '../planner/travel';
import {getTransportOptions} from '../services/transportService';
import {transitUrl} from '../utils/transit';
import TransportRoutes from './TransportRoutes.vue';
const emit=defineEmits(['paths']);
const props=defineProps({places:Array,destination:Object,initialMode:String,savedRoutes:Object});
const legs=ref([]),loading=ref(false),planned=ref(false),mode=ref(props.initialMode==='walking'?'walking':'transit');
let version=0;
watch(legs,()=>emit('paths',legs.value.flatMap(l=>l.options?.[l.chosen||0]?.segments||[]).filter(s=>s.path?.length>=2)),{deep:true});
function savedLeg(from,to){
 const route=props.savedRoutes?.[routeKey(from,to,mode.value)];
 if(!route || route.mode!==mode.value || !Number.isFinite(route.seconds) ||
    !Number.isFinite(route.meters) || !route.segments?.some(segment=>segment?.path?.length>=2))return null;
 return {from,to,requestedMode:mode.value,options:[route],chosen:0};
}
function restore(){
 ++version;
 loading.value=false;
 if(legs.value.length)legs.value=[];
 planned.value=false;
 if(!props.savedRoutes || props.destination.countryCode!=='CN' || props.places.length<2)return;
 const saved=props.places.slice(1).map((to,i)=>savedLeg(props.places[i],to));
 // Keep partial paths on the map. Query missing legs only on user request.
 if(saved.every(Boolean)){
  legs.value=saved;
  planned.value=true;
 }
}
onBeforeUnmount(()=>{++version;});
async function query(retry=false){
 const token=++version;
 loading.value=true;
 planned.value=true;
 legs.value=[];
 for(let i=1;i<props.places.length;i++){
  const from=props.places[i-1],to=props.places[i];
  const saved=!retry && savedLeg(from,to);
  if(saved){
   legs.value.push(saved);
   continue;
  }
  try{
   const data=await getTransportOptions(from,to,props.destination.displayName,mode.value);
   if(token!==version)return;
   legs.value.push({...data,from,to,requestedMode:mode.value,chosen:0});
  }catch{
   if(token!==version)return;
   legs.value.push({from,to,options:[],transitStatus:'error',chosen:0});
  }
 }
 if(token===version){
  loading.value=false;
 }
}
watch(()=>props.places.map(p=>[p.id,p.latitude,p.longitude].join(',')).join('|'),restore,{immediate:true});
watch(mode,()=>query());
</script>
<template><section v-if="places.length>1"><template v-if="destination.countryCode==='CN'"><button class="outline" :disabled="loading" @click="query()">{{t('planner.queryTransport')}}</button><TransportRoutes v-if="planned" :legs="legs" :loading="loading" :planned="planned" v-model:mode="mode" @retry="query(true)" @choose="(i,n)=>legs[i].chosen=n"/></template><template v-else><h3>{{t('planner.externalTransit')}}</h3><p>{{t('planner.externalTransitNote')}}</p><a v-for="(place,i) in places.slice(1)" :key="place.id" :href="transitUrl(places[i],place,language)" target="_blank" rel="noopener noreferrer">{{i+1}} → {{i+2}} · {{placeName(places[i])}} → {{placeName(place)}} ↗</a></template></section></template>
<style scoped>section{margin-top:18px;padding:16px;border:1px solid var(--border);border-radius:12px}p,a{font-size:12px;line-height:1.7}a{display:block;margin-top:8px;overflow-wrap:anywhere}</style>
