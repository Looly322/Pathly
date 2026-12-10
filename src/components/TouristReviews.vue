<script>
const matches = new Map();
</script>
<script setup>
import {computed,ref,watch} from 'vue';
import {language} from '../i18n';
import {touristReviewLink} from '../utils/reviews';
const props=defineProps({place:{type:Object,required:true},destination:{type:Object,default:()=>({})}});
const verified=ref(null);
const known=computed(()=>touristReviewLink(props.place,props.destination));
const lookup=computed(()=>JSON.stringify({
 names:[...new Set([props.place.nameZhHans,props.place.nameZh,props.place.nameLocal,props.place.nameEn,props.place.name,...(props.place.aliases||[])].filter(Boolean))],
 cities:[props.destination.displayName,props.destination.canonicalName,props.destination.city,props.place.city].filter(Boolean),
 address:props.place.address
}));
const link=computed(()=>known.value||verified.value);
watch([known,lookup],async ([existing,body],_,cleanup)=>{
 verified.value=null;
 if(existing||!props.place.address)return;
 const hit=matches.get(body);
 if(hit&&hit.expires>Date.now()){verified.value=hit.link;return;}
 const controller=new AbortController();
 cleanup(()=>controller.abort());
 try{
  const response=await fetch('/api/places/ctrip-review',{method:'POST',headers:{'Content-Type':'application/json'},
   signal:AbortSignal.any([controller.signal,AbortSignal.timeout(42000)]),body});
  if(!response.ok)return;
  const match=await response.json();
  if(!controller.signal.aborted&&match.status==='matched'){
   verified.value={url:match.url,platform:match.platform};
   if(matches.size>=256)matches.delete(matches.keys().next().value);
   matches.set(body,{link:verified.value,expires:Date.now()+3600000});
  }
 }catch{}
},{immediate:true});
const label=computed(()=>link.value?.platform==='trip'?(language.value==='zh'?'查看 Trip.com 评价':'View Trip.com reviews'):language.value==='zh'?'查看携程评价':'View Ctrip reviews');
// 当前 Provider 没有经核验的游客评分/评论数；禁止将 rate、quality 或旧 mock rating 显示成评价。
</script>
<template>
  <div v-if="link" class="tourist-reviews" @click.stop>
    <a class="review-button" :href="link.url" target="_blank" rel="noopener noreferrer" :aria-label="label+' · '+place.name">{{label}} ↗</a>
  </div>
</template>
<style scoped>
.tourist-reviews{margin:12px 0;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}.tourist-reviews .review-rating{width:100%;margin:0;font-size:12px;color:var(--text-secondary)}.review-button{display:inline-flex;padding:8px 12px;border:1px solid var(--border);border-radius:7px;color:var(--primary);text-decoration:none;font-size:13px;background:var(--surface)}.review-button:hover{border-color:var(--primary);background:var(--primary-soft)}.review-button:focus-visible{outline:2px solid var(--primary);outline-offset:3px}.tourist-reviews small{font-size:12px;color:var(--text-secondary)}
</style>
