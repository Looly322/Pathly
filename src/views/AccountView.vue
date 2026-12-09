<script setup>
import FriendPanel from '../components/FriendPanel.vue';
import {clearPlaceCache} from '../services/placePresentation.js';
import {ref,computed,watch,onMounted,onBeforeUnmount} from 'vue';
import {user,passwordRecovery,signOut,resetPassword} from '../vendor/cairn/auth.js';
import {supabase} from '../vendor/cairn/client.js';
import {loadTrips,loadMembers,deleteOwnedTrip} from '../vendor/cairn/trips.js';
import {cloudMessage} from '../collaboration/session.js';
import {readLibrary} from '../services/travelLibrary.js';
import {loadPersonal,savePersonal,importPersonal,personalMessage,personalUnavailable} from '../services/personalCloud.js';
import {tripDraft,updateDraft} from '../state/tripDraft.js';
import LibraryView from './LibraryView.vue';
const emit=defineEmits(['back','new','open','cloud','add','login']);
const sections=[['profile','个人资料'],['trips','我的旅行'],['shared','协作旅行'],['friends','好友'],['history','历史记录'],['favorites','我的收藏'],['preferences','旅行偏好'],['settings','账号设置']];
const tab=ref('trips'),source=ref('cloud'),trips=ref([]),records=ref([]),busy=ref(false),message=ref(''),nickname=ref(''),avatar=ref('🌿'),prefRevision=ref(0);
const preferenceDefaults=()=>({pace:'balanced',walking:'medium',budget:500,transport:'transit',interests:['CULTURE','FOOD']});
const preferences=ref(preferenceDefaults());
const prefLabels={CULTURE:'历史文化',FOOD:'美食',NATURE:'自然',ART:'艺术',CITY_WALK:'城市漫步',NIGHTLIFE:'夜间活动'};
let version=0,timer;
const libraryState=ref('idle');
const cloudLibrary=computed(()=>['history','favorites'].includes(tab.value)&&source.value==='cloud');
const deleting=ref(false);
async function deleteTrip(trip){
 if(deleting.value||trip.owner_id!==user.value?.id||passwordRecovery.value)return;
 deleting.value=true;
 message.value='';
 try{
  const members=await loadMembers(trip.id);
  const others=members.filter(member=>member.user_id!==trip.owner_id);
  const impact=others.length?`\n另外 ${others.length} 位同行者将失去访问权限。`:'';
  if(!confirm(`确认永久删除「${trip.name}」？${impact}`))return;
  await deleteOwnedTrip(trip.id);
  ++version;
  trips.value=trips.value.filter(item=>item.id!==trip.id);
  busy.value=false;
 }catch(error){
  message.value=error.code==='PGRST202'?'云端删除功能尚未安装，请联系项目管理员。':
   error.code==='42501'?'只有旅行创建者可以删除，或这趟旅行已被删除。':cloudMessage(error);
 }finally{deleting.value=false;}
}
const title=computed(()=>sections.find(s=>s[0]===tab.value)?.[1]);
const visibleTrips=computed(()=>trips.value.filter(t=>tab.value==='trips'?t.owner_id===user.value?.id:t.owner_id!==user.value?.id||(t.trip_members?.[0]?.count||0)>1));
function cover(record){const value=record.cover_image_url||record.payload?.snapshot?.places?.find(p=>p.image)?.image;return typeof value==='string'&&(/^(https?:\/\/|\/)/.test(value))?value:'/images/home/dolomites.webp';}
function photoFallback(e){if(!e.target.src.endsWith('/images/home/dolomites.webp'))e.target.src='/images/home/dolomites.webp';}
async function refresh(){const run=++version,owner=user.value?.id;if(!owner){busy.value=false;return;}const checkingLibrary=cloudLibrary.value;if(checkingLibrary)libraryState.value='loading';busy.value=true;message.value='';try{
 if(['trips','shared'].includes(tab.value)){const data=await loadTrips();if(run===version&&owner===user.value?.id)trips.value=data;}
 else if(checkingLibrary){const data=await loadPersonal(tab.value);if(run===version&&owner===user.value?.id){records.value=data.filter(r=>!r.deleted);libraryState.value='ready';}}
 else if(tab.value==='preferences'){const data=await loadPersonal('preferences');if(run===version&&owner===user.value?.id){const saved=data.find(r=>r.id==='default'&&!r.deleted);if(saved){preferences.value={...preferences.value,...saved.payload};prefRevision.value=saved.revision;}}}
 }catch(e){if(run===version){if(checkingLibrary){records.value=[];libraryState.value='unavailable';}else message.value=['trips','shared'].includes(tab.value)?cloudMessage(e):personalMessage(e);}}finally{if(run===version)busy.value=false;}}
async function run(action){if(busy.value||passwordRecovery.value)return;const current=version;busy.value=true;message.value='';try{await action();}catch(e){if(current===version){if(cloudLibrary.value&&personalUnavailable(e)){records.value=[];libraryState.value='unavailable';}else message.value=personalMessage(e);}}finally{if(current===version)busy.value=false;}}
async function profile(){await run(async()=>{const {error}=await supabase.auth.updateUser({data:{nickname:nickname.value.trim(),avatar:avatar.value}});if(error)throw error;message.value='资料已保存到账号。';});}
async function importLocal(){if(!user.value||libraryState.value!=='ready'||!confirm('将这台设备上的记录导入当前账号？本机记录会保留。'))return;const kind=tab.value,current=version;await run(async()=>{const n=await importPersonal(kind,readLibrary(kind));const data=await loadPersonal(kind);if(current===version){message.value=`已保存 ${n} 条本机记录到当前账号，原本机记录保留。`;records.value=data.filter(r=>!r.deleted);}});}
async function removeRecord(r){if(!cloudLibrary.value||libraryState.value!=='ready'||!confirm('从当前账号的云端收藏/历史中移除此记录？本机副本不受影响。'))return;const current=version;await run(async()=>{await savePersonal(r.kind,r.id,r.payload,r.revision,true);if(current===version)records.value=records.value.filter(x=>x.id!==r.id);});}
async function savePreferences(){await run(async()=>{const data=await savePersonal('preferences','default',preferences.value,prefRevision.value);prefRevision.value=data.revision;message.value='偏好已保存，可在其他设备登录后读取。';});}
function usePreferences(){updateDraft({...tripDraft,...preferences.value});message.value='已应用到当前草稿，目的地和日期保留。';}
function clearCache(){
 try{clearPlaceCache();message.value='已清理景点图片和说明缓存。';}
 catch{message.value='暂时无法清理缓存。';}
}
async function logout(){await run(async()=>{const {error}=await signOut();if(error)throw error;emit('back');});}
watch(tab,()=>{libraryState.value='idle';});
watch([tab,source],refresh);
watch(()=>user.value?.id,()=>{version++;records.value=[];trips.value=[];prefRevision.value=0;preferences.value=preferenceDefaults();nickname.value=user.value?.user_metadata?.nickname||'';avatar.value=user.value?.user_metadata?.avatar||'🌿';if(!user.value)source.value='local';else{source.value='cloud';refresh();}},{immediate:true});
onMounted(()=>{timer=setInterval(()=>{if(!busy.value&&user.value&&!document.hidden&&['trips','shared','history','favorites'].includes(tab.value))refresh();},30000);});
onBeforeUnmount(()=>{version++;clearInterval(timer);});
</script>
<template><main class="personal-page"><aside class="personal-nav"><button class="text-button" @click="$emit('back')">← 返回旅程</button><div class="personal-avatar">{{avatar}}</div><h1>{{user?.user_metadata?.nickname||'旅行者'}}</h1><p>{{user?.email||'本机旅行空间'}}</p><button v-if="!user" class="outline" @click="$emit('login')">登录，连接你的旅行</button><nav aria-label="个人中心导航"><button v-for="[id,label] in sections" :key="id" :aria-current="tab===id?'page':undefined" @click="tab=id">{{label}} <span>↗</span></button></nav><button class="primary" @click="$emit('new')">＋ 新建旅行计划</button></aside>
<section class="personal-content"><header><div><span class="section-kicker">YOUR TRAVEL JOURNAL</span><h2>{{title}}</h2></div><button v-if="user&&tab!=='favorites'" class="text-button" :disabled="busy" @click="refresh">刷新云端 ↻</button></header><p v-if="message" role="status" class="personal-notice">{{message}}</p><p v-if="passwordRecovery">请先完成密码重置，再修改个人资料。</p><p v-if="busy" role="status">正在同步你的旅行…</p>
<FriendPanel v-if="tab==='friends'" @open="emit('cloud',$event)"/><template v-else-if="tab==='profile'"><form v-if="user" class="personal-form" @submit.prevent="profile"><label>邮箱<input :value="user.email" disabled/></label><label>昵称<input v-model="nickname" required maxlength="40"/></label><fieldset><legend>选择个人头像</legend><button v-for="a in ['🌿','🏔️','🌊','🌻','🧭']" :key="a" type="button" class="avatar-choice" :aria-pressed="avatar===a" @click="avatar=a">{{a}}</button></fieldset><button class="primary" :disabled="busy||passwordRecovery">保存资料</button></form><p v-else>登录后可以编辑昵称和个人头像。</p></template>
<template v-else-if="['trips','shared'].includes(tab)"><p>{{tab==='shared'?'与同行者一起安排每一天。成员权限沿用原共享旅行规则。':'保存到云端的旅行，在不同设备上接着规划。'}}</p><div class="personal-grid"><article v-for="trip in visibleTrips" :key="trip.id" class="travel-card"><img :src="cover(trip)" alt="旅行封面示意" @error="photoFallback"/><div><small>{{trip.start_date||'日期待定'}}</small><h3>{{trip.name}}</h3><p>{{trip.owner_id===user?.id?'我创建的旅行':'同行者共享'}} · {{trip.trip_members?.[0]?.count||1}} 位成员</p><button class="outline" @click="$emit('cloud',trip.id)">{{tab==='shared'?'进入协作空间':'查看 / 继续编辑'}} ↗</button><button v-if="tab==='trips'&&trip.owner_id===user?.id" class="text-button" :disabled="deleting||passwordRecovery" @click="deleteTrip(trip)">删除</button></div></article></div><p v-if="!visibleTrips.length&&!busy">还没有云端旅行。生成行程后，点击「保存为云端旅行」即可在这里查看。</p></template>
<template v-else-if="['history','favorites'].includes(tab)"><div v-if="tab!=='favorites'||source==='local'" class="personal-tabs"><button :aria-pressed="source==='cloud'" :disabled="!user" @click="source='cloud'">我的云端</button><button :aria-pressed="source==='local'" @click="source='local'">{{tab==='favorites'?'查看本机收藏':'这台设备'}}</button><button v-if="libraryState==='ready'&&user" :disabled="busy||passwordRecovery" @click="importLocal">将本机记录保存到当前账号</button></div><LibraryView v-if="source==='local'" :key="tab" :kind="tab" @open="(...args)=>emit('open',...args)" @add="$emit('add',$event)" @back="$emit('back')"/><div v-else-if="libraryState==='unavailable'" class="personal-notice"><p role="status">暂时无法同步</p><button class="outline" @click="refresh">重试</button> <button class="outline" @click="source='local'">{{tab==='favorites'?'查看本机收藏':'查看本机历史'}}</button></div><template v-else-if="libraryState==='ready'"><div class="personal-grid"><article v-for="r in records" :key="r.id" class="travel-card"><img :src="cover(r)" alt="旅行封面示意" @error="photoFallback"/><div><small>{{r.payload.createdAt?.slice(0,10)}}</small><h3>{{r.payload.snapshot?.destination?.displayName||r.payload.name||'旅行记录'}}</h3><button v-if="r.payload.snapshot" class="outline" @click="$emit('open',r.payload.snapshot,true)">查看 / 继续编辑 ↗</button><template v-else><p>{{r.payload.data?.address}}</p><button class="outline" @click="$emit('add',r.payload)">加入旅行计划</button></template><button class="text-button" :disabled="busy" @click="removeRecord(r)">移除云端记录</button></div></article></div><p v-if="!records.length&&!busy">{{tab==='favorites'?'还没有云端收藏':'还没有保存的行程版本。打开一趟旅行，点击「保存到历史」即可在这里查看。'}}</p><button v-if="tab==='favorites'" class="text-button" @click="source='local'">查看本机收藏</button></template></template>
<template v-else-if="tab==='preferences'"><form class="personal-form" @submit.prevent="savePreferences"><label>旅行节奏<select v-model="preferences.pace"><option value="relaxed">轻松游</option><option value="balanced">均衡游</option><option value="efficient">高效游</option></select></label><label>步行接受程度<select v-model="preferences.walking"><option value="low">少</option><option value="medium">中等</option><option value="high">多</option></select></label><label>同行每日预算（元）<input v-model.number="preferences.budget" type="number" min="0" max="100000" required/></label><label>交通偏好<select v-model="preferences.transport"><option value="transit">公共交通</option><option value="walking">步行</option><option value="driving">驾车</option></select></label><fieldset><legend>旅行兴趣</legend><label v-for="(label,id) in prefLabels" :key="id" class="interest-check"><input type="checkbox" :value="id" v-model="preferences.interests"/>{{label}}</label></fieldset><button class="primary" :disabled="!user||busy||passwordRecovery">保存到账号</button><button class="outline" type="button" @click="usePreferences">应用到当前规划</button></form></template>
<template v-else-if="tab==='settings'"><h3>此设备</h3><button class="outline" @click="clearCache">清理缓存</button><h3>账号与安全</h3><p>密码由 Supabase Auth 管理。重置链接发送到你的账号邮箱。</p><button class="outline" :disabled="!user||busy" @click="run(async()=>{const r=await resetPassword(user.email);if(r.error)throw r.error;message='已请求发送重置邮件，请检查邮箱。'})">发送密码重置邮件</button><button class="text-button" :disabled="!user||busy||passwordRecovery" @click="logout">退出登录</button><p>退出不会删除本机历史、收藏或云端旅行。</p></template>
</section></main></template>
<style scoped>
.personal-page{--primary:#245442;--primary-dark:#193c30;--primary-soft:#e5eadf;display:grid;grid-template-columns:250px minmax(0,1fr);gap:48px;max-width:1440px;margin:auto;padding:48px 5%;min-height:85vh;background:#faf8f3;color:#203c34}.personal-nav{border-right:1px solid #dce0d5;padding-right:26px}.personal-avatar{font-size:44px;margin-top:32px}.personal-nav h1{font:28px 'Songti SC',serif;margin:12px 0}.personal-nav p{font-size:12px;overflow-wrap:anywhere;color:#6b7a6c}.personal-nav nav{display:grid;gap:5px;margin:26px 0}.personal-nav nav button{display:flex;justify-content:space-between;text-align:left;border:0;background:none;padding:14px;color:inherit;font:inherit;border-radius:6px}.personal-nav nav [aria-current=page]{background:#e5eadf}.personal-content{min-width:0}.personal-content header{display:flex;justify-content:space-between;align-items:center}.personal-content h2{font:38px 'Songti SC',serif;margin:12px 0 28px}.personal-content p{line-height:1.8}.personal-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:24px;margin-top:28px}.travel-card{background:#fffdf8;border:1px solid #e2e2d8;border-radius:12px;overflow:hidden}.travel-card img{width:100%;height:180px;object-fit:cover}.travel-card>div{padding:20px}.travel-card h3{font:25px 'Songti SC',serif;margin:12px 0}.travel-card small{color:#6b7a6c}.personal-form{max-width:560px}.personal-form>label{display:grid;gap:8px;margin:20px 0}.personal-form input:not([type=checkbox]),.personal-form select{padding:12px;border:1px solid #cdd6c8;background:#fffdf8;border-radius:5px;font:inherit;color:inherit}.personal-form fieldset{border:1px solid #dce0d5;padding:18px;margin:24px 0}.avatar-choice{font-size:28px;background:none;border:1px solid transparent;padding:10px}.avatar-choice[aria-pressed=true]{border-color:#315c48;background:#e8eddf}.interest-check{display:inline-flex;gap:6px;margin:10px}.personal-tabs{display:flex;gap:12px;flex-wrap:wrap;margin:24px 0}.personal-tabs button{padding:10px;border:1px solid #dce0d5;background:#faf8f3;color:inherit}.personal-tabs [aria-pressed=true]{background:#e5eadf}.personal-notice{background:#eef0e7;padding:15px;border-radius:6px}.personal-content :deep(.travel-library){padding:12px 0;min-height:0}.personal-content :deep(.travel-library>h1),.personal-content :deep(.travel-library>button:first-child){display:none}.personal-form button{margin:5px}.personal-page button{cursor:pointer}@media(max-width:760px){.personal-page{grid-template-columns:1fr;gap:24px;padding:24px 5%}.personal-nav{border-right:0;border-bottom:1px solid #dce0d5;padding:0 0 20px}.personal-nav nav{grid-template-columns:repeat(2,1fr)}.personal-content h2{font-size:30px}}
</style>
