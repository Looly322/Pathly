<script setup>
import {onMounted,ref,useId} from 'vue';
import {language} from '../i18n';
defineProps({message:String,heading:String,buttonLabel:String,success:Boolean});
const emit=defineEmits(['close']);
const dialog=ref(null);
const title=useId(), description=useId();
onMounted(()=>dialog.value.showModal());
function close(){
 dialog.value.close();
 emit('close');
}
</script>

<template>
 <dialog ref="dialog" class="schedule-error" :role="success?'dialog':'alertdialog'" :aria-labelledby="title" :aria-describedby="description" @cancel.prevent="close">
  <h2 :id="title">{{heading||(language==='zh'?'无法生成安排':'Unable to schedule')}}</h2>
  <p :id="description">{{message}}</p>
  <form method="dialog" @submit.prevent="close">
   <button type="submit" class="primary" autofocus>{{buttonLabel||(heading?(language==='zh'?'关闭':'Close'):(language==='zh'?'返回修改':'Back to editing'))}}</button>
  </form>
 </dialog>
</template>

<style scoped>
.schedule-error{position:fixed;inset:0;margin:auto;width:min(440px,calc(100% - 32px));max-height:85dvh;overflow:auto;box-sizing:border-box;padding:24px;border:1px solid var(--border);border-radius:14px;background:var(--surface,#fff);color:var(--text-primary,#193a33)}
.schedule-error::backdrop{background:#14252180}
h2{margin:0 0 12px}p{margin:0 0 20px;line-height:1.6;overflow-wrap:anywhere}form{display:flex;justify-content:flex-end}
</style>
