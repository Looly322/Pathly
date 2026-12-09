<script setup>
import {computed,ref,watch} from 'vue';
import {user,passwordRecovery} from '../vendor/cairn/auth.js';
import {friendAction,friendError} from '../services/friends.js';
const emit=defineEmits(['open']);
const data=ref(null),lookup=ref(null),query=ref(''),busy=ref(false),message=ref('');
const code=computed(()=>query.value.trim());
const groups=[{title:'收到的申请',matches:p=>!p.accepted&&p.incoming,actions:[['accept','接受'],['decline','拒绝']]},
 {title:'发出的申请',matches:p=>!p.accepted&&!p.incoming,actions:[['withdraw','撤回']]},
 {title:'已添加的好友',matches:p=>p.accepted,actions:[['remove','移除']]}];
watch(code,()=>lookup.value=null,{flush:'sync'});
async function run(action,args={}){
 if(busy.value||!user.value||passwordRecovery.value)return;
 const owner=user.value.id;
 busy.value=true;message.value='';
 try{
  const result=await friendAction(action,args);
  if(user.value?.id!==owner)return;
  if(action==='lookup'){if(args.p_code===code.value)lookup.value=result;return;}
  data.value=action==='list'?result:await friendAction('list');
  if(user.value?.id!==owner){data.value=null;return;}
  if(action==='request'){lookup.value=null;query.value='';message.value='好友申请已处理。';}
  if(action==='join')emit('open',result);
 }catch(error){if(user.value?.id===owner)message.value=friendError(error);}
 finally{busy.value=false;}
}
watch(()=>user.value?.id,()=>{data.value=null;lookup.value=null;run('list');},{immediate:true});
async function copy(){try{await navigator.clipboard.writeText(data.value.code);message.value='好友码已复制。';}catch{message.value='请选中好友码手动复制。';}}
</script>
<template>
 <p v-if="!user">登录后可以添加好友。</p>
 <section v-else>
  <button class="text-button" :disabled="busy" @click="run('list')">刷新好友与邀请</button>
  <p v-if="message" role="status">{{message}}</p>
  <template v-if="data">
   <label>我的好友码 <input readonly :value="data.code" @focus="$event.target.select()"/></label>
   <button class="outline" @click="copy">复制好友码</button>
   <form class="personal-form" @submit.prevent="run('lookup',{p_code:code})">
    <label>查找好友<input v-model="query" required pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" placeholder="粘贴对方的好友码"/></label>
    <button class="outline" :disabled="busy||passwordRecovery">查找</button>
   </form>
   <p v-if="lookup">{{lookup.avatar}} {{lookup.nickname}} <button class="outline" :disabled="busy" @click="run('request',{p_code:code})">发送申请</button></p>
   <section v-for="group in groups" :key="group.title">
    <h3>{{group.title}}</h3>
    <p v-if="!data.relationships.some(group.matches)">暂无</p>
    <p v-for="person in data.relationships.filter(group.matches)" :key="person.id">
     {{person.avatar}} {{person.nickname}}
     <button v-for="[action,label] in group.actions" :key="action" class="text-button" :disabled="busy||passwordRecovery" @click="run(action,{p_peer:person.id})">{{label}}</button>
    </p>
   </section>
   <section>
    <h3>收到的同行邀请</h3>
    <p v-if="!data.invites.length">暂无</p>
    <p v-for="invite in data.invites" :key="invite.id">
     {{invite.avatar}} {{invite.nickname}} 邀请你加入「{{invite.trip}}」 · {{invite.role==='editor'?'共同编辑':'只读查看'}}
     <button class="outline" :disabled="busy||passwordRecovery" @click="run('join',{p_invite:invite.id})">接受旅行邀请</button>
     <button class="text-button" :disabled="busy||passwordRecovery" @click="run('ignore',{p_invite:invite.id})">拒绝旅行邀请</button>
    </p>
   </section>
  </template>
 </section>
</template>
