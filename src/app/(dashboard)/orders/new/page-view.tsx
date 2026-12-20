"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Package, ShoppingBag, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LineItemsEditor, newLine, toLineRequests, type LineDraft, type LineEstimate, type PreviewLine } from "@/components/common/line-items-editor";
import { PageHeader } from "@/components/common/page-header";
import { CustomerPicker, customerOption, type CustomerLike } from "@/components/common/customer-picker";
import type { PickerOption } from "@/components/common/search-select";
import { FormField } from "@/components/forms/form-field";
import { BuilderLayout, BuilderStep, BuilderSummary } from "@/components/sales/builder-parts";
import { ApiError, api } from "@/lib/api/client";
import { paiseToRupeesInput, rupeesToPaise } from "@/lib/format";
import { cn } from "@/lib/utils";

interface FullCustomer extends CustomerLike {
  gstNumber?: string;
  addresses?: { addressLine1: string; addressLine2?: string; city: string; state: string; pincode: string; isDefault?: boolean }[];
}

/** yyyy-mm-dd, in the user's own calendar, for a date input. */
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const QUICK = [{ label: "3 days", days: 3 }, { label: "1 week", days: 7 }, { label: "2 weeks", days: 14 }, { label: "1 month", days: 30 }];
const niceDate = (v: string) => new Date(v + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Create an order, or edit a draft one (`editId`). */
export function OrderBuilder({ editId }: { editId?: string }) {
  const router = useRouter();
  const preset = useSearchParams().get("customerId");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState("");
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [full, setFull] = useState<{ id: string; data: FullCustomer } | null>(null);
  const [lines, setLines] = useState<LineDraft[]>([newLine()]);
  const [estimate, setEstimate] = useState<LineEstimate | null>(null);
  const [previewLines, setPreviewLines] = useState<(PreviewLine | null)[]>([]);
  // The team types what was ordered as plain text. Only an older draft that already has product lines keeps the product table.
  const [itemsText, setItemsText] = useState("");
  const [amount, setAmount] = useState("");
  const [legacy, setLegacy] = useState(false);
  const [delivery, setDelivery] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preset) api<FullCustomer>("GET", `/customers/${preset}`).then((r) => setCustomer(customerOption(r.data))).catch(() => undefined);
  }, [preset]);
  // Editing: load the saved draft and put everything back on the page.
  useEffect(() => {
    if (!editId) return;
    let live = true;
    api<{ orderNumber: string; status: string; customerId: string; customerSnapshot?: { name?: string; companyName?: string; mobile?: string }; notes?: string; expectedDeliveryDate?: string;
      itemsText?: string; grandTotal: number;
      items: { productId: string; variantId?: string | null; productName: string; sku?: string; quantity: number; unitPrice: number; discountAmount?: number; taxRate?: number; priceSource?: string; description?: string }[] }>("GET", `/orders/${editId}`).then((r) => {
      if (!live) return;
      const o = r.data;
      if (o.status !== "draft") return setLoadError("Only a draft order can be edited.");
      setOrderNumber(o.orderNumber);
      setCustomer({ id: o.customerId, label: o.customerSnapshot?.companyName || o.customerSnapshot?.name || "Customer", hint: o.customerSnapshot?.mobile });
      if (o.items.length) setLegacy(true);
      else { setItemsText(o.itemsText ?? ""); setAmount(o.grandTotal ? paiseToRupeesInput(o.grandTotal) : ""); }
      setLines(o.items.map((i) => ({
        ...newLine(), product: { id: i.productId, label: i.productName, hint: i.sku, hasVariants: !!i.variantId } as LineDraft["product"], variantId: i.variantId ?? null, quantity: String(i.quantity),
        overridePrice: i.priceSource === "manual_override" ? paiseToRupeesInput(i.unitPrice) : "", discount: i.discountAmount ? paiseToRupeesInput(i.discountAmount) : "",
        taxRate: i.priceSource === "manual_override" && i.taxRate != null ? String(i.taxRate) : "",
      })));
      setNotes(o.notes ?? "");
      setDelivery(o.expectedDeliveryDate ? o.expectedDeliveryDate.slice(0, 10) : "");
    }).catch((e) => live && setLoadError(e instanceof Error ? e.message : "Could not load the order"));
    return () => { live = false; };
  }, [editId]);
  const customerId = customer?.id ?? null;
  useEffect(() => {
    if (!customerId) return;
    let live = true;
    api<FullCustomer>("GET", `/customers/${customerId}`).then((r) => { if (live) setFull({ id: customerId, data: r.data }); }).catch(() => undefined);
    return () => { live = false; };
  }, [customerId]);
  const c = customerId && full?.id === customerId ? full.data : null;
  const addr = c?.addresses?.find((a) => a.isDefault) ?? c?.addresses?.[0];

  async function save() {
    setError(null);
    if (!customer) return setError("Choose a customer.");
    let body: Record<string, unknown>;
    if (legacy) {
      const { items, error: lineError } = toLineRequests(lines);
      if (lineError) return setError(lineError);
      body = { items };
    } else {
      if (!itemsText.trim()) return setError("Write what the customer ordered.");
      const paise = amount.trim() ? rupeesToPaise(amount) : 0;
      if (paise === null) return setError("Enter the order amount as a number, like 12500 or 12500.50.");
      body = { itemsText: itemsText.trim(), orderAmount: paise };
    }
    setBusy(true);
    try {
      if (editId) {
        await api("PATCH", `/orders/${editId}`, { ...body, notes: notes.trim() || null, expectedDeliveryDate: delivery ? new Date(delivery + "T12:00:00").toISOString() : null });
        router.push("/orders");
        return;
      }
      const r = await api<{ _id: string }>("POST", "/orders", { customerId: customer.id, ...body, notes: notes.trim() || undefined, expectedDeliveryDate: delivery ? new Date(delivery + "T12:00:00").toISOString() : undefined });
      router.push(`/orders/${r.data._id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the order");
      setBusy(false);
    }
  }

  const paise = amount.trim() ? rupeesToPaise(amount) : 0;
  const textEstimate: LineEstimate | null = paise === null ? null : { subtotal: paise, discountTotal: 0, taxableTotal: paise, taxTotal: 0, grandTotal: paise };
  const done = previewLines.filter((l): l is PreviewLine => !!l);
  return (
    <>
      {loadError && <p role="alert" className="mb-3 text-sm text-destructive">{loadError}</p>}
      <PageHeader back={{ label: "Orders", href: "/orders" }} title={editId ? `Edit ${orderNumber || "order"}` : "New order"} description={editId ? "Only draft orders can be edited. Prices are worked out again when you save." : "Saved as a draft first. Confirm it later to record payments and dispatch it."} />
      <BuilderLayout
        steps={
          <>
            <BuilderStep n={1} icon={<UserRound />} title="Customer" hint="Prices can depend on the customer, so pick them first.">
              <div className="grid gap-4">
                <FormField label="Who is this order for?" htmlFor="o-customer" required>
                  <CustomerPicker id="o-customer" value={customer} onChange={editId ? () => undefined : setCustomer} />
                </FormField>
                {customer && (
                  <div className="grid gap-x-6 gap-y-3 rounded-2xl bg-muted/40 p-4 text-sm sm:grid-cols-2">
                    <div className="min-w-0"><p className="text-xs text-muted-foreground">Customer</p><p className="break-words font-semibold">{c?.companyName || c?.name || customer.label}{c?.customerType && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{c.customerType}</span>}</p></div>
                    <div className="min-w-0"><p className="text-xs text-muted-foreground">Contact</p><p className="break-words font-medium">{[c?.mobile, c?.email].filter(Boolean).join(" · ") || customer.hint || "—"}</p></div>
                    <div className="min-w-0 sm:col-span-2"><p className="text-xs text-muted-foreground">Delivery address</p><p className="break-words font-medium">{addr ? [addr.addressLine1, addr.addressLine2, addr.city, `${addr.state} ${addr.pincode}`].filter(Boolean).join(", ") : "No address saved for this customer"}</p></div>
                    {c?.gstNumber && <div className="min-w-0"><p className="text-xs text-muted-foreground">GSTIN</p><p className="font-medium">{c.gstNumber}</p></div>}
                  </div>
                )}
              </div>
            </BuilderStep>
            <BuilderStep n={2} icon={<Package />} title="Products" hint={legacy ? "Search products, set quantity. Prices fill in automatically." : "Type what the customer ordered, in your own words. This is a record only."}>
              {legacy ? (
                <LineItemsEditor customerId={customerId} lines={lines} onChange={setLines} hideSummary onEstimate={(e, l) => { setEstimate(e); setPreviewLines(l); }} />
              ) : (
                <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <FormField label="What was ordered" htmlFor="o-items" required hint={`${itemsText.length}/4000`}>
                    <Textarea id="o-items" rows={6} maxLength={4000} placeholder={"e.g. 10 cotton shirts (blue, size M)\n5 pairs formal trousers"} value={itemsText} onChange={(e) => setItemsText(e.target.value)} />
                  </FormField>
                  <FormField label="Order amount (₹)" htmlFor="o-amount" hint="Optional. The total for this order; payments are recorded against it.">
                    <Input id="o-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </FormField>
                </div>
              )}
            </BuilderStep>
            <BuilderStep n={3} icon={<CalendarDays />} title="Delivery & notes" hint="Both optional.">
              <div className="grid items-start gap-5 sm:grid-cols-2">
                <div className="grid gap-3">
                  <FormField label="Expected delivery" htmlFor="o-delivery" hint={delivery ? niceDate(delivery) : "Pick a date, or choose a shortcut"}>
                    <Input id="o-delivery" type="date" min={inDays(0)} value={delivery} onChange={(e) => setDelivery(e.target.value)} />
                  </FormField>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Delivery shortcuts">
                    {QUICK.map((q) => (
                      <button key={q.days} type="button" onClick={() => setDelivery(inDays(q.days))}
                        className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", delivery === inDays(q.days) && "border-primary bg-primary/10 text-primary")}>In {q.label}</button>
                    ))}
                    {delivery && <button type="button" onClick={() => setDelivery("")} className="rounded-full px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">Clear</button>}
                  </div>
                </div>
                <FormField label="Notes" htmlFor="o-notes" hint={`${notes.length}/2000`}>
                  <Textarea id="o-notes" rows={4} maxLength={2000} placeholder="Anything the team should know" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </FormField>
              </div>
            </BuilderStep>
          </>
        }
        summary={
          <BuilderSummary
            title="Order summary" icon={<ShoppingBag />} totalLabel="Order total" estimate={legacy ? estimate : textEstimate} error={error} busy={busy} saveLabel={editId ? "Save changes" : "Save draft order"} onSave={save} onCancel={() => router.back()}
            customer={customer ? { name: c?.companyName || c?.name || customer.label, badge: c?.customerType, lines: [[c?.mobile, c?.email].filter(Boolean).join(" · ") || customer.hint, addr ? `${addr.city}, ${addr.state}` : undefined] } : null}
            items={done}
            plainText={legacy ? undefined : itemsText}
            facts={[...(delivery ? [{ label: "Expected delivery", value: niceDate(delivery) }] : []), ...(notes.trim() ? [{ label: "Notes", value: <span className="line-clamp-3 whitespace-pre-wrap">{notes.trim()}</span> }] : [])]}
          />
        }
      />
    </>
  );
}

export default function NewOrderPage() {
  return <Suspense><OrderBuilder /></Suspense>;
}
