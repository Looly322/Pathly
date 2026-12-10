import test from 'node:test';import assert from 'node:assert/strict';
import {resolveDestinations} from '../src/providers/destinationResolver.js';
import {getCandidatePlaces} from '../src/providers/placeProvider.js';
const response=data=>({ok:true,headers:{get:()=> 'application/json'},json:async()=>data});
test('English Chinese-city result receives GCJ02 tag before domestic planning',async()=>{const old=globalThis.fetch;globalThis.fetch=async()=>response({destinations:[{id:'audit-city',displayName:'北京市',canonicalName:'Beijing',countryCode:'CN',latitude:39.9,longitude:116.4,coordinateSystem:'WGS84'}]});try{const [p]=await resolveDestinations('Beijing audit fixture');assert.equal(p.countryCode,'CN');assert.equal(p.coordinateSystem,'GCJ02');assert.notEqual(p.longitude,116.4);}finally{globalThis.fetch=old;}});
test('Geoapify failures report their cause and skip OpenTripMap in default mode',async()=>{
 const original=globalThis.fetch;
 try{
  for(const [status,data,code] of [
   [503,{error:'GEOAPIFY_KEY_MISSING'},'GEOAPIFY_KEY_MISSING'],
   [502,{error:'GEOAPIFY_UPSTREAM_FAILED'},'GEOAPIFY_REQUEST_FAILED'],
   [200,{source:'geoapify',places:[]},'GEOAPIFY_EMPTY'],
  ]){
   const calls=[];
   globalThis.fetch=async url=>{
    calls.push(url);
    if(url.startsWith('/api/geoapify/'))return {...response(data),ok:status===200,status};
    return response({places:Array.from({length:18},(_,i)=>({id:'fallback'+i,name:'Museum '+i,source:'openstreetmap',latitude:48.85,longitude:2.35,categories:[{name:'Museum'}]}))});
   };
   const result=await getCandidatePlaces({interests:['CULTURE']},{countryCode:'FR',latitude:48.85,longitude:2.35,city:'Paris'});
   assert.equal(result.source,'open-data');
   assert.equal(result.providerWarning,code);
   assert.equal(result.places.length,18);
   assert.ok(calls.every(url=>!url.includes('/otm/')));
  }
 }finally{globalThis.fetch=original;}
});
