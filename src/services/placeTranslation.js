import {reactive} from 'vue';


export const translatedNames=reactive(new Map());
const pending=new Set();

export async function translatePlaces(places,destination){
 if(globalThis.document?.documentElement.lang!=='zh-CN')return;
 const unique=new Map(places.filter(p=>p?.id&&p.name&&!p.nameZhHans&&!(destination?.countryCode==='CN'&&p.source==='amap')
  &&!translatedNames.has(p.id)&&!pending.has(p.id)).map(p=>[p.id,p]));
 const items=[...unique.values()];
 for(const p of items)pending.add(p.id);
 try{
  for(let i=0;i<items.length;i+=24){
   const batch=items.slice(i,i+24);
   const response=await fetch('/api/places/translate',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10500),
    body:JSON.stringify({places:batch.map(p=>({id:String(p.id),name:p.name,city:destination?.canonicalName||destination?.city||p.city||'',country:destination?.country||destination?.countryCode||p.countryCode||''}))})});
   if(!response.ok)break;
   const {names}=await response.json();
   for(const p of batch)if(typeof names?.[p.id]==='string')translatedNames.set(p.id,names[p.id]);
  }
 }catch{}finally{for(const p of items)pending.delete(p.id);}
}


