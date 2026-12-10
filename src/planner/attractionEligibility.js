const ordinaryVenue = /(?:\bktv\b|卡拉[\s_.-]*o[\s_.-]*k|量贩式歌厅|歌舞厅|桌游|桌上游戏|棋牌|麻将馆|麻将室|麻将俱乐部|麻雀馆|台球|桌球|撞球|斯诺克|网吧|网咖|电竞|电子竞技馆|密室逃脱|密室探案|密室体验|密室馆|沉浸式密室|密室主题|剧本杀|\bkaraoke\b|\bescape[\s_.-]*rooms?\b|\bboard[\s_.-]*games?[\s_.-]*(?:caf[eé]|shop|store|club|venue|lounge)\b|\b(?:billiards?|snooker)[\s_.-]*(?:hall|club|room|lounge)?\b|\bpool[\s_.-]*(?:hall|club|room)\b|\b(?:mahjong|chess)[\s_.-]*(?:hall|club|room|parlo[u]?r)\b|\b(?:internet|gaming)[\s_.-]*caf[eé]\b|\be[\s_.-]*sports?[\s_.-]*(?:arena|club|lounge|center|centre|venue)\b)/iu;
const culturalVenue = /剧院|剧场|戏台|演艺|非遗|节庆|音乐厅|文化体验|theat(?:re|er)|opera|festival|performing[\s_.-]*arts|concert[\s_.-]*hall|heritage[\s_.-]*(?:center|centre|craft|workshop)/i;

function descriptors(place) {
 const list=value=>Array.isArray(value)?value:typeof value==='string'?[value]:[];
 return [place.name,place.nameLocal,place.nameZh,place.nameZhHans,place.nameEnglish,place.translatedNameZh,place.type,place.typeCode,place.category,
  ...list(place.aliases),...list(place.sourceAliases),...list(place.kinds),...list(place.featureType),
  ...list(place.categories).flatMap(category=>typeof category==='string'?[category]:[category?.name,category?.id])].filter(Boolean);
}

export function ordinaryEntertainment(place) {
 return descriptors(place).some(value=>ordinaryVenue.test(String(value).normalize('NFKC')));
}

export function localEntertainment(place) {
 return !ordinaryEntertainment(place)&&descriptors(place).some(value=>culturalVenue.test(value));
}

export function visitorShopping(place) {
 return Boolean(place.research?.evidence || place.heritage || descriptors(place).some(value=>
  /传统市场|历史街区|步行街|古街|市集|传统商店街|跳蚤市场|marketplace|street market|flea market|historic district|shopping street/i.test(value)));
}

export function lowValueAutomaticPlace(place) {
 const values=descriptors(place);
 const mapTypes=[place.type,...(place.categories||[]).map(category=>category?.name)].filter(Boolean).join(' ');
 return ordinaryEntertainment(place) ||
  values.some(value=>/社区公园|小区公园|口袋公园|小区绿地|\b(?:community|neighbou?rhood|pocket) park\b/i.test(value)) ||
  /培训机构|培训中心|科教文化服务[;；].*培训|公司企业[;；]|公寓住宅|(?:^|\s)(?:office\.|education\.|commercial\.office)/i.test(mapTypes) ||
  /(?:培训(?:班|学校|中心|机构)|训练营|演艺公司|芭蕾舞团|青少年(?:艺术|演出)团|工作室)(?:[（(].*[）)])?$/u.test(place.name||'') ||
  values.some(value=>/商务住宅|住宅小区|写字楼|办公楼|office building|residential complex|apartments/i.test(value)) ||
  ((place.category==='SHOPPING'||values.some(value=>/购物中心|购物商场|购物广场|购物服务|百货|shopping mall|department store/i.test(value)))&&!visitorShopping(place));
}

export function requestedPlace(place,settings) {
 return settings.mustIds?.some(id=>id===place.id||place.duplicateIds?.includes(id)) ||
  settings.mustPlaces?.some(must=>must.id===place.id||place.duplicateIds?.includes(must.id));
}

// Role filtering is shared by initial selection and gap filling. Explicit wishes survive.
export function sightseeingEligible(place,settings={}) {
 if(requestedPlace(place,settings))return true;
 if(lowValueAutomaticPlace(place))return false;
 if(settings.tourismGate&&!['S','A','B','C'].includes(place.tourismReview?.tier))return false;
 if(place.tourismReview?.tier==='C'&&(!settings.interestsChosen||!place.subcategories?.some(tag=>settings.interests?.includes(tag))))return false;
 if(/^(?:本殿|拝殿|honden(?:\s*\(main shrine\))?)(?:\s*[（(].*[）)])?$/i.test(place.name||''))return false;
 if(place.planningEligible===false)return false;
 // Low-ranked, poorly documented small sites are not automatic fillers. This is
 // a conservative recommendation rule, not a claim about popularity or quality.
 if(place.discoveryRank>20&&['unknown','religious','landmark'].includes(place.visit?.type)&&!place.website&&!place.heritage&&!place.tourismEvidence&&!place.research?.evidence&&!place.visit?.profileId)return false;
 if(['FOOD','CAFE','HOTEL'].includes(place.category))return false;
 if(place.category==='SHOPPING')return settings.interests?.includes('SHOPPING')===true||
  (['market','district'].includes(place.tourismReview?.role)&&['S','A','B'].includes(place.tourismReview?.tier));
 if(place.category==='ENTERTAINMENT')return settings.interests?.some(i=>['ENTERTAINMENT','FAMILY'].includes(i))===true||
  (place.tourismReview?.role==='public_venue'&&['S','A'].includes(place.tourismReview?.tier));
 if(/宠物园|宠物乐园|萌宠|pet cafe|petting/i.test(place.name||'')&&!place.tourismEvidence)return false;
 const types=[place.type,...(place.categories||[]).map(c=>c.name)].join(' ');
 if(/餐饮服务|住宿服务|商务住宅|生活服务|金融保险|汽车服务|hotel|restaurant|\boffice\b/i.test(types))return false;
 if(/购物服务|shopping|mall/i.test(types)&&!settings.interests?.includes('SHOPPING'))return false;
 return true;
}
