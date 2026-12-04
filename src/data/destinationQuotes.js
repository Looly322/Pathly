import {destinations} from './homeEditorial.js';

const cityAliases = {
  beijing: ['北京市'],
  tokyo: ['東京', '東京都', '东京市', 'Tokyo Metropolis', 'Tōkyō'],
  paris: ['巴黎市'],
  shanghai: ['上海市'],
  kyoto: ['京都市', 'Kyōto'],
  rome: ['Roma', '羅馬'],
  london: ['倫敦'],
  bali: ['峇里島', '巴厘島'],
};
const countryCodes = {beijing:'CN', tokyo:'JP', paris:'FR', rome:'IT', kyoto:'JP', london:'GB', shanghai:'CN', bali:'ID'};
const normalize = name => name.normalize('NFKC').trim().toLowerCase();

const quotes = {
  beijing: {
    lang: 'zh-CN',
    text: '南登碣石坂，遥望黄金台。',
    author: '陈子昂',
    work: '蓟丘览古赠卢居士藏用七首·燕昭王',
    source: 'https://zh.wikisource.org/zh-hans/薊丘覽古贈盧居士藏用七首/燕昭王',
  },
  paris: {
    lang: 'fr',
    text: 'c’est la vue du Paris qu’on découvrait alors du haut de ses tours.',
    translation: '那就是当年从圣母院塔楼顶上望见的巴黎城景。',
    author: '维克多·雨果',
    work: '巴黎圣母院',
    source: 'https://fr.wikisource.org/wiki/Notre-Dame_de_Paris,_1844/03/02',
  },
  tokyo: {
    lang: 'ja',
    text: '「東京」という大都会を静かに流れている',
    translation: '（隅田川）静静流过名为东京的大都会。',
    author: '芥川龙之介',
    work: '大川之水',
    source: 'https://www.aozora.gr.jp/cards/000879/files/123_15167.html',
  },
};

function editorialCity(destination) {
  const names = [destination.nameZh, destination.displayName, destination.canonicalName,
    destination.name, destination.city?.nameZh, destination.city?.name, destination.city]
    .filter(name => typeof name === 'string').map(normalize);
  const countryCode = destination.countryCode || destination.city?.countryCode;
  return destinations.find(city => (!countryCode || countryCodes[city.id] === countryCode)
    && [city.zh, city.en, ...(cityAliases[city.id] || [])].some(alias => names.includes(normalize(alias))));
}

export function destinationQuote(destination) {
  return quotes[editorialCity(destination)?.id];
}

export function destinationTitle(destination, language) {
  if (language !== 'zh') return destination.canonicalName || destination.displayName;
  return editorialCity(destination)?.zh || destination.nameZh || destination.city?.nameZh
    || destination.displayName || destination.canonicalName;
}

export function itineraryCoverSummary(plan, nameOf, language) {
  const stops = [...new Set(plan.days.flatMap(day => day.events
    .filter(event => event.kind === 'ACTIVITY' && event.place)
    .map(event => nameOf(event.place))).filter(Boolean))];
  if (stops.length < 2) return '';
  const days = plan.days.length;
  const dayText = ['','一','两','三','四','五','六','七','八','九','十'][days] || days;
  return language === 'zh' ? `${dayText}天，从${stops[0]}逛到${stops.at(-1)}。`
    : `${days} ${days === 1 ? 'day' : 'days'}, from ${stops[0]} to ${stops.at(-1)}.`;
}
