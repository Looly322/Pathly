# 景点时长与最终排程浏览器验收

本地 Chrome，五日游，2026-12-15 起，默认偏好，真实后端。分钟数按最终时间轴的景点事件与继续游览段相加。测试只发起均衡游生成，再在网页切换三档，因此深度审核记录对应均衡游。

验收未通过。东京在 150 秒内未取得最终结果页。部分正常游览日仍低于目标，不能据此判定没有合理补点空间。

## 上海

### 轻松游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 豫园 120 分钟、城隍庙 60 分钟 | 180 | 是 |
| 12-16 | 鲁迅公园 60 分钟、东方明珠广播电视塔 120 分钟 | 180 | 是 |
| 12-17 | 外滩 90 分钟、南京路步行街 90 分钟 | 180 | 是 |
| 12-18 | 静安寺 60 分钟、上海自然博物馆 180 分钟 | 240 | 否 |
| 12-19 | 人民广场 90 分钟、上海城市规划展示馆 120 分钟 | 210 | 是 |

### 均衡游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 外滩 90 分钟、城隍庙 60 分钟、豫园 120 分钟 | 270 | 是 |
| 12-16 | 上海当代艺术博物馆 120 分钟、1933老场坊 60 分钟、鲁迅公园 60 分钟 | 240 | 是 |
| 12-17 | 人民广场 90 分钟、南京路步行街 90 分钟、东方明珠广播电视塔 120 分钟 | 300 | 是 |
| 12-18 | 上海动物园 180 分钟、龙华寺 60 分钟 | 240 | 是 |
| 12-19 | 上海自然博物馆 180 分钟、静安寺 60 分钟 | 240 | 是 |

### 高效游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 外滩 90 分钟、城隍庙 60 分钟、豫园 120 分钟 | 270 | 否 |
| 12-16 | 1933老场坊 60 分钟、上海邮政博物馆 90 分钟、东方明珠广播电视塔 120 分钟、鲁迅公园 60 分钟 | 330 | 否 |
| 12-17 | 上海当代艺术博物馆 120 分钟、南京路步行街 90 分钟、人民广场 90 分钟 | 300 | 否 |
| 12-18 | 上海动物园 180 分钟、龙华寺 60 分钟 | 240 | 否 |
| 12-19 | 上海自然博物馆 180 分钟、静安寺 60 分钟 | 240 | 否 |

### 均衡游采用景点的模型评估

| 日期 | 景点 | 快速／常规／深度分钟 | 可信度 | 依据 |
| --- | --- | --- | --- | --- |
| 2026-12-15 | 外滩 | [45, 90, 150] | medium | The Bund is a linear waterfront promenade; a 1.5 km section takes about 60-90 minutes for sightseeing, and the evidence describes it as part of the downtown historic core |
| 2026-12-15 | 上海城隍庙 | [30, 60, 90] | medium | A well-known Taoist temple in the city center; the evidence shows it is a temple site, and typical visits take 30-60 minutes |
| 2026-12-15 | 上海豫园 | [60, 120, 180] | medium | Yu Garden is a compact classical garden; the description names it as a garden, and typical visits take 1-2 hours |
| 2026-12-16 | 上海当代艺术博物馆 | [60, 120, 180] | medium | Large contemporary art museum (Power Station of Art) with multi-floor galleries; typical visit covers major exhibitions, estimated 1–3 hours. |
| 2026-12-16 | 1933老场坊 | [30, 60, 90] | medium | Adaptive-reuse heritage complex with compact walkable architecture; estimated 30–90 minutes. |
| 2026-12-16 | 上海鲁迅公园 | [30, 60, 90] | medium | City park with Lu Xun-related memorial features; casual visit 30–90 minutes. |
| 2026-12-17 | 上海人民广场 | [20, 45, 90] | low | An open public square; the evidence lists it as a public venue, and a pass-through visit takes about 20-45 minutes |
| 2026-12-17 | 南京路步行街 | [45, 90, 150] | medium | A pedestrian shopping street about 1 km long; the evidence identifies it as a downtown district area, and a walk-through takes about 1-2 hours |
| 2026-12-17 | 东方明珠广播电视塔 | [60, 120, 180] | medium | A major TV tower landmark with observation decks; the description identifies it as the Oriental Pearl TV Tower, and the visit plus observation takes about 1.5-2 hours |
| 2026-12-18 | 上海动物园 | [120, 180, 300] | medium | Major urban zoo with extensive grounds and many exhibits; typical visit 2–5 hours. |
| 2026-12-18 | 龙华寺 | [30, 60, 90] | medium | Active Buddhist temple with compact grounds; visitor circuit is short, estimated 30–90 minutes. |
| 2026-12-19 | 上海自然博物馆 | [90, 180, 240] | medium | A major natural history museum with extensive galleries; visits typically take 2-3 hours |
| 2026-12-19 | 静安寺 | [30, 60, 90] | medium | A large Buddhist temple; the evidence describes it as large, and temple visits typically take 45-60 minutes |

时长评估批次：[{'status': 'ready', 'requested': 10, 'returned': 10}, {'status': 'ready', 'requested': 6, 'returned': 6}]。最终模型审核：ready。审核建议触发后最终采用重排：否。

- duration · amap-B00155MF55 · Yu Garden's estimated visit range is 60-180 minutes, but the itinerary allocates 120 minutes, which is within
- duration · amap-B00157917M · People's Square estimated visit range is 20-90 minutes, but the itinerary allocates 90 minutes, which is at th
- duration · amap-B00150F6D6 · Oriental Pearl Tower estimated visit range is 60-180 minutes, itinerary allocates 120 minutes, within range. N
- duration · amap-B0015397C9 · Shanghai Zoo estimated visit range is 120-300 minutes, itinerary allocates 180 minutes, within range. No issue
- duration · amap-B00156NVZG · Shanghai Natural History Museum estimated visit range is 90-240 minutes, itinerary allocates 180 minutes, with
- duration · amap-B00154BDE9 · Jing'an Temple estimated visit range is 30-90 minutes, itinerary allocates 60 minutes, within range. No issue.
- duration · amap-B00155AMEJ · Longhua Temple estimated visit range is 30-90 minutes, itinerary allocates 60 minutes, within range. No issue.
- duration · amap-B00156F7CP · Power Station of Art estimated visit range is 60-180 minutes, itinerary allocates 120 minutes, within range. N
- duration · amap-B00155LPBC · 1933 Old Millfun estimated visit range is 30-90 minutes, itinerary allocates 60 minutes, within range. No issu
- duration · amap-B00155KZKW · Lu Xun Park estimated visit range is 30-90 minutes, itinerary allocates 60 minutes, within range. No issue.
- duration · amap-B00155FXB3 · The Bund estimated visit range is 45-150 minutes, itinerary allocates 90 minutes, within range. No issue.
- duration · amap-B00155FHOA · City God Temple estimated visit range is 30-90 minutes, itinerary allocates 60 minutes, within range. No issue
- duration · amap-B0FFF5VNSV · Nanjing Road Pedestrian Street estimated visit range is 45-150 minutes, itinerary allocates 90 minutes, within

## 北京

### 轻松游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 故宫博物院 180 分钟、故宫博物院 · 继续游览 60 分钟 | 240 | 否 |
| 12-16 | 颐和园 180 分钟 | 180 | 是 |
| 12-17 | 天安门广场 60 分钟、天坛公园 120 分钟 | 180 | 是 |
| 12-18 | 什刹海 120 分钟、景山公园 60 分钟、南锣鼓巷 60 分钟、国子监街 40 分钟 | 280 | 否 |
| 12-19 | 雍和宫 60 分钟、奥林匹克公园 120 分钟 | 180 | 是 |

### 均衡游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 故宫博物院 180 分钟、故宫博物院 · 继续游览 60 分钟、什刹海 120 分钟 | 360 | 是 |
| 12-16 | 颐和园 180 分钟 | 180 | 否 |
| 12-17 | 天坛公园 120 分钟、景山公园 60 分钟、南锣鼓巷 60 分钟 | 240 | 是 |
| 12-18 | 天安门广场 60 分钟、国家博物馆 90 分钟、国家博物馆 · 继续游览 150 分钟 | 300 | 是 |
| 12-19 | 奥林匹克公园 120 分钟、中国科学技术馆 180 分钟 | 300 | 是 |

### 高效游

| 日期 | 实际景点游览 | 纯游览分钟 | 是否达标 |
| --- | --- | ---: | --- |
| 12-15 | 故宫博物院 180 分钟、故宫博物院 · 继续游览 60 分钟、什刹海 120 分钟 | 360 | 否 |
| 12-16 | 颐和园 180 分钟 | 180 | 否 |
| 12-17 | 国家博物馆 180 分钟、国家博物馆 · 继续游览 60 分钟、天安门广场 60 分钟 | 300 | 否 |
| 12-18 | 国子监街 40 分钟、南锣鼓巷 60 分钟、天坛公园 120 分钟、景山公园 60 分钟 | 280 | 否 |
| 12-19 | 奥林匹克公园 120 分钟、中国科学技术馆 180 分钟 | 300 | 否 |

### 均衡游采用景点的模型评估

| 日期 | 景点 | 快速／常规／深度分钟 | 可信度 | 依据 |
| --- | --- | --- | --- | --- |
| 2026-12-15 | 故宫博物院 | [120, 240, 360] | high | Forbidden City is a very large walled palace complex; even a rapid pass along the central axis typically needs about 2 hours, and a regular visit covering main halls plus selected galleries takes half a day or more. |
| 2026-12-15 | 什刹海 | [60, 120, 180] | medium | Shichahai is a lake district with surrounding hutongs; a lakeside walk takes about an hour, longer with hutong exploration. |
| 2026-12-16 | 颐和园 | [90, 180, 300] | high | Summer Palace is a very large garden complex; even a rapid visit to the main lakeside sights takes over an hour, and a regular visit is half a day or more. |
| 2026-12-17 | 天坛公园 | [60, 120, 180] | medium | Temple of Heaven park is large; a focused visit to the core sacrificial buildings takes about 1-1.5 hours, while a fuller park walk can take 2-3 hours. |
| 2026-12-17 | 景山公园 | [30, 60, 90] | medium | Jingshan Park is a compact hilltop park; the main climb and viewpoints usually take about an hour. |
| 2026-12-17 | 南锣鼓巷 | [30, 60, 120] | medium | Nanluoguxiang is a single main hutong lane; walking it takes 30-60 minutes, longer if exploring side alleys. |
| 2026-12-18 | 天安门广场 | [30, 60, 90] | medium | Tiananmen Square is an open plaza; crossing and viewing from outside typically takes 30-60 minutes, with security checks excluded as queues. |
| 2026-12-18 | 中国国家博物馆 | [120, 240, 360] | high | National Museum of China is a very large museum with extensive galleries; even a selective visit takes 2-3 hours, and a full visit is most of a day. |
| 2026-12-19 | 北京奥林匹克公园 | [60, 120, 180] | medium | Olympic Park is a very large open public area; walking the central axis and viewing major venues takes about 1-2 hours. |
| 2026-12-19 | 中国科学技术馆 | [90, 180, 300] | medium | China Science and Technology Museum is a large multi-floor interactive museum; a regular visit to main galleries takes about 3 hours, longer with films. |

时长评估批次：[{'status': 'ready', 'requested': 16, 'returned': 16}]。最终模型审核：ready。审核建议触发后最终采用重排：否。

- pace · amap-B000A7O1CU · 2026-12-16 has only 180 minutes of sightseeing with 300 free minutes; the single Summer Palace visit underfill
- pace · amap-B0FFFAH7I9 · 2026-12-17 packs Temple of Heaven, Jingshan and Nanluoguxiang with 61 minutes travel in 240 minutes plus only

## 东京

未取得最终结果页。
