import {reactive} from 'vue';
import {supabase} from '../vendor/cairn/client.js';
import {user} from '../vendor/cairn/auth.js';
import {unwrap} from '../vendor/cairn/trips.js';
export const personalStatus=reactive({busy:false,error:''});
export function personalMessage(error){
 if(/40001|REVISION_CONFLICT/.test(String(error?.code)+' '+error?.message))return '另一台设备已更新此记录。请刷新查看最新版本，再决定如何修改。';
 if(/PGRST20[25]|42P01/.test(error?.code||''))return '个人云端资料尚未初始化，请先执行 003_personal_library.sql；本机记录未受影响。';
 return '云端暂时不可用，本机记录仍然保留，请稍后重试。';
}
export async function loadPersonal(kind){if(!user.value)return [];return unwrap(supabase.from('personal_library').select('*').eq('user_id',user.value.id).eq('kind',kind).order('updated_at',{ascending:false}));}
export async function savePersonal(kind,id,payload,revision=0,deleted=false){
 if(!user.value)throw Error('AUTH_REQUIRED');
 const clean=JSON.parse(JSON.stringify(payload,(k,v)=>/apikey|api_key|secret|token/i.test(k)||typeof v==='string'&&v.startsWith('data:')?undefined:v));
 return unwrap(supabase.rpc('pathly_save_personal',{p_kind:kind,p_id:id,p_payload:clean,p_revision:revision,p_deleted:deleted}));
}
// Explicit, additive import: stable IDs make retries safe; never delete local archives.
export async function importPersonal(kind,records){const owner=user.value?.id;if(!owner)throw Error('AUTH_REQUIRED');const existing=new Set((await loadPersonal(kind)).map(r=>r.id));let count=0;
 for(const r of records){if(user.value?.id!==owner)throw Error('ACCOUNT_CHANGED');if(existing.has(r.id))continue;await savePersonal(kind,r.id,r);count++;}return count;}
