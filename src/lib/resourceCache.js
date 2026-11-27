// Session-local modal snapshots. Reopening uses the last successful value; explicit
// refresh/mutations invalidate it. Concurrent mounts share one request.
const entries = new Map();
export const peekResource = key => entries.get(key)?.value;
export function writeResource(key, value) { entries.set(key, { value }); return value; }
export function invalidateResource(key) { entries.delete(key); }
export function invalidateResources(prefix) { for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key); }
export function readResource(key, loader, refresh = false) {
  if (refresh) invalidateResource(key);
  const cached = entries.get(key);
  if (cached?.pending) return cached.pending;
  if (cached && 'value' in cached) return Promise.resolve(cached.value);
  const entry = {};
  entry.pending = Promise.resolve().then(loader).then(value => {
    if (entries.get(key) === entry) { entry.value = value; delete entry.pending; }
    return value;
  }, error => { if (entries.get(key) === entry) entries.delete(key); throw error; });
  entries.set(key, entry);
  return entry.pending;
}
