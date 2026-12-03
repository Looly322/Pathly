<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import {language} from '../i18n';
import {weatherCoordinates} from '../services/weatherService';
import {destinations} from '../data/homeEditorial.js';
import photography from '../data/destinationPhotography.json';
const props=defineProps({destination:Object});
const credits=ref([]);
fetch('/images/home/credits.json').then(response=>response.ok?response.json():[]).then(data=>{credits.value=data;}).catch(()=>{});
const localCover=computed(()=>{
 const p=props.destination;
 const normalize=name=>String(name||'').trim().toLowerCase().replace(/市$/,'');
 const names=[p.city?.name,p.city,p.displayName,p.canonicalName].map(normalize);
 const city=destinations.find(d=>(d.queryEn.split(', ')[1]===p.countryCode||(d.id==='bali'&&p.countryCode==='ID'))&&[d.zh,d.en].some(name=>names.includes(normalize(name))));
 const path='/images/home/'+(city?photography[city.id].postcardImage:'bright-moraine')+'.webp';
 return {path,credit:credits.value.find(item=>item.asset===path),destination:Boolean(city)};
});
const photo=ref(null),status=ref('loading'),fallback=ref(false);let controller,version=0,timer;
watch(()=>[props.destination.id,props.destination.latitude,props.destination.longitude].join('|'),async()=>{
 const run=++version;controller?.abort();controller=new AbortController();clearTimeout(timer);timer=setTimeout(()=>controller.abort(),25000);
 photo.value=null;status.value='loading';fallback.value=false;
 try{const p=props.destination;const r=await fetch('/api/commons-image?'+new URLSearchParams({...weatherCoordinates(p),name:p.canonicalName||p.displayName||p.city,kind:'city',country:p.country||'',wikidata:p.wikidata||''}),{signal:controller.signal});if(!r.ok)throw Error();const data=await r.json();if(run!==version)return;photo.value=data.photo||null;status.value=photo.value?'loading':'missing';clearTimeout(timer);if(photo.value)timer=setTimeout(failed,15000);}catch{if(run===version)status.value='missing';}finally{if(run===version&&!photo.value)clearTimeout(timer);}
},{immediate:true});
function loaded(){clearTimeout(timer);status.value='ready';}
function failed(){clearTimeout(timer);if(photo.value?.fallbackUrl&&!fallback.value){fallback.value=true;timer=setTimeout(failed,12000);}else status.value='missing';}
onBeforeUnmount(()=>{++version;controller?.abort();clearTimeout(timer);});
</script>
<template><figure class="journey-cover-photo"><div class="cover-frame"><img v-if="photo&&status!=='missing'" :src="fallback?photo.fallbackUrl:photo.url" :alt="destination.displayName||destination.city" fetchpriority="high" decoding="async" @load="loaded" @error="failed"/><img v-if="status!=='ready'" class="local-cover" :src="localCover.path" :alt="localCover.destination?(destination.displayName||destination.city):(language==='zh'?'旅行封面配图':'Travel cover illustration')"/></div><figcaption v-if="photo&&status==='ready'"><span>{{language==='zh'?'目的地影像':'Destination portrait'}}</span><a :href="photo.page" target="_blank" rel="noopener noreferrer">{{photo.author}} · {{photo.license}} ↗</a></figcaption><figcaption v-else><span>{{localCover.destination?(language==='zh'?'目的地影像':'Destination portrait'):(language==='zh'?'旅行封面配图':'Travel cover illustration')}}</span><a v-if="localCover.credit" :href="localCover.credit.source" target="_blank" rel="noopener noreferrer">{{localCover.credit.author}} · {{localCover.credit.license}} ↗</a></figcaption></figure></template>
<style scoped>
.journey-cover-photo{margin:0;min-width:0}.cover-frame{position:relative;aspect-ratio:1.32;background:#e9e7dc;overflow:hidden}.cover-frame>img{width:100%;height:100%;object-fit:cover;display:block}.cover-frame>img.local-cover{position:absolute;inset:0}.journey-cover-photo figcaption{display:flex;justify-content:space-between;gap:16px;font-size:10px;line-height:1.6;margin-top:12px;color:#657468}.journey-cover-photo a{color:inherit;text-align:right;max-width:75%}
</style>
