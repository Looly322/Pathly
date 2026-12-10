<script setup>
import {computed, onMounted, ref, useId} from 'vue';
import {createDayDraft, mealSlots} from '../planner/dayDraft.js';
import {mealDuration} from '../planner/dining.js';
import {samePlace} from '../planner/identity.js';
import {normalizePlace, validPlace} from '../planner/place.js';
import {searchGlobalPlaces} from '../services/globalPlaceService.js';
import {placeName} from '../utils/globalLabels.js';
import PlacePicker from './PlacePicker.vue';

const props = defineProps({day: Object, days: Array, settings: Object, destination: Object, candidates: Array});
const emit = defineEmits(['close', 'confirm']);
const heading = useId();
const dialog = ref(null), mealPicker = ref(''), notice = ref('');
const draft = ref(createDayDraft(props.day, props.settings));
const items = computed(() => draft.value.items);
const library = computed(() => {
  const result = [];
  for (const place of [...props.days.flatMap(day => day.items.map(item => item.place)), ...props.candidates, ...items.value.map(item => item.place)]) {
    if (!result.some(other => samePlace(place, other))) result.push(place);
  }
  return result;
});
const elsewhere = place => props.days.filter(day => day.date !== props.day.date && day.items.some(item => samePlace(item.place, place)));
const listedDays = place => props.days.filter(day => day.date === props.day.date
  ? items.value.some(item => samePlace(item.place, place))
  : day.items.some(item => samePlace(item.place, place)) &&
    !draft.value.moves.some(move => move.from === day.date && samePlace(move.item.place, place)));
const presentToday = place => items.value.some(item => samePlace(item.place, place));
const isRequired = item => [item.place.id, ...(item.place.duplicateIds || [])].some(id => props.settings.mustIds?.includes(id));
const fixed = item => Boolean(item.place.reservation || item.place.reservationRequired);
const pendingAdd = ref(null), moveOut = ref(null), replacing = ref(null);
let dragging;
onMounted(() => dialog.value.showModal());

function insert(item, index) {
  const replaced = items.value.indexOf(replacing.value);
  if (replaced >= 0) {
    remove(replacing.value);
    index = replaced;
  }
  replacing.value = null;
  items.value.splice(index, 0, item);
}
function add(place, index = items.value.length) {
  if (presentToday(place)) return;
  const movedOut = draft.value.moves.find(move => move.from === props.day.date && samePlace(move.item.place, place));
  if (movedOut) {
    draft.value.moves = draft.value.moves.filter(move => move !== movedOut);
    insert(movedOut.item, index);
    return;
  }
  const days = elsewhere(place);
  if (days.length) {
    pendingAdd.value = {place, index, days};
    return;
  }
  insert({place}, index);
}
function resolveAdd(original) {
  const {place, index} = pendingAdd.value;
  const item = original?.items.find(entry => samePlace(entry.place, place));
  if (original && (!item || fixed(item) || props.settings.lockedSlots?.[item.place.id]?.date === original.date)) {
    notice.value = '请先到原日期解锁该景点或更改固定预约。';
    return;
  }
  if (original) draft.value.moves.push({from: original.date, to: props.day.date, item});
  insert({place: item?.place || place, duration: item?.duration, keepBoth: !original || pendingAdd.value.days.length > 1}, index);
  pendingAdd.value = null;
  notice.value = '';
}
function remove(item) {
  if (item.locked || fixed(item)) return;
  const movedIn = draft.value.moves.some(move => move.to === props.day.date && samePlace(move.item.place, item.place));
  if (isRequired(item) && !movedIn) return;
  const index = items.value.indexOf(item);
  if (index < 0) return;
  if (replacing.value === item) replacing.value = null;
  items.value.splice(index, 1);
  draft.value.moves = draft.value.moves.filter(move => move.to !== props.day.date || !samePlace(move.item.place, item.place));
}
function sendTo(date) {
  const item = moveOut.value;
  if (!date || !item || item.locked || fixed(item)) return;
  if (elsewhere(item.place).some(day => day.date === date)) {
    notice.value = '该日期已经安排了这个景点。';
    return;
  }
  if (draft.value.moves.some(move => move.to === props.day.date && samePlace(move.item.place, item.place))) {
    notice.value = '请先撤销本次移入，再到景点原日期移动。';
    return;
  }
  items.value.splice(items.value.indexOf(item), 1);
  draft.value.moves.push({from: props.day.date, to: date, item});
  moveOut.value = null;
  notice.value = '';
}
function reorder(index, target) {
  if (target === index || target < 0 || target >= items.value.length) return;
  const [item] = items.value.splice(index, 1);
  items.value.splice(target, 0, item);
}
function startDrag(event, type, place) {
  dragging = {type, place};
  event.dataTransfer.setData('text/plain', place.name);
  event.dataTransfer.effectAllowed = type === 'agenda' ? 'move' : 'copy';
}
function drop(index) {
  if (!dragging) return;
  const {type, place} = dragging;
  dragging = null;
  if (type === 'agenda') {
    const from = items.value.findIndex(item => item.place.id === place.id);
    if (from >= 0) reorder(from, Math.min(index, items.value.length - 1));
  } else add(place, index);
}

const query = ref(''), results = ref([]), searching = ref(false), searchStatus = ref('');
async function search() {
  const keyword = query.value.trim();
  if (keyword.length < 2 || searching.value) return;
  searching.value = true;
  searchStatus.value = '';
  results.value = [];
  try {
    const response = await searchGlobalPlaces({destination: props.destination, query: keyword, exactNameSearch: true, limit: 12});
    results.value = (response.places || []).map(place => normalizePlace(place, props.destination))
      .filter(place => validPlace(place) && place.planningEligible && !['FOOD','CAFE','HOTEL'].includes(place.category));
    if (!results.value.length) searchStatus.value = '没有找到符合条件的景点。';
  } catch {
    searchStatus.value = '景点搜索暂不可用，请重试。';
  } finally {
    searching.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="day-editor" :aria-labelledby="heading" @cancel.prevent="emit('close')">
    <header>
      <div><h2 :id="heading">重排这一天</h2><p>第 {{day.day}} 天 · {{day.date}}</p></div>
      <button type="button" class="outline" aria-label="关闭弹窗" @click="emit('close')">关闭</button>
    </header>
    <div class="editor-body">
      <section aria-label="当天安排">
        <h3>当天安排</h3>
        <div v-if="!items.length" class="drop-zone" @dragover.prevent @drop.prevent="drop(0)">把景点拖到这里，或从景点列表添加。</div>
        <ol class="agenda">
          <li v-for="(item,index) in items" :key="item.place.id" @dragover.prevent @drop.prevent.stop="drop(index)">
            <div class="entry-heading">
              <span class="drag-handle" draggable="true" @dragstart="startDrag($event,'agenda',item.place)" @dragend="dragging=null" aria-hidden="true">⠿</span>
              <strong>{{placeName(item.place)}}</strong>
              <small v-if="isRequired(item)">必去</small>
            </div>
            <div class="entry-actions">
              <label>游玩时长 <input v-model.number="item.duration" type="number" min="15" max="1440" step="1" :disabled="item.locked || fixed(item)" :aria-label="placeName(item.place)+'游玩时长'" placeholder="默认" /> 分钟</label>
              <button type="button" :disabled="!index" @click="reorder(index,index-1)">上移</button>
              <button type="button" :disabled="index===items.length-1" @click="reorder(index,index+1)">下移</button>
              <label v-if="!fixed(item)"><input v-model="item.locked" type="checkbox" /> 锁定时段</label>
              <small v-else>固定预约</small>
              <button type="button" :disabled="item.locked || fixed(item) || isRequired(item)" @click="replacing=item">换一个</button>
              <button v-if="days.length>1" type="button" :disabled="item.locked || fixed(item)" @click="moveOut=item">移至日期</button>
              <button type="button" :disabled="item.locked || fixed(item) || (isRequired(item) && !draft.moves.some(move=>move.to===day.date&&samePlace(move.item.place,item.place)))" @click="remove(item)">移除</button>
            </div>
          </li>
        </ol>
        <div v-if="items.length" class="drop-zone" @dragover.prevent @drop.prevent="drop(items.length)">拖到这里排在最后</div>
        <div v-if="moveOut" class="choice">
          <strong>移动「{{placeName(moveOut.place)}}」</strong>
          <button v-for="other in days.filter(d=>d.date!==day.date)" :key="other.date" type="button" @click="sendTo(other.date)">{{other.date}}</button>
          <button type="button" @click="moveOut=null">返回</button>
        </div>
        <section class="meal-draft" aria-label="用餐安排">
          <h3>用餐安排</h3>
          <div v-for="[slot,label] in mealSlots" :key="slot">
            <p><strong>{{label}}</strong> · {{draft.meals[slot]?.name || '预留用餐时间'}} · {{mealDuration(draft.meals[slot],settings)}} 分钟</p>
            <div class="meal-times">
              <label>{{label}}到店时间 <input v-model="draft.mealTimes[slot].start" type="time" step="60" /></label>
              <label>{{label}}结束时间（可选） <input v-model="draft.mealTimes[slot].end" type="time" step="60" /></label>
              <button v-if="draft.mealTimes[slot].start || draft.mealTimes[slot].end" type="button" class="text-button" @click="draft.mealTimes[slot]={}">使用自动时段</button>
            </div>
            <button type="button" class="outline" @click="mealPicker=mealPicker===slot?'':slot">搜索或自定义{{label}}餐厅</button>
            <button v-if="draft.meals[slot]" type="button" class="text-button" @click="delete draft.meals[slot]">仅预留用餐</button>
            <PlacePicker v-if="mealPicker===slot" kind="restaurant" :city="destination.displayName||destination.city" :resolved-destination="destination" @choose="draft.meals[slot]=$event;mealPicker=''" />
          </div>
        </section>
      </section>
      <section aria-label="本次旅行的景点">
        <h3>本次旅行的景点</h3>
        <p v-if="replacing" role="status">请选择替换「{{placeName(replacing.place)}}」的景点。 <button type="button" @click="replacing=null">取消替换</button></p>
        <div class="library">
          <article v-for="place in library" :key="place.id" :draggable="!presentToday(place)" @dragstart="startDrag($event,'library',place)" @dragend="dragging=null">
            <div><strong>{{placeName(place)}}</strong><small>{{listedDays(place).map(d=>'第 '+d.day+' 天').join('、') || '尚未安排'}}</small></div>
            <button type="button" :disabled="presentToday(place)" @click="add(place)">添加</button>
          </article>
        </div>
        <form class="search" @submit.prevent="search">
          <label>搜索新景点 <input v-model="query" /></label>
          <button type="submit" :disabled="searching || query.trim().length<2">{{searching?'搜索中…':'搜索景点'}}</button>
        </form>
        <p v-if="searchStatus" role="status">{{searchStatus}}</p>
        <div class="library">
          <article v-for="place in results" :key="place.id">
            <div><strong>{{placeName(place)}}</strong><small>{{place.address}}</small></div>
            <button type="button" :disabled="presentToday(place)" @click="add(place)">添加</button>
          </article>
        </div>
      </section>
    </div>
    <div v-if="pendingAdd" class="choice" aria-label="跨天添加">
      <strong>「{{placeName(pendingAdd.place)}}」已安排在 {{pendingAdd.days.map(d=>d.date).join('、')}}</strong>
      <button v-for="original in pendingAdd.days" :key="original.date" type="button" @click="resolveAdd(original)">从 {{original.date}} 移到这一天</button>
      <button type="button" @click="resolveAdd(null)">两天都保留</button>
      <button type="button" @click="pendingAdd=null;notice=''">返回</button>
    </div>
    <p v-if="draft.moves.length" class="choice">确认后也会重算 {{[...new Set(draft.moves.flatMap(move=>[move.from,move.to]).filter(date=>date!==day.date))].join('、')}}。</p>
    <p v-if="notice" class="editor-error" role="alert">{{notice}}</p>
    <footer>
      <button type="button" class="outline" @click="emit('close')">取消</button>
      <button type="button" class="primary" :disabled="Boolean(pendingAdd || moveOut || replacing)" @click="notice='';emit('confirm',draft)">确认并生成</button>
    </footer>
  </dialog>
</template>

<style scoped>
.day-editor{width:min(960px,calc(100% - 24px));max-height:90dvh;overflow:auto;border:1px solid var(--border);border-radius:16px;background:var(--surface,#fff);color:var(--text-primary,#193a33);padding:0}
.day-editor::backdrop{background:#18292680}
header,footer{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 22px;background:var(--surface,#fff);position:sticky;z-index:1}
header{top:0;border-bottom:1px solid var(--border)} footer{bottom:0;justify-content:flex-end;border-top:1px solid var(--border)}
h2,h3,p{margin:0 0 8px}.editor-body{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:22px;padding:18px 22px}
.agenda{padding:0;list-style:none}.agenda li,.library article,.meal-draft>div,.choice,.drop-zone{border:1px solid var(--border);border-radius:8px;padding:10px;margin:7px 0}
.entry-heading,.entry-actions,.search,.choice{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.entry-actions{margin-top:8px}.entry-actions input[type=number]{width:5em}.drag-handle{cursor:grab;font-size:20px;padding:0 5px}
.library{max-height:300px;overflow:auto}.library article{display:flex;gap:12px;align-items:center;justify-content:space-between}
.meal-times{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:8px 0}.meal-times label{display:grid;gap:4px}.library small{display:block}.search{margin-top:16px}.search input{width:100%}.choice,.editor-error{margin:8px 22px}.editor-error{color:var(--danger,#a12c24)}
button{min-height:34px} @media(max-width:680px){.editor-body{grid-template-columns:1fr;padding:14px}header,footer{padding:12px 14px}}
</style>