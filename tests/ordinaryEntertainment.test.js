import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePlace} from '../src/planner/place.js';
import {ordinaryEntertainment} from '../src/planner/attractionEligibility.js';
import {fillDay, generateItineraries, preferenceScore, scheduleDay} from '../src/planner/planner.js';
import {nearbyRouteCandidates} from '../src/planner/routeCandidates.js';
import {matchOverseasRecommendations} from '../src/services/overseasRecommendations.js';
import {requestItinerarySuggestion} from '../src/services/itinerarySuggestion.js';
import {recalculateDay} from '../src/planner/dayDraft.js';

const settings = {date:'2026-12-09', days:1, start:'09:00', end:'20:00', pace:'balanced', budget:1500,
  walking:'medium', transport:'walking', interests:['ENTERTAINMENT'], mustIds:[]};
const place = (id, name, extra = {}) => normalizePlace({
  id, name, source:'amap', type:'体育休闲服务', latitude:32.063, longitude:118.801, ...extra,
});
const billiards = place('mantang', '曼唐 Club 桌球·棋牌（苏宁生活广场店）');
const shops = [
  billiards, place('ktv', '星光 ＫＴＶ'), place('board', '趣玩', {aliases:['趣玩桌游店']}),
  place('mahjong', '和乐', {categories:[{name:'麻将馆'}]}), place('net','星速网咖'),
  place('esports','极速电竞馆'), place('escape','新体验',{categories:[{id:'entertainment.escape_room'}]}),
];
const show = place('theatre', '南京地方戏曲剧场', {type:'剧场', latitude:32.065});
const ids = plan => plan.days.flatMap(day => day.items.map(item => item.place.id));

test('娱乐重新生成遇到非法模型方案时回退，所有节奏均过滤普通门店', () => {
  assert.ok(shops.every(ordinaryEntertainment));
  assert.ok(!ordinaryEntertainment(show));
  assert.ok(preferenceScore(show,settings)>preferenceScore(place('arena','城市活动馆'),settings));
  const reports=[];
  const plans=generateItineraries([...shops,show], settings, [[billiards.id]], (...entry)=>reports.push(entry));
  assert.ok(reports.some(([state])=>state==='validation_failed'));
  assert.deepEqual(plans.map(ids), [[show.id],[show.id],[show.id]]);
});

test('候选不足时，补点和附近换点候选仍排除所有普通门店', () => {
  const empty={...scheduleDay([],settings,'balanced'),date:settings.date};
  assert.equal(fillDay(empty,shops,settings,'balanced').items.length,0);
  const seeded={...empty,...scheduleDay([show],settings,'balanced')};
  assert.deepEqual(nearbyRouteCandidates(seeded,shops,settings),[]);
  assert.deepEqual(fillDay(empty,[...shops,show],settings,'balanced').items.map(x=>x.place.id),[show.id]);
});

test('自动安排排除普通社区公园，但保留用户指定的地点', () => {
  const park=place('local-park','居民区社区公园',{type:'公园'});
  assert.ok(generateItineraries([park,show],settings).every(plan=>!ids(plan).includes(park.id)));
  assert.ok(generateItineraries([park],{...settings,mustIds:[park.id]}).every(plan=>ids(plan).includes(park.id)));
});

test('候选发送和海外名称匹配均拦截普通门店，明确必去和弹窗手选仍可加入', async () => {
  let sent;
  await requestItinerarySuggestion([...shops,show],settings,async (_, options)=>{
    sent=JSON.parse(options.body).candidates.map(candidate=>candidate.id);
    return {ok:true,json:async()=>({days:[[show.id]]})};
  });
  assert.deepEqual(sent,[show.id]);
  const candidate={...show,source:'geoapify'};
  const matches=matchOverseasRecommendations([candidate,billiards],[
    {name:candidate.name,aliases:['普通密室逃脱']},{name:billiards.name},
  ]);
  assert.deepEqual(matches.map(p=>[p.id,p.recommendationRank]),[[show.id,undefined]]);
  const plan=generateItineraries([billiards],{...settings,mustIds:[billiards.id]}).find(p=>p.id==='balanced');
  assert.deepEqual(ids(plan),[billiards.id]);
  const emptyPlan=generateItineraries([],settings).find(p=>p.id==='balanced');
  assert.deepEqual(ids(recalculateDay(emptyPlan,settings,settings.date,{items:[{place:billiards}],meals:{},moves:[]}).plan),[billiards.id]);
});
