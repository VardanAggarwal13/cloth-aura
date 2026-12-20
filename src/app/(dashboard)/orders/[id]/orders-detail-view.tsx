"use client";

import { UrlTabs } from "@/components/common/url-tabs";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Pencil, Plus, Trash2, Truck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { KeyValue } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import { LinesTable, TotalsBlock, type DocLine } from "@/components/sales/document-parts";
import { DispatchCreateDialog } from "@/components/sales/dispatch-create-dialog";
import { PaymentDialog, type EditablePayment } from "@/components/sales/payment-dialog";
import { PromiseDialog, type EditablePromise } from "@/components/sales/promise-dialog";
import { PAYMENT_METHOD_LABEL, methodLabel, type PaymentMethod } from "@/config/payment-methods";
import { useCan } from "@/components/common/session-provider";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Item extends DocLine { _id: string; cancelledQuantity?: number; dispatchReservedQuantity?: number; dispatchedQuantity?: number; deliveredQuantity?: number }
interface Order {
  _id: string; orderNumber: string; status: string; paymentStatus: string; customerId: string; customerType: "B2B" | "B2C";
  customerSnapshot?: { name?: string; companyName?: string; mobile?: string; gstNumber?: string };
  items: Item[]; itemsText?: string; subtotal: number; discountTotal: number; taxTotal: number; grandTotal: number; paidAmount: number; outstandingAmount: number;
  notes?: string; holdReason?: string; cancelReason?: string; expectedDeliveryDate?: string; confirmedAt?: string; createdAt: string; assignedToName?: string; quotationId?: string;
  payments: (EditablePayment & { refundedAmount: number; status: string })[];
  reminders: (Omit<EditablePromise, "customerId"> & { purpose: string; status: string; paymentId?: string })[];
  quotation: { _id: string; quotationNumber: string; status: string } | null;
  enquiry: { _id: string; enquiryNumber: string } | null;
  dispatches: { _id: string; dispatchNumber: string; status: string; items: { quantity: number }[] }[];
  fulfillment: { orderedQuantity: number; dispatchedQuantity: number; deliveredQuantity: number; pendingDispatchQuantity: number };
}
interface Timeline { statusHistory: { status: string; at: string; byName?: string; reason?: string }[] }

type Act = "confirm" | "hold" | "resume" | "cancel" | "complete";

/** Which of the five milestones are reached, derived from the order and its dispatches. */
function milestones(o: Order) {
  const s = o.status;
  const confirmed = !["draft", "pending_confirmation", "cancelled"].includes(s);
  const packed = confirmed && (o.dispatches.some((d) => ["packed", "dispatched", "delivered"].includes(d.status)) || ["partially_dispatched", "dispatched", "delivered", "completed"].includes(s));
  const dispatched = ["partially_dispatched", "dispatched", "delivered", "completed"].includes(s);
  const delivered = ["delivered", "completed"].includes(s);
  return [
    { label: "Created", done: true },
    { label: "Confirmed", done: confirmed },
    { label: "Packed", done: packed },
    { label: "Dispatched", done: dispatched, partial: s === "partially_dispatched" },
    { label: "Delivered", done: delivered },
  ];
}

function Stepper({ steps, cancelled }: { steps: { label: string; done: boolean; partial?: boolean }[]; cancelled: boolean }) {
  return (
    <ol className="flex items-start" aria-label="Order progress">
      {steps.map((st, i) => {
        const next = steps[i + 1];
        return (
          <li key={st.label} className="relative flex flex-1 flex-col items-center gap-2 text-center">
            {i < steps.length - 1 && <span aria-hidden className={cn("absolute left-1/2 top-3.5 h-0.5 w-full", st.done && next?.done && !cancelled ? "bg-emerald-500" : "bg-border")} />}
            <span className={cn("relative z-10 grid size-7 place-items-center rounded-full border-2 bg-card", st.done && !cancelled ? "border-emerald-500 bg-emerald-500 text-white" : st.partial ? "border-primary text-primary" : "border-border text-transparent")}>
              {st.done && !cancelled ? <Check className="size-4" /> : <span className={cn("size-2 rounded-full", st.partial ? "bg-primary" : "bg-border")} />}
            </span>
            <span className={cn("text-[11px] leading-tight sm:text-sm", st.done && !cancelled ? "font-medium text-foreground" : "text-muted-foreground")}>{st.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function OrderDetailPage({ initial }: { initial?: Order }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: o, loading, error, refetch } = useFetch<Order>(`/orders/${id}`, { initial });
  const timeline = useFetch<Timeline>(`/orders/${id}/timeline`);
  const [act, setAct] = useState<Act | null>(null);
  const [pay, setPay] = useState(false);
  const [dispatch, setDispatch] = useState(false);
  const can = useCan();
  const [editPay, setEditPay] = useState<EditablePayment | null>(null);
  const [delPay, setDelPay] = useState<EditablePayment | null>(null);
  const [promise, setPromise] = useState<"new" | EditablePromise | null>(null);
  const [delPromise, setDelPromise] = useState<string | null>(null);
  const [receive, setReceive] = useState<{ id: string; amount?: number } | null>(null);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !o) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  if (!o) return null;

  const refreshAll = () => { refetch(); timeline.refetch(); };
  const fulfilled = ["confirmed", "processing", "ready_for_dispatch", "partially_dispatched"].includes(o.status);
  const canDispatch = fulfilled && o.fulfillment.pendingDispatchQuantity > 0 && o.items.some((i) => i.quantity - (i.cancelledQuantity ?? 0) - (i.dispatchReservedQuantity ?? 0) > 0);

  const post = (path: string, body?: unknown, headers?: Record<string, string>) => api("POST", `/orders/${id}/${path}`, body, { headers });
  const COPY: Record<Act, { title: string; desc: string; cta: string; reason?: string; destructive?: boolean; run: (reason: string) => Promise<void> }> = {
    confirm: { title: "Confirm order", desc: `Confirms the order for ${formatINR(o.grandTotal)} so payments can be recorded and goods dispatched. If anything fails, nothing is changed.`, cta: "Confirm order",
      run: async () => { await post("confirm", undefined, { "Idempotency-Key": `confirm-${id}` }); toast.success("Order confirmed"); router.push("/orders"); } },
    hold: { title: "Put order on hold", desc: "Dispatching stops until you resume it.", cta: "Put on hold", reason: "Reason for the hold",
      run: async (reason) => { await post("hold", { reason }); toast.success("Order on hold"); refreshAll(); } },
    resume: { title: "Resume order", desc: "The order returns to the status it had before the hold.", cta: "Resume",
      run: async () => { await post("resume"); toast.success("Order resumed"); refreshAll(); } },
    cancel: { title: "Cancel order", desc: "This can’t be undone. If money was received, refund it first.", cta: "Cancel order", destructive: true, reason: "Why is it being cancelled?",
      run: async (reason) => { await post("cancel", { reason }); toast.success("Order cancelled"); refreshAll(); } },
    complete: { title: "Complete order", desc: "Marks the order as finished. Everything has been delivered.", cta: "Complete order",
      run: async () => { await post("complete"); toast.success("Order completed"); refreshAll(); } },
  };

  async function duplicate() {
    try {
      const r = await api<{ _id: string }>("POST", `/orders/${id}/duplicate`);
      toast.success("Draft created with current prices");
      router.push(`/orders/${r.data._id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not duplicate");
    }
  }

  const customerName = o.customerSnapshot?.companyName || o.customerSnapshot?.name;
  return (
    <>
      <PageHeader
        back={{ label: "Back", href: "/orders" }}
        title={o.orderNumber}
        badge={<><StatusBadge status={o.status} /><StatusBadge status={o.paymentStatus} /></>}
        actions={
          <>
            <PermissionGate permission="orders.order.create"><Button variant="outline" onClick={duplicate}><Copy /> Duplicate</Button></PermissionGate>
            <PermissionGate permission="orders.order.hold">
              {fulfilled && <Button variant="outline" onClick={() => setAct("hold")}>Hold</Button>}
              {o.status === "on_hold" && <Button variant="outline" onClick={() => setAct("resume")}>Resume</Button>}
            </PermissionGate>
            <PermissionGate permission="orders.order.cancel">
              {["draft", "confirmed", "processing", "ready_for_dispatch", "on_hold"].includes(o.status) && <Button variant="destructive" onClick={() => setAct("cancel")}>Cancel order</Button>}
            </PermissionGate>
            <PermissionGate permission="orders.order.complete">{o.status === "delivered" && <Button onClick={() => setAct("complete")}>Complete</Button>}</PermissionGate>
            <PermissionGate permission="orders.order.confirm">{o.status === "draft" && <Button onClick={() => setAct("confirm")}>Confirm order</Button>}</PermissionGate>
          </>
        }
      />
      {o.status === "on_hold" && o.holdReason && <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">On hold: {o.holdReason}</p>}
      {o.status === "cancelled" && o.cancelReason && <p className="mb-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm dark:border-red-800 dark:bg-red-950/40">Cancelled: {o.cancelReason}</p>}

      <section className="mb-5 rounded-2xl border bg-card p-5 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div><p className="text-sm text-muted-foreground">Customer</p><Link href={`/customers/${o.customerId}`} className="text-base font-semibold text-primary hover:underline">{customerName}</Link></div>
          <div><p className="text-sm text-muted-foreground">Order Date</p><p className="text-base font-semibold">{formatDate(o.createdAt)}</p></div>
          <div className="sm:text-right"><p className="text-sm text-muted-foreground">Total Amount</p><p className="text-2xl font-semibold tabular-nums">{formatINR(o.grandTotal)}</p></div>
        </div>
        {(o.enquiry || o.quotation) && (
          <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            Came from:
            {o.enquiry && <Link href={`/enquiries/${o.enquiry._id}`} className="font-medium text-primary hover:underline">Enquiry {o.enquiry.enquiryNumber}</Link>}
            {o.enquiry && o.quotation && <span aria-hidden>→</span>}
            {o.quotation && <Link href={`/quotations/${o.quotation._id}`} className="font-medium text-primary hover:underline">Quotation {o.quotation.quotationNumber}</Link>}
          </p>
        )}
        <div className="mt-6"><Stepper steps={milestones(o)} cancelled={o.status === "cancelled"} /></div>
      </section>

      <UrlTabs defaultValue="items">
        <TabsList>
          <TabsTrigger value="items">Items</TabsTrigger>
          <TabsTrigger value="payments">Payments{o.payments.length > 0 && ` (${o.payments.length})`}</TabsTrigger>
          <TabsTrigger value="dispatches">Dispatches{o.dispatches.length > 0 && ` (${o.dispatches.length})`}</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
        </TabsList>

        <TabsContent value="items" className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section className="rounded-2xl border bg-card p-5">
            {o.items.length === 0 ? (
              <>
                <h2 className="mb-2 text-sm font-semibold">What was ordered</h2>
                <p className="whitespace-pre-wrap break-words text-sm">{o.itemsText}</p>
                <TotalsBlock rows={[{ label: "Order amount", value: o.grandTotal, bold: true }]} />
              </>
            ) : (
              <>
                <LinesTable lines={o.items} extra={o.status === "draft" ? undefined : [
                  { header: "Sent", cell: (l) => (l as Item).dispatchedQuantity ?? 0 },
                  { header: "Delivered", cell: (l) => (l as Item).deliveredQuantity ?? 0 },
                ]} />
                <TotalsBlock rows={[
                  { label: "Subtotal", value: o.subtotal },
                  ...(o.discountTotal ? [{ label: "Discount", value: -o.discountTotal }] : []),
                  { label: "GST", value: o.taxTotal },
                  { label: "Total", value: o.grandTotal, bold: true },
                ]} />
                <p className="mt-2 text-xs text-muted-foreground">Prices are locked in when the order is created. Later price changes never alter this order.</p>
              </>
            )}
          </section>
          <section className="rounded-2xl border bg-card p-5">
            <h2 className="mb-3 text-sm font-semibold">Details</h2>
            <KeyValue items={[
              { label: "Type", value: <StatusBadge status={o.customerType} /> },
              { label: "Owner", value: o.assignedToName },
              { label: "Expected delivery", value: formatDate(o.expectedDeliveryDate) },
              { label: "Confirmed", value: formatDateTime(o.confirmedAt) },
              { label: "Paid", value: formatINR(o.paidAmount) },
              { label: "Outstanding", value: formatINR(o.outstandingAmount) },
              { label: "Notes", value: o.notes },
              ...(o.quotation ? [{ label: "From quotation", value: <Link href={`/quotations/${o.quotation._id}`} className="text-primary hover:underline">{o.quotation.quotationNumber}</Link> }] : o.quotationId ? [{ label: "From quotation", value: <Link href={`/quotations/${o.quotationId}`} className="text-primary hover:underline">View</Link> }] : []),
            ]} />
          </section>
        </TabsContent>

        <TabsContent value="payments" className="mt-4">
          <section className="rounded-2xl border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <dl className="grid grid-cols-3 gap-x-8 gap-y-1 text-sm">
                <div><dt className="text-xs text-muted-foreground">Order total</dt><dd className="font-semibold tabular-nums">{formatINR(o.grandTotal)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Received</dt><dd className="font-semibold tabular-nums text-emerald-700">{formatINR(o.paidAmount)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Balance due</dt><dd className={cn("font-semibold tabular-nums", o.outstandingAmount > 0 && "text-destructive")}>{formatINR(o.outstandingAmount)}</dd></div>
              </dl>
              <PermissionGate permission="payments.payment.create">
                {o.outstandingAmount > 0 && !["draft", "pending_confirmation", "cancelled"].includes(o.status) && <Button onClick={() => setPay(true)}><Wallet /> Record payment</Button>}
              </PermissionGate>
            </div>
            {["draft", "pending_confirmation"].includes(o.status) && <p className="mt-4 text-sm text-muted-foreground">Payments can be recorded once the order is confirmed.</p>}
            {o.payments.length > 0 && (
              <ul className="mt-4 divide-y rounded-xl border">
                {o.payments.map((p) => (
                  <li key={p._id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
                    <div><p className="font-medium">{p.paymentNumber}</p><p className="text-xs text-muted-foreground">{formatDateTime(p.paidAt)} · {methodLabel(p.paymentMethod, p.paymentMethodDetail)}{p.transactionReference ? ` · Ref ${p.transactionReference}` : ""}</p></div>
                    <div className="flex items-center gap-2">
                      <div className="text-right"><p className="font-semibold tabular-nums">{formatINR(p.amount)}</p>{p.refundedAmount > 0 && <p className="text-xs text-muted-foreground">{formatINR(p.refundedAmount)} refunded</p>}</div>
                      {can("payments.payment.update") && <button type="button" aria-label={`Edit ${p.paymentNumber}`} title="Edit" onClick={() => setEditPay(p)} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="size-4" /></button>}
                      {can("payments.payment.delete") && p.refundedAmount === 0 && <button type="button" aria-label={`Delete ${p.paymentNumber}`} title="Delete" onClick={() => setDelPay(p)} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="size-4" /></button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 border-t pt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Expected payments</h3>
                <PermissionGate permission="enquiries.enquiry.create">{o.status !== "cancelled" && o.outstandingAmount > 0 && <Button size="sm" variant="outline" onClick={() => setPromise("new")}><Plus /> Add expected payment</Button>}</PermissionGate>
              </div>
              {o.reminders.filter((r) => r.purpose === "payment").length === 0 ? <p className="text-sm text-muted-foreground">Nothing promised yet. When the customer says when they will pay, add it here so you are reminded.</p> : (
                <ul className="divide-y rounded-xl border">
                  {o.reminders.filter((r) => r.purpose === "payment").map((r) => (
                    <li key={r._id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
                      <div>
                        <p className="font-medium">{r.promisedAmount ? formatINR(r.promisedAmount) : "Amount not noted"} expected on {formatDate(r.expectedDate ?? r.scheduledAt)}{r.expectedMethod ? ` · ${PAYMENT_METHOD_LABEL[r.expectedMethod as PaymentMethod] ?? r.expectedMethod}` : ""}</p>
                        <p className="text-xs text-muted-foreground">{r.status === "pending" ? `Follow up ${r.dateOnly ? formatDate(r.scheduledAt) : formatDateTime(r.scheduledAt)}` : r.status === "completed" ? "Payment received" : "Cancelled"}{r.notes ? ` · ${r.notes}` : ""}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <StatusBadge status={r.status === "completed" ? "received" : r.status === "pending" && new Date(r.expectedDate ?? r.scheduledAt) < new Date() ? "overdue" : r.status} />
                        {can("enquiries.enquiry.update") && r.status === "pending" && (
                          <>
                            {can("payments.payment.create") && o.outstandingAmount > 0 && <button type="button" aria-label="Mark received" title="Mark received (record the payment)" onClick={() => setReceive({ id: r._id, amount: r.promisedAmount })} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-emerald-600"><Check className="size-4" /></button>}
                            <button type="button" aria-label="Edit expected payment" title="Edit" onClick={() => setPromise({ ...r, customerId: o.customerId, customerName })} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="size-4" /></button>
                          </>
                        )}
                        {can("enquiries.enquiry.update") && <button type="button" aria-label="Delete expected payment" title="Delete" onClick={() => setDelPromise(r._id)} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="size-4" /></button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="dispatches" className="mt-4">
          <section className="rounded-2xl border bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm text-muted-foreground">{o.fulfillment.dispatchedQuantity} of {o.fulfillment.orderedQuantity} pieces sent · {o.fulfillment.pendingDispatchQuantity} still to send</p>
              <PermissionGate permission="dispatch.dispatch.create">{canDispatch && <Button size="sm" onClick={() => setDispatch(true)}><Truck /> New dispatch</Button>}</PermissionGate>
            </div>
            {o.dispatches.length === 0 ? <p className="text-sm text-muted-foreground">Nothing dispatched yet.</p> : (
              <ul className="divide-y">
                {o.dispatches.map((d) => (
                  <li key={d._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <Link href={`/dispatches/${d._id}`} className="font-medium hover:underline">{d.dispatchNumber}</Link>
                    <span className="text-muted-foreground">{d.items.reduce((a, i) => a + i.quantity, 0)} pcs</span>
                    <StatusBadge status={d.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="timeline" className="mt-4">
          <section className="rounded-2xl border bg-card p-5">
            <ol className="relative ml-2 border-l">
              {(timeline.data?.statusHistory ?? []).map((s, i) => (
                <li key={i} className="mb-4 ml-4 text-sm">
                  <span aria-hidden className="absolute -left-1.5 mt-1.5 size-3 rounded-full border bg-background" />
                  <p className="font-medium capitalize">{s.status.replace(/_/g, " ")}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(s.at)}{s.byName && ` · ${s.byName}`}{s.reason && ` · ${s.reason}`}</p>
                </li>
              ))}
              {!timeline.data && <Skeleton className="ml-4 h-16" />}
            </ol>
          </section>
        </TabsContent>
      </UrlTabs>

      {act && <ActionDialog open onOpenChange={(v) => { if (!v) setAct(null); }} title={COPY[act].title} description={COPY[act].desc} confirmLabel={COPY[act].cta} destructive={COPY[act].destructive} reasonLabel={COPY[act].reason} onConfirm={COPY[act].run} />}
      {pay && <PaymentDialog orderId={id} outstanding={o.outstandingAmount} open onOpenChange={(v) => { if (!v) setPay(false); }} onSaved={refreshAll} />}
      {editPay && <PaymentDialog orderId={id} outstanding={o.outstandingAmount} payment={editPay} open onOpenChange={(v) => { if (!v) setEditPay(null); }} onSaved={refreshAll} />}
      {delPay && <ActionDialog open onOpenChange={(v) => { if (!v) setDelPay(null); }} destructive title={`Delete ${delPay.paymentNumber}?`} confirmLabel="Delete payment" description={`This removes ${formatINR(delPay.amount)} from the order: its paid amount goes down and the balance due goes back up. Use it only for a payment entered by mistake.`} onConfirm={async () => { await api("DELETE", `/payments/${delPay._id}`); toast.success("Payment deleted"); refreshAll(); }} />}
      {receive && <PaymentDialog orderId={id} outstanding={o.outstandingAmount} defaultAmount={receive.amount} open onOpenChange={(v) => { if (!v) setReceive(null); }} onSaved={async (pid) => { try { await api("POST", `/follow-ups/${receive.id}/complete`, { result: "Payment received", paymentId: pid }); } catch { toast.error("Payment saved, but the expected payment could not be closed"); } refreshAll(); }} />}
      {promise && <PromiseDialog open orderId={id} customerId={o.customerId} customerName={customerName} promise={promise === "new" ? undefined : promise} onOpenChange={(v) => { if (!v) setPromise(null); }} onSaved={refreshAll} />}
      {delPromise && <ActionDialog open onOpenChange={(v) => { if (!v) setDelPromise(null); }} destructive title="Delete this expected payment?" confirmLabel="Delete" description="Payments already recorded are not affected." onConfirm={async () => { await api("DELETE", `/follow-ups/${delPromise}`); toast.success("Deleted"); refreshAll(); }} />}
      {dispatch && <DispatchCreateDialog orderId={id} items={o.items} open onOpenChange={(v) => { if (!v) setDispatch(false); }} onSaved={(did) => router.push(`/dispatches/${did}`)} />}
    </>
  );
}
