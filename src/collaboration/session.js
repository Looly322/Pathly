import {reactive} from 'vue';
import {supabase} from '../vendor/cairn/client.js';
import {user,passwordRecovery} from '../vendor/cairn/auth.js';
import {unwrap,loadMembers} from '../vendor/cairn/trips.js';
export const shared=reactive({id:null,revision:0,role:null,dirty:false,saving:false,error:'',remote:null,connected:false});
const draftKey=id=>`pathly.sharedDraft.${user.value?.id}.${id}`;
let channel,timer,generation=0,fetchSeq=0,applyRemote,autosave,latest=null;
export function cleanSnapshot(value){
 const copy=JSON.parse(JSON.stringify(value,(k,v)=>/apikey|api_key|secret|token/i.test(k)?undefined:v));
 if(copy.settings)delete copy.settings.ledger;return copy;
}
export function cloudMessage(error){
 const text=String(error?.message||error||'');
 if(/REVISION_CONFLICT|40001/.test(text))return '同行者已修改这份行程。你的修改仍保留，请先查看最新版本，再决定重新调整或另存为新旅行。';
 if(/42501|FORBIDDEN|permission|owner|authenticated/i.test(text))return '当前账号没有此操作权限，请重新登录或联系旅行创建者。';
 if(/invite|expired/i.test(text))return '邀请不可用、已使用或已过期，请向创建者获取新链接。';
 if(/invalid.*credential/i.test(text))return '邮箱或密码不正确，请重试。';
 if(/email.*confirm/i.test(text))return '请先通过邮箱中的链接确认注册。';
 if(/rate|limit/i.test(text))return '请求较频繁，请稍后重试。';
 return '服务暂不可用，修改没有同步。请检查连接与服务配置后重试。';
}
export function stopShared(){generation++;fetchSeq++;clearTimeout(autosave);clearInterval(timer);if(channel)supabase?.removeChannel(channel);channel=null;latest=null;Object.assign(shared,{id:null,revision:0,role:null,dirty:false,saving:false,error:'',remote:null,connected:false});}
export async function openShared(id,onLoad){
 if(passwordRecovery.value)throw Error('EDIT_FORBIDDEN');
 stopShared();const epoch=generation;applyRemote=onLoad;
 const [doc,members]=await Promise.all([unwrap(supabase.from('trip_documents').select('*').eq('trip_id',id).single()),loadMembers(id)]);
 if(epoch!==generation)return;
 const role=members.find(m=>m.user_id===user.value?.id)?.role;if(!role)throw Error('EDIT_FORBIDDEN');
 Object.assign(shared,{id,revision:doc.revision,role});latest=doc.snapshot;
 try{const backup=JSON.parse(localStorage.getItem(draftKey(id))||'null');if(backup?.snapshot){latest=backup.snapshot;shared.dirty=true;if(backup.revision!==doc.revision){shared.remote=doc;shared.error=cloudMessage('REVISION_CONFLICT');shared.revision=backup.revision;}}}catch{shared.error='无法读取本机未同步草稿。';}
 onLoad(latest);
 // Cairn usePlaces: refetch authoritative state, sequence-guard late responses,
 // unsubscribe on unmount; payload is a small signal, not a full plan.
 channel=supabase.channel('pathly-trip:'+id).on('postgres_changes',{event:'*',schema:'public',table:'trip_signals',filter:`trip_id=eq.${id}`},refreshShared).on('postgres_changes',{event:'*',schema:'public',table:'trip_members',filter:`trip_id=eq.${id}`},refreshShared).subscribe(status=>{if(epoch!==generation)return;shared.connected=status==='SUBSCRIBED';if(status==='SUBSCRIBED')refreshShared();});
 // Membership revocation can suppress its own RLS event; bounded polling also
 // heals missed websocket events on resume without a second websocket stack.
 timer=setInterval(refreshShared,15000);
}
export async function refreshShared(){
 if(!shared.id)return;const id=shared.id,epoch=generation,seq=++fetchSeq;
 try{
  const [doc,members]=await Promise.all([unwrap(supabase.from('trip_documents').select('*').eq('trip_id',id).single()),loadMembers(id)]);
  if(epoch!==generation||seq!==fetchSeq)return;
  shared.role=members.find(m=>m.user_id===user.value?.id)?.role||null;
  if(doc.revision>shared.revision){
   if(shared.dirty||shared.saving){shared.remote=doc;shared.error=cloudMessage('REVISION_CONFLICT');clearTimeout(autosave);}
   else{shared.revision=doc.revision;latest=doc.snapshot;applyRemote(doc.snapshot);}
  }
 }catch(error){if(epoch===generation&&seq===fetchSeq){shared.connected=false;shared.role=null;shared.error='无法确认共享访问权限，已暂停编辑。请重试连接或联系创建者。';}}
}
export function markSharedEdited(){if(shared.id&&['owner','editor'].includes(shared.role))shared.dirty=true;}
export function receiveSharedSnapshot(snapshot){latest=snapshot;
 if(shared.id&&shared.dirty){try{localStorage.setItem(draftKey(shared.id),JSON.stringify({revision:shared.revision,snapshot:cleanSnapshot(snapshot)}));}catch{shared.error='本机无法备份未同步修改，请保持此页面打开并重试同步。';}}
if(shared.id&&shared.dirty&&!shared.remote&&!shared.saving){clearTimeout(autosave);autosave=setTimeout(()=>saveShared().catch(()=>{}),1000);}}
const one=value=>Array.isArray(value)?value[0]:value;
export async function createShared(snapshot){const clean=cleanSnapshot(snapshot);return unwrap(supabase.rpc('pathly_create_trip',{p_name:clean.destination.displayName||'我的旅行',p_snapshot:clean})).then(one);}
export async function saveShared(){
 if(!shared.id||!latest||shared.saving)return;
 if(!['owner','editor'].includes(shared.role)){shared.error=cloudMessage('EDIT_FORBIDDEN');return;}
 if(shared.remote){shared.error=cloudMessage('REVISION_CONFLICT');return;}
 const epoch=generation,sent=latest;shared.saving=true;
 try{
  const doc=one(await unwrap(supabase.rpc('pathly_save_trip',{p_trip_id:shared.id,p_expected_revision:shared.revision,p_snapshot:cleanSnapshot(sent)})));
  if(epoch!==generation)return;shared.revision=doc.revision;shared.dirty=latest!==sent;shared.error='';if(!shared.dirty)localStorage.removeItem(draftKey(shared.id));
  if(shared.remote?.revision<=doc.revision)shared.remote=null;
 }catch(error){if(epoch===generation){shared.error=cloudMessage(error);clearTimeout(autosave);if(/REVISION_CONFLICT/.test(error.message))await refreshShared();}throw error;
 }finally{if(epoch===generation){shared.saving=false;if(shared.dirty&&!shared.remote&&!shared.error)receiveSharedSnapshot(latest);}}
}
export function acceptRemote(){if(!shared.remote)return;localStorage.removeItem(draftKey(shared.id));const doc=shared.remote;shared.remote=null;shared.dirty=false;shared.error='';shared.revision=doc.revision;latest=doc.snapshot;applyRemote(doc.snapshot);}
export const currentDraft=()=>latest;
