// Official pages checked on 2026-12-09. These notes establish visitor relevance.
const data = {
  '北京|北京市|Beijing': [
    ['故宫博物院|故宫|Palace Museum','https://english.beijing.gov.cn/specials/ticketing/','北京政务网列为访客可预约的景点与国家一级博物馆。'],
    ['天安门广场|Tiananmen Square','https://english.beijing.gov.cn/travellinginbeijing/attractions/202603/t20260325_4566110.html','北京市政府列出广场位置和预约渠道。'],
    ['南锣鼓巷|Nanluoguxiang|Nanluogu Xiang','https://english.beijing.gov.cn/specials/240tour/','北京官方旅行指南收录南锣鼓巷传统胡同街区。'],
    ['天坛公园|天坛|Temple of Heaven','https://www.tiantanpark.cn/en/index.html','官网记录东城区地址及约 2.73 平方公里的园区范围。'],
    ['颐和园|Summer Palace','https://english.beijing.gov.cn/specials/parktours/guidevisitors/summerpalace/index.html','官方指南介绍昆明湖、万寿山及旺淡季票务。'],
  ],
  '苏州|苏州市|Suzhou': [
    ['拙政园','https://wglj.suzhou.gov.cn/szwhgdhlyj/whyz/list_tt.shtml','苏州文旅局列为世界文化遗产，地址东北街 178 号。'],
    ['平江路|平江历史文化街区|平江历史街区','https://wglj.suzhou.gov.cn/szwhgdhlyj/whyz/list_tt.shtml','苏州文旅局介绍平江路历史街区。'],
    ['苏州博物馆|苏州博物馆本馆','https://www.suzhou.gov.cn/szsrmzf/mszx/202505/0ad6ad26c7b54888b651a6259c4dfc2f.shtml','市政府的古城交通指南将苏州博物馆与拙政园列入东北片区。'],
  ],
  '成都|成都市|Chengdu': [
    ['成都武侯祠博物馆|武侯祠','https://en.wuhouci.net.cn/visit-ticket','馆方列出武侯祠大街 231 号和官方预约渠道。'],
    ['锦里|锦里古街|锦里文化旅游街区','https://en.wuhouci.net.cn/visit-security','武侯祠博物馆提供锦里文化旅游街区的访客规则。'],
    ['成都大熊猫繁育研究基地|大熊猫繁育研究基地','https://www.panda.org.cn/en/','基地官网提供开放时间、票务、游览车与导览入口。'],
  ],
  '巴黎|Paris': [
    ['Musée du Louvre|Louvre Museum|卢浮宫','https://www.louvre.fr/en/visit/hours-admission','馆方发布开放时段与购票信息。'],
    ['Musée d’Orsay|Musée d\'Orsay|奥赛博物馆','https://www.musee-orsay.fr/en/visit','馆方提供参观须知与售票入口。'],
  ],
  '东京|東京都|東京|Tokyo': [
    ['浅草寺|浅草寺 (Sensō-ji)|Sensō-ji|Sensoji Temple','https://www.gotokyo.org/en/spot/15/','东京官方旅行指南收录浅草寺及其参观信息。'],
    ['東京スカイツリー|Tokyo Skytree|东京晴空塔','https://www.gotokyo.org/en/destinations/eastern-tokyo/skytree-and-around/index.html','东京官方指南将晴空塔列为城市地标。'],
    ['東京タワー|Tokyo Tower|东京塔','https://www.gotokyo.org/en/spot/4/','东京官方指南列出东京塔观景台及港区地址。'],
    ['仲見世通り|仲见世商店街|Nakamise Shopping Street','https://www.gotokyo.org/en/destinations/eastern-tokyo/asakusa/index.html','东京官方旅行指南将仲见世列为浅草传统商店街。'],
    ['上野恩賜公園|上野公园|Ueno Park','https://www.gotokyo.org/en/destinations/northern-tokyo/ueno/index.html','东京官方旅行指南收录上野公园。'],
    ['アメ横|阿美横丁|Ameyoko','https://www.gotokyo.org/en/destinations/northern-tokyo/ueno/index.html','东京官方旅行指南记录阿美横丁市场及战后历史。'],
  ],
};
const clean = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

function cityResearch(destination) {
  const names = [destination.city,destination.name,destination.nameZh,destination.displayName,destination.canonicalName].map(clean).filter(Boolean);
  return Object.entries(data).find(([key])=>key.split('|').some(name=>names.includes(clean(name))))?.[1] || [];
}

export const researchNames = destination => cityResearch(destination).map(([names])=>names.split('|')[0]);
export const reviewedLandmarks = destination => cityResearch(destination).map(([names,url,evidence])=>{
 const [name,...aliases]=names.split('|');
 return {name,nameZh:name,aliases,reason:evidence,reviewedSource:{url,evidence,checkedAt:'2026-12-09'}};
});

export function researchedPlaces(destination, places) {
  const rows=cityResearch(destination);
  const matched = new Map();
  for (const [aliases,url,evidence] of rows) {
    const keys = new Set(aliases.split('|').map(clean));
    const matches = places.filter(place=>[place.name,place.nameZh,place.nameZhHans,...(place.sourceAliases||[])].some(name=>[name,...String(name||'').split(/[（()）]/)].some(value=>keys.has(clean(value)))));
    if (matches.length===1) matched.set(matches[0].id,{url,evidence,checkedAt:'2026-12-09'});
  }
  return places.map(place=>matched.has(place.id)?{...place,research:matched.get(place.id)}:place);
}
