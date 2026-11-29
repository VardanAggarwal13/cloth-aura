"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, FileText, FileType2, Pencil, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import type { LineEstimate, PreviewLine } from "@/components/common/line-items-editor";
import { QuotationPreview, defaultDoc, type BusinessInfo, type CustomerForDoc, type QuotationDoc } from "@/components/sales/quotation-preview";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface SavedLine { _id?: string; productName: string; description?: string; sku?: string; quantity: number; unitPrice: number; discountAmount?: number; taxRate?: number; taxableValue: number; taxAmount: number; lineTotal: number }
interface Quotation {
  _id: string; quotationNumber: string; status: string; customerId: string;
  customerSnapshot?: { name?: string; companyName?: string; mobile?: string; gstNumber?: string };
  document?: QuotationDoc & { issueDate?: string; labels?: Record<string, string> };
  items: SavedLine[]; subtotal: number; discountTotal: number; taxableTotal?: number; taxTotal: number; grandTotal: number;
  validUntil?: string; notes?: string; orderId?: string; sentAt?: string; respondedAt?: string; createdAt: string; assignedToName?: string;
}

type Act = "send" | "accept" | "reject" | "convert";

const STEPS = [{ key: "draft", label: "Draft" }, { key: "sent", label: "Sent" }, { key: "accepted", label: "Accepted" }, { key: "converted", label: "Order created" }];

/** Where this quotation is in its life: draft, sent, accepted, order created. Rejected and expired end it early. */
function Progress({ status, q }: { status: string; q: Quotation }) {
  const idx = Math.max(0, STEPS.findIndex((s) => s.key === (status === "rejected" || status === "expired" ? "sent" : status)));
  const dates: Record<string, string | undefined> = { draft: q.createdAt, sent: q.sentAt, accepted: status === "accepted" || status === "converted" ? q.respondedAt : undefined };
  const ended = status === "rejected" || status === "expired";
  return (
    <ol className="grid gap-0" aria-label="Quotation progress">
      {STEPS.map((s, i) => {
        const done = i < idx || (i === idx && !ended && status !== "draft" ? true : i < idx);
        const current = i === idx && !ended;
        return (
          <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
            {i < STEPS.length - 1 && <span className={cn("absolute left-[0.8rem] top-7 h-[calc(100%-1.5rem)] w-0.5", i < idx ? "bg-emerald-500" : "bg-border")} aria-hidden />}
            <span className={cn("relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 bg-card text-xs font-bold", done || (current && i > 0) ? "border-emerald-500 bg-emerald-500 text-white" : current ? "border-primary text-primary" : "border-border text-muted-foreground")}>
              {done || (current && i > 0) ? <Check className="size-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn("text-sm font-medium leading-tight", !done && !current && "text-muted-foreground")}>{s.label}</p>
              {dates[s.key] && <p className="text-xs text-muted-foreground">{formatDateTime(dates[s.key])}</p>}
            </div>
          </li>
        );
      })}
      {ended && (
        <li className={cn("mt-1 rounded-xl px-3 py-2 text-sm font-medium", status === "rejected" ? "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300")}>
          {status === "rejected" ? "The customer turned this quotation down" : "This quotation has expired"}
          {q.respondedAt && status === "rejected" && <span className="block text-xs font-normal opacity-80">{formatDateTime(q.respondedAt)}</span>}
        </li>
      )}
    </ol>
  );
}

function validityNote(status: string, validUntil?: string) {
  if (!validUntil || ["accepted", "converted", "rejected", "expired"].includes(status)) return null;
  const days = Math.ceil((new Date(validUntil).getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { text: "Validity has passed", tone: "text-red-600" };
  if (days === 0) return { text: "Expires today", tone: "text-amber-700" };
  return { text: `Expires in ${days} day${days === 1 ? "" : "s"}`, tone: days <= 3 ? "text-amber-700" : "text-muted-foreground" };
}

export function QuotationDetailPage({ initial }: { initial?: Quotation }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: q, loading, error, refetch } = useFetch<Quotation>(`/quotations/${id}`, { initial });
  const [act, setAct] = useState<Act | null>(null);
  // Coming back here after editing the quotation: the page is shown from memory, so load the saved version again.
  const seen = useRef(false);
  useEffect(() => { if (!seen.current) { seen.current = true; return; } refetch(); }, [refetch]);
  const [business, setBusiness] = useState<BusinessInfo | null>(null);
  const [cust, setCust] = useState<{ id: string; data: CustomerForDoc } | null>(null);

  useEffect(() => { api<BusinessInfo>("GET", "/settings/business").then((r) => setBusiness(r.data)).catch(() => undefined); }, []);
  const customerId = q?.customerId;
  const initialHasDoc = !!q?.document;
  useEffect(() => {
    if (!customerId) return;
    let live = true;
    // Only needed for older quotations that have no printed details of their own.
    if (initialHasDoc) return;
    api<CustomerForDoc>("GET", `/customers/${customerId}`).then((r) => { if (live) setCust({ id: customerId, data: r.data }); }).catch(() => undefined);
    return () => { live = false; };
  }, [customerId, initialHasDoc]);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !q) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96" /></div>;
  if (!q) return null;

  const COPY: Record<Act, { title: string; desc: string; cta: string; run: () => Promise<void>; destructive?: boolean }> = {
    send: { title: "Send quotation", desc: "Marks the quotation as sent to the customer. Download the PDF and share it with them yourself.", cta: "Mark as sent", run: async () => { await api("POST", `/quotations/${id}/send`); toast.success("Quotation marked as sent"); refetch(); } },
    accept: { title: "Customer accepted", desc: "Record that the customer accepted this quotation.", cta: "Mark accepted", run: async () => { await api("POST", `/quotations/${id}/accept`); toast.success("Quotation accepted"); refetch(); } },
    reject: { title: "Customer rejected", desc: "Record that the customer turned this quotation down.", cta: "Mark rejected", destructive: true, run: async () => { await api("POST", `/quotations/${id}/reject`); toast.success("Quotation rejected"); refetch(); } },
    convert: { title: "Create order", desc: "Creates a draft order with the quoted prices locked in. Confirm the order when the customer agrees.", cta: "Create order", run: async () => {
      const r = await api<{ order: { _id: string } }>("POST", `/quotations/${id}/convert-to-order`, undefined, { headers: { "Idempotency-Key": `convert-${id}` } });
      toast.success("Order created");
      router.push(`/orders/${r.data.order._id}`);
    } },
  };

  const lines: PreviewLine[] = q.items.map((l) => ({ name: l.productName, description: l.description, code: l.sku, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discountAmount ?? 0, taxable: l.taxableValue, taxRate: l.taxRate ?? 0, tax: l.taxAmount, total: l.lineTotal }));
  const totals: LineEstimate = { subtotal: q.subtotal, discountTotal: q.discountTotal, taxableTotal: q.taxableTotal ?? q.subtotal - q.discountTotal, taxTotal: q.taxTotal, grandTotal: q.grandTotal } as LineEstimate;
  // A quotation prints its own saved details; an older one (made before that existed) falls back to Settings and the customer.
  const doc: QuotationDoc = q.document ?? defaultDoc(business, cust?.id === q.customerId ? { ...q.customerSnapshot, ...cust.data } : { ...q.customerSnapshot });
  const who = q.customerSnapshot?.companyName || q.customerSnapshot?.name;
  const note = validityNote(q.status, q.validUntil);

  return (
    <>
      <PageHeader back={{ label: "Quotations", href: "/quotations" }}
        title={q.quotationNumber}
        description={`${who} · valid until ${formatDate(q.validUntil)}`}
        actions={
          <>
            <StatusBadge status={q.status} />
            <a href={`/api/v1/quotations/${id}/docx`} download className={buttonVariants({ variant: "outline" })} title="Opens in Word so you can edit it before sending"><FileType2 /> Download Word</a>
            <PermissionGate permission="quotations.quotation.update">
              {q.status === "draft" && <Link href={`/quotations/${id}/edit`} className={buttonVariants({ variant: "outline" })}><Pencil /> Edit</Link>}
            </PermissionGate>
            <PermissionGate permission="quotations.quotation.send">
              {q.status === "draft" && <Button onClick={() => setAct("send")}>Mark as sent</Button>}
              {q.status === "sent" && (<><Button variant="outline" onClick={() => setAct("reject")}>Rejected</Button><Button onClick={() => setAct("accept")}>Accepted</Button></>)}
            </PermissionGate>
            <PermissionGate permission="orders.order.create">
              {q.status === "accepted" && <Button onClick={() => setAct("convert")}><ShoppingCart /> Create order</Button>}
            </PermissionGate>
            {q.orderId && <Button variant="outline" onClick={() => router.push(`/orders/${q.orderId}`)}>View order</Button>}
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 xl:order-1">
          <QuotationPreview doc={doc} lines={lines} estimate={totals} validUntil={q.validUntil} notes={q.notes} number={q.quotationNumber} labels={q.document?.labels} issuedAt={q.document?.issueDate ? new Date(q.document.issueDate + "T12:00:00") : q.createdAt} />
        </div>
        <aside className="grid gap-4 xl:sticky xl:top-4 xl:order-2">
          <section className="rounded-2xl border bg-card p-4 shadow-[0_2px_12px_rgb(80_60_160/0.06)]">
            <h2 className="mb-3 text-sm font-semibold">Progress</h2>
            <Progress status={q.status} q={q} />
          </section>
          <section className="rounded-2xl border bg-card p-4 shadow-[0_2px_12px_rgb(80_60_160/0.06)]">
            <h2 className="mb-3 text-sm font-semibold">Details</h2>
            <dl className="grid gap-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Customer</dt><dd className="mt-0.5 font-medium"><Link href={`/customers/${q.customerId}`} className="text-primary hover:underline">{who}</Link></dd></div>
              <div><dt className="text-xs text-muted-foreground">Total</dt><dd className="mt-0.5 text-lg font-bold tabular-nums text-primary">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(q.grandTotal / 100)}</dd></div>
              <div>
                <dt className="text-xs text-muted-foreground">Valid until</dt>
                <dd className="mt-0.5 font-medium">{formatDate(q.validUntil)}{note && <span className={cn("ml-2 text-xs font-normal", note.tone)}>{note.text}</span>}</dd>
              </div>
              <div><dt className="text-xs text-muted-foreground">Created</dt><dd className="mt-0.5 font-medium">{formatDateTime(q.createdAt)}</dd></div>
              {q.assignedToName && <div><dt className="text-xs text-muted-foreground">Owner</dt><dd className="mt-0.5 font-medium">{q.assignedToName}</dd></div>}
              {q.orderId && <div><dt className="text-xs text-muted-foreground">Order</dt><dd className="mt-0.5"><Link href={`/orders/${q.orderId}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><FileText className="size-3.5" /> Open the order</Link></dd></div>}
            </dl>
          </section>
        </aside>
      </div>
      {act && <ActionDialog open onOpenChange={(o) => { if (!o) setAct(null); }} title={COPY[act].title} description={COPY[act].desc} confirmLabel={COPY[act].cta} destructive={COPY[act].destructive} onConfirm={COPY[act].run} />}
    </>
  );
}
