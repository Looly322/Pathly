const cacheKey = 'pathly-presentation-v8';
const cacheLimit = 256 * 1024;

export function writePresentationCache(storage, entries) {
 const recent = entries.filter(([, item]) => item?.expires > Date.now())
  .sort((a,b) => (a[1].savedAt ?? a[1].expires) - (b[1].savedAt ?? b[1].expires))
  .slice(-200);
 while (recent.length) {
  const value = JSON.stringify(recent);
  if (new Blob([value]).size <= cacheLimit) {
   try { storage.setItem(cacheKey, value); return; }
   catch (error) { if (error.name !== 'QuotaExceededError') throw error; }
  }
  recent.shift();
 }
 storage.removeItem(cacheKey);
}

export function clearPresentationCache(storage) {
 storage.removeItem(cacheKey);
}

export function writeTravelStorage(storage, key, value) {
 try { storage.setItem(key, value); }
 catch (error) {
  if (error.name !== 'QuotaExceededError') throw error;
  let entries;
  try { entries = JSON.parse(storage.getItem(cacheKey) || '[]'); } catch { entries = []; }
  const remaining = (Array.isArray(entries) ? entries : [])
   .filter(entry => Array.isArray(entry) && entry[1]?.expires > Date.now())
   .sort((a,b) => (a[1].savedAt ?? a[1].expires) - (b[1].savedAt ?? b[1].expires))
   .slice(-200);
  while (remaining.length) {
   writePresentationCache(storage, remaining);
   try { storage.setItem(key, value); return; }
   catch (retryError) { if (retryError.name !== 'QuotaExceededError') throw retryError; }
   remaining.shift();
  }
  clearPresentationCache(storage);
  storage.setItem(key, value);
 }
}
