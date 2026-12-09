<script setup>
import {validInviteToken} from '../services/inviteUrls.js';
import {ref,watch,onMounted,onBeforeUnmount} from 'vue';
import {isConfigured,supabase,signupsEnabled} from '../vendor/cairn/client.js';
import {user,passwordRecovery,startAuth,stopAuth,signIn,signUp,signOut,resetPassword,updatePassword} from '../vendor/cairn/auth.js';
import {finishEmailConfirmation,pendingConfirmationEmail,rememberConfirmationEmail,resendConfirmation} from '../vendor/cairn/auth.js';
import {loadTrips,getInvite,acceptInvite} from '../vendor/cairn/trips.js';
import {cloudMessage,stopShared} from '../collaboration/session.js';
const emit=defineEmits(['open','account']);const opened=ref(false),mode=ref('login'),email=ref(''),password=ref(''),nickname=ref(''),avatar=ref('🌿'),busy=ref(false),message=ref(''),trips=ref([]),allowSignup=ref(false),invite=ref(null);
const token=ref(sessionStorage.getItem('pathly.pendingInvite')||'');
const confirmation=ref(new URLSearchParams(location.search).get('auth')==='confirm-email'?{status:'checking'}:null);
const confirmationEmail=ref(pendingConfirmationEmail());
const confirmationError=ref('');
const confirmationReasons={otp_expired:'验证链接已过期或已使用。',access_denied:'验证链接无效或已使用。',network:'暂时无法检查验证结果。'};
if(confirmation.value)opened.value=true;
function afterConfirmation(){
 const status=confirmation.value.status;
 confirmation.value=null;
 email.value=confirmationEmail.value;
 mode.value='login';
 if(token.value){void show();return;}
 if(status==='signedIn'){opened.value=false;emit('account');}
}
async function resend(){
 if(busy.value)return;
 busy.value=true;
 confirmationError.value='';
 try{
  const address=confirmationEmail.value.trim();
  const {error}=await resendConfirmation(address,token.value);
  if(error)throw error;
  rememberConfirmationEmail(address);
  confirmation.value={status:'sent'};
 }catch(error){
  confirmationError.value=error.status===429?'发送过于频繁，请稍后再试。':'暂时无法重发验证邮件，请确认邮箱地址后再试。';
 }finally{busy.value=false;}
}
const incoming=new URL(location.href);
const incomingToken=incoming.searchParams.get('invite')||new URLSearchParams(incoming.hash.slice(1)).get('invite');
if(validInviteToken(incomingToken)){
 token.value=incomingToken;
 sessionStorage.setItem('pathly.pendingInvite',incomingToken);
 incoming.searchParams.delete('invite');
 if(incoming.hash.startsWith('#invite='))incoming.hash='';
 history.replaceState(history.state,'',incoming);
 opened.value=true;
}
async function run(action){if(busy.value)return;busy.value=true;message.value='';try{await action();}catch(e){message.value=e.message==='INVITE_PUBLIC_URL_REQUIRED'?'邀请回跳尚未配置线上域名，请联系管理员。':cloudMessage(e);}finally{busy.value=false;}}
async function refresh(){if(user.value)trips.value=await loadTrips();}
async function show(){if(user.value&&!passwordRecovery.value&&!token.value){emit('account');return;}opened.value=true;await run(async()=>{if(token.value&&isConfigured)invite.value=(await getInvite(token.value))[0]||null;else await refresh();});}
async function authenticate(){await run(async()=>{
 const action=passwordRecovery.value?()=>updatePassword(password.value):mode.value==='signup'?()=>signUp(email.value,password.value,token.value):mode.value==='reset'?()=>resetPassword(email.value):()=>signIn(email.value,password.value);
 const result=await action();if(result.error)throw result.error;password.value='';
 if(mode.value==='signup'&&!passwordRecovery.value){
  confirmationEmail.value=email.value.trim();
  rememberConfirmationEmail(confirmationEmail.value);
  confirmationError.value='';
  confirmation.value={status:result.data?.session?'signedIn':'sent'};
  return;
 }
 message.value=mode.value==='reset'?'若邮箱可用，重置邮件将发送到该邮箱。':mode.value==='signup'&&!result.data?.session?'请查收确认邮件；完成验证后登录。':'操作成功。';if(user.value&&!token.value&&!passwordRecovery.value){opened.value=false;emit('account');}else await refresh();
 });}
async function profile(){await run(async()=>{const {error}=await supabase.auth.updateUser({data:{nickname:nickname.value.trim().slice(0,40),avatar:avatar.value}});if(error)throw error;message.value='个人资料已保存。';});}
async function join(){await run(async()=>{const id=await acceptInvite(token.value);sessionStorage.removeItem('pathly.pendingInvite');token.value='';invite.value=null;opened.value=false;emit('open',id);});}
watch(user,(next,old)=>{nickname.value=next?.user_metadata?.nickname||'';avatar.value=next?.user_metadata?.avatar||'🌿';if(next?.id!==old?.id){stopShared();trips.value=[];}if(opened.value&&next)run(refresh);});
watch(passwordRecovery,value=>{if(value)opened.value=true;});
onMounted(async()=>{
 const authReady=startAuth();
 signupsEnabled().then(v=>allowSignup.value=v);
 if(confirmation.value){
  const result=await finishEmailConfirmation();
  await authReady;
  confirmation.value=result;
  if(result?.email)confirmationEmail.value=result.email;
  if(token.value)await show();
 }else if(token.value)show();
});onBeforeUnmount(stopAuth);
defineExpose({show});
</script>
<template><button class="text-button" @click="show">{{user?(user.user_metadata?.avatar||'🌿')+' '+(user.user_metadata?.nickname||'我的旅行'):'登录 / 注册'}}</button>
<Teleport to="body"><div v-if="opened" class="cloud-shade" @click.self="!passwordRecovery&&(opened=false)"><section class="cloud-dialog" role="dialog" aria-modal="true" aria-label="Pathly 个人中心" @keydown.esc="!passwordRecovery&&(opened=false)"><header><div><span class="section-kicker">TRAVEL, TOGETHER</span><h2>{{passwordRecovery?'设置新密码':user?'我的旅行':'让下一段旅程，有人同行'}}</h2></div><button class="text-button" aria-label="关闭个人中心" :disabled="passwordRecovery" @click="opened=false">×</button></header>
<section v-if="confirmation" aria-label="邮箱验证">
 <p role="status">{{{checking:'正在验证邮箱…',sent:'验证邮件已发送',signedIn:'邮箱已验证，已登录',verified:'邮箱已验证，请登录',failed:confirmationReasons[confirmation.code]||'验证链接无效，或未能确认验证结果。'}[confirmation.status]}}</p>
 <p v-if="confirmation.status==='sent'">请打开邮箱，点击邮件里的验证链接，就会回到 Pathly 查看验证结果。</p>
 <form v-if="['sent','failed'].includes(confirmation.status)&&isConfigured" @submit.prevent="resend">
  <label>注册邮箱<input v-model="confirmationEmail" type="email" autocomplete="email" required/></label>
  <button class="outline" :disabled="busy">重新发送验证邮件</button>
 </form>
 <p v-if="confirmationError" role="alert">{{confirmationError}}</p>
 <button v-if="['signedIn','verified','sent','failed'].includes(confirmation.status)" class="text-button" @click="afterConfirmation">{{confirmation.status==='signedIn'?(token?'继续处理邀请':'进入我的账号'):'前往登录'}}</button>
</section>
<p v-else-if="!isConfigured">账户与共享服务尚未配置。请先完成 Supabase 项目配置；原有本机旅行、搜索和地图仍可使用。</p>
<template v-else><form v-if="!user||passwordRecovery" @submit.prevent="authenticate"><nav v-if="!passwordRecovery" class="cloud-actions"><button type="button" class="text-button" @click="mode='login'">登录</button><button v-if="allowSignup" type="button" class="text-button" @click="mode='signup'">注册</button><button type="button" class="text-button" @click="mode='reset'">忘记密码</button></nav><label v-if="!passwordRecovery">邮箱<input v-model="email" type="email" autocomplete="email" required/></label><label v-if="mode!=='reset'||passwordRecovery">密码<input v-model="password" type="password" :autocomplete="mode==='login'?'current-password':'new-password'" minlength="8" required/></label><button class="primary" :disabled="busy">{{passwordRecovery?'保存新密码':mode==='signup'?'创建账户':mode==='reset'?'发送重置邮件':'登录'}}</button></form>
<template v-else><p>{{user.email}}</p><details><summary>昵称与个人头像</summary><form @submit.prevent="profile"><label>昵称<input v-model="nickname" maxlength="40" required/></label><div class="cloud-actions"><button v-for="a in ['🌿','🏔️','🌊','🌻','🧭']" :key="a" type="button" class="outline" :aria-pressed="avatar===a" @click="avatar=a">{{a}}</button></div><button class="outline" :disabled="busy">保存资料</button></form></details>
<p v-if="!trips.length">还没有云端旅行。生成行程后，点击「保存为云端旅行」即可在这里查看。</p><article v-for="t in trips" :key="t.id"><div><h3>{{t.name}}</h3><small>{{t.start_date||'日期待定'}} · {{t.trip_members?.[0]?.count||1}} 位同行者</small></div><button class="outline" :disabled="busy" @click="opened=false;$emit('open',t.id)">打开旅行 ↗</button></article><button class="text-button" :disabled="busy" @click="run(async()=>{const r=await signOut();if(r.error)throw r.error;message='已退出账号。'})">退出登录</button></template>
<div v-if="token" class="cloud-invite"><h3>同行邀请</h3><template v-if="invite"><p>{{invite.trip_name}} · {{invite.role==='editor'?'可共同编辑':'只读查看'}}</p><p>此链接只能接受一次，请不要转发给其他人。</p><button class="primary" :disabled="!user||busy||passwordRecovery" @click="join">接受邀请</button><small v-if="!user">请先登录或注册，再接受邀请。</small></template><p v-else>邀请可能已使用、已撤销或已过期，请向创建者确认。</p></div></template>
<p v-if="message" role="status">{{message}}</p></section></div></Teleport></template>
<style>.cloud-shade{position:fixed;inset:0;z-index:4000;background:#173b3066;display:grid;place-items:center;padding:20px}.cloud-dialog{box-sizing:border-box;width:min(640px,100%);max-height:90vh;overflow:auto;background:#faf8f3;color:#203c34;padding:32px;border-radius:12px;box-shadow:0 24px 80px #1234}.cloud-dialog header,.cloud-dialog article{display:flex;align-items:center;justify-content:space-between;gap:16px}.cloud-dialog h2,.cloud-dialog h3{font-family:'Source Han Serif SC',serif;font-weight:500}.cloud-dialog h2{font-size:26px}.cloud-dialog p{line-height:1.8}.cloud-dialog label{display:block;margin:18px 0}.cloud-dialog input{display:block;box-sizing:border-box;width:100%;padding:12px;margin-top:8px;border:1px solid var(--border);border-radius:5px;background:transparent;color:inherit;font:inherit}.cloud-actions{display:flex;gap:12px;flex-wrap:wrap;margin:12px 0}.cloud-dialog article,.cloud-invite{padding:20px 0;border-top:1px solid var(--border)}.cloud-dialog small{color:var(--text-secondary)}.cloud-dialog summary{cursor:pointer}.cloud-dialog [aria-pressed=true]{background:var(--primary-soft)}@media(max-width:600px){.cloud-dialog{padding:20px}.cloud-dialog h2{font-size:21px}}</style>
