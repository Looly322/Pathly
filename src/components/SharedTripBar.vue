<script setup>
import {friendAction,friendError} from '../services/friends.js';
import {invitationUrl,publicPathlyUrl} from '../services/inviteUrls.js';
import {ref,watch} from 'vue';
import {isConfigured} from '../vendor/cairn/client.js';import {user} from '../vendor/cairn/auth.js';
import {loadMembers,loadInvites,createInvite,revokeInvite,removeCollaborator,changeRole} from '../vendor/cairn/trips.js';
import {shared,cloudMessage,saveShared,refreshShared,acceptRemote} from '../collaboration/session.js';
const emit=defineEmits(['create','fork']);const opened=ref(false),members=ref([]),invites=ref([]),email=ref(''),role=ref('editor'),error=ref(''),busy=ref(false),link=ref('');
async function run(fn){busy.value=true;error.value='';try{await fn();}catch(e){error.value=cloudMessage(e);}finally{busy.value=false;}}
async function refresh(){[members.value,invites.value]=await Promise.all([loadMembers(shared.id),loadInvites(shared.id)]);}
const friends=ref([]),friendId=ref(''),friendNotice=ref('');
async function loadFriends(){
 try{friends.value=(await friendAction('list')).relationships.filter(person=>person.accepted);friendNotice.value=friends.value.length?'':'还没有可邀请的好友。';}
 catch(error){friendNotice.value=friendError(error);}
}
function show(){opened.value=true;friends.value=[];friendId.value='';friendNotice.value='';run(async()=>{await refresh();if(shared.role==='owner')await loadFriends();});}
async function inviteFriend(){
 if(!friendId.value||busy.value)return;
 busy.value=true;friendNotice.value='';
 try{await friendAction('invite',{p_trip:shared.id,p_peer:friendId.value,p_role:role.value});friendNotice.value='已发送站内邀请。请好友在个人中心的「好友」页查看。';}
 catch(error){friendNotice.value=friendError(error);}
 finally{busy.value=false;}
}
watch(()=>shared.id,()=>{opened.value=false;members.value=[];invites.value=[];link.value='';});
async function invite(){await run(async()=>{const base=publicPathlyUrl();if(!base){error.value='请先配置 Pathly 线上域名，再生成邀请链接。';return;}const r=await createInvite(shared.id,email.value.trim(),role.value);link.value=invitationUrl(r.token,base);await refresh();});}
</script>
<template><section class="shared-trip-bar" aria-label="共享旅行"><template v-if="!shared.id"><button class="text-button" :disabled="!isConfigured||!user" @click="$emit('create')">邀请同行者 ↗</button><small>{{!isConfigured?'共享服务待配置':!user?'登录后可将这份行程保存到云端，与同行者共同规划':'创建云端旅行，保留当前本机记录'}}</small></template><template v-else><div><span>共同规划 · {{({owner:'创建者',editor:'可编辑',viewer:'只读'})[shared.role]||'权限待确认'}}</span><small>{{shared.saving?'正在同步…':shared.dirty?'有尚未同步的修改':'已保存版本 '+shared.revision}} · {{shared.connected?'实时连接中':'正在核对连接'}}</small></div><div class="cloud-actions"><button class="text-button" @click="show">{{shared.role==='owner'?'邀请同行者':'同行成员'}}</button><button v-if="shared.role!=='viewer'" class="text-button" :disabled="!shared.dirty||shared.saving||!!shared.remote" @click="run(saveShared)">同步修改</button><button class="text-button" @click="refreshShared">检查更新</button></div><p v-if="shared.error" role="status">{{shared.error}}</p><div v-if="shared.remote" class="cloud-actions"><button class="outline" @click="$emit('fork')">将我的修改另存为新旅行</button><button class="outline" @click="confirm('载入同行者最新版本？当前未同步修改将被替换，可先另存。')&&acceptRemote()">载入同行者版本</button></div></template></section>
<Teleport to="body"><div v-if="opened" class="cloud-shade" @click.self="opened=false"><section class="cloud-dialog" role="dialog" aria-modal="true" aria-label="同行成员"><header><h2>一起，把旅程安排好</h2><button class="text-button" aria-label="关闭同行成员" @click="opened=false">×</button></header><article v-for="m in members" :key="m.id"><div>{{m.email}}<small> · {{({owner:'创建者',editor:'编辑者',viewer:'只读成员'})[m.role]}}</small></div><div v-if="shared.role==='owner'&&m.role!=='owner'"><button class="text-button" :disabled="busy" @click="run(async()=>{await changeRole(shared.id,m.user_id,m.role==='viewer'?'editor':'viewer');await refresh();})">{{m.role==='viewer'?'允许编辑':'设为只读'}}</button><button class="text-button" :disabled="busy" @click="confirm('移除此成员的旅行访问权限？')&&run(async()=>{await removeCollaborator(shared.id,m.user_id);await refresh();})">移除</button></div></article>
<form v-if="shared.role==='owner'" @submit.prevent="inviteFriend">
<label>从好友列表选择<select v-model="friendId"><option value="">选择好友</option><option v-for="friend in friends" :key="friend.id" :value="friend.id">{{friend.avatar}} {{friend.nickname}}</option></select></label>
<button class="outline" :disabled="busy||!friendId">发送站内邀请（{{role==='editor'?'共同编辑':'只读查看'}}）</button>
<p v-if="friendNotice" role="status">{{friendNotice}}</p></form>
<form v-if="shared.role==='owner'" @submit.prevent="invite"><label>邀请备注（对方邮箱）<input v-model="email" type="email" required/></label><p>链接持有人登录后可以接受，不校验邮箱归属；请只发给对应同行者。</p><div class="cloud-actions"><button type="button" class="outline" :aria-pressed="role==='editor'" @click="role='editor'">共同编辑</button><button type="button" class="outline" :aria-pressed="role==='viewer'" @click="role='viewer'">只读查看</button></div><button class="primary" :disabled="busy">生成邀请链接</button><label v-if="link">复制链接发给同行者<input :value="link" readonly @focus="$event.target.select()"/></label></form>
<div v-if="shared.role==='owner'"><h3>尚未接受的邀请</h3><article v-for="i in invites" :key="i.id"><span>{{i.email}} · {{i.role==='editor'?'编辑':'只读'}}</span><button class="text-button" :disabled="busy" @click="run(async()=>{await revokeInvite(i.token);link='';await refresh();})">撤销邀请</button></article></div><p v-if="error" role="alert">{{error}}</p></section></div></Teleport></template>
<style scoped>.shared-trip-bar{margin:22px 0;padding:16px 0;border-top:1px solid var(--border);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;color:var(--text-primary)}small{display:block;font-size:12px;color:var(--text-secondary);line-height:1.8}p{flex-basis:100%;line-height:1.8}.cloud-actions{margin:0}</style>
