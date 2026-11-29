"use client";

import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Package, Search, ShoppingCart, FileText, MessageSquareText, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

interface Hit { id: string; kind: "customer" | "order" | "enquiry" | "quotation" | "product"; title: string; subtitle?: string; href: string }
const ICON = { customer: Users, order: ShoppingCart, enquiry: MessageSquareText, quotation: FileText, product: Package };
const LABEL: Record<Hit["kind"], string> = { customer: "Customers", order: "Orders", enquiry: "Enquiries", quotation: "Quotations", product: "Products" };

/** Top-bar search field + Ctrl/Cmd+K palette. Server-side, permission-scoped results. */
export function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [state, setState] = useState<{ term: string; hits: Hit[] } | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const q = term.trim();
  const ready = q.length >= 2;
  const hits = ready && state?.term === q ? state.hits : [];
  const loading = ready && state?.term !== q;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<Hit[]>("GET", `/search?q=${encodeURIComponent(q)}`, undefined, { signal: ctrl.signal })
        .then((r) => { setState({ term: q, hits: r.data }); setActive(0); })
        .catch((e) => { if (e?.name !== "AbortError") setState({ term: q, hits: [] }); });
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, ready]);

  // href is a server-built relative path to one of our own routes
  const go = (h: Hit) => { setOpen(false); setTerm(""); router.push(h.href as Route); };
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && hits[active]) { e.preventDefault(); go(hits[active]); }
  }

  const grouped = (Object.keys(LABEL) as Hit["kind"][]).map((k) => ({ kind: k, items: hits.filter((h) => h.kind === k) })).filter((g) => g.items.length);
  let index = -1;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search" className="flex h-11 w-full max-w-xl items-center gap-3 rounded-full border bg-background px-4 text-left text-sm text-muted-foreground shadow-xs transition-colors hover:border-primary/40">
        <Search className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Search customers, orders, enquiries...</span>
        <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[11px] font-medium sm:block">⌘ + K</kbd>
      </button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setTerm(""); }}>
        <DialogContent className="top-[20%] translate-y-0 gap-0 p-0 sm:max-w-xl" showCloseButton={false} initialFocus={input}>
          <DialogTitle className="sr-only">Search</DialogTitle>
          <DialogDescription className="sr-only">Search customers, orders, enquiries, quotations and products</DialogDescription>
          <div className="flex items-center gap-3 border-b px-4">
            <Search className="size-4 text-muted-foreground" />
            <input ref={input} value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={onKeyDown} placeholder="Search customers, orders, enquiries…" aria-label="Search" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          </div>
          <div className="max-h-80 overflow-y-auto p-2">
            {!ready && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Type at least 2 characters.</p>}
            {ready && !loading && hits.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No results for “{q}”.</p>}
            {grouped.map((g) => (
              <div key={g.kind} className="mb-1">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{LABEL[g.kind]}</p>
                {g.items.map((h) => {
                  index += 1;
                  const Icon = ICON[h.kind];
                  const i = index;
                  return (
                    <button key={h.id} type="button" onMouseEnter={() => setActive(i)} onClick={() => go(h)} className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left", i === active && "bg-accent")}>
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>
                      <span className="min-w-0"><span className="block truncate text-sm font-medium">{h.title}</span>{h.subtitle && <span className="block truncate text-xs text-muted-foreground">{h.subtitle}</span>}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
