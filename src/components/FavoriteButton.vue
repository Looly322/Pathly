<script setup>
import {ref,watch,onMounted,onBeforeUnmount} from 'vue';
import {readLibrary,toggleFavorite,favoriteMatch} from '../services/travelLibrary';
import {readCloudFavorites,toggleCloudFavorite} from '../services/personalCloud';
import {user,loading,passwordRecovery} from '../vendor/cairn/auth.js';
import {language} from '../i18n';
const props=defineProps({type:String,data:Object,snapshot:Function});
const saved=ref(false),error=ref(''),busy=ref(false);
let revision=0;
async function refresh(){
 const current=++revision,owner=user.value?.id;
 saved.value=false;
 error.value='';
 try{
  const records=owner?(await readCloudFavorites()).filter(record=>!record.deleted).map(record=>record.payload):readLibrary('favorites');
  if(current===revision)saved.value=records.some(record=>favoriteMatch(record,props.type,props.data));
 }catch{}
}
async function toggle(){
 if(busy.value||loading.value||passwordRecovery.value)return;
 busy.value=true;
 const current=++revision,owner=user.value?.id;
 try{
  const next=owner?await toggleCloudFavorite(props.type,props.data,props.snapshot?.()):toggleFavorite(props.type,props.data,props.snapshot?.());
  if(current===revision||!owner&&!user.value){saved.value=next;error.value='';}
  if(owner&&user.value?.id===owner)window.dispatchEvent(new Event('pathly-cloud-favorites'));
 }catch(e){if(current===revision)error.value=owner?'暂时无法同步，请重试。':e.message;}
 finally{busy.value=false;}
}
watch([()=>user.value?.id,()=>props.type,()=>props.data.id],refresh,{immediate:true});
function refreshOtherButtons(){if(!busy.value)refresh();}
onMounted(()=>{window.addEventListener('pathly-library',refresh);window.addEventListener('pathly-cloud-favorites',refreshOtherButtons);});
onBeforeUnmount(()=>{revision++;window.removeEventListener('pathly-library',refresh);window.removeEventListener('pathly-cloud-favorites',refreshOtherButtons);});
</script><template><button type="button" class="text-button favorite-button" :disabled="busy||loading||passwordRecovery" :aria-pressed="saved" @click.stop="toggle">{{saved?'♥':'♡'}} {{language==='zh'?(saved?'已收藏':'收藏'):(saved?'Saved':'Save')}}</button><small v-if="error" role="alert">{{error}}</small></template>
