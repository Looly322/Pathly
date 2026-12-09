import {jsPDF} from 'jspdf';
import {destinationTitle} from '../data/destinationQuotes.js';
import {clock} from '../planner/planner.js';
import {imageCandidates} from '../providers/imageProvider.js';
import {loadPlacePresentation} from './placePresentation.js';
import {loadOfficialHours} from './officialHours.js';
import {renderDayMap} from './itineraryPdfMap.js';

const PAGE_WIDTH = 1240, PAGE_HEIGHT = 1754, MARGIN = 86;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const SEGMENTER = new Intl.Segmenter('zh-Hans', {granularity: 'word'});
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const INK = '#193a33', MUTED = '#45615c';
const formatClock = time => Number.isFinite(time) ? clock(time) : '—';

function label(object) {
  return object?.nameZhHans || object?.nameZh || object?.translatedNameZh || object?.nameZhCn || object?.displayName || object?.nameLocal || object?.name || object?.city;
}

export function pdfDays({plan, presentation = {}, destination}, names = {}) {
  return plan.days.map(day => {
    const numbers = new Map();
    let sequence = 0;
    const events = day.events.map(event => {
      const place = event.place && {...event.place, ...presentation[event.place.id]};
      let number = '';
      if (place) {
        if (!numbers.has(place.id)) numbers.set(place.id, event.kind === 'HOTEL' ? 'H' : String(++sequence));
        number = numbers.get(place.id);
      }
      const name = place?.nameZhHans || place?.nameZh || names[place?.id] || label(place);
      const meal = event.slot === 'LUNCH' ? '午餐' : event.slot === 'BREAKFAST' ? '早餐' : '晚餐';
      const title = event.kind === 'MEAL' ? [meal, name].filter(Boolean).join(' · ')
        : event.kind === 'HOTEL' ? (event.reason === 'hotelDeparture' ? '从酒店出发 · ' : '返回酒店 · ') + (name || '酒店')
        : event.kind === 'REST' ? (event.reason === 'lunchRest' ? '午休' : '休息')
        : name || '游览';
      const near = event.foodCandidate?.near;
      return {...event, place, number, title, nearName: near && (names[near.id] || label({...near, ...presentation[near.id]}))};
    });
    return {...day, events, city: destination.canonicalName || destination.displayName || destination.city?.name || destination.city};
  });
}

async function photoFor(place, city) {
  const signal = AbortSignal.timeout(12500);
  const tried = new Set();
  async function firstImage(candidate) {
    for (const url of imageCandidates(candidate)) {
      if (tried.has(url) || signal.aborted) continue;
      tried.add(url);
      try {
        const response = await fetch(url, {signal: AbortSignal.any([signal, AbortSignal.timeout(3500)])});
        if (!response.ok) continue;
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = 440;
        canvas.height = 270;
        const scale = Math.max(440 / bitmap.width, 270 / bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, (440 - bitmap.width * scale) / 2, (270 - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
        bitmap.close();
        return {
          canvas,
          credit: candidate.photo?.author ? [candidate.photo.author, candidate.photo.license].filter(Boolean).join(' · ') : '',
          source: candidate.photo?.page,
        };
      } catch { /* An unavailable image never prevents download. */ }
    }
    return null;
  }
  const image = await firstImage(place);
  if (image || signal.aborted) return image;
  try {
    const media = await loadPlacePresentation(place, city, signal, false, {part: 'photo', timeout: 8000});
    return await firstImage({...place, ...media});
  } catch {
    return null;
  }
}

async function loadDayMedia(day) {
  const media = new Map();
  const events = day.events.filter(event => event.kind === 'ACTIVITY' && event.place);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(5, events.length)}, async () => {
    while (next < events.length) {
      const event = events[next++];
      const [photo, hours] = await Promise.all([
        photoFor(event.place, day.city),
        Promise.race([loadOfficialHours(event.place, day.city, day.date), new Promise(resolve => setTimeout(resolve, 10000))]),
      ]);
      media.set(event, {photo, hours});
    }
  }));
  return media;
}

function wrap(ctx, content, width) {
  const words = [...SEGMENTER.segment(String(content))].map(item => item.segment);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && ctx.measureText(line + word).width > width) {
      lines.push(line.trim());
      line = '';
    }
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > width) {
        lines.push(line.trim());
        line = '';
      }
      line += char;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function eventDetails(event, hours, day) {
  const details = [];
  if (event.place?.address) details.push({text: '地址  ' + event.place.address});
  if (event.nearName && !event.place) details.push({text: '用餐范围  ' + event.nearName + '附近'});
  if (event.internalBreaks || event.internalMeals?.length) details.push({text: '包含现场用餐与休息预留'});
  if (hours?.source && hours.visitDate === day.date) {
    const admission = hours.lastAdmission ? ' · 最晚入场 ' + hours.lastAdmission : '';
    const opening = hours.closed ? '当天闭馆' : hours.open && hours.close ? hours.open + '–' + hours.close + admission : '';
    if (opening) details.push({text: '开放时间  ' + opening, url: hours.source});
    else details.push({text: '查看官方开放时间', url: hours.source});
    for (const price of hours.prices || []) {
      if (price.source && Number.isFinite(price.amount) && (price.amount === 0 || price.currency)) {
        details.push({text: '票价  ' + price.ticket + ' · ' + (price.amount === 0 ? '免费' : price.amount + ' ' + price.currency), url: price.source});
      }
    }
    if (hours.checkedAt) details.push({text: '信息查于 ' + hours.checkedAt});
  }
  return details;
}

export async function itineraryPdf(snapshot, {names, onProgress = () => {}} = {}) {
  const days = pdfDays(snapshot, names);
  if (!days.length) throw new Error('NO_DAYS');
  const destination = destinationTitle(snapshot.destination, 'zh') || label(snapshot.destination) || days[0].city || '旅行';
  const dates = [days[0].date, days.at(-1).date].filter(Boolean);
  const pdf = new jsPDF({format: 'a4', unit: 'mm', compress: true});
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_WIDTH;
  canvas.height = PAGE_HEIGHT;
  const ctx = canvas.getContext('2d');
  const mm = pdf.internal.pageSize.getWidth() / PAGE_WIDTH;
  let page = 0, y, links;

  function draw(text, x, top, size, color = INK, weight = 400) {
    ctx.font = weight + ' ' + size + 'px ' + FONT;
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.fillText(text, x, top);
  }

  function flush() {
    draw('Pathly  /  图文行程', MARGIN, PAGE_HEIGHT - 62, 18, MUTED);
    draw(String(page), PAGE_WIDTH - MARGIN - 30, PAGE_HEIGHT - 62, 18, MUTED);
    if (page > 1) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', .88), 'JPEG', 0, 0, 210, 297);
    for (const link of links) pdf.link(link.x * mm, link.y * mm, link.w * mm, link.h * mm, {url: link.url});
  }

  function start(day, continued = false) {
    if (page) flush();
    page++;
    links = [];
    ctx.fillStyle = '#fcfaf5';
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    y = MARGIN;
    if (page === 1) {
      ctx.font = '700 56px ' + FONT;
      for (const line of wrap(ctx, destination + ' · 图文行程', CONTENT_WIDTH)) {
        draw(line, MARGIN, y, 56, INK, 700);
        y += 72;
      }
      draw((dates[0] === dates[1] ? dates[0] : dates.join(' 至 ')) + '  /  ' + days.length + ' 天', MARGIN, y + 2, 27, MUTED);
      y += 69;
    }
    draw('第 ' + day.number + ' 天  /  ' + day.date + (continued ? '（续）' : ''), MARGIN, y, 37, INK, 700);
    y += 63;
  }

  function addLink(url, x, top, line, size) {
    if (/^https?:\/\//i.test(url || '')) links.push({url, x, y: top, w: ctx.measureText(line).width, h: size + 5});
  }

  for (const [index, day] of days.entries()) {
    day.number = index + 1;
    onProgress(index + 1, days.length);
    await new Promise(resolve => setTimeout(resolve, 0));
    const [map, media] = await Promise.all([renderDayMap(day, snapshot.settings || {}), loadDayMedia(day)]);
    start(day);
    const mapHeight = CONTENT_WIDTH * map.canvas.height / map.canvas.width;
    ctx.drawImage(map.canvas, MARGIN, y, CONTENT_WIDTH, mapHeight);
    y += mapHeight + 12;
    ctx.font = '18px ' + FONT;
    for (const line of wrap(ctx, map.attribution, CONTENT_WIDTH)) {
      draw(line, MARGIN, y, 18, MUTED);
      y += 25;
    }
    y += 30;
    if (!day.events.length) draw('当天没有安排活动', MARGIN, y, 26, MUTED);

    for (const event of day.events) {
      const {photo, hours} = media.get(event) || {};
      const right = photo ? 350 : 0;
      const width = CONTENT_WIDTH - right - 40;
      const heading = (event.number ? event.number + '  ' : '') + event.title;
      ctx.font = '700 31px ' + FONT;
      const titleLines = wrap(ctx, heading, width);
      ctx.font = '23px ' + FONT;
      const details = eventDetails(event, hours, day).flatMap(item => wrap(ctx, item.text, width).map(line => ({...item, line})));
      const travel = event.travel;
      const travelMode = {walking: '步行', walk: '步行', transit: '公共交通', driving: '驾车'}[travel?.mode];
      const travelLabel = travel?.minutes > 0
        ? formatClock(event.start - travel.minutes) + '–' + formatClock(event.start) + '  ·  ' + (travelMode || '交通') + ' ' + travel.minutes + ' 分钟' + (travel.estimated ? '（估算）' : '')
        : '';
      const photoX = PAGE_WIDTH - MARGIN - 328;
      ctx.font = '16px ' + FONT;
      const credits = photo?.credit ? wrap(ctx, photo.credit, 308) : [];
      const height = Math.max(photo ? 225 + 21 * credits.length : 0, 78 + titleLines.length * 40 + details.length * 32);
      const transportHeight = travelLabel ? 44 : 0;
      if (y + height + transportHeight > PAGE_HEIGHT - MARGIN) start(day, true);
      if (travelLabel) {
        draw(travelLabel, MARGIN + 20, y + 7, 23, MUTED);
        y += transportHeight;
      }
      ctx.fillStyle = '#f0eee6';
      ctx.fillRect(MARGIN, y, CONTENT_WIDTH, height);
      let top = y + 18;
      draw(formatClock(event.start) + '–' + formatClock(event.end), MARGIN + 20, top, 25, MUTED);
      top += 38;
      for (const line of titleLines) {
        draw(line, MARGIN + 20, top, 31, INK, 700);
        top += 40;
      }
      for (const item of details) {
        draw(item.line, MARGIN + 20, top, 23, MUTED);
        addLink(item.url, MARGIN + 20, top, item.line, 23);
        top += 32;
      }
      if (photo) {
        ctx.drawImage(photo.canvas, photoX, y + 18, 308, 189);
        top = y + 211;
        for (const line of credits) {
          draw(line, photoX, top, 16, MUTED);
          addLink(photo.source, photoX, top, line, 16);
          top += 21;
        }
      }
      y += height + 16;
    }
  }
  flush();
  pdf.setProperties({title: destination + ' · 图文行程', creator: 'Pathly'});
  return {
    filename: ('Pathly-' + destination + '-' + days[0].date).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 90) + '.pdf',
    type: 'application/pdf',
    content: pdf.output('arraybuffer'),
  };
}
