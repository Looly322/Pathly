import {researchDestination} from './itinerarySuggestion.js';
import {lowValueAutomaticPlace,requestedPlace} from '../planner/attractionEligibility.js';
import {dedupePlaces} from '../planner/identity.js';
import {translatedNames} from './placeTranslation.js';
import {apiJson} from './apiClient.js';
import {normalizePlace,validPlace} from '../planner/place.js';
import {searchPlaces} from './placeService.js';
import {haversineDistance} from '../utils/geo.js';
import {reviewedLandmarks} from '../data/destinationResearch.js';

const nameKey=name=>String(name||'').normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu,'');
export async function recommendOverseas(settings,city,request=fetch,{exclude,limit,nearbyAreas,initialPool=false}={}){
 try{
  const response=await request('/api/itinerary/recommend',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20500),
   body:JSON.stringify({city:city.canonicalName||city.city||city.displayName,country:city.country||city.countryCode,countryCode:city.countryCode,days:Number(settings.days),interests:settings.classicMode?[]:settings.interests,classic:settings.classicMode,
    sources:settings.destinationResearch?.sources,exclude,limit,nearbyAreas,initialPool,pace:settings.pace,date:settings.date,walking:settings.walking,transport:settings.transport,hotelArea:settings.hotel?.address,
    must:[...(settings.wishlist||[]),...(settings.mustPlaces||[]).map(p=>p.name)]})});
  const {recommendations}=response.ok?await response.json():{};
  return Array.isArray(recommendations)?recommendations:[];
 }catch{return [];}
}

export function matchOverseasRecommendations(places,recommendations,mustIds=[],unverified=[],verifiedByName=null,sources=[]){
 const verified=places.filter(p=>['geoapify','amap'].includes(p.source));
 const selected=new Map();
 let unmatched=0,ambiguous=0;
 let excluded=0;
 for(const item of recommendations){
  if(!item||lowValueAutomaticPlace(item)){excluded++;continue;}
  const keys=new Set([item.name,item.nameZh,...(Array.isArray(item.aliases)?item.aliases:[])].map(nameKey).filter(Boolean));
  const lookup=verifiedByName?.get(item);
  const matches=verifiedByName?(lookup?.place?[lookup.place]:[]):dedupePlaces(verified.filter(p=>[p.name,p.nameZh,p.nameZhHans,...(p.aliases||[]),...(p.sourceAliases||[])].some(n=>keys.has(nameKey(n)))),mustIds);
  if(matches.length!==1){
   if(matches.length)ambiguous++;else unmatched++;
   const fallbackMatch=places.some(place=>place.research?.evidence&&[place.name,place.nameZh,place.nameZhHans,...(place.aliases||[])]
    .flatMap(name=>String(name||'').split(/[（()）]/)).some(name=>keys.has(nameKey(name))));
   if(verifiedByName||!fallbackMatch)unverified.push({name:item.nameZh||item.name,status:lookup?.status|| (matches.length?'ambiguous':'mismatch'),code:lookup?.code});
   continue;
  }
  const p=matches[0];
  if(lowValueAutomaticPlace(p)){excluded++;continue;}
  if(!p.nameZhHans&&/[\u3400-\u9fff]/u.test(item.nameZh||''))translatedNames.set(p.id,item.nameZh);
  const source=sources[item.sourceIndex-1]||item.reviewedSource;
  if(!selected.has(p.id))selected.set(p.id,{...p,aliases:[...new Set([...(p.aliases||[]),item.name,item.nameZh,...(Array.isArray(item.aliases)?item.aliases:[])])],recommendationReason:item.reason,recommendationRank:selected.size,modelVisitMinutes:item.visitMinutes,
   ...(verifiedByName?{tourismReview:{tier:item.tier||(item.reviewedSource?'A':'B'),role:item.role,reason:item.reason}}:{}),
   ...(source?{webDiscovery:{url:source.url,checkedAt:source.checkedAt},discoveryEvidence:item.reviewedSource?.evidence||source.evidence?.slice(0,240)}:{})});
 }
 if(recommendations.length)console.debug('Overseas recommendation matching',{returned:recommendations.length,matched:selected.size,unmatched,ambiguous,excluded});
 return dedupePlaces([...selected.values(),...places.filter(p=>!selected.has(p.id)&&(!lowValueAutomaticPlace(p)||requestedPlace(p,{mustIds})))],mustIds);
}

const verifiedPlacesCache=new Map(),placeLookupCache=new Map();
export async function verifyOverseasLandmarks(destination,recommendations,{
 search=searchPlaces,read=apiJson,isCurrent=()=>true,timeout,onMetrics,
}={}){
 const domestic=destination.countryCode==='CN';
 const city=[destination.city,destination.displayName,destination.canonicalName].find(name=>/[\u3040-\u30ff\u3400-\u9fff]/u.test(name||''))||destination.city||destination.canonicalName||destination.displayName;
 const cityAliases=[destination.displayName,destination.canonicalName,destination.city].filter(Boolean).join('|');
 const {latitude,longitude,countryCode}=destination;
 const verified=new Map();
 const remaining=[];
 const requests=new Map();
 let hits=0,lookups=0;
 function lookupOnce(key,load,cacheable){
  const stableKey=cacheable?JSON.stringify([destination.id,countryCode,latitude,longitude,key]):null;
  const cached=stableKey&&placeLookupCache.get(stableKey);
  if(cached&&cached.until>Date.now()){hits++;return cached.value;}
  if(requests.has(key)){hits++;return requests.get(key);}
  lookups++;
  const job=load().then(value=>{
   if(stableKey&&isCurrent()){
    if(placeLookupCache.size>=800)placeLookupCache.delete(placeLookupCache.keys().next().value);
    placeLookupCache.set(stableKey,{value,until:Date.now()+300000});
   }
   return value;
  }).catch(error=>{requests.delete(key);throw error;});
  requests.set(key,job);return job;
 }
 for(const item of recommendations){
  if(!item.manual&&lowValueAutomaticPlace(item))verified.set(item,{status:'excluded',code:'LOW_VALUE_ENTITY',attempts:[]});
  else remaining.push(item);
 }
 const deadline=Date.now()+(timeout||(domestic?28000:20000));
 let nextAmapQuery=0;
 async function lookup(){
  while(remaining.length&&isCurrent()){
   const item=remaining.shift();
   const aliases=item.aliases||[];
   const english=aliases.find(name=>typeof name==='string'&&/^[\p{Script=Latin}\d .’'&-]+$/u.test(name));
   const priority=domestic?[item.nameZh,item.name,english]:[item.name,english,...aliases,item.nameZh];
   const names=[...new Map([...priority,...aliases].filter(name=>typeof name==='string'&&name.length<=120&&nameKey(name))
    .map(name=>[nameKey(name),name])).values()];
   const cacheKey=!item.manual&&search===searchPlaces&&read===apiJson?JSON.stringify([destination.id,countryCode,latitude,longitude,names.map(nameKey)]):null;
   const saved=cacheKey&&verifiedPlacesCache.get(cacheKey);
   if(saved&&saved.until>Date.now()){hits++;verified.set(item,saved.result);continue;}
   let result={status:'skipped',code:'LOOKUP_BUDGET'};
   const attempts=[];
   let hadMapResponse=false;
   for(const name of names.slice(0,4)){
    if(Date.now()>=deadline||!isCurrent())break;
    try{
     if(domestic){
      const delay=Math.max(0,nextAmapQuery-Date.now());
      nextAmapQuery=Date.now()+delay+425;
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(Date.now()>=deadline)break;
      const found=await lookupOnce(nameKey(name),()=>search(city,name,{cityCode:destination.adcode,pageSize:10,timeout:Math.max(1,Math.min(4200,deadline-Date.now()))}),Boolean(cacheKey));
      const cityPrefix=nameKey(city).replace(/市$/u,'');
      const key=value=>{const normalized=nameKey(value);return normalized.startsWith(cityPrefix)&&normalized.length>cityPrefix.length?normalized.slice(cityPrefix.length):normalized;};
      const expected=new Set(names.map(key).filter(Boolean));
      const confirmedName=value=>{
       const actual=key(value);
       if(expected.has(actual))return true;
       const publicName=name=>name.replace(/(?:广播电视|电视)塔$/u,'塔');
       if([...expected].some(base=>base.length>=4&&publicName(base)===publicName(actual)))return true;
       // Named streets and visitor entrances may include a more specific public-facing label.
       return [...expected].some(base=>base.length>=3&&actual.startsWith(base)
         &&/^(?:商业步行街|步行街|(?:[^()]{0,10})?(?:观光厅|观景台)|人民广场馆|本馆)$/.test(actual.slice(base.length)));
      };
      const named=found.filter(place=>haversineDistance(destination,place)<=60&&[place.name,...(place.aliases||[])].some(confirmedName))
       .map(place=>normalizePlace(place,destination));
      const exact=dedupePlaces(named.filter(place=>item.manual||place.planningEligible!==false&&!lowValueAutomaticPlace(place)));
      hadMapResponse=true;
      attempts.push({name,count:found.length,examples:found.slice(0,3).map(place=>place.name),eligible:exact.length});
      if(exact.length===1){result={status:'matched',place:exact[0]};break;}
      if(result.status!=='ambiguous')result={status:exact.length?'ambiguous':named.length?'excluded':found.length?'mismatch':'empty'};
      continue;
     }
     const params=new URLSearchParams({name,city,cityAliases,latitude,longitude,countryCode,aliases:[...names,item.nameZh].join('|')});
     const data=await lookupOnce(params.toString(),()=>read('/api/geoapify/places?'+params,{timeout:Math.max(1,Math.min(5200,deadline-Date.now()))}),Boolean(cacheKey));
     if(!['matched','empty','mismatch','ambiguous'].includes(data.status))throw Error('API_INVALID_RESPONSE');
     const place=data.status==='matched'&&data.places?.length===1?normalizePlace(data.places[0],destination):null;
     hadMapResponse=true;
     attempts.push({name,count:data.resultCount??data.places?.length,examples:data.places?.map(place=>place.name),status:data.status});
     if(place&&validPlace(place)&&(item.manual||place.planningEligible!==false&&!lowValueAutomaticPlace(place))){
      result={status:'matched',place};
      break;
     }
     if(result.status!=='ambiguous')result={status:data.status==='matched'?'excluded':data.status};
    }catch(error){
     attempts.push({name,code:error.message});
     if(!hadMapResponse)result={status:'failed',code:error.message};
     if(['GEOAPIFY_KEY_MISSING','GEOAPIFY_HTTP_401','GEOAPIFY_HTTP_403','GEOAPIFY_HTTP_429'].includes(error.message))break;
    }
   }
   const match={...result,attempts};
   verified.set(item,match);
   if(cacheKey&&result.status==='matched'&&isCurrent()){
    if(verifiedPlacesCache.size>=500)verifiedPlacesCache.delete(verifiedPlacesCache.keys().next().value);
    verifiedPlacesCache.set(cacheKey,{result:match,until:Date.now()+3600000});
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(6,remaining.length)},lookup));
 onMetrics?.({hits,lookups});
 return verified;
}

export function applyDiscoveredRecommendations(places,discovery,mustIds=[],verification=null){
 const {config,recommendations}=discovery;
 const sources=config.destinationResearch.sources;
 config.unverifiedClassics=[];
 const base=places.map(place=>{
  if(!place.webDiscovery&&!Number.isInteger(place.recommendationRank))return place;
  const {webDiscovery,recommendationRank,recommendationReason,...rest}=place;
  return rest;
 });
 const updated=matchOverseasRecommendations(base,recommendations,mustIds,config.unverifiedClassics,verification,sources);
 const webNames=recommendations.filter(item=>sources[item.sourceIndex-1]);
 if(webNames.length&&!updated.some(place=>place.webDiscovery))config.destinationResearch={...config.destinationResearch,status:'unverified'};
 else if(sources.length&&!webNames.length)config.destinationResearch={...config.destinationResearch,status:'no_evidence'};
 if(verification)console.debug('Landmark verification',[...verification].map(([item,{status,code,place,attempts}])=>({name:item.name,status,code,matched:place?.name,attempts})));
 return updated;
}

export async function discoverRecommendations(settings,destination,{research=researchDestination,recommend=recommendOverseas}={}){
 const classicMode=!(settings.interestsChosen??settings.interests?.some(value=>!['CULTURE','FOOD'].includes(value)))
  && !settings.wishlist?.length && !settings.mustPlaces?.length && !settings.mustIds?.length
  && !settings.hotel
  && !settings.restaurants?.length && (!settings.start||settings.start==='09:00')
  && (!settings.end||settings.end==='20:00')
  && !(settings.walking&&settings.walking!=='medium')
  && !(settings.transport&&settings.transport!=='transit');
 const destinationResearch=await research(destination,settings,fetch,true);
 const config={classicMode,destinationResearch,tourismGate:true};
 const days=Number(settings.days)||1;
 const limit=days<=4?Math.max(9,days*3+1):Math.min(32,days*4+2);
 const recommendations=await recommend({...settings,...config},destination,fetch,{limit,initialPool:true});
 const candidates=[...recommendations,...reviewedLandmarks(destination)];
 const seen=new Set();
 return {config,modelCount:recommendations.length,recommendations:candidates.filter(item=>{
  const key=nameKey(item.name);
  if(seen.has(key))return false;
  seen.add(key);return true;
 }).slice(0,28)};
}
