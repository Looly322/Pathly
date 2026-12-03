import {weatherCoordinates} from './weatherService.js';

const encoder = new TextEncoder();
const xml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[char]);
const calendarText = value => String(value).replace(/\\/g, '\\\\')
  .replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&');
const markdownText = value => String(value).replace(/\s+/g, ' ')
  .replace(/[\\`*_{}\[\]<>]/g, '\\$&');

function fold(line) {
  let result = '', length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += char;
    length += bytes;
  }
  return result;
}

function compactDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function dateTime(date, minutes, formatter) {
  const target = Date.parse(date + 'T00:00:00Z') + minutes * 60000;
  if (!formatter) return compactDate(new Date(target)).slice(0, -1);
  let utc = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(utc).map(p => [p.type, p.value]));
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    if (local === target) return compactDate(new Date(utc));
    utc += target - local;
  }
  return compactDate(new Date(target)).slice(0, -1);
}

function point(place) {
  if (place?.latitude == null || place?.longitude == null) return null;
  try { return weatherCoordinates(place); } catch { return null; }
}

export function itineraryExport(format, {plan, title, nameOf, timezone, now = new Date()}) {
  const filename = ('Pathly-' + title).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 90);
  const days = plan.days.map(day => ({
    date: day.date,
    stops: day.events.filter(event => event.kind !== 'REST').map(event => ({
      ...event,
      name: nameOf(event),
      point: point(event.place),
    })),
  }));
  if (format === 'ics') {
    let formatter;
    try {
      if (timezone) formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
    } catch { /* Unknown timezone uses destination wall-clock times. */ }
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pathly//Itinerary//EN', 'CALSCALE:GREGORIAN'];
    for (const day of days) {
      for (const stop of day.stops) {
        if (!Number.isFinite(stop.start) || !Number.isFinite(stop.end) || stop.end < stop.start) continue;
        lines.push('BEGIN:VEVENT', 'UID:' + crypto.randomUUID() + '@pathly',
          'DTSTAMP:' + compactDate(now), 'DTSTART:' + dateTime(day.date, stop.start, formatter),
          'SUMMARY:' + calendarText(stop.name));
        if (stop.end > stop.start) lines.push('DTEND:' + dateTime(day.date, stop.end, formatter));
        if (stop.place?.address) lines.push('LOCATION:' + calendarText(stop.place.address));
        if (stop.point) lines.push('GEO:' + stop.point.latitude + ';' + stop.point.longitude);
        lines.push('END:VEVENT');
      }
    }
    lines.push('END:VCALENDAR');
    return {filename: filename + '.ics', type: 'text/calendar;charset=utf-8', content: lines.map(fold).join('\r\n') + '\r\n'};
  }
  if (format === 'gpx') {
    const routes = days.map(day => {
      const points = day.stops.filter(stop => stop.point).map(({name, point}) =>
        `<rtept lat="${point.latitude}" lon="${point.longitude}"><name>${xml(name)}</name></rtept>`);
      return points.length ? `<rte><name>${xml(title)} · ${day.date}</name>${points.join('')}</rte>` : '';
    }).join('\n');
    if (!routes.trim()) throw new Error('NO_ROUTE_POINTS');
    return {filename: filename + '.gpx', type: 'application/gpx+xml', content:
      `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Pathly" xmlns="http://www.topografix.com/GPX/1/1">\n${routes}\n</gpx>\n`};
  }
  const clock = minutes => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
  const sections = days.map(day => [`## ${day.date}`, ...day.stops.map(stop => {
    const link = stop.point ? ` [↗](https://www.openstreetmap.org/?mlat=${stop.point.latitude}&mlon=${stop.point.longitude}#map=17/${stop.point.latitude}/${stop.point.longitude})` : '';
    return `- ${clock(stop.start)}–${clock(stop.end)} · ${markdownText(stop.name)}${link}`;
  })].join('\n'));
  return {filename: filename + '.md', type: 'text/markdown;charset=utf-8', content: '# ' + markdownText(title) + '\n\n' + sections.join('\n\n') + '\n'};
}

export function downloadItinerary(file) {
  const url = URL.createObjectURL(new Blob([file.content], {type: file.type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
