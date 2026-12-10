import {lowValueAutomaticPlace,requestedPlace} from '../planner/attractionEligibility.js';
import {researchNames,researchedPlaces} from '../data/destinationResearch.js';
import {matchWish} from '../planner/identity.js';
import {apiJson} from '../services/apiClient.js';
import {normalizePlace,validPlace} from '../planner/place.js';
import {searchPlaces} from '../services/placeService.js';
import {resolveMapCity} from '../services/cityService.js';
const queries={CULTURE:['','140100'],FOOD:['','050100'],NATURE:['公园','风景名胜'],SHOPPING:['传统市场','购物服务'],ART:['美术馆','科教文化服务'],CITY_WALK:['历史街区','风景名胜'],ENTERTAINMENT:['剧场','科教文化服务'],NIGHTLIFE:['夜景','风景名胜'],FAMILY:['动物园','风景名胜']};
// PlaceProvider 契约：search({destination,interests,wishlist}) -> {places,warnings}。
// 规划器不导入任何地图 SDK 或提供方。未来提供方实现相同方法即可注册。
export const AmapPlaceProvider={
  async search({destination,interests=[],wishlist=[],days=3,manualSelection=false,recommendationNames=[],party}) {
    const city=await resolveMapCity(destination.displayName||destination.city);
    const all=new Map(), warnings=[];
    const pageCount=Math.min(3,Math.max(1,Math.ceil(Number(days)/2)));
    const categories=[['','风景名胜'],['','110200'],...interests.filter(i=>i!=='FOOD').map(i=>queries[i]).filter(Boolean),...(party==='family'?[['主题乐园',''],['动物园','风景名胜']]:[]),...(interests.includes('ENTERTAINMENT')?[['非遗体验',''],['地方演艺','']]:[]),...(interests.includes('FOOD')?[queries.FOOD]:[])];
    const requests=[...wishlist.slice(0,8).map(name=>[name,'',1]),...(!manualSelection?[...new Set([...researchNames(destination),...recommendationNames.slice(0,6)])].slice(0,8).map(name=>[name,'',1]):[]),...categories.flatMap(q=>Array.from({length:pageCount},(_,i)=>[...q,i+1]))];
    const deadline=Date.now()+35000;let count=0;
    for(const [keyword,type,pageIndex] of new Map(requests.map(q=>[q.join('|'),q])).values()) {
      if(++count>16||Date.now()>deadline){warnings.push('CANDIDATE_SEARCH_BUDGET');break;}
      try {
        await new Promise(resolve=>setTimeout(resolve,400));
        const hits=await searchPlaces(city.name,keyword,{cityCode:city.adcode,type,pageSize:20,pageIndex,timeout:Math.min(7000,Math.max(1000,deadline-Date.now()))});
        for(const [rank,p] of hits.entries()){
          if(/停车场|售票处|公共厕所|检票|出入口|景区.*入口|遗址公园.*门$|颐和园[-·].*门广场|管理处|卫生间|地铁站|公交站|存包处|游客中心|观众服务中心|综合服务窗口/.test(p.name)) continue;
          const normalized=normalizePlace(p,destination);
          // Provider relevance order, not a fabricated rating or visitor count.
          normalized.discoveryRank=Math.min((pageIndex-1)*20+rank,all.get(p.id)?.discoveryRank??Infinity);
          all.set(p.id,normalized);
        }
      } catch {warnings.push(keyword||type);}
    }
    if(!all.size) throw new Error('NO_PLACE_DATA');
    return {places:[...all.values()].filter(p=>p.planningEligible!==false),warnings,limited:false};
  }
};
export const CurrentOverseasProvider={
  async search({destination,interests=[],days=3}) {
    // 快照只是缓存来源，不能成为未覆盖城市的入口限制。
    let places=[];
    try{
      const r=await fetch('/api/current-places?'+new URLSearchParams({latitude:destination.latitude,longitude:destination.longitude,countryCode:destination.countryCode,radius:50000}),{signal:AbortSignal.timeout(15000)});
      if(r.ok){const data=await r.json();places=data.places.map(p=>normalizePlace(p,destination)).filter(p=>validPlace(p)&&p.planningEligible!==false);}
    }catch{/* 继续尝试开放数据提供方 */}
    // 现有快照充足时复用；未覆盖城市或兴趣缺口由同一个全球开放数据提供方补充。
    if(places.length<Math.min(60,Math.max(16,Number(days)*10)) || interests.some(i=>!places.some(p=>p.subcategories.includes(i)))){
      try{
        const response=await fetch('/api/open-places?'+new URLSearchParams({latitude:destination.latitude,longitude:destination.longitude,city:destination.city}),{signal:AbortSignal.timeout(30000)});
        if(!response.ok)throw new Error('NO_PLACE_DATA');
        const live=await response.json();
        for(const raw of live.places){const p=normalizePlace(raw,destination);if(validPlace(p)&&p.planningEligible!==false&&!places.some(v=>v.name===p.name&&Math.abs(v.latitude-p.latitude)<.001&&Math.abs(v.longitude-p.longitude)<.001))places.push(p);}
      }catch{if(!places.length)return {places:[],warnings:['NO_PLACE_DATA'],limited:true};}
    }
    return {places,warnings:[],limited:true};
  }
};
export const OpenTripMapPlaceProvider={
 async search({destination,interests=[],days=3}){
  const params=new URLSearchParams({latitude:destination.latitude,longitude:destination.longitude,city:destination.city,countryCode:destination.countryCode,interests:interests.join(','),days:String(days)});
  // 餐饮查询与景点并行，不让慢餐饮接口阻塞首屏行程。
  const supplement=interests.includes('FOOD')?fetch('/api/open-places?'+params,{signal:AbortSignal.timeout(12000)})
    .then(async r=>r.ok?(await r.json()).places.map(p=>normalizePlace(p,destination)).filter(p=>['FOOD','CAFE'].includes(p.category)):[]).catch(()=>[]):Promise.resolve([]);
  const data=await apiJson('/api/otm/places?'+params,{timeout:45000});
  if(!Array.isArray(data.places))throw new Error('API_INVALID_RESPONSE');
  const places=data.places.map(p=>normalizePlace(p,destination));
  return {places:places.filter(p=>validPlace(p)&&p.planningEligible!==false),supplement,warnings:data.warnings||[],limited:true};
 }
};
const GeoapifyPlaceProvider={
 async search({destination,interests=[],party,classicMode}){
  const selected=interests.filter(interest=>['CULTURE','CITY_WALK'].includes(interest));
  const groups=[...new Set([...(classicMode||!selected.length?['CULTURE','CITY_WALK']:selected),...(party==='family'?['FAMILY']:[])])];
  const nearby=groups.map(interest=>{
   const {latitude,longitude,countryCode}=destination;
   return apiJson('/api/geoapify/places?'+new URLSearchParams({latitude,longitude,countryCode,interest}),{timeout:15000});
  });
  const jobs=await Promise.allSettled(nearby);
  const results=jobs.filter(job=>job.status==='fulfilled'&&job.value.source==='geoapify'&&Array.isArray(job.value.places)).map(job=>job.value);
  const failures=jobs.filter(job=>job.status==='rejected');
  if(!results.length)throw failures[0]?.reason||Error('API_INVALID_RESPONSE');
  const places=new Map();
  for(const {places:matches} of results)for(const raw of matches){
   const place=normalizePlace(raw,destination);
   if(!validPlace(place)||place.planningEligible===false)continue;
   const existing=places.get(place.id);
   if(existing)existing.subcategories=[...new Set([...existing.subcategories,...place.subcategories])];
   else places.set(place.id,place);
  }
  if(!places.size&&failures.length)throw failures[0].reason;
  return {source:'geoapify',places:[...places.values()],warnings:failures.length?['GEOAPIFY_PARTIAL']:[],limited:true};
 }
};
export function getPlaceProvider(destination){
 if(destination.countryCode==='CN')return AmapPlaceProvider;
 return import.meta.env?.VITE_OVERSEAS_POI_PROVIDER==='opentripmap'?OpenTripMapPlaceProvider:GeoapifyPlaceProvider;
}
export async function getCandidatePlaces(settings,destination){
 const config={...settings,destination};
 const selected=getPlaceProvider(destination);
 if(selected===AmapPlaceProvider)return {...filterCandidates(await selected.search(config),settings,destination),source:'amap'};
 if(selected===OpenTripMapPlaceProvider){
  const capabilities=await apiJson('/api/place-providers',{timeout:3500}).catch(()=>null);
  if(capabilities?.opentripmap===true){
   const explicit=await selected.search(config).catch(()=>null);
    if(explicit){
    const places=filterCandidates(explicit,settings,destination);
    if(places.places.length)return {...places,source:'opentripmap'};
   }
  }
 }
 try{
  let result=filterCandidates(await GeoapifyPlaceProvider.search(config),settings,destination);
  if(settings.classicMode&&result.source==='geoapify'&&result.places.filter(place=>place.research?.evidence).length<Math.min(3,Number(settings.days)||1)){
   const {latitude,longitude,countryCode}=destination;
   try{
    const extra=await apiJson('/api/current-places?'+new URLSearchParams({latitude,longitude,countryCode,radius:50000}),{timeout:5000});
    const supplemental=filterCandidates({places:(extra.places||[]).map(place=>normalizePlace(place,destination)).filter(validPlace)},settings,destination);
    result={...result,places:[...result.places,...supplemental.places.filter(place=>place.research?.evidence)],warnings:[...result.warnings,'SUPPLEMENTAL_PLACE_SNAPSHOT']};
   }catch{/* Keep the map results already verified by Geoapify. */}
  }
  if(result.source==='geoapify'&&!result.places.length)throw Error('GEOAPIFY_EMPTY');
  return result;
 }
 catch(error){
  const failure=error.message==='GEOAPIFY_KEY_MISSING'||error.message==='GEOAPIFY_EMPTY'
   ?error.message:'GEOAPIFY_REQUEST_FAILED';
  const fallback=await CurrentOverseasProvider.search(config).catch(()=>null);
  const available=fallback&&filterCandidates(fallback,settings,destination);
  if(!available?.places.length)throw Error(failure,{cause:error});
  return {...available,source:'open-data',providerWarning:failure,warnings:[...(available.warnings||[]),failure],fallbackSource:true};
 }
}


function filterCandidates(result, settings, destination) {
 if(settings.manualSelection)return result;
 const places=researchedPlaces(destination,result.places);
 const wishes=new Set((settings.wishlist||[]).flatMap(name=>{
  const matches=matchWish(result.places,name);
  return matches.length===1?[matches[0].id]:[];
 }));
 const allowed=place=>!lowValueAutomaticPlace(place)||requestedPlace(place,settings)||wishes.has(place.id);
 return {...result,places:places.filter(allowed),
  ...(result.supplement?{supplement:result.supplement.then(places=>places.filter(allowed))}:{})};
}
