"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { api, buildQuery } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export interface PickerOption {
  id: string;
  label: string;
  hint?: string;
}

interface Props<T> {
  /** List endpoint supporting ?search=&limit=, e.g. "/customers" */
  path: string;
  extraQuery?: Record<string, string | undefined>;
  toOption: (row: T) => PickerOption;
  value: PickerOption | null;
  onChange: (o: PickerOption | null) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  /** Shows an action at the bottom of the list (e.g. "Add new customer"). Receives what the user typed. */
  onCreate?: (term: string) => void;
  createLabel?: string;
}

const PAGE_SIZE = 25;
/** First pages already fetched, so reopening a picker or retyping a search shows its list instantly (then quietly refreshes). */
type Page1 = { options: PickerOption[]; totalPages: number; total: number };
const firstPages = new Map<string, Page1 & { at: number }>();
const FRESH_MS = 4_000; // newer than this: no refetch at all
const KEEP_MS = 5 * 60_000; // older than this: not shown, fetched again
const cached = (key: string) => { const h = firstPages.get(key); return h && Date.now() - h.at < KEEP_MS ? h : undefined; };

/** Async "type to search" picker backed by a server list endpoint. It loads a page at a time and fetches the next one as the list is scrolled, so every record is reachable without loading the whole collection. */
export function SearchSelect<T>({ path, extraQuery, toOption, value, onChange, placeholder = "Search…", id, disabled, onCreate, createLabel = "Add new" }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [state, setState] = useState<{ key: string; options: PickerOption[]; page: number; totalPages: number; total: number } | null>(null);
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const key = `${path}|${term}|${JSON.stringify(extraQuery)}`;

  // What is on screen: this search's answer if it has arrived, otherwise the saved first page of it (instant), otherwise nothing yet.
  const saved = open ? cached(key) : undefined;
  const shown = state?.key === key ? state : saved ? { key, ...saved, page: 1 } : null;

  useEffect(() => {
    if (!open) return;
    const hit = cached(key);
    if (hit && Date.now() - hit.at < FRESH_MS) return; // nothing newer to fetch
    const controller = new AbortController();
    // No wait when the box is empty (just opened) or we already have something on screen; a short wait only while typing.
    const t = setTimeout(() => {
      api<T[]>("GET", `${path}${buildQuery({ search: term || undefined, limit: PAGE_SIZE, ...extraQuery })}`, undefined, { signal: controller.signal })
        .then((r) => {
          const p = r.meta?.pagination;
          const page1 = { options: r.data.map(toOption), totalPages: p?.totalPages ?? 1, total: p?.total ?? r.data.length };
          firstPages.set(key, { ...page1, at: Date.now() });
          setState({ key, ...page1, page: 1 });
        })
        .catch(() => { if (!controller.signal.aborted && !hit) setState({ key, options: [], page: 1, totalPages: 1, total: 0 }); });
    }, term && !hit ? 150 : 0);
    // A newer keystroke (or closing the list) cancels this request, so a slow old answer can never overwrite a newer one.
    return () => { clearTimeout(t); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers path/term/extraQuery; toOption is stable by contract
  }, [open, key]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const loading = open && !shown;

  /** Next page of the same search, appended below what is already shown. */
  function loadMore() {
    if (!shown || more || shown.page >= shown.totalPages) return;
    setMore(true);
    const next = shown.page + 1;
    const base = shown;
    api<T[]>("GET", `${path}${buildQuery({ search: term || undefined, limit: PAGE_SIZE, page: next, ...extraQuery })}`)
      .then((r) => setState((now) => {
        const cur = now?.key === key ? now : base; // the list on screen may come straight from the saved copy
        if (cur.key !== key) return now; // the search changed meanwhile: drop this page
        const seen = new Set(cur.options.map((o) => o.id));
        return { ...cur, page: next, options: [...cur.options, ...r.data.map(toOption).filter((o) => !seen.has(o.id))] };
      }))
      .catch(() => undefined)
      .finally(() => setMore(false));
  }
  return (
    <div ref={box} className="relative">
      <div className="relative">
        <Input
          id={id}
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          autoComplete="off"
          placeholder={value ? value.label : placeholder}
          value={open ? term : value?.label ?? ""}
          onFocus={() => { setOpen(true); setTerm(""); }}
          onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
          className={cn("pr-8", value && !open && "font-medium")}
        />
        {loading ? <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />}
      </div>
      {open && (
        <ul role="listbox" onScroll={(e) => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) loadMore(); }} className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {shown && !shown.options.length && <li className="px-2 py-1.5 text-sm text-muted-foreground">No matches{term.trim() ? ` for “${term.trim()}”` : ""}</li>}
          {(shown?.options ?? []).map((o) => (
            <li key={o.id} role="option" aria-selected={value?.id === o.id}>
              <button type="button" onClick={() => { onChange(o); setOpen(false); }} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                <span className="min-w-0">
                  <span className="block truncate">{o.label}</span>
                  {o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}
                </span>
                {value?.id === o.id && <Check className="size-4 shrink-0" />}
              </button>
            </li>
          ))}
          {shown && shown.page < shown.totalPages && (
            <li className="px-2 py-1.5 text-center text-xs text-muted-foreground">
              {more ? <Loader2 className="mx-auto size-3.5 animate-spin" /> : <button type="button" onClick={loadMore} className="font-medium text-primary hover:underline">Show more ({shown.total - shown.options.length} left)</button>}
            </li>
          )}
          {onCreate && (
            <li className="sticky bottom-0 -mx-1 -mb-1 mt-1 border-t bg-popover p-1">
              <button type="button" onClick={() => { const t = term.trim(); setOpen(false); onCreate(t); }} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium text-primary hover:bg-accent">
                <Plus className="size-4 shrink-0" />
                <span className="min-w-0 truncate">{createLabel}{term.trim() ? `: “${term.trim()}”` : ""}</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
