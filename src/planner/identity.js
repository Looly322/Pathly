import {haversineDistance} from '../utils/geo.js';
const clean=s=>String(s||'').toLowerCase().replace(/[\s·•（）()\-—]/g,'');
export const namesOf=p=>[p.name,p.nameZh,p.nameEnglish,...(Array.isArray(p.aliases)?p.aliases:[])].filter(Boolean).flatMap(n=>[n,...String(n).split(/[()（）]/).filter(Boolean)]).map(clean);
function olympicForest(p){
 const known=['B000A875MC','B000A8XDCI','B000A8XM58'];
 if(p.source==='amap'&&[p.sourceId,p.id?.replace(/^amap-/,'')].some(id=>known.includes(id)))return true;
 return Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)
  &&haversineDistance(p,{latitude:40.018635,longitude:116.392159})<2
  &&namesOf(p).some(n=>/^(?:北京)?奥林匹克森林公园(?:[南北](?:园区|园|区))?(?:[东西南北正]门(?:入口)?)?$/.test(n)||/^beijingolympicforestpark$|^olympicforestpark$/.test(n));
}
export function samePlace(a,b){
 if((a.id&&a.id===b.id)||(a.wikidata&&a.wikidata===b.wikidata))return true;
 if((a.duplicateIds||[]).includes(b.id)||(b.duplicateIds||[]).includes(a.id))return true;
 if(olympicForest(a)&&olympicForest(b))return true;
 if(![a.latitude,a.longitude,b.latitude,b.longitude].every(Number.isFinite))return false;
 // Reviewed whole-site aliases can have different entrance/resort POI IDs.
 if(a.visit?.profileId&&a.visit.profileId===b.visit?.profileId&&haversineDistance(a,b)<2)return true;
 // Explicit directional suffixes of the same named park/site are one visit, not
 // nearby unrelated sites. Keep all original IDs as aliases; never infer by proximity alone.
 const sector=n=>clean(n).replace(/(?:[-—·]?[东西南北](?:园区|片区|区域|区|园)|(?:东|西|南|北|正)门(?:入口)?)$/,'');
 const site=/公园|景区|风景区|博物馆|植物园|动物园|遗址|museum|park/i;
 if(!['FOOD','CAFE','SHOPPING'].includes(a.category)&&!['FOOD','CAFE','SHOPPING'].includes(b.category)&&haversineDistance(a,b)<2&&namesOf(a).some(x=>namesOf(b).some(y=>x!==y&&sector(x)===sector(y)&&site.test(sector(x)))))return true;
 if(haversineDistance(a,b)>.3)return false;
 if(namesOf(a).some(x=>namesOf(b).includes(x)))return true;
 // Only recognize a city-qualified site alias, not every name containing another
 // (e.g. a temple's museum or a similarly named neighbouring attraction).
 const qualified=(long,short)=>{const base=clean(short.name),head=clean(String(long.name).split(/[-—]/)[0]);if(base.length<3||!head.endsWith(base))return false;const prefix=head.slice(0,-base.length);const cities=[a.city,b.city].filter(Boolean).flatMap(c=>[clean(c),clean(c).replace(/市$/,'')]);return !!prefix&&cities.some(c=>prefix===c||prefix===c+'市');};
 return qualified(a,b)||qualified(b,a);
}
export function dedupePlaces(places,preferred=[]){
 const result=[];
 for(const p of [...places].sort((a,b)=>Number(preferred.includes(b.id))-Number(preferred.includes(a.id))||Number(/[东西南北](?:园区|片区|区域|区|园)$/.test(a.name))-Number(/[东西南北](?:园区|片区|区域|区|园)$/.test(b.name)))){
  const found=result.find(q=>samePlace(p,q));if(!found)result.push({...p,duplicateIds:[p.id,...(p.duplicateIds||[])]});
  else{found.duplicateIds=[...new Set([...found.duplicateIds,p.id,...(p.duplicateIds||[])])];found.aliases=[...new Set([...(found.aliases||[]),p.name,...(p.aliases||[])])];}
 }
 return result;
}
export function matchWish(places,name){const n=clean(name);const exact=places.filter(p=>namesOf(p).includes(n));if(exact.length)return exact;return places.filter(p=>namesOf(p).some(s=>n.length>=3&&s.includes(n)));}


export function collapseVisitOverlaps(places, evidence, protectedPlace=()=>false){
 const remaining=new Map(places.map(place=>[place.id,place]));
 const protectedVisit=place=>protectedPlace(place)||place.reservation||place.reservationRequired
   ||/登楼|城楼|gate tower|tower admission/i.test(place.name||'');
 const validCoordinates=place=>Number.isFinite(place.latitude)&&Number.isFinite(place.longitude);
 const tiananmen=places.filter(place=>validCoordinates(place)&&haversineDistance(place,{latitude:39.905,longitude:116.397})<1);
 const square=tiananmen.find(place=>['天安门广场','tiananmensquare'].includes(clean(place.name)));
 const gate=tiananmen.find(place=>['天安门','tiananmen'].includes(clean(place.name)));
 const known=square&&gate?[{keep:square.id,drop:gate.id,kind:'same_visit'}]:[];
 for(const entry of [...known,...evidence]){
  const keep=remaining.get(entry.keep),drop=remaining.get(entry.drop);
  if(!keep||!drop||keep.id===drop.id||protectedVisit(drop)||!['alias','contained','same_visit'].includes(entry.kind))continue;
  if(!validCoordinates(keep)||!validCoordinates(drop)||haversineDistance(keep,drop)>2)continue;
  // Compose only accepted IDs. Do not copy names or provider details from an adjacent POI.
  remaining.set(keep.id,{...keep,duplicateIds:[...new Set([keep.id,...(keep.duplicateIds||[]),drop.id,...(drop.duplicateIds||[])])]});
  remaining.delete(drop.id);
 }
 return [...remaining.values()];
}
