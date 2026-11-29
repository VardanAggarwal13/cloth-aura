/**
 * Keeps screen state (list page, search, filters, active tab) in the address bar, so "Back" and a page refresh bring
 * you to exactly the same view. Uses the History API directly (no server round-trip, no extra history entry) and keeps
 * Next.js's own history state intact.
 */
export function writeUrlParams(updates: Record<string, string | undefined>, opts: { clearPrefixes?: string[]; clearKeys?: string[] } = {}) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const before = url.search;
  for (const k of [...url.searchParams.keys()]) {
    if (opts.clearKeys?.includes(k) || opts.clearPrefixes?.some((p) => k.startsWith(p))) url.searchParams.delete(k);
  }
  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined) url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  if (url.search === before) return;
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/** The keys useList writes, so a page can wipe them when it swaps one list for another (e.g. changing tab). */
export const LIST_PARAM_KEYS = ["page", "q", "sort"];
export const LIST_PARAM_PREFIX = "f_";
export const clearListParams = () => writeUrlParams({}, { clearKeys: LIST_PARAM_KEYS, clearPrefixes: [LIST_PARAM_PREFIX] });
