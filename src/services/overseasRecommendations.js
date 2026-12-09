import {lowValueAutomaticPlace,requestedPlace} from '../planner/attractionEligibility.js';
import {dedupePlaces} from '../planner/identity.js';
import {translatedNames} from './placeTranslation.js';

const nameKey=name=>String(name||'').normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu,'');
export async function recommendOverseas(settings,city,request=fetch){
 if(city.countryCode==='CN')return [];
 try{
  const response=await request('/api/itinerary/recommend',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(14000),
   body:JSON.stringify({city:city.canonicalName||city.city||city.displayName,country:city.country||city.countryCode,days:Number(settings.days),interests:settings.interests,
    must:[...(settings.wishlist||[]),...(settings.mustPlaces||[]).map(p=>p.name)]})});
  const {recommendations}=response.ok?await response.json():{};
  return Array.isArray(recommendations)?recommendations:[];
 }catch{return [];}
}

export function matchOverseasRecommendations(places,recommendations,mustIds=[]){
 const verified=places.filter(p=>p.source==='geoapify');
 const selected=new Map();
 let unmatched=0,ambiguous=0;
 let excluded=0;
 for(const item of recommendations){
  if(!item||lowValueAutomaticPlace(item)){excluded++;continue;}
  const keys=new Set([item.name,...(Array.isArray(item.aliases)?item.aliases:[])].map(nameKey).filter(Boolean));
  const matches=dedupePlaces(verified.filter(p=>[p.name,p.nameZh,p.nameZhHans,...(p.sourceAliases||[])].some(n=>keys.has(nameKey(n)))),mustIds);
  if(matches.length!==1){if(matches.length)ambiguous++;else unmatched++;continue;}
  const p=matches[0];
  if(lowValueAutomaticPlace(p)){excluded++;continue;}
  if(!p.nameZhHans&&/[\u3400-\u9fff]/u.test(item.nameZh||''))translatedNames.set(p.id,item.nameZh);
  if(!selected.has(p.id))selected.set(p.id,{...p,aliases:[...new Set([...(p.aliases||[]),item.name,item.nameZh,...(Array.isArray(item.aliases)?item.aliases:[])])],recommendationReason:item.reason,recommendationRank:selected.size});
 }
 if(recommendations.length)console.debug('Overseas recommendation matching',{returned:recommendations.length,matched:selected.size,unmatched,ambiguous,excluded});
 return dedupePlaces([...selected.values(),...places.filter(p=>!selected.has(p.id)&&(!lowValueAutomaticPlace(p)||requestedPlace(p,{mustIds})))],mustIds);
}