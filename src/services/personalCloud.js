import {supabase} from '../vendor/cairn/client.js';
import {user} from '../vendor/cairn/auth.js';
import {unwrap} from '../vendor/cairn/trips.js';
import {favoriteEntry,favoriteMatch} from './travelLibrary.js';
export const personalUnavailable=error=>!/40001|REVISION_CONFLICT/.test(String(error?.code)+' '+error?.message);
export function personalMessage(error){
 if(/40001|REVISION_CONFLICT/.test(String(error?.code)+' '+error?.message))return '另一台设备已更新此记录。请刷新查看最新版本，再决定如何修改。';
 return '云端暂时不可用，本机记录仍然保留，请稍后重试。';
}
export async function loadPersonal(kind){if(!user.value)return [];return unwrap(supabase.from('personal_library').select('*').eq('user_id',user.value.id).eq('kind',kind).order('updated_at',{ascending:false}));}
export async function readSavedHistory(owner,id){
 if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');
 return unwrap(supabase.from('personal_library').select('id').eq('user_id',owner)
  .eq('kind','history').eq('id',id).eq('deleted',false).maybeSingle());
}
let favoriteRead;
export function readCloudFavorites(){
 const owner=user.value?.id;
 if(favoriteRead?.owner===owner&&favoriteRead)return favoriteRead.promise;
 const request={owner,promise:loadPersonal('favorites').finally(()=>{if(favoriteRead===request)favoriteRead=null;})};
 favoriteRead=request;
 return request.promise;
}
export async function savePersonal(kind,id,payload,revision=0,deleted=false){
 if(!user.value)throw Error('AUTH_REQUIRED');
 const clean=JSON.parse(JSON.stringify(payload,(k,v)=>/apikey|api_key|secret|token/i.test(k)||typeof v==='string'&&v.startsWith('data:')?undefined:v));
 return unwrap(supabase.rpc('pathly_save_personal',{p_kind:kind,p_id:id,p_payload:clean,p_revision:revision,p_deleted:deleted}));
}
export async function toggleCloudFavorite(type,data,snapshot){
 const owner=user.value?.id;
 if(!owner)throw Error('AUTH_REQUIRED');
 const records=await loadPersonal('favorites');
 if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');
 const matches=records.filter(record=>favoriteMatch(record.payload,type,data));
 const active=matches.filter(record=>!record.deleted);
 for(const record of active){
  if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');
  await savePersonal('favorites',record.id,record.payload,record.revision,true);
 }
 if(active.length)return false;
 const restored=matches[0];
 const anchor=JSON.stringify([type,data.source,data.id,data.name,data.latitude,data.longitude]);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(anchor));
 const id=restored?.id??Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');
 await savePersonal('favorites',id,favoriteEntry(id,type,data,snapshot),restored?.revision??0);
 return true;
}
// Explicit, additive import: stable IDs make retries safe; never delete local archives.
export async function importPersonal(kind,records){const owner=user.value?.id;if(!owner)throw Error('AUTH_REQUIRED');const existing=new Set((await loadPersonal(kind)).map(r=>r.id));let count=0;
 for(const r of records){if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');if(existing.has(r.id))continue;await savePersonal(kind,r.id,r);count++;}return count;}
