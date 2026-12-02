<script setup>
import {editMessage} from '../planner/editMessages.js';
import {ref} from 'vue';
import {compareDay} from '../planner/optimizationComparison.js';
import {fingerprint} from '../assistant/session.js';
const props=defineProps({plan:Object,settings:Object,dayIndex:Number});const emit=defineEmits(['apply']);
const result=ref(null),base=ref(''),error=ref('');
function compute(){error.value='';base.value=fingerprint(props.plan,props.settings);result.value=compareDay(props.plan.days[props.dayIndex],props.settings,props.plan.id);}
function diagram(key){
 const items=result.value.schedule.items.map(i=>i.place),xs=items.map(p=>p.longitude),ys=items.map(p=>p.latitude);
 const minX=Math.min(...xs),minY=Math.min(...ys),dx=Math.max(...xs)-minX||.01,dy=Math.max(...ys)-minY||.01;
 return result.value[key].ids.map((id,index)=>{const p=items.find(p=>p.id===id);return {x:25+(p.longitude-minX)/dx*250,y:150-(p.latitude-minY)/dy*125,name:p.name,index};});
}
function apply(){if(base.value!==fingerprint(props.plan,props.settings)){error.value='原行程已变化，请重新计算。';return;}
 const plan=JSON.parse(JSON.stringify(props.plan));const index=plan.days.findIndex(d=>d.date===result.value.date);
 plan.days[index]={...plan.days[index],...result.value.schedule,userEdited:true,transportReviewed:false};
 emit('apply',{plan,settings:JSON.parse(JSON.stringify(props.settings)),base:base.value});result.value=null;
}
</script>
<template><section class="workbench-panel" aria-label="路线优化对比"><header><div><span class="section-kicker">ROUTE LAB</span><h2>同样的景点，怎样走更合适？</h2></div><button class="outline" @click="compute">计算当前日期对比</button></header><p class="estimate-note">固定景点、停留时间、酒店、餐饮和交通数据，比较原顺序、最近邻 + 2-opt、约束搜索。未知路段仍是估算，不保证每次都有改善。</p><div v-if="result"><p>{{result.date}} · {{result.evaluations}} 次排程校验 · {{result.elapsedMs.toFixed(2)}} ms{{result.exhausted?' · 已达搜索上限':''}}</p><div class="comparison-scroll"><table><thead><tr><th>方案</th><th>交通距离</th><th>交通耗时</th><th>时间冲突事件</th><th>约束冲突类型</th><th>估算路段</th></tr></thead><tbody><tr v-for="[key,label] in [['before','原顺序'],['heuristic','最近邻 + 2-opt'],['after','有界约束搜索']]" :key="key"><th>{{label}}</th><td>{{result[key].km.toFixed(2)}} km</td><td>{{result[key].minutes}} 分钟</td><td>{{result[key].timeConflicts}}</td><td>{{result[key].conflicts.length}} {{result[key].conflicts.map(editMessage).join(' / ')}}</td><td>{{result[key].estimatedLegs}}</td></tr></tbody></table></div><div class="preview-columns"><div v-for="[key,label] in [['before','优化前'],['after','优化后']]" :key="key"><h3>{{label}}</h3><svg v-if="result[key].ids.length" viewBox="0 0 310 185" role="img" :aria-label="label+'路线顺序示意，不是导航'"><polyline :points="diagram(key).map(p=>p.x+','+p.y).join(' ')" fill="none" stroke="#6d8958" stroke-width="3"/><g v-for="p in diagram(key)" :key="p.index"><title>{{p.name}}</title><circle :cx="p.x" :cy="p.y" r="12" fill="#31583f"/><text :x="p.x" :y="p.y+4" text-anchor="middle" fill="white" font-size="12">{{p.index+1}}</text></g></svg><small>相同坐标范围 · 直线顺序示意</small><p>{{result[key].order.join(' → ')||'暂无景点'}}</p></div></div><p v-if="!result.applicable" class="workbench-error">没有找到可行方案，不能应用。</p><button class="primary" :disabled="!result.applicable" @click="apply">确认采用优化顺序</button></div><p v-if="error" role="alert">{{error}}</p></section></template>
