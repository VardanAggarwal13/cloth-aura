"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Minus, Plus, RotateCcw, TriangleAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { useCan } from "@/components/common/session-provider";
import { VariantDialog } from "@/components/products/variant-dialog";
import { ProductForm } from "@/app/(dashboard)/products/product-form";
import { ApiError, api } from "@/lib/api/client";
import { formatINR, paiseToRupeesInput, rupeesToPaise } from "@/lib/format";
import { lineAmounts, sumLines } from "@/lib/tax/money";
import { cn } from "@/lib/utils";

export interface LineDraft {
  key: string;
  product: (PickerOption & { hasVariants?: boolean }) | null;
  variantId: string | null;
  quantity: string;
  /** Price typed by the user (rupees). Empty = use the system price. */
  overridePrice: string;
  /** The system price (paise) the typed price was compared against. */
  systemPrice?: number;
  discount: string;
  reason: string;
  /** Name printed for this line. Empty = the product's own name. */
  displayName: string;
  /** Extra text printed under the name. */
  description: string;
  /** GST % typed by the user. Empty = the product's GST. */
  taxRate: string;
  /** The product's own GST % that the typed rate was compared against. */
  systemTaxRate?: number;
}

export const newLine = (): LineDraft => ({ key: Math.random().toString(36).slice(2), product: null, variantId: null, quantity: "1", overridePrice: "", discount: "", reason: "", displayName: "", description: "", taxRate: "" });

/** Recorded with the order when the user sets a price or discount without typing a reason. */
export const DEFAULT_PRICE_REASON = "Price set manually on the order";

/** Converts drafts into the API payload. Returns an error message when a line is incomplete. */
export function toLineRequests(lines: LineDraft[]): { items?: Record<string, unknown>[]; error?: string } {
  const items: Record<string, unknown>[] = [];
  for (const [i, l] of lines.entries()) {
    if (!l.product) return { error: `Line ${i + 1}: choose a product.` };
    if (l.product.hasVariants && !l.variantId) return { error: `Line ${i + 1}: choose a variant.` };
    if (!/^[1-9]\d*$/.test(l.quantity)) return { error: `Line ${i + 1}: quantity must be a whole number.` };
    const item: Record<string, unknown> = { productId: l.product.id, variantId: l.variantId, quantity: Number(l.quantity) };
    if (l.overridePrice.trim()) {
      const p = rupeesToPaise(l.overridePrice);
      if (p === null) return { error: `Line ${i + 1}: enter the price in rupees, for example 450 or 450.50.` };
      // A price equal to the system price is not an override.
      if (p !== l.systemPrice) item.overrideUnitPrice = p;
    }
    if (l.discount.trim()) {
      const d = rupeesToPaise(l.discount);
      if (d === null) return { error: `Line ${i + 1}: enter the discount in rupees, for example 100.` };
      if (d > 0) item.discountAmount = d;
    }
    if (l.taxRate.trim()) {
      const t = Number(l.taxRate);
      if (!Number.isFinite(t) || t < 0 || t > 100) return { error: `Line ${i + 1}: GST must be between 0 and 100.` };
      if (t !== l.systemTaxRate) item.overrideTaxRate = t;
    }
    if (l.displayName.trim()) item.displayName = l.displayName.trim();
    if (l.description.trim()) item.description = l.description.trim();
    if (item.overrideUnitPrice !== undefined || item.discountAmount !== undefined || item.overrideTaxRate !== undefined) item.overrideReason = l.reason.trim().length >= 3 ? l.reason.trim() : DEFAULT_PRICE_REASON;
    items.push(item);
  }
  return { items };
}

interface Resolved { productId: string; unitPrice: number; priceSource: string; taxRate: number; moq: number | null }
interface Variant { _id: string; sku: string; status: string }
interface ProductRow { _id: string; name: string; productCode: string; hasVariants: boolean; basePrice: number }

export type LineEstimate = ReturnType<typeof sumLines>;

/** Everything a live preview needs to print one line (amounts in paise). */
export interface PreviewLine { name: string; description?: string; code?: string; variant?: string; quantity: number; unitPrice: number; discount: number; taxable: number; taxRate: number; tax: number; total: number }

/**
 * `hideSummary` + `onEstimate` let a page show the totals itself (e.g. in a sticky side panel) instead of under the items.
 */
export function LineItemsEditor({ customerId, lines, onChange, hideSummary, onEstimate, custom: customText }: { customerId: string | null; lines: LineDraft[]; onChange: (l: LineDraft[]) => void; hideSummary?: boolean; onEstimate?: (e: LineEstimate | null, lines: (PreviewLine | null)[]) => void; custom?: boolean }) {
  const can = useCan();
  const canOverride = can("pricing.price.override");
  const canCreateProduct = can("products.product.create");
  // "Add new product" from a line's search box: which line asked, and what was typed.
  const [creating, setCreating] = useState<{ key: string; term: string } | null>(null);
  const router = useRouter();
  const canAddVariant = can("products.product.update");
  const [addingVariant, setAddingVariant] = useState<{ key: string; productId: string; name: string } | null>(null);
  const uid = useId();
  const [variants, setVariants] = useState<Record<string, Variant[]>>({});
  const [preview, setPreview] = useState<{ key: string; rows: Resolved[] | null; error: string | null } | null>(null);

  // The system price depends only on customer, product, variant and quantity: typing a price never re-requests it.
  const request = useMemo(() => {
    if (!customerId) return null;
    const ok = lines.every((l) => l.product && /^[1-9]\d*$/.test(l.quantity) && (!l.product.hasVariants || l.variantId));
    return ok && lines.length ? JSON.stringify({ customerId, items: lines.map((l) => ({ productId: l.product!.id, variantId: l.variantId, quantity: Number(l.quantity) })) }) : null;
  }, [customerId, lines]);

  useEffect(() => {
    if (!request) return;
    const t = setTimeout(() => {
      api<Resolved[]>("POST", "/pricing/resolve", JSON.parse(request))
        .then((r) => setPreview({ key: request, rows: r.data, error: null }))
        .catch((e) => setPreview({ key: request, rows: null, error: e instanceof ApiError ? e.message : "Could not price these items" }));
    }, 350);
    return () => clearTimeout(t);
  }, [request]);

  // Editing a saved quotation: its variant lines need their variant lists too.
  const needVariants = lines.map((l) => (l.product?.hasVariants ? l.product.id : null)).filter((x): x is string => !!x && !variants[x]).join(",");
  useEffect(() => {
    for (const pid of needVariants.split(",").filter(Boolean)) {
      api<Variant[]>("GET", `/products/${pid}/variants`).then((r) => setVariants((v) => ({ ...v, [pid]: r.data.filter((x) => x.status === "active") }))).catch(() => undefined);
    }
  }, [needVariants]);

  const current = preview && preview.key === request ? preview : null;
  // While a new price is being fetched (e.g. after a quantity change) keep showing the last prices for the same products.
  const rows = current?.rows ?? (preview?.rows && preview.rows.length === lines.length && preview.rows.every((r, i) => r.productId === lines[i]?.product?.id) ? preview.rows : null);
  const update = (key: string, patch: Partial<LineDraft>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function pickProduct(key: string, p: PickerOption & { hasVariants?: boolean }) {
    // A different product starts again from its own system price.
    update(key, { product: p, variantId: null, overridePrice: "", systemPrice: undefined, discount: "", reason: "", displayName: "", description: "", taxRate: "", systemTaxRate: undefined });
    if (p.hasVariants && !variants[p.id]) {
      const r = await api<Variant[]>("GET", `/products/${p.id}/variants`).catch(() => null);
      if (r) setVariants((v) => ({ ...v, [p.id]: r.data.filter((x) => x.status === "active") }));
    }
  }

  // What each line and the whole order come to. An estimate only: the server recalculates everything when you save.
  const amounts = lines.map((l, i) => {
    const r = rows?.[i];
    if (!r) return null;
    const unit = (l.overridePrice.trim() ? rupeesToPaise(l.overridePrice) : null) ?? r.unitPrice;
    const gst = l.taxRate.trim() && Number.isFinite(Number(l.taxRate)) ? Number(l.taxRate) : r.taxRate;
    return lineAmounts({ quantity: Number(l.quantity || 0), unitPrice: unit, discountAmount: rupeesToPaise(l.discount) ?? 0, taxRate: gst });
  });
  const estimate = amounts.length && amounts.every(Boolean) ? sumLines(amounts as NonNullable<(typeof amounts)[number]>[]) : null;
  const previewLines: (PreviewLine | null)[] = lines.map((l, i) => {
    const a = amounts[i];
    const r = rows?.[i];
    if (!a || !r || !l.product) return null;
    const unit = (l.overridePrice.trim() ? rupeesToPaise(l.overridePrice) : null) ?? r.unitPrice;
    const gstUsed = l.taxRate.trim() && Number.isFinite(Number(l.taxRate)) ? Number(l.taxRate) : r.taxRate;
    return { name: l.displayName.trim() || l.product.label, description: l.description.trim() || undefined, code: l.product.hint?.split(" · ")[0], variant: variants[l.product.id]?.find((v) => v._id === l.variantId)?.sku, quantity: Number(l.quantity), unitPrice: unit, discount: a.discount, taxable: a.taxable, taxRate: gstUsed, tax: a.tax, total: a.total };
  });
  const estimateKey = JSON.stringify({ estimate, previewLines });
  const onEstimateRef = useRef(onEstimate);
  useEffect(() => { onEstimateRef.current = onEstimate; });
  useEffect(() => {
    const k = JSON.parse(estimateKey) as { estimate: LineEstimate | null; previewLines: (PreviewLine | null)[] };
    onEstimateRef.current?.(k.estimate, k.previewLines);
  }, [estimateKey]);

  // A newly added product line scrolls into view so you can start typing straight away.
  const prevCount = useRef(lines.length);
  useEffect(() => {
    if (lines.length > prevCount.current) document.querySelector(`[data-line="${lines.length - 1}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    prevCount.current = lines.length;
  }, [lines.length]);
  const setQty = (key: string, qty: string, delta: number) => {
    const n = Number(qty);
    update(key, { quantity: String(Math.max(1, (Number.isInteger(n) && n > 0 ? n : 1) + delta)) });
  };

  return (
    <div className="grid grid-cols-1 gap-3">
      {!customerId && <p className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">Choose a customer first. Prices can depend on the customer, so products are searched once a customer is selected.</p>}

      {lines.map((l, i) => {
        const r = rows?.[i];
        const a = amounts[i];
        const typed = l.overridePrice.trim() ? rupeesToPaise(l.overridePrice) : null;
        const custom = r != null && typed !== null && typed !== r.unitPrice;
        const hasDiscount = (rupeesToPaise(l.discount) ?? 0) > 0;
        const gstCustom = !!customText && r != null && l.taxRate !== "" && Number(l.taxRate) !== r.taxRate;
        const priceValue = l.overridePrice !== "" ? l.overridePrice : r ? paiseToRupeesInput(r.unitPrice) : "";
        const dupOf = l.product ? lines.findIndex((x, j) => j < i && x.product?.id === l.product!.id && x.variantId === l.variantId) : -1;
        const belowMoq = r?.moq != null && Number(l.quantity) > 0 && Number(l.quantity) < r.moq;
        return (
          <div key={l.key} data-line={i} className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.05)]">
            <div className="flex items-start gap-3 p-3 sm:p-4">
              <span className="mt-6 grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden>{i + 1}</span>
              <div className="@container grid min-w-0 flex-1 gap-3">
                <div className={cn("grid gap-3", l.product?.hasVariants && "@lg:grid-cols-[minmax(0,1fr)_16rem]")}>
                  <div className="grid min-w-0 gap-1.5">
                    <Label className="text-xs text-muted-foreground">Product {i + 1}</Label>
                    <SearchSelect<ProductRow>
                      path="/products"
                      extraQuery={{ status: "active" }}
                      toOption={(p) => ({ id: p._id, label: p.name, hint: `${p.productCode} · ${formatINR(p.basePrice)}`, hasVariants: p.hasVariants } as PickerOption)}
                      value={l.product}
                      onChange={(o) => o && pickProduct(l.key, o as PickerOption & { hasVariants?: boolean })}
                      placeholder={customerId ? "Search product by name or code" : "Choose a customer first"}
                      disabled={!customerId}
                      onCreate={canCreateProduct ? (term) => setCreating({ key: l.key, term }) : undefined}
                      createLabel="Add new product"
                    />
                  </div>
                  {l.product && !l.product.hasVariants && canAddVariant && (
                    <button type="button" className="inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline" onClick={() => setAddingVariant({ key: l.key, productId: l.product!.id, name: l.product!.label })}><Plus className="size-3" /> Add a variant (size, colour…) to this product</button>
                  )}
                  {l.product?.hasVariants && (
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs text-muted-foreground">Variant</Label>
                        {canAddVariant && <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" onClick={() => setAddingVariant({ key: l.key, productId: l.product!.id, name: l.product!.label })}><Plus className="size-3" /> New variant</button>}
                      </div>
                      <Select items={(variants[l.product.id] ?? []).map((v) => ({ value: v._id, label: v.sku }))} value={l.variantId} onValueChange={(v) => update(l.key, { variantId: v })}>
                        <SelectTrigger aria-label={`Variant for item ${i + 1}`} className="w-full"><SelectValue placeholder="Choose variant" /></SelectTrigger>
                        <SelectContent>{(variants[l.product.id] ?? []).map((v) => <SelectItem key={v._id} value={v._id}>{v.sku}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                {dupOf >= 0 && <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"><TriangleAlert className="size-3.5 shrink-0" /> This product is already added as item {dupOf + 1}. Increase its quantity instead, or remove one.</p>}

                <div className={cn("grid grid-cols-2 gap-3", canOverride ? "@xl:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_5rem]" : "@xl:grid-cols-[9rem_minmax(0,1fr)_5rem]")}>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`qty-${i}-${uid}`} className="text-xs text-muted-foreground">Quantity</Label>
                    <div className="flex">
                      <Button type="button" variant="outline" size="icon" aria-label={`Decrease quantity of item ${i + 1}`} className="rounded-r-none" disabled={Number(l.quantity) <= 1} onClick={() => setQty(l.key, l.quantity, -1)}><Minus /></Button>
                      <Input id={`qty-${i}-${uid}`} inputMode="numeric" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} className="min-w-0 rounded-none border-x-0 text-center tabular-nums" />
                      <Button type="button" variant="outline" size="icon" aria-label={`Increase quantity of item ${i + 1}`} className="rounded-l-none" onClick={() => setQty(l.key, l.quantity, 1)}><Plus /></Button>
                    </div>
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor={`price-${i}-${uid}`} className="text-xs text-muted-foreground">Rate (₹)</Label>
                    {canOverride ? (
                      <Input
                        id={`price-${i}-${uid}`}
                        inputMode="decimal"
                        disabled={!l.product}
                        placeholder={l.product ? "Rate" : "Pick a product"}
                        value={priceValue}
                        aria-describedby={`price-hint-${i}-${uid}`}
                        className={cn("tabular-nums", custom && "border-amber-400 bg-amber-50/60 dark:bg-amber-950/20")}
                        onChange={(e) => update(l.key, { overridePrice: e.target.value, systemPrice: r?.unitPrice })}
                      />
                    ) : (
                      <div className="flex h-8 items-center rounded-lg bg-muted/50 px-2.5 text-sm tabular-nums">{r ? formatINR(r.unitPrice) : "—"}</div>
                    )}
                  </div>

                  {canOverride && (
                    <div className="grid gap-1.5">
                      <Label htmlFor={`disc-${i}-${uid}`} className="text-xs text-muted-foreground">Discount (₹)</Label>
                      <Input id={`disc-${i}-${uid}`} inputMode="decimal" disabled={!l.product} placeholder="0" value={l.discount} onChange={(e) => update(l.key, { discount: e.target.value })} className="tabular-nums" />
                    </div>
                  )}

                  <div className="grid gap-1.5">
                    <Label htmlFor={`gst-${i}-${uid}`} className="text-xs text-muted-foreground">GST %</Label>
                    {customText && canOverride ? (
                      <Input id={`gst-${i}-${uid}`} inputMode="decimal" disabled={!l.product} placeholder="GST" value={l.taxRate !== "" ? l.taxRate : r ? String(r.taxRate) : ""} className={cn("text-center tabular-nums", l.taxRate !== "" && r && Number(l.taxRate) !== r.taxRate && "border-amber-400 bg-amber-50/60 dark:bg-amber-950/20")}
                        onChange={(e) => update(l.key, { taxRate: e.target.value, systemTaxRate: r?.taxRate })} />
                    ) : (
                      <div className="flex h-8 items-center justify-center rounded-lg bg-muted/50 px-2 text-sm tabular-nums">{r ? `${r.taxRate}%` : "—"}</div>
                    )}
                  </div>
                </div>

                {customText && l.product && (
                  <div className="grid gap-3 rounded-xl border border-dashed p-3 @lg:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label htmlFor={`name-${i}-${uid}`} className="text-xs text-muted-foreground">Name on the quotation</Label>
                      <Input id={`name-${i}-${uid}`} maxLength={160} placeholder={l.product.label} value={l.displayName} onChange={(e) => update(l.key, { displayName: e.target.value })} />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`desc-${i}-${uid}`} className="text-xs text-muted-foreground">Description (printed under the name)</Label>
                      <Input id={`desc-${i}-${uid}`} maxLength={500} placeholder="Size, colour, fabric, delivery note…" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
                    </div>
                  </div>
                )}

                {canOverride && (custom || hasDiscount || gstCustom) && (
                  <div className="grid gap-1.5">
                    <Label htmlFor={`why-${i}-${uid}`} className="text-xs text-muted-foreground">Reason for the custom rate, discount or GST (kept in the history)</Label>
                    <Input id={`why-${i}-${uid}`} placeholder={DEFAULT_PRICE_REASON} value={l.reason} onChange={(e) => update(l.key, { reason: e.target.value })} />
                  </div>
                )}
              </div>
              <Button type="button" variant="ghost" size="icon-sm" className="mt-5 shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1 && !l.product} onClick={() => onChange(lines.length === 1 ? [newLine()] : lines.filter((x) => x.key !== l.key))}><Trash2 /></Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t bg-muted/30 px-4 py-2.5 text-xs">
              <p id={`price-hint-${i}-${uid}`} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                {r ? <>
                  <span>Standard rate <b className="font-medium text-foreground tabular-nums">{formatINR(r.unitPrice)}</b>{r.moq ? ` · minimum order ${r.moq}` : ""}</span>
                  {custom && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">Custom rate</span>}
                  {custom && <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => update(l.key, { overridePrice: "", systemPrice: undefined })}><RotateCcw className="size-3" /> Use standard rate</button>}
                  {belowMoq && <span className="inline-flex items-center gap-1 font-medium text-amber-700"><TriangleAlert className="size-3" /> Below the minimum order of {r.moq}</span>}
                </> : l.product && customerId ? "Fetching the rate…" : <span>Pick a product to see its rate and total.</span>}
              </p>
              <p className="text-right"><span className="text-muted-foreground">Line total{r?.taxRate ? ` (incl. ${r.taxRate}% GST)` : ""}</span> <span className="ml-1.5 text-base font-semibold tabular-nums">{a ? formatINR(a.total) : "—"}</span></p>
            </div>
          </div>
        );
      })}

      {current?.error && <p role="alert" className="text-sm text-destructive">{current.error}</p>}

      {addingVariant && (
        <VariantDialog
          key={addingVariant.key}
          productId={addingVariant.productId}
          productName={addingVariant.name}
          open
          onOpenChange={(o) => { if (!o) setAddingVariant(null); }}
          onSaved={(v) => {
            const { key, productId } = addingVariant;
            router.refresh(); // other pages reopened later (products list, detail) must not show a stale copy
            // The product now has variants: reload its list, mark every line of it as a variant product, and select the new one.
            api<Variant[]>("GET", `/products/${productId}/variants`).then((r) => setVariants((x) => ({ ...x, [productId]: r.data.filter((y) => y.status === "active") }))).catch(() => undefined);
            onChange(lines.map((l) => (l.product?.id === productId ? { ...l, product: { ...l.product, hasVariants: true }, variantId: l.key === key && v ? v._id : l.variantId } : l)));
          }}
        />
      )}

      {creating && (
        <ProductForm
          prefillName={creating.term}
          onClose={() => setCreating(null)}
          onSaved={(p) => { router.refresh(); if (p) pickProduct(creating.key, { id: p._id, label: p.name, hint: `${p.productCode} · ${formatINR(p.basePrice)}`, hasVariants: p.hasVariants }); }}
        />
      )}

      <button type="button" disabled={!customerId} onClick={() => onChange([...lines, newLine()])}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 px-4 py-3 text-sm font-medium text-primary transition-colors hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50">
        <Plus className="size-4" /> Add product
      </button>

      {estimate && !hideSummary && (
        <dl className="ml-auto grid w-full gap-1.5 rounded-2xl border bg-muted/30 p-4 text-sm sm:w-80">
          <div className="flex justify-between"><dt className="text-muted-foreground">Items total</dt><dd className="tabular-nums">{formatINR(estimate.subtotal)}</dd></div>
          {estimate.discountTotal > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd className="tabular-nums text-emerald-700">− {formatINR(estimate.discountTotal)}</dd></div>}
          <div className="flex justify-between"><dt className="text-muted-foreground">Before GST</dt><dd className="tabular-nums">{formatINR(estimate.taxableTotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">GST</dt><dd className="tabular-nums">{formatINR(estimate.taxTotal)}</dd></div>
          <div className="mt-1 flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatINR(estimate.grandTotal)}</dd></div>
          <p className="text-xs text-muted-foreground">Final amounts are calculated by the server when you save.</p>
        </dl>
      )}
    </div>
  );
}
