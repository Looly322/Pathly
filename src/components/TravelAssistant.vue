<script setup>
import {ref,onMounted,onBeforeUnmount,computed} from 'vue';
import {samePlace} from '../planner/identity.js';
import {sightseeingEligible} from '../planner/attractionEligibility.js';
import {weatherCoordinates} from '../services/weatherService.js';
import {clock} from '../planner/planner.js';
import {createSession,runAssistant,fingerprint,summarize} from '../assistant/session.js';
const props=defineProps({plan:Object,settings:Object,candidates:Array,destination:Object});
const emit=defineEmits(['apply']);
const status=ref({enabled:false,message:'正在检查模型配置…'}),task=ref(''),busy=ref(false),error=ref(''),trace=ref([]),preview=ref(null);
const action=ref('move_place'),placeId=ref(''),replacementId=ref(''),dayIndex=ref(0),position=ref(1);
let controller,disposed=false;
const activePlaces=computed(()=>props.plan.days.flatMap(d=>d.items.map(i=>i.place)));
const available=computed(()=>props.candidates.filter(p=>sightseeingEligible(p,props.settings)&&!activePlaces.value.some(q=>samePlace(q,p))));
const names={get_current_plan:'读取当前计划',get_weather:'查询真实天气',search_alternatives:'搜索候选景点',remove_place:'删除景点',replace_place:'替换景点',add_place:'添加景点',move_place:'调整顺序 / 跨天移动',lock_place:'锁定必去景点',optimize_day:'约束路线优化',validate_plan:'校验修改后的计划'};
async function readJson(response){const data=await response.json();if(!response.ok)throw Error(data.error||'服务不可用');return data;}
onMounted(async()=>{try{const data=await fetch('/api/assistant/status').then(readJson);if(!disposed)status.value=data;}catch{status.value={enabled:false,message:'助手服务未连接，请启动后端；手动编辑仍可使用。'};}});
onBeforeUnmount(()=>{disposed=true;controller?.abort();});
function cancel(){controller?.abort();preview.value=null;error.value='';}
async function weather(){const raw=Number.isFinite(props.destination?.latitude)?props.destination:props.destination?.city||props.settings.hotel;
 const p=weatherCoordinates(raw||{});
 if(!Number.isFinite(p?.latitude)||!Number.isFinite(p?.longitude))throw Error('目的地坐标缺失，无法查询天气');
 const data=await fetch(`/api/assistant/run?tool=get_weather&latitude=${p.latitude}&longitude=${p.longitude}`,{signal:controller?.signal}).then(readJson);
 return {source:data.result.source,timezone:data.result.timezone,fetchedAt:data.result.fetchedAt,daily:data.result.daily};
}
async function submit(){
 if(!status.value.enabled||busy.value||!task.value.trim())return;
 preview.value=null;error.value='';trace.value=[];busy.value=true;controller=new AbortController();
 const base=fingerprint(props.plan,props.settings),before=summarize(props.plan,props.settings);
 try{
  const result=await runAssistant({task:task.value,plan:props.plan,settings:props.settings,candidates:props.candidates,weather,signal:controller.signal,
   onTrace:item=>trace.value.push(item),step:(body,signal)=>fetch('/api/assistant/step',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal}).then(readJson)});
  if(!disposed)preview.value={...result,base,before};
 }catch(e){if(!disposed)error.value=e.name==='AbortError'?'已取消，正式行程未修改。':e.message;}
 finally{if(!disposed)busy.value=false;}
}
async function manual(){
 preview.value=null;error.value='';trace.value=[];
 const base=fingerprint(props.plan,props.settings),before=summarize(props.plan,props.settings);
 const session=createSession(props.plan,props.settings,props.candidates);
 const args=action.value==='optimize_day'?{dayIndex:Number(dayIndex.value)}:{placeId:placeId.value};
 if(['move_place','add_place'].includes(action.value))Object.assign(args,{dayIndex:Number(dayIndex.value),position:Number(position.value)-1});
 if(action.value==='replace_place')args.replacementId=replacementId.value;
 try{await session.execute(action.value,args);const validation=await session.execute('validate_plan');
  preview.value={plan:session.plan,settings:session.settings,base,before,validation,summary:'手动修改预览（未调用模型）'};
 }catch(e){error.value='未修改：'+e.message;}
}
const after=computed(()=>preview.value?summarize(preview.value.plan,preview.value.settings):null);
function confirm(){const p=preview.value;if(!p)return;if(p.base!==fingerprint(props.plan,props.settings)){error.value='原行程或交通数据已变化，请重新生成预览。';preview.value=null;return;}emit('apply',p);preview.value=null;}
</script>
<template><section class="workbench-panel" aria-label="AI旅行助手"><header><div><span class="section-kicker">TRAVEL ASSISTANT</span><h2>和你的行程商量一下</h2></div><span>{{status.enabled?'真实模型已启用':'AI 未配置'}}</span></header><p class="estimate-note">{{status.message}} 修改只发生在草稿，确认后才更新正式行程。请求会将当前行程摘要发送给已配置的模型服务。</p>
<form @submit.prevent="submit"><label for="assistant-request">你想怎样调整？</label><textarea id="assistant-request" v-model="task" maxlength="2000" placeholder="例如：把第二天的博物馆移到第一天下午，酒店和锁定景点保持不变。" :disabled="busy"></textarea><div class="trip-actions"><button class="primary" :disabled="!status.enabled||busy||!task.trim()">{{busy?'正在调用工具…':'生成修改预览'}}</button><button v-if="busy" type="button" class="outline" @click="cancel">停止</button></div></form>
<ol v-if="trace.length" class="tool-trace" aria-label="工具执行记录"><li v-for="(item,i) in trace" :key="i">{{names[item.tool]||item.tool}} · {{item.ok?'执行完成':'未通过'}}<span v-if="item.error">：{{item.error}}</span></li></ol>
<details :open="!status.enabled"><summary>手动编辑工作台 · 无需模型</summary><div class="workbench-fields"><label>操作<select aria-label="操作" v-model="action" :disabled="busy"><option v-for="key in ['add_place','remove_place','replace_place','move_place','lock_place','optimize_day']" :key="key" :value="key">{{names[key]}}</option></select></label><label v-if="action!=='optimize_day'">景点<select aria-label="景点" v-model="placeId" :disabled="busy"><option value="">选择景点</option><option v-for="p in action==='add_place'?available:activePlaces" :key="p.id" :value="p.id">{{p.name}}</option></select></label><label v-if="action==='replace_place'">替代景点<select v-model="replacementId"><option value="">选择替代地点</option><option v-for="p in available" :key="p.id" :value="p.id">{{p.name}}</option></select></label><label v-if="['move_place','add_place','optimize_day'].includes(action)">目标日期<select aria-label="目标日期" v-model="dayIndex"><option v-for="(d,i) in plan.days" :key="d.date" :value="i">{{d.date}}</option></select></label><label v-if="['move_place','add_place'].includes(action)">插入位置（从 1 开始）<input v-model.number="position" type="number" min="1" :max="(plan.days[Number(dayIndex)]?.items.length||0)+1"></label></div><button class="outline" :disabled="busy" @click="manual">预览手动修改</button></details>
<p v-if="error" role="alert" class="workbench-error">{{error}}</p>
<div v-if="preview" class="change-preview" aria-label="修改预览"><h3>确认前，看看有哪些变化</h3><p>{{preview.summary}}</p><div class="preview-columns"><section><h4>修改前</h4><div v-for="d in preview.before.days" :key="d.date"><strong>{{d.date}}</strong><ol><li v-for="p in d.stops" :key="p.id">{{p.name}} {{p.locked?'🔒':''}} · {{clock(p.start)}}—{{clock(p.end)}}</li></ol></div></section><section><h4>修改后</h4><div v-for="d in after.days" :key="d.date"><strong>{{d.date}}</strong><ol><li v-for="p in d.stops" :key="p.id">{{p.name}} {{p.locked?'🔒':''}} · {{clock(p.start)}}—{{clock(p.end)}}</li></ol></div></section></div><p>约束校验：{{preview.validation.valid?'通过':'未通过'}}。酒店保持不变。</p><details v-if="preview.validation.warnings.length"><summary>查看待核实信息（{{preview.validation.warnings.length}}）</summary><p v-for="w in [...new Set(preview.validation.warnings)]" :key="w">{{w}}</p></details><div class="trip-actions"><button class="primary" :disabled="!preview.validation.valid||busy" @click="confirm">确认更新行程</button><button class="outline" @click="cancel">放弃修改</button></div></div></section></template>
