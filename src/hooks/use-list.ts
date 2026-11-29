"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, buildQuery, type ApiResult } from "@/lib/api/client";
import { LIST_PARAM_PREFIX, writeUrlParams } from "@/lib/nav/url-state";

type Filters = Record<string, string | undefined>;
const EMPTY: never[] = [];
const EMPTY_FILTERS: Filters = {};

/**
 * Server-driven list state: page, debounced search, filters and sort.
 * Cancels in-flight requests when parameters change so stale responses never overwrite fresh ones.
 */
export interface ListInitialData<T> {
  rows: T[];
  total: number;
  totalPages: number;
  /** Extra response meta (e.g. counts) from the first page. */
  meta?: Record<string, unknown>;
}

/** `initial` = the first page (default sort, no filters) already loaded on the server: shown immediately, first request skipped. */
export function useList<T>(path: string, { initialSort = "createdAt", limit = 20, initial, initialFilters = EMPTY_FILTERS }: { initialSort?: string; limit?: number; initial?: ListInitialData<T>; initialFilters?: Filters } = {}) {
  // The list's page, search, sort and filters live in the URL (?page=2&q=sharma&f_status=new), so coming back from a
  // detail page, refreshing, or sharing the link shows the same view instead of resetting it.
  const sp = useSearchParams();
  const fromUrl = useState(() => {
    const filters: Filters = { ...initialFilters };
    for (const [k, v] of sp.entries()) if (k.startsWith(LIST_PARAM_PREFIX)) filters[k.slice(LIST_PARAM_PREFIX.length)] = v || undefined;
    const [sortBy, sortOrder] = (sp.get("sort") ?? "").split(":");
    return {
      page: Math.max(1, Number(sp.get("page")) || 1),
      search: (sp.get("q") ?? "").trim(),
      filters,
      sort: sortBy && (sortOrder === "asc" || sortOrder === "desc") ? { sortBy, sortOrder: sortOrder as "asc" | "desc" } : { sortBy: initialSort, sortOrder: "desc" as const },
    };
  })[0];
  const [page, setPage] = useState(fromUrl.page);
  const [searchInput, setSearchInput] = useState(fromUrl.search);
  const [search, setSearch] = useState(fromUrl.search);
  const [filters, setFilters] = useState<Filters>(fromUrl.filters);
  const [sort, setSort] = useState<{ sortBy: string; sortOrder: "asc" | "desc" }>(fromUrl.sort);
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{ key: string; rows: T[]; total: number; totalPages: number; meta?: Record<string, unknown>; error: string | null } | null>(() =>
    // The server preloaded the DEFAULT first page; it is only valid when the URL asks for that same view.
    initial && JSON.stringify([fromUrl.page, fromUrl.search, fromUrl.sort, fromUrl.filters]) === JSON.stringify([1, "", { sortBy: initialSort, sortOrder: "desc" }, initialFilters])
      ? { key: JSON.stringify([path, 1, limit, "", { sortBy: initialSort, sortOrder: "desc" }, initialFilters, 0]), rows: initial.rows, total: initial.total, totalPages: initial.totalPages, meta: initial.meta, error: null }
      : null,
  );
  const abort = useRef<AbortController | null>(null);
  // Identifies the request the current parameters describe; `loading` = its result hasn't arrived yet.
  const key = JSON.stringify([path, page, limit, search, sort, filters, nonce]);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = searchInput.trim();
      // Same text (e.g. on first load): leave the page alone; only a real change goes back to page 1.
      setSearch((prev) => { if (prev !== next) setPage(1); return next; });
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Mirror the view into the address bar (replaceState: no extra history entries, no server round-trip).
  useEffect(() => {
    const updates: Record<string, string | undefined> = {
      page: page > 1 ? String(page) : undefined,
      q: search || undefined,
      sort: sort.sortBy !== initialSort || sort.sortOrder !== "desc" ? `${sort.sortBy}:${sort.sortOrder}` : undefined,
    };
    for (const k of new Set([...Object.keys(initialFilters), ...Object.keys(filters)])) {
      const v = filters[k];
      // A default that was switched off is written as an empty value, so it stays off after Back.
      updates[LIST_PARAM_PREFIX + k] = v === initialFilters[k] ? undefined : (v ?? "");
    }
    writeUrlParams(updates);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialFilters/initialSort are constants of the page
  }, [page, search, sort, filters]);

  useEffect(() => {
    if (result?.key === key) return; // server-provided first page is already showing
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    api<T[]>("GET", `${path}${buildQuery({ page, limit, search, ...sort, ...filters })}`, undefined, { signal: ctrl.signal })
      .then((r: ApiResult<T[]>) => {
        const p = r.meta?.pagination;
        setResult({ key, rows: r.data, total: p?.total ?? r.data.length, totalPages: p?.totalPages ?? 1, meta: r.meta as Record<string, unknown> | undefined, error: null });
      })
      .catch((e) => {
        if (e?.name === "AbortError") return;
        setResult((prev) => ({ key, rows: prev?.rows ?? [], total: prev?.total ?? 0, totalPages: prev?.totalPages ?? 1, meta: prev?.meta, error: e?.message ?? "Failed to load" }));
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` encodes every dependency below
  }, [key]);

  const state = { rows: result?.rows ?? EMPTY, total: result?.total ?? 0, totalPages: result?.totalPages ?? 1, meta: result?.meta, error: result?.key === key ? result.error : null, loading: result?.key !== key };

  return {
    ...state,
    page,
    setPage,
    searchInput,
    setSearchInput,
    filters,
    setFilter: useCallback((key: string, value: string | undefined) => {
      setFilters((f) => ({ ...f, [key]: value || undefined }));
      setPage(1);
    }, []),
    sort,
    setSort,
    refetch: useCallback(() => setNonce((n) => n + 1), []),
  };
}
