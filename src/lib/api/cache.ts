/**
 * Short-lived memory of GET answers, so going back to a page you just left shows its data at once while a fresh copy loads
 * (stale-while-revalidate). Any write (POST, PATCH, PUT, DELETE) empties it, so a screen never starts from data
 * that a change you just made has made out of date.
 */
interface Entry { at: number; data: unknown; meta?: unknown }
const store = new Map<string, Entry>();
const MAX_AGE_MS = 60_000;
const MAX_ENTRIES = 80;

export function cacheGet(path: string): Entry | null {
  const e = store.get(path);
  if (!e) return null;
  if (Date.now() - e.at > MAX_AGE_MS) { store.delete(path); return null; }
  return e;
}

export function cacheSet(path: string, data: unknown, meta?: unknown) {
  if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string); // forget the oldest
  store.set(path, { at: Date.now(), data, meta });
}

export const clearApiCache = () => store.clear();
