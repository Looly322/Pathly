import {localEntertainment} from './attractionEligibility.js';
// Transparent planning heuristics, never a popularity/rating claim.
export function recommendationValue(place,settings,selected=[]){
 const matches=(place.subcategories||[]).filter(i=>(settings.interests||[]).includes(i));
 const type=place.visit?.type||'unknown';
 const interest=matches.length*45+(settings.interests?.includes('FAMILY')&&(place.subcategories||[]).includes('FAMILY')?45:0);
 const diversity=selected.some(p=>(p.visit?.type||p.category)===type)?0:18;
 const evidence=(place.research?.evidence?65:0)+(place.heritage?25:0)+(place.tourismEvidence==='provider-designation'?45:0)+(place.visit?.basis==='reviewed-profile'?10:0)+(place.wikidata?3:0);
 const retrieval=Number.isFinite(place.discoveryRank)?Math.max(0,20-place.discoveryRank):0;
 const entertainment=settings.interests?.includes('ENTERTAINMENT')&&localEntertainment(place)?50:0;
 const scope=matches.length?({zoo:18,aquarium:14,majorMuseum:14,historicComplex:12,museum:10,district:8,religious:6,cityPark:5}[type]||0):0;
 const minor=(type==='unknown'?30:0)+(type==='zoo'&&!place.website&&!/zoo|动物园|野生动物/i.test(place.name||'')?45:0)+(['installation','wall_painting','sculptures','fountains'].includes(place.featureType)?25:0);
 return {score:interest+diversity+evidence+retrieval+scope+entertainment-minor,interest,diversity,evidence,retrieval,scope,minor,basis:'planning-rule',ratingUsed:false};
}
// Conservative daytime preference for venues with unknown hours, not an opening-hour fact.
export function visitFamily(place){
 if(place.tourismReview?.role==='viewpoint')return 'viewpoint';
 const type=place.visit?.type;
 if(['majorMuseum','museum'].includes(type))return 'museum';
 if(type&&type!=='unknown')return type;
 return place.category;
}
export function visitTimingPenalty(events){return events.reduce((sum,e)=>{
 if(e.kind!=='ACTIVITY'||e.place?.openingHours||e.place?.seasonalHours)return sum;
 if(!['museum','majorMuseum','historicComplex','historicBuilding','religious','zoo','aquarium'].includes(e.place?.visit?.type))return sum;
 return sum+Math.max(0,e.end-17*60)*4;
},0);}
