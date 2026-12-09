<script setup>
import {ref,watch} from 'vue';
import {language} from '../i18n';
import {loadOfficialHours} from '../services/officialHours';
const props=defineProps({place:Object,city:String,date:String});
const hours=ref(null);
watch(()=>[props.place.name,props.place.nameZh,props.city,props.date],async ([name,nameZh,city,date],_,cleanup)=>{
 hours.value=null;
 let current=true;
 cleanup(()=>{current=false;});
 const result=await loadOfficialHours({name,nameZh},city,date);
 if(current)hours.value=result;
},{immediate:true});
</script>
<template>
 <section v-if="hours?.source" class="official-hours">
 <p>
  <span v-if="hours.closed">{{language==='zh'?'当天闭馆 · ':'Closed on this date · '}}</span>
  <span v-else-if="hours.open">{{hours.open}}–{{hours.close}}<template v-if="hours.lastAdmission"> · {{language==='zh'?'最晚入场':'Last admission'}} {{hours.lastAdmission}}</template> · </span>
  <a :href="hours.source" target="_blank" rel="noopener noreferrer" @click.stop>{{language==='zh'?'查看官方开放时间':'View official opening hours'}}</a>
 </p>
 <ul v-if="hours.prices?.length">
  <li v-for="price in hours.prices" :key="price.ticket+price.amount+price.currency">
   {{price.ticket}} · {{price.amount===0?(language==='zh'?'免费':'Free'):price.amount+' '+price.currency}}
   <a :href="price.source" target="_blank" rel="noopener noreferrer" @click.stop>{{language==='zh'?'票价来源':'Price source'}}</a>
  </li>
 </ul>
 <a v-else :href="hours.source" target="_blank" rel="noopener noreferrer" @click.stop>{{language==='zh'?'查看官方票价':'View official prices'}}</a>
 <small>{{language==='zh'?'查询日期':'Checked'}} {{hours.checkedAt}} · {{language==='zh'?'游览日期':'Visit date'}} {{hours.visitDate}}</small>
 </section>
</template>
