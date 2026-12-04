import {sightseeingEligible} from '../planner/attractionEligibility.js';
import {preferenceScore} from '../planner/planner.js';
import {validPlace} from '../planner/place.js';

export async function requestItinerarySuggestion(places, settings, request=fetch) {
 const required=new Set(settings.mustIds||[]);
 const candidates=places.filter(place=>validPlace(place)&&sightseeingEligible(place,settings))
  .map(place=>({place,rank:preferenceScore(place,settings)}))
  .sort((a,b)=>Number(required.has(b.place.id))-Number(required.has(a.place.id))||b.rank-a.rank)
  .slice(0,100).map(({place})=>place);
 if(!candidates.length||[...required].some(id=>!candidates.some(place=>place.id===id)))return null;
 const preferences=Object.fromEntries(['days','date','start','end','interests','party','people','walking','budget','currency','mustIds','pace','transport'].map(key=>[key,settings[key]]));
 try{
  const response=await request('/api/itinerary/suggest',{
   method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
   body:JSON.stringify({preferences,candidates:candidates.map(({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText,price,priceCurrency})=>
    ({id,name,category,subcategories,latitude,longitude,estimatedDuration,openingHoursText:openingHoursText??null,price:price??null,priceCurrency:priceCurrency??null}))}),
  });
  return response.ok?(await response.json()).days??null:null;
 }catch{return null;}
}
