const cache = new Map();
const pending = new Map();

export function loadOfficialHours(place, city, date) {
  const {name, nameZh} = place;
  const key = JSON.stringify([name, nameZh, city, date]);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (!pending.has(key)) {
    const request = fetch('/api/places/official-hours', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      signal: AbortSignal.timeout(26000),
      body: JSON.stringify({name, nameZh, city, date}),
    }).then(async response => {
      if (!response.ok) return null;
      const result = await response.json();
      cache.set(key, result);
      return result;
    }).catch(() => null).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return pending.get(key);
}
