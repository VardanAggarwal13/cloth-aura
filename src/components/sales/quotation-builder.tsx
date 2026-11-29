"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CalendarDays, ChevronDown, FileSignature, Loader2, Package, RotateCcw, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LineItemsEditor, newLine, toLineRequests, type LineDraft, type LineEstimate, type PreviewLine } from "@/components/common/line-items-editor";
import { PageHeader } from "@/components/common/page-header";
import { CustomerPicker, customerOption, type CustomerLike } from "@/components/common/customer-picker";
import type { PickerOption } from "@/components/common/search-select";
import { Skeleton } from "@/components/ui/skeleton";
import { FormField } from "@/components/forms/form-field";
import { BuilderLayout, BuilderStep } from "@/components/sales/builder-parts";
import { QuotationPreview, defaultDoc, type BusinessInfo, type CustomerForDoc, type DocSection, type QuotationDoc } from "@/components/sales/quotation-preview";
import { ApiError, api } from "@/lib/api/client";
import { formatINR, paiseToRupeesInput } from "@/lib/format";
import { LABEL_DEFAULTS, LABEL_GROUPS, withLabels, type LabelKey } from "@/lib/quotation-labels";
import { cn } from "@/lib/utils";

type FullCustomer = CustomerLike & CustomerForDoc;

/** Every editable detail, addressed by a flat key like "seller.name", so an edit is just { key: value }. */
type DocKey = `seller.${keyof QuotationDoc["seller"]}` | `buyer.${keyof QuotationDoc["buyer"]}` | "terms" | "bankDetails";
type Edits = Partial<Record<DocKey, string>>;

const readKey = (d: QuotationDoc, k: DocKey): string => {
  if (k === "terms") return d.terms;
  if (k === "bankDetails") return d.bankDetails;
  const [g, f] = k.split(".") as ["seller" | "buyer", string];
  return (d[g] as Record<string, string>)[f] ?? "";
};
function applyEdits(base: QuotationDoc, edits: Edits): QuotationDoc {
  const out: QuotationDoc = { ...base, seller: { ...base.seller }, buyer: { ...base.buyer } };
  for (const [k, v] of Object.entries(edits) as [DocKey, string][]) {
    if (k === "terms") out.terms = v;
    else if (k === "bankDetails") out.bankDetails = v;
    else { const [g, f] = k.split(".") as ["seller" | "buyer", string]; (out[g] as Record<string, string>)[f] = v; }
  }
  return out;
}
const allKeys = (d: QuotationDoc): Edits => {
  const e: Edits = { terms: d.terms, bankDetails: d.bankDetails };
  for (const f of Object.keys(d.seller)) e[`seller.${f}` as DocKey] = (d.seller as Record<string, string>)[f];
  for (const f of Object.keys(d.buyer)) e[`buyer.${f}` as DocKey] = (d.buyer as Record<string, string>)[f];
  return e;
};

interface SavedQuotation {
  _id: string; status: string; customerId: string; customerSnapshot?: { name?: string; companyName?: string; mobile?: string };
  items: { productId: string; variantId?: string | null; productName: string; description?: string; sku?: string; quantity: number; unitPrice: number; discountAmount?: number; taxRate?: number; priceSource?: string }[];
  validUntil?: string; notes?: string; quotationNumber: string; createdAt?: string;
  document?: QuotationDoc & { issueDate?: string; labels?: Record<string, string> };
}

/** A group of fields that can be folded away, with a "back to default" shortcut once something was changed. */
function Group({ id, title, hint, open, onToggle, edited, onReset, children }: { id: string; title: string; hint: string; open: boolean; onToggle: () => void; edited: boolean; onReset: () => void; children: React.ReactNode }) {
  return (
    <div id={`grp-${id}`} className="rounded-2xl border bg-muted/20">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
        <span className="min-w-0"><span className="block text-sm font-semibold">{title}{edited && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Edited</span>}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-4 border-t px-4 pb-4 pt-4">
          {children}
          {edited && <button type="button" onClick={onReset} className="inline-flex items-center gap-1 justify-self-start text-xs font-medium text-primary hover:underline"><RotateCcw className="size-3" /> Back to the default values</button>}
        </div>
      )}
    </div>
  );
}

/**
 * Create a quotation, or edit a draft one (`editId`). Left: every field, one by one. Right: the quotation exactly as it will be
 * printed, updating as you type. Every block of the preview can be clicked to jump to its fields, and every printed detail
 * (business, customer, dates, notes, terms, bank details, products) can be changed per quotation.
 */
export function QuotationBuilder({ editId }: { editId?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const enquiryId = editId ? null : params.get("enquiryId");
  const presetCustomer = editId ? null : params.get("customerId");

  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [custFull, setCustFull] = useState<{ id: string; data: FullCustomer } | null>(null);
  const [business, setBusiness] = useState<BusinessInfo | null>(null);
  const [edits, setEdits] = useState<Edits>({});
  const [lines, setLines] = useState<LineDraft[]>([newLine()]);
  const [estimate, setEstimate] = useState<LineEstimate | null>(null);
  const [previewLines, setPreviewLines] = useState<(PreviewLine | null)[]>([]);
  const [validUntil, setValidUntil] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [labelEdits, setLabelEdits] = useState<Partial<Record<LabelKey, string>>>({});
  const [notes, setNotes] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ q: SavedQuotation } | { error: string } | null>(null);

  useEffect(() => { api<BusinessInfo>("GET", "/settings/business").then((r) => setBusiness(r.data)).catch(() => undefined); }, []);
  useEffect(() => {
    if (presetCustomer) api<FullCustomer>("GET", `/customers/${presetCustomer}`).then((r) => setCustomer(customerOption(r.data))).catch(() => undefined);
  }, [presetCustomer]);

  // Editing: load the saved quotation and put everything back on the page.
  useEffect(() => {
    if (!editId) return;
    let live = true;
    api<SavedQuotation>("GET", `/quotations/${editId}`).then((r) => {
      if (!live) return;
      const q = r.data;
      if (q.status !== "draft") return setLoaded({ error: "Only a draft quotation can be edited." });
      setLoaded({ q });
      setCustomer({ id: q.customerId, label: q.customerSnapshot?.companyName || q.customerSnapshot?.name || "Customer", hint: q.customerSnapshot?.mobile });
      setLines(q.items.map((i) => ({
        ...newLine(), product: { id: i.productId, label: i.productName, hint: i.sku, hasVariants: !!i.variantId } as LineDraft["product"], variantId: i.variantId ?? null, quantity: String(i.quantity),
        overridePrice: i.priceSource === "manual_override" ? paiseToRupeesInput(i.unitPrice) : "", discount: i.discountAmount ? paiseToRupeesInput(i.discountAmount) : "",
        // A saved line keeps the name, description and GST it was printed with.
        displayName: i.productName, description: i.description ?? "", taxRate: i.priceSource === "manual_override" && i.taxRate != null ? String(i.taxRate) : "",
      })));
      setIssueDate(q.document?.issueDate ?? (q.createdAt ? q.createdAt.slice(0, 10) : ""));
      if (q.document?.labels) setLabelEdits(q.document.labels as Partial<Record<LabelKey, string>>);
      setValidUntil(q.validUntil ? q.validUntil.slice(0, 10) : "");
      setNotes(q.notes ?? "");
      if (q.document) setEdits(allKeys({ ...defaultDoc(null, null), ...q.document, seller: { ...defaultDoc(null, null).seller, ...q.document.seller }, buyer: { ...defaultDoc(null, null).buyer, ...q.document.buyer } }));
    }).catch((e) => live && setLoaded({ error: e instanceof Error ? e.message : "Could not load the quotation" }));
    return () => { live = false; };
  }, [editId]);

  const customerId = customer?.id ?? null;
  useEffect(() => {
    if (!customerId) return;
    let live = true;
    api<FullCustomer>("GET", `/customers/${customerId}`).then((r) => { if (live) setCustFull({ id: customerId, data: r.data }); }).catch(() => undefined);
    return () => { live = false; };
  }, [customerId]);

  const pickCustomer = (c: PickerOption | null) => {
    setCustomer(c);
    // A different customer means different buyer details: drop any edits made to the previous customer's block.
    setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith("buyer."))) as Edits);
  };

  const base = defaultDoc(business, customerId && custFull?.id === customerId ? custFull.data : customer ? { name: customer.label } : null);
  const doc = applyEdits(base, edits);
  const setField = (k: DocKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdits((cur) => ({ ...cur, [k]: e.target.value }));
  const resetGroup = (prefix: string) => setEdits((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !(k === prefix || k.startsWith(prefix + "."))) ) as Edits);
  const isEdited = (prefix: string) => (Object.keys(edits) as DocKey[]).some((k) => (k === prefix || k.startsWith(prefix + ".")) && edits[k] !== readKey(base, k));

  const jump = (s: DocSection) => {
    const target: Record<DocSection, { group?: string; id: string }> = {
      business: { group: "business", id: "d-seller-name" }, customer: { group: "customer", id: "d-buyer-company" }, terms: { group: "terms", id: "d-terms" }, bank: { group: "terms", id: "d-bank" },
      validity: { id: "q-valid" }, date: { id: "q-date" }, wording: { group: "wording", id: "lbl-title" }, notes: { id: "q-notes" }, items: { id: "step-products" },
    };
    const t = target[s];
    if (t.group) setOpen((o) => ({ ...o, [t.group!]: true }));
    setTimeout(() => {
      const el = document.getElementById(t.id);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      if (el && "focus" in el && s !== "items") (el as HTMLElement).focus({ preventScroll: true });
    }, 80);
  };

  async function save() {
    setError(null);
    if (!customer) return setError("Choose a customer.");
    const { items, error: lineError } = toLineRequests(lines);
    if (lineError) return setError(lineError);
    setBusy(true);
    try {
      const validIso = validUntil ? new Date(validUntil + "T23:59:59").toISOString() : undefined;
      const document = { seller: doc.seller, buyer: doc.buyer, terms: doc.terms, bankDetails: doc.bankDetails, issueDate: issueDate || undefined, labels: labelEdits };
      if (editId) {
        await api("PATCH", `/quotations/${editId}`, { items, validUntil: validIso ?? null, notes: notes.trim() || null, document });
        router.push(`/quotations/${editId}`);
        return;
      }
      const body = { items, validUntil: validIso, notes: notes.trim() || undefined, document };
      const r = enquiryId
        ? await api<{ _id: string }>("POST", `/enquiries/${enquiryId}/convert-to-quotation`, body)
        : await api<{ _id: string }>("POST", "/quotations", { ...body, customerId: customer.id });
      router.push(`/quotations/${r.data._id}`);
    } catch (e) {
      setError(e instanceof ApiError ? (e.fieldErrors[0]?.message ?? e.message) : "Could not save the quotation");
      setBusy(false);
    }
  }

  if (editId && !loaded) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96" /></div>;
  if (editId && loaded && "error" in loaded) {
    return (
      <div className="grid max-w-md gap-3">
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{loaded.error}</p>
        <Link href={`/quotations/${editId}`} className="text-sm font-medium text-primary hover:underline">Back to the quotation</Link>
      </div>
    );
  }

  const actions = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-3 shadow-[0_2px_12px_rgb(80_60_160/0.06)]">
      <div className="min-w-0 basis-full pl-1 min-[420px]:basis-0 min-[420px]:flex-1">
        <p className="text-xs text-muted-foreground">Quotation total</p>
        <p className="truncate text-xl font-bold tabular-nums text-primary">{estimate ? formatINR(estimate.grandTotal) : "—"}</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
      <Button variant="ghost" onClick={() => router.back()} disabled={busy}>Cancel</Button>
      <Button size="lg" onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editId ? "Save changes" : "Create quotation"}</Button>
      </div>
    </div>
  );

  const q = loaded && "q" in loaded ? loaded.q : null;
  const field = (k: DocKey, label: string, id: string, o: { textarea?: boolean; rows?: number; max: number; hint?: string; className?: string; upper?: boolean; inputMode?: "tel" | "email" }) => (
    <div className={o.className}>
      <FormField label={label} htmlFor={id} hint={o.hint}>
        {o.textarea
          ? <Textarea id={id} rows={o.rows ?? 3} maxLength={o.max} value={readKey(doc, k)} onChange={setField(k)} />
          : <Input id={id} maxLength={o.max} inputMode={o.inputMode} className={o.upper ? "uppercase" : undefined} value={readKey(doc, k)} onChange={setField(k)} />}
      </FormField>
    </div>
  );

  return (
    <>
      <PageHeader back={{ label: q ? q.quotationNumber : "Quotations", href: (q ? `/quotations/${q._id}` : "/quotations") as Route }} title={q ? `Edit ${q.quotationNumber}` : "New quotation"}
        description={q ? "Change anything on the left. The quotation updates on the right as you type." : enquiryId ? "Created from an enquiry. Fill in the details on the left; the quotation builds itself on the right." : "Fill in the details on the left. The quotation builds itself on the right, exactly as the customer will receive it."} />
      <BuilderLayout
        wide
        steps={
          <>
            <BuilderStep n={1} icon={<UserRound />} title="Customer" hint={enquiryId ? "Taken from the enquiry." : editId ? "The customer cannot be changed. Their printed details can, in step 4." : "Prices can depend on the customer, so pick them first."}>
              <FormField label="Who is this quotation for?" htmlFor="q-customer" required>
                <CustomerPicker id="q-customer" value={customer} onChange={pickCustomer} disabled={!!enquiryId || !!editId} />
              </FormField>
            </BuilderStep>
            <div id="step-products" className="scroll-mt-4">
              <BuilderStep n={2} icon={<Package />} title="Products" hint="Search a product, set the quantity. The rate and GST fill in automatically; you can change the rate or add a discount.">
                <LineItemsEditor custom customerId={customerId} lines={lines} onChange={setLines} hideSummary onEstimate={(e, l) => { setEstimate(e); setPreviewLines(l); }} />
              </BuilderStep>
            </div>
            <BuilderStep n={3} icon={<CalendarDays />} title="Date, validity & notes" hint="All optional.">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Quotation date" htmlFor="q-date" hint="Printed as the date of the quotation. Left empty: today"><Input id="q-date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></FormField>
                <FormField label="Valid until" htmlFor="q-valid" hint={business ? `Left empty: ${business.quotationValidityDays} days from today` : "Defaults to the validity set in Settings"}><Input id="q-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></FormField>
                <FormField label="Notes" htmlFor="q-notes" hint="Printed on the quotation"><Textarea id="q-notes" rows={3} maxLength={2000} placeholder="Delivery time, payment terms, anything to show the customer" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
              </div>
            </BuilderStep>
            <BuilderStep n={4} icon={<FileSignature />} title="Quotation details" hint="Everything printed on the quotation besides the products. Starts from your Settings and the customer record, and changes here apply to this quotation only.">
              <div className="grid gap-3">
                <Group id="business" title="Your business" hint={doc.seller.name || "Name, address, GSTIN, contact"} open={!!open.business} onToggle={() => setOpen((o) => ({ ...o, business: !o.business }))} edited={isEdited("seller")} onReset={() => resetGroup("seller")}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field("seller.name", "Business name", "d-seller-name", { max: 120 })}
                    {field("seller.gstin", "GSTIN", "d-seller-gstin", { max: 15, upper: true })}
                    {field("seller.phone", "Phone", "d-seller-phone", { max: 30, inputMode: "tel" })}
                    {field("seller.email", "Email", "d-seller-email", { max: 100, inputMode: "email" })}
                    {field("seller.state", "State", "d-seller-state", { max: 60, hint: "Decides CGST + SGST or IGST" })}
                    {field("seller.address", "Address", "d-seller-address", { max: 300, textarea: true, rows: 2, className: "sm:col-span-2" })}
                  </div>
                </Group>
                <Group id="customer" title="Customer details" hint={doc.buyer.companyName || doc.buyer.contactName || "Choose a customer first"} open={!!open.customer} onToggle={() => setOpen((o) => ({ ...o, customer: !o.customer }))} edited={isEdited("buyer")} onReset={() => resetGroup("buyer")}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field("buyer.companyName", "Customer / business name", "d-buyer-company", { max: 160 })}
                    {field("buyer.contactName", "Contact person", "d-buyer-contact", { max: 120, hint: "Printed as “Attn:”" })}
                    {field("buyer.mobile", "Mobile", "d-buyer-mobile", { max: 30, inputMode: "tel" })}
                    {field("buyer.email", "Email", "d-buyer-email", { max: 100, inputMode: "email" })}
                    {field("buyer.gstNumber", "GSTIN", "d-buyer-gstin", { max: 15, upper: true })}
                    {field("buyer.state", "State (place of supply)", "d-buyer-state", { max: 60, hint: "Decides CGST + SGST or IGST" })}
                    {field("buyer.address", "Address", "d-buyer-address", { max: 400, textarea: true, rows: 2, className: "sm:col-span-2" })}
                  </div>
                </Group>
                <Group id="wording" title="Headings & wording" hint="Every heading, column title and fixed sentence printed on the quotation" open={!!open.wording} onToggle={() => setOpen((o) => ({ ...o, wording: !o.wording }))} edited={Object.keys(labelEdits).length > 0} onReset={() => setLabelEdits({})}>
                  <div className="grid gap-5">
                    {LABEL_GROUPS.map((g) => (
                      <fieldset key={g.title} className="grid gap-3">
                        <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</legend>
                        <div className="grid gap-3 sm:grid-cols-2">
                          {g.fields.map((f) => (
                            <FormField key={f.key} label={f.label} htmlFor={`lbl-${f.key}`}>
                              <Input id={`lbl-${f.key}`} maxLength={f.key === "footer" ? 300 : 80} placeholder={LABEL_DEFAULTS[f.key]} value={withLabels(labelEdits)[f.key]}
                                onChange={(e) => setLabelEdits((cur) => ({ ...cur, [f.key]: e.target.value }))} />
                            </FormField>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </div>
                </Group>
                <Group id="terms" title="Terms & bank details" hint="Terms and conditions, how to pay" open={!!open.terms} onToggle={() => setOpen((o) => ({ ...o, terms: !o.terms }))} edited={isEdited("terms") || isEdited("bankDetails")} onReset={() => { resetGroup("terms"); resetGroup("bankDetails"); }}>
                  <div className="grid gap-4">
                    {field("terms", "Terms & conditions", "d-terms", { max: 1500, textarea: true, rows: 5, hint: "One point per line" })}
                    {field("bankDetails", "Bank details", "d-bank", { max: 400, textarea: true, rows: 4, hint: "Account name, number, IFSC, UPI" })}
                  </div>
                </Group>
              </div>
            </BuilderStep>
            <div className="grid gap-3 xl:hidden">
              {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
              {actions}
            </div>
          </>
        }
        summary={
          <div className="grid gap-3">
            <div className="hidden xl:sticky xl:top-0 xl:z-10 xl:grid xl:gap-3 xl:bg-background xl:pb-2">
              {actions}
              {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            </div>
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold">Live preview</h2>
              <span className="text-xs text-muted-foreground">Click any block to edit it</span>
            </div>
            <QuotationPreview doc={doc} labels={labelEdits} lines={previewLines} estimate={estimate} validUntil={validUntil} notes={notes} number={q?.quotationNumber} issuedAt={issueDate ? new Date(issueDate + "T12:00:00") : q?.createdAt} defaultValidDays={business?.quotationValidityDays} onEdit={jump} />
          </div>
        }
      />
    </>
  );
}
