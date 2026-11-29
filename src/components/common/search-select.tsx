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

/** Async "type to search" picker backed by a server list endpoint (never loads a whole collection). */
export function SearchSelect<T>({ path, extraQuery, toOption, value, onChange, placeholder = "Search…", id, disabled, onCreate, createLabel = "Add new" }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [state, setState] = useState<{ key: string; options: PickerOption[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const key = `${path}|${term}|${JSON.stringify(extraQuery)}`;

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      api<T[]>("GET", `${path}${buildQuery({ search: term || undefined, limit: 10, ...extraQuery })}`)
        .then((r) => setState({ key, options: r.data.map(toOption) }))
        .catch(() => setState({ key, options: [] }));
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers path/term/extraQuery; toOption is stable by contract
  }, [open, key]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const loading = open && state?.key !== key;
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
        <ul role="listbox" className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {state?.key === key && !state.options.length && <li className="px-2 py-1.5 text-sm text-muted-foreground">No matches{term.trim() ? ` for “${term.trim()}”` : ""}</li>}
          {(state?.options ?? []).map((o) => (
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
