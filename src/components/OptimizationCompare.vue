<script setup>
import {ref,watch} from 'vue';
import {compareTrip} from '../planner/tripComparison.js';
import {fingerprint} from '../assistant/session.js';
import {editMessage} from '../planner/editMessages.js';
const props=defineProps({plan:Object,settings:Object});
const emit=defineEmits(['apply']);
const result=ref(null),base=ref(''),error=ref('');
const labels={locked:'锁定日期或预约',count:'每日景点数量',load:'步行、疲劳或最忙一天的负荷',duplicate:'当前行程有重复地点',searchLimit:'已达搜索上限',constraints:'时间或行程约束',missingMust:'必去地点'};
watch(()=>[props.plan,props.settings],()=>{result.value=null;error.value='';});
function compute(){
 error.value='';
 base.value=fingerprint(props.plan,props.settings);
 const comparison=compareTrip(props.plan,props.settings);
 result.value={...comparison,rows:[{plan:props.plan,metrics:comparison.baseline,moved:[]},...comparison.alternatives]};
}
function apply(candidate){
 if(base.value!==fingerprint(props.plan,props.settings)){error.value='行程已变化，请重新比较。';return;}
 emit('apply',{plan:candidate.plan,settings:props.settings,base:base.value});
 result.value=null;
}
function reason(candidate){
 const savings=result.value.baseline.minutes-candidate.metrics.minutes;
 const load=result.value.baseline.busiest.minutes-candidate.metrics.busiest.minutes;
 const travel=savings>0?`预计少花 ${savings} 分钟在路上`:savings<0?`预计多花 ${-savings} 分钟在路上`:'总交通耗时持平';
 const busiest=load>0?`最忙一天少安排 ${load} 分钟`:'最忙一天的负荷持平';
 const first=candidate.moved[0];
 const grouped=candidate.moved.filter(move=>move.to===first.to).map(move=>move.name);
 return `${grouped.join('、')}调至第 ${dayNumber(first.to)} 天。${travel}，${busiest}。`;
}
function dayNumber(date){return props.plan.days.findIndex(day=>day.date===date)+1;}
</script>

<template>
 <section class="workbench-panel" aria-label="整趟行程对比">
  <header><h2>整趟行程怎么分天更合理？</h2><button class="outline" @click="compute">比较整趟行程</button></header>
  <div v-if="result">
   <p v-if="!result.alternatives.length">未找到可行的跨天备选方案。{{result.reasons.length?'影响调整的条件：'+result.reasons.map(code=>labels[code]||editMessage(code)).join('、')+'。':'当前景点和天数下没有可交换的安排。'}}</p>
   <div class="preview-columns">
    <section v-for="(candidate,index) in result.rows" :key="index">
     <h3>{{index?'备选 '+index:'当前方案'}}</h3>
     <div v-for="(day,dayIndex) in candidate.plan.days" :key="day.date">
      <h4>第 {{dayIndex+1}} 天 · {{day.date}}</h4>
      <ol>
       <li v-for="item in day.items" :key="item.place.id" :class="{'moved-stop':candidate.moved.some(move=>move.id===item.place.id)}">
        {{item.place.name}}
        <strong v-if="candidate.moved.some(move=>move.id===item.place.id)">（原第 {{dayNumber(candidate.moved.find(move=>move.id===item.place.id).from)}} 天）</strong>
       </li>
      </ol>
      <p>{{day.conflicts.length?'冲突：'+day.conflicts.map(editMessage).join('、'):'无时间或排程冲突'}}</p>
     </div>
     <p>全程交通 {{candidate.metrics.minutes}} 分钟 · 已查 {{candidate.metrics.measured}} 段 · 估算 {{candidate.metrics.estimated}} 段</p>
     <p>最忙第 {{dayNumber(candidate.metrics.busiest.date)}} 天 · {{candidate.metrics.busiest.stops}} 个景点 · 游览、餐休与交通共 {{candidate.metrics.busiest.minutes}} 分钟</p>
     <p v-if="index">{{reason(candidate)}}</p>
     <button v-if="index" class="outline" @click="apply(candidate)">采用备选 {{index}}</button>
    </section>
   </div>
  </div>
  <p v-if="error" role="alert">{{error}}</p>
 </section>
</template>
<style scoped>
.moved-stop{color:#285a43;background:#e4eddf}
.preview-columns section{min-width:0;overflow-wrap:anywhere}
</style>
