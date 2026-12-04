// Explicit synthetic browser fixture; not an application route or live AI demo.
import {createApp,ref} from 'vue/dist/vue.esm-bundler.js';
import TravelAssistant from '../../src/components/TravelAssistant.vue';
import OptimizationCompare from '../../src/components/OptimizationCompare.vue';
import TripResultView from '../../src/views/TripResultView.vue';
import {scheduleDay} from '../../src/planner/planner.js';
import {normalizePlace} from '../../src/planner/place.js';
import '../../src/style.css';
import '../../src/map-planning.css';
import '../../src/views/workbench.css';
const settings={date:'2026-12-02',days:2,start:'09:00',end:'20:00',budget:1000,currency:'CNY',interests:['CULTURE'],walking:'medium',mustIds:[],pace:'balanced',people:1};
const places=['甲博物馆','乙博物馆','丙展览馆','丁文化馆'].map((name,i)=>normalizePlace({id:'test-'+i,name,latitude:48.85+i*.002,longitude:2.35,category:'CULTURE',subcategories:['CULTURE'],estimatedDuration:60}));
const initial={id:'balanced',unplacedMust:[],unplacedDetails:[],unplacedRestaurants:[],included:[],unused:places.slice(2),days:['2026-12-02','2026-12-03'].map((date,i)=>({...scheduleDay([{place:places[i]}],{...settings,planningDate:date},'balanced'),date,day:i+1}))};
const destination={id:'fixture-paris',countryCode:'FR',latitude:48.85,longitude:2.35,displayName:'浏览器测试城市',canonicalName:'Fixture city',city:{name:'Paris',countryCode:'FR',latitude:48.85,longitude:2.35}};
const coverCity=new URLSearchParams(location.search).get('coverCity');
if(coverCity)Object.assign(destination,{displayName:coverCity,canonicalName:coverCity,city:coverCity,countryCode:({Paris:'FR','東京':'JP'})[coverCity]||'CN'});
createApp({components:{TravelAssistant,OptimizationCompare,TripResultView},setup(){const plan=ref(initial),config=ref(settings);return {plan,config,places,destination,full:location.search.includes('full'),apply:p=>{plan.value=p.plan;config.value=p.settings;}}},template:`<main><p>合成测试夹具 · 不是实时地点或模型结果</p><TripResultView v-if="full" :restored="{plan,settings:config}" :settings="config" :destination="destination" :places="places" :pending="[]"/><template v-else><button @click="config={...config,budget:config.budget+1}" data-testid="external-edit">测试夹具：外部编辑预算</button><p data-testid="formal">正式行程：{{plan.days.map(d=>d.items.map(i=>i.place.name).join(',')).join(' / ')}}</p><TravelAssistant :plan="plan" :settings="config" :candidates="places" :destination="destination" @apply="apply"/><OptimizationCompare :plan="plan" :settings="config" :day-index="0" @apply="apply"/></template></main>`}).mount('#fixture');
