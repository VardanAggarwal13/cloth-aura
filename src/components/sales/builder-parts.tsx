"use client";

import type { ReactNode } from "react";
import { Loader2, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LineEstimate, PreviewLine } from "@/components/common/line-items-editor";
import { formatINR } from "@/lib/format";

/** One numbered card of a "new order / new quotation" form. */
export function BuilderStep({ n, icon, title, hint, children }: { n: number; icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border bg-card p-4 shadow-[0_2px_12px_rgb(80_60_160/0.06)] sm:p-6">
      <header className="mb-4 flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary [&_svg]:size-4">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight"><span className="mr-1.5 text-muted-foreground">{n}.</span>{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

/** Two-column page body: the steps on the left, the summary on the right (under them on a phone). */
export function BuilderLayout({ steps, summary, wide }: { steps: ReactNode; summary: ReactNode; /** A wide right column (e.g. a live document preview): side by side from the xl breakpoint, stacked below it. */ wide?: boolean }) {
  return (
    <div className={wide ? "grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" : "grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]"}>
      <div className="grid grid-cols-1 gap-5">{steps}</div>
      <aside className={wide ? "min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto xl:pr-1" : "min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-1"}>{summary}</aside>
    </div>
  );
}

/**
 * The panel that stays in view: the total and the save button first (so they are never scrolled away), then who it is for,
 * the items as a compact list, the GST breakdown and the other details.
 */
export function BuilderSummary({ title, icon, customer, items, plainText, facts, estimate, totalLabel, error, busy, saveLabel, onSave, onCancel }: {
  title: string; icon: ReactNode; customer: { name: string; lines?: (string | undefined)[]; badge?: string } | null; items: PreviewLine[]; /** Set (even to "") when the order is typed as plain text: shows it instead of the product list and hides the GST breakdown. */ plainText?: string; facts: { label: string; value: ReactNode }[];
  estimate: LineEstimate | null; totalLabel: string; error: string | null; busy: boolean; saveLabel: string; onSave: () => void; onCancel: () => void;
}) {
  const qty = items.reduce((a, i) => a + i.quantity, 0);
  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-primary/80 p-5 text-primary-foreground shadow-[0_10px_30px_rgb(80_60_160/0.25)]">
        <p className="flex items-center gap-2 text-sm font-medium opacity-90 [&_svg]:size-4">{icon} {title}</p>
        <p className="mt-3 text-xs uppercase tracking-wide opacity-75">{totalLabel}</p>
        <p className="text-3xl font-bold tabular-nums leading-tight">{estimate ? formatINR(estimate.grandTotal) : "—"}</p>
        <p className="mt-0.5 text-xs opacity-80">{plainText !== undefined ? (estimate ? "Total as entered" : "Enter the order amount to see the total") : items.length ? `${items.length} product${items.length === 1 ? "" : "s"} · ${qty} piece${qty === 1 ? "" : "s"} · GST included` : "Add a customer and products to see the total"}</p>
        <div className="mt-4 grid gap-2">
          <Button size="lg" variant="secondary" className="w-full font-semibold" onClick={onSave} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {saveLabel}</Button>
          <Button variant="ghost" className="w-full text-primary-foreground hover:bg-white/10 hover:text-primary-foreground" onClick={onCancel} disabled={busy}>Cancel</Button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl bg-white/95 p-3 text-sm font-medium text-destructive">{error}</p>}
      </div>

      <div className="grid gap-4 rounded-3xl border bg-card p-5 shadow-[0_2px_12px_rgb(80_60_160/0.06)]">
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Customer</h3>
          {customer ? (
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary">{customer.name.trim().charAt(0).toUpperCase()}</span>
              <div className="min-w-0 text-sm">
                <p className="break-words font-semibold leading-tight">{customer.name}{customer.badge && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{customer.badge}</span>}</p>
                {customer.lines?.filter(Boolean).map((l, i) => <p key={i} className="break-words text-xs text-muted-foreground">{l}</p>)}
              </div>
            </div>
          ) : <p className="text-sm text-muted-foreground">Not chosen yet.</p>}
        </section>

        <section className="border-t pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Items</h3>
          {plainText !== undefined ? (
            plainText.trim() ? <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-sm">{plainText.trim()}</p> : <p className="flex items-start gap-2 text-sm text-muted-foreground"><StickyNote className="mt-0.5 size-4 shrink-0" /> What you type appears here.</p>
          ) : items.length ? (
            <ul className="grid max-h-72 gap-2.5 overflow-y-auto pr-1">
              {items.map((it, i) => (
                <li key={i} className="flex items-start justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className="block break-words font-medium leading-tight">{it.name}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">{it.quantity} × {formatINR(it.unitPrice)}{it.taxRate ? ` · ${it.taxRate}% GST` : ""}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatINR(it.total)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="flex items-start gap-2 text-sm text-muted-foreground"><StickyNote className="mt-0.5 size-4 shrink-0" /> Products you add appear here.</p>}
        </section>

        {estimate && plainText === undefined && (
          <dl className="grid gap-1.5 border-t pt-4 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Items total</dt><dd className="tabular-nums">{formatINR(estimate.subtotal)}</dd></div>
            {estimate.discountTotal > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums text-emerald-700">− {formatINR(estimate.discountTotal)}</dd></div>}
            <div className="flex justify-between"><dt className="text-muted-foreground">Before GST</dt><dd className="tabular-nums">{formatINR(estimate.taxableTotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(estimate.taxTotal)}</dd></div>
            <div className="mt-1 flex items-baseline justify-between border-t pt-2"><dt className="font-semibold">{totalLabel}</dt><dd className="text-lg font-bold tabular-nums text-primary">{formatINR(estimate.grandTotal)}</dd></div>
            <p className="text-xs text-muted-foreground">An estimate. The final amounts are calculated when you save.</p>
          </dl>
        )}

        {facts.length > 0 && (
          <dl className="grid gap-2 border-t pt-4 text-sm">
            {facts.map((f) => <div key={f.label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{f.label}</dt><dd className="min-w-0 break-words text-right font-medium">{f.value}</dd></div>)}
          </dl>
        )}
      </div>
    </div>
  );
}
