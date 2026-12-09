import {Map as GLMap, setWorkerUrl} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {WORLD_MAP_STYLE, worldMapStyle} from '../utils/mapStyle.js';
import {weatherCoordinates} from './weatherService.js';
import {routeKey} from '../planner/travel.js';

function coordinates(place, system) {
  if (place?.longitude == null || place?.latitude == null) return null;
  try {
    const point = weatherCoordinates({...place, coordinateSystem: place.coordinateSystem || system});
    return [point.longitude, point.latitude];
  } catch {
    return null;
  }
}

export function mapData(events, settings) {
  const markers = new Map(), legs = [];
  let previous = settings.origin;
  for (const event of events) {
    const place = event.place;
    const point = coordinates(place, place?.source === 'amap' ? 'GCJ02' : undefined);
    if (!point) continue;
    markers.set(event.number, {point, number: event.number});
    const start = coordinates(previous, previous?.source === 'amap' ? 'GCJ02' : undefined);
    if (start && (start[0] !== point[0] || start[1] !== point[1])) {
      const route = settings.routes?.[routeKey(previous, place, settings.transport || 'transit')];
      const segments = (route?.segments || []).map(segment => (segment.path || []).map(pair =>
        coordinates({longitude: pair[0], latitude: pair[1]}, route.source === 'amap' ? 'GCJ02' : undefined)
      ).filter(Boolean)).filter(path => path.length >= 2);
      if (segments.length) legs.push(...segments.map(path => ({path, estimated: false})));
      else legs.push({path: [start, point], estimated: true});
    }
    previous = place;
  }
  return {markers: [...markers.values()], legs};
}

const W = 1040, H = 382, PAD = 39;
const step = ([x, y]) => [
  x, Math.log(Math.tan((90 + Math.max(-85, Math.min(85, y))) * Math.PI / 360)) * 180 / Math.PI,
];

function mappedBounds(points) {
  const [anchor] = points[0];
  const normalized = points.map(([x, y]) => [anchor + ((x - anchor + 540) % 360) - 180, y]);
  return [
    [Math.min(...normalized.map(p => p[0])), Math.min(...normalized.map(p => p[1]))],
    [Math.max(...normalized.map(p => p[0])), Math.max(...normalized.map(p => p[1]))],
  ];
}

async function drawBasemap(ctx, bounds, style) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-2000px;top:0;width:'+W+'px;height:'+H+'px;pointer-events:none';
  document.body.append(host);
  let map, timer;
  try {
    setWorkerUrl(workerUrl);
    map = new GLMap({
      container: host, style, interactive: false, attributionControl: false,
      canvasContextAttributes: {preserveDrawingBuffer: true},
      bounds, fitBoundsOptions: {padding: PAD, maxZoom: 15, duration: 0},
      fadeDuration: 0, renderWorldCopies: true, pixelRatio: 1,
    });
    const ready = await new Promise(resolve => {
      timer = setTimeout(() => resolve(false), 5500);
      map.once('idle', () => resolve(map.areTilesLoaded() && map.isStyleLoaded()));
    });
    if (!ready) return null;
    ctx.drawImage(map.getCanvas(), 0, 0, W, H);
    const {lng, lat} = map.getCenter();
    // Keep the view's Mercator projection after releasing its WebGL context.
    const center = step([lng, lat]);
    const factor = 512 * 2 ** map.getZoom() / 360;
    return point => {
      const [x, y] = step(point);
      return [W / 2 + (((x - lng + 540) % 360) - 180) * factor, H / 2 - (y - center[1]) * factor];
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    map?.remove();
    host.remove();
  }
}

export async function renderDayMap(day, settings) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8efe7';
  ctx.fillRect(0, 0, W, H);
  const {markers, legs} = mapData(day.events, settings);
  if (!markers.length) {
    ctx.font = '25px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#274d44';
    ctx.textAlign = 'center';
    ctx.fillText('当天没有可用的地图坐标', W / 2, H / 2);
    return {canvas, attribution: '行程数据 © Pathly'};
  }
  const points = [...markers.map(marker => marker.point), ...legs.flatMap(leg => leg.path)];
  const bounds = mappedBounds(points);
  const key = import.meta.env.VITE_MAPTILER_KEY;
  const style = worldMapStyle(key);
  let project = await drawBasemap(ctx, bounds, style);
  let attribution = key?.trim() ? '© MapTiler · © OpenStreetMap contributors' : '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors';
  if (!project && style !== WORLD_MAP_STYLE) {
    project = await drawBasemap(ctx, bounds, WORLD_MAP_STYLE);
    attribution = '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors';
  }
  if (!project) {
    attribution = '底图暂不可用 · 地点坐标来自当前 Pathly 行程';
    const [low, high] = bounds.map(step);
    const scale = Math.min((W - 2 * PAD) / Math.max(high[0] - low[0], .003), (H - 2 * PAD) / Math.max(high[1] - low[1], .003));
    project = point => {
      const [x, y] = step(point);
      const lon = low[0] + ((x - low[0] + 540) % 360) - 180;
      return [W / 2 + (lon - (high[0] + low[0]) / 2) * scale, H / 2 - (y - (high[1] + low[1]) / 2) * scale];
    };
  }
  ctx.strokeStyle = '#6945a0';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  for (const leg of legs) {
    ctx.beginPath();
    ctx.setLineDash(leg.estimated ? [12, 9] : []);
    leg.path.forEach((point, index) => ctx[index ? 'lineTo' : 'moveTo'](...project(point)));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const used = [];
  for (const marker of markers) {
    const [x, y] = project(marker.point);
    let mx = x, my = y;
    const angle = Math.PI * .25;
    let step = 0;
    while (used.some(([px, py]) => Math.hypot(mx - px, my - py) < 38) && step < 32) {
      step++;
      const distance = 39 * Math.ceil(step / 8);
      mx = Math.max(20, Math.min(W - 20, x + Math.cos(step * angle) * distance));
      my = Math.max(20, Math.min(H - 20, y + Math.sin(step * angle) * distance));
    }
    used.push([mx, my]);
    if (step) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(mx, my);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(mx, my, 17, 0, 2 * Math.PI);
    ctx.fillStyle = '#244f44';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#6945a0';
    ctx.lineWidth = 5;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 19px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(marker.number, mx, my);
  }
  if (legs.some(leg => !leg.estimated)) attribution += ' · 路线来源：当前行程';
  if (legs.some(leg => leg.estimated)) attribution += ' · 虚线为顺序示意';
  return {canvas, attribution};
}
