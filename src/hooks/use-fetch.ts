"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ApiResult } from "@/lib/api/client";
import { cacheGet, cacheSet } from "@/lib/api/cache";

/**
 * Fetch one resource. `loading` is derived from which request has completed (no setState in effects),
 * stale requests are aborted, and `path = null` skips fetching.
 * `initial` is data the server already loaded for this exact path: it is used as-is and the first request is skipped.
 * Without it, an answer seen in the last minute is shown at once while a fresh copy is fetched (see api/cache).
 */
export function useFetch<T>(path: string | null, { initial }: { initial?: T } = {}) {
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{ key: string; data: T | null; meta?: ApiResult<T>["meta"]; error: string | null; fresh: boolean } | null>(() => {
    if (!path) return null;
    if (initial !== undefined) return { key: `${path}|0`, data: initial, error: null, fresh: true };
    const hit = cacheGet(path);
    return hit ? { key: `${path}|0`, data: hit.data as T, meta: hit.meta as ApiResult<T>["meta"], error: null, fresh: false } : null;
  });
  const key = `${path}|${nonce}`;
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!path) return;
    if (result?.key === key && result.fresh) return; // already have this exact request (server-provided initial data)
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    api<T>("GET", path, undefined, { signal: ctrl.signal })
      .then((r) => { cacheSet(path, r.data, r.meta); setResult({ key, data: r.data, meta: r.meta, error: null, fresh: true }); })
      .catch((e) => {
        if (e?.name === "AbortError") return;
        setResult((prev) => ({ key, data: prev?.data ?? null, error: e?.message ?? "Failed to load", fresh: true }));
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` encodes path + nonce
  }, [key]);

  return {
    data: result?.data ?? null,
    meta: result?.meta,
    loading: !!path && result?.key !== key,
    error: result?.key === key ? result.error : null,
    refetch: useCallback(() => setNonce((n) => n + 1), []),
  };
}
