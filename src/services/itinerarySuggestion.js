import {sightseeingEligible} from '../planner/attractionEligibility.js';
import {preferenceScore} from '../planner/planner.js';
import {validPlace} from '../planner/place.js';

export function itineraryDiagnostic(trace,status,reason){
 if(!trace)return;
 void fetch('/api/itinerary/diagnostic',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
  body:JSON.stringify({trace,status,reason})}).catch(()=>{});
}
export async function requestItinerarySuggestion(places, settings, request=fetch, trace=null) {
 const required=new Set(settings.mustIds||[]);
 const candidates=places.filter(place=>validPlace(place)&&sightseeingEligible(place,settings))
  .map(place=>({place,rank:preferenceScore(place,settings)}))
  .sort((a,b)=>Number(required.has(b.place.id))-Number(required.has(a.place.id))||b.rank-a.rank)
  .slice(0,100).map(({place})=>place);
 if(!candidates.length||[...required].some(id=>!candidates.some(place=>place.id===id))){
  itineraryDiagnostic(trace,'not_called',candidates.length?'missing_required_candidate':'no_candidates');
  return null;
 }
 const preferences=Object.fromEntries(['days','date','start','end','interests','party','people','walking','budget','currency','mustIds','pace','transport'].map(key=>[key,settings[key]]));
 try{
  const response=await request('/api/itinerary/suggest',{
   method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
   body:JSON.stringify({trace,preferences,candidates:candidates.map(({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText,price,priceCurrency})=>
    ({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText:openingHoursText??null,price:price??null,priceCurrency:priceCurrency??null}))}),
  });
  if(!response.ok)itineraryDiagnostic(trace,'request_failed','proxy_http_'+response.status);
  return response.ok?(await response.json()).days??null:null;
 }catch{itineraryDiagnostic(trace,'request_failed','proxy_unreachable_or_timeout');return null;}
}
