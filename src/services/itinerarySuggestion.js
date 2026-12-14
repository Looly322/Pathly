import {sightseeingEligible} from '../planner/attractionEligibility.js';
import {preferenceScore} from '../planner/planner.js';
import {validPlace} from '../planner/place.js';

export function itineraryDiagnostic(trace,status,reason,details){
 if(!trace)return;
 void fetch('/api/itinerary/diagnostic',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
  body:JSON.stringify({trace,status,reason,details})}).catch(()=>{});
}
export async function researchDestination(destination,settings,request=fetch,publicGuide=false){
 if(!destination)return {status:'skipped',sources:[]};
 try{
  const result=await request('/api/itinerary/research',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(publicGuide?25000:15000),
   body:JSON.stringify({city:destination.canonicalName||destination.displayName||destination.city,month:settings.date?.slice(0,7),publicGuide})});
  const data=result.ok?await result.json():null;
  return {status:data?.status||'failed',sources:Array.isArray(data?.sources)?data.sources:[],
   code:data?.code||(result.ok?null:`PROXY_HTTP_${result.status}`),errors:Array.isArray(data?.errors)?data.errors:[],
   resultCount:data?.resultCount||0};
 }catch(error){return {status:'failed',sources:[],code:error.name==='TimeoutError'?'PROXY_TIMEOUT':'PROXY_UNAVAILABLE'};}
}
export async function requestItinerarySuggestion(places, settings, request=fetch, trace=null,destination=null,{bothPaces=false}={}) {
 const required=new Set(settings.mustIds||[]);
 const candidates=places.filter(place=>validPlace(place)&&sightseeingEligible(place,settings))
  .map(place=>({place,rank:preferenceScore(place,settings)}))
  .sort((a,b)=>Number(required.has(b.place.id))-Number(required.has(a.place.id))||b.rank-a.rank)
  .slice(0,100).map(({place})=>place);
 if(!candidates.length||[...required].some(id=>!candidates.some(place=>place.id===id))){
  itineraryDiagnostic(trace,'not_called',candidates.length?'missing_required_candidate':'no_candidates');
  return null;
 }
 const {sources}=settings.destinationResearch||await researchDestination(destination,settings,request);
 const preferences=Object.fromEntries(['days','date','start','end','interests','walking','mustIds','pace','transport','hotel'].map(key=>[key,settings[key]]));
 preferences.weather=(settings.weather?.daily?.time||[]).slice(0,16).map((date,index)=>({date,precipitation:settings.weather.daily.precipitation_probability_max?.[index]??null}));
 try{
  const response=await request('/api/itinerary/suggest',{
   method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(bothPaces?13000:10000),
   body:JSON.stringify({trace,preferences,bothPaces,sources:settings.tourismGate?[]:sources,candidates:candidates.map(({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText,price,priceCurrency,visit,research,environment,tourismReview})=>
    ({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText:openingHoursText??null,price:price??null,priceCurrency:priceCurrency??null,visitType:visit?.type,visitRange:visit?.range,environment,research,priority:tourismReview?.tier}))}),
  });
  if(!response.ok)itineraryDiagnostic(trace,'request_failed','proxy_http_'+response.status);
  if(!response.ok)return null;
  const result=await response.json();
  if(bothPaces)return Object.fromEntries(['relaxed','efficient'].flatMap(pace=>{
   const plan=result.plans?.[pace];
   return Array.isArray(plan?.days)?[[pace,{days:plan.days,themes:plan.themes,sources}]]:[];
  }));
  return result.days?destination?{days:result.days,themes:result.themes,sources}:result.days:null;
 }catch{itineraryDiagnostic(trace,'request_failed','proxy_unreachable_or_timeout');return null;}
}
