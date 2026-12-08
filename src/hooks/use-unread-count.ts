"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";

/**
 * One shared unread-notification counter for the whole page. The sidebar badge and the bell both read it, so a minute
 * of idling costs ONE request instead of one per component, and nothing is fetched while the tab is in the background.
 */
const POLL_MS = 60_000;
const MIN_GAP_MS = 5_000; // several components asking at the same moment share one request

let count = 0;
let lastFetch = 0;
let inFlight = false;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function setCount(next: number) {
  if (next === count) return;
  count = next;
  emit();
}

function refresh(force = false) {
  if (inFlight || (!force && Date.now() - lastFetch < MIN_GAP_MS)) return;
  inFlight = true;
  lastFetch = Date.now();
  api<{ count: number }>("GET", "/notifications/unread-count")
    .then((r) => setCount(r.data.count))
    .catch(() => undefined)
    .finally(() => { inFlight = false; });
}

const onVisible = () => { if (document.visibilityState === "visible") refresh(); };

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) {
    timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) {
      if (timer) clearInterval(timer);
      timer = null;
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

export function useUnreadCount() {
  const value = useSyncExternalStore(subscribe, () => count, () => 0);
  useEffect(() => { refresh(); }, []);
  return {
    count: value,
    /** Ask for a fresh number now (e.g. after reading a notification). */
    refresh: useCallback(() => refresh(true), []),
    /** Show a number immediately (optimistic update) before the server confirms it. */
    setCount,
  };
}
