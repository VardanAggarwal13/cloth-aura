"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, Eye, Pencil, Phone, Plus, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionDialog } from "@/components/common/action-dialog";
import { ViewDialog } from "@/components/common/view-dialog";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { METHOD_ITEMS, PaymentDialog, type EditablePayment } from "@/components/sales/payment-dialog";
import { PickOrderDialog, PromiseDialog, type EditablePromise, type OrderOption } from "@/components/sales/promise-dialog";
import { useReceivePromise } from "@/components/sales/receive-promise";
import { PAYMENT_METHOD_LABEL, methodLabel, type PaymentMethod } from "@/config/payment-methods";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { clearListParams, writeUrlParams } from "@/lib/nav/url-state";
import { api } from "@/lib/api/client";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Row extends EditablePayment { orderId?: string; orderNumber?: string; customerId?: string; customerName?: string; status: string }
interface Promise_ extends EditablePromise {
  status: string; orderNumber?: string; orderOutstanding?: number; dueAt: string; expectedOverdue?: boolean; result?: string; assignedToName?: string; paymentId?: string;
}

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

/* --------------------------------- received --------------------------------- */

function ReceivedTab({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/payments", { initialSort: "paidAt", initial });
  const can = useCan();
  const [edit, setEdit] = useState<Row | null>(null);
  const [view, setView] = useState<Row | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const [pick, setPick] = useState(false);
  const [paying, setPaying] = useState<{ order: OrderOption | null; customer: { id: string; name: string }; partyDue?: number } | null>(null);
  const canEdit = can("payments.payment.update");
  const canDelete = can("payments.payment.delete");
  const ALL = "all";
  const methods = [{ value: ALL, label: "All methods" }, ...METHOD_ITEMS];

  const columns = useMemo<AppColumn<Row>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => (
        <div className="flex gap-0.5">
          <button type="button" aria-label={`View ${row.original.paymentNumber}`} title="View details" className={iconBtn} onClick={() => setView(row.original)}><Eye className="size-4" /></button>
          {row.original.orderId && <Link href={`/orders/${row.original.orderId}`} aria-label={`View order ${row.original.orderNumber ?? ""}`} title="Open order" className={iconBtn}><Wallet className="size-4" /></Link>}
          {canEdit && <button type="button" aria-label={`Edit ${row.original.paymentNumber}`} title="Edit" className={iconBtn} onClick={() => setEdit(row.original)}><Pencil className="size-4" /></button>}
          {canDelete && <button type="button" aria-label={`Delete ${row.original.paymentNumber}`} title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={() => setDel(row.original)}><Trash2 className="size-4" /></button>}
        </div>
      ),
    },
    { accessorKey: "paymentNumber", header: "Payment", cell: ({ row }) => <span className="font-mono text-xs">{row.original.paymentNumber}</span> },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => row.original.customerId ? <Link href={`/customers/${row.original.customerId}`} className="font-medium hover:underline">{row.original.customerName}</Link> : <span className="font-medium">{row.original.customerName}</span> },
    { accessorKey: "orderNumber", header: "Order", cell: ({ row }) => row.original.orderId ? <Link href={`/orders/${row.original.orderId}`} className="text-primary hover:underline">{row.original.orderNumber}</Link> : <span className="text-muted-foreground">Old balance</span> },
    { accessorKey: "amount", header: "Amount", cell: ({ row }) => <span className="tabular-nums">{formatINR(row.original.amount)}{(row.original.refundedAmount ?? 0) > 0 && <span className="text-xs text-muted-foreground"> (−{formatINR(row.original.refundedAmount ?? 0)})</span>}</span> },
    { accessorKey: "paymentMethod", header: "Method", cell: ({ row }) => methodLabel(row.original.paymentMethod, row.original.paymentMethodDetail) },
    { accessorKey: "transactionReference", header: "Reference", cell: ({ row }) => <span className="font-mono text-xs">{row.original.transactionReference}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    { accessorKey: "paidAt", header: "Received", cell: ({ row }) => formatDateTime(row.original.paidAt) },
  ], [canEdit, canDelete]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Select items={methods} value={list.filters.paymentMethod ?? ALL} onValueChange={(v) => list.setFilter("paymentMethod", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Method" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{methods.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
        </Select>
        <PermissionGate permission="payments.payment.create"><Button onClick={() => setPick(true)}><Plus /> Record payment</Button></PermissionGate>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No payments yet" emptyHint="Use “Record payment” when money arrives, or “Expected” to note a payment a customer has promised." />
      {view && (
        <ViewDialog onClose={() => setView(null)} title={view.paymentNumber} subtitle={view.customerName} status={view.status} amountLabel="Amount received" amount={formatINR(view.amount)} note={view.notes}
          facts={[
            { label: "Customer", value: view.customerName },
            { label: "Order", value: view.orderNumber ?? "Old balance (no order)" },
            { label: "Method", value: methodLabel(view.paymentMethod, view.paymentMethodDetail) },
            { label: "Received on", value: formatDateTime(view.paidAt) },
            { label: "Reference", value: view.transactionReference },
            { label: "Refunded", value: (view.refundedAmount ?? 0) > 0 ? formatINR(view.refundedAmount ?? 0) : undefined },
          ]}
          links={[...(view.customerId ? [{ href: `/customers/${view.customerId}`, label: "Open customer" }] : []), ...(view.orderId ? [{ href: `/orders/${view.orderId}`, label: "Open order" }] : [])]} />
      )}
      {pick && <PickOrderDialog open onOpenChange={(o) => { if (!o) setPick(false); }} onPicked={(order, customer, partyDue) => setPaying({ order, customer, partyDue })} />}
      {paying && <PaymentDialog orderId={paying.order?._id} customerId={paying.customer.id} customerName={paying.customer.name} outstanding={paying.order?.outstandingAmount} partyDue={paying.partyDue} open onOpenChange={(o) => { if (!o) setPaying(null); }} onSaved={list.refetch} />}
      {edit && <PaymentDialogForRow row={edit} onClose={() => setEdit(null)} onSaved={list.refetch} />}
      {del && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDel(null); }} destructive title={`Delete ${del.paymentNumber}?`} confirmLabel="Delete payment"
          description={del.orderId ? <>This removes {formatINR(del.amount)} from order {del.orderNumber}: its paid amount goes down and its balance goes back up. Use this only for a payment that was entered by mistake.</> : <>This removes the {formatINR(del.amount)} old-balance payment from {del.customerName}. Use this only for a payment that was entered by mistake.</>}
          onConfirm={async () => { await api("DELETE", `/payments/${del._id}`); toast.success("Payment deleted"); list.refetch(); }} />
      )}
    </>
  );
}

/** Editing needs the order's current balance, so load the order first. */
function PaymentDialogForRow({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const [outstanding, setOutstanding] = useState<number | null>(row.orderId ? null : 0);
  useEffect(() => { if (!row.orderId) return; api<{ outstandingAmount: number }>("GET", `/orders/${row.orderId}`).then((r) => setOutstanding(r.data.outstandingAmount)).catch(() => { toast.error("Could not load the order"); onClose(); }); }, [row.orderId, onClose]);
  if (outstanding == null) return null;
  return <PaymentDialog orderId={row.orderId} customerId={row.customerId} customerName={row.customerName} outstanding={outstanding} payment={row} open onOpenChange={(o) => { if (!o) onClose(); }} onSaved={onSaved} />;
}

/* --------------------------------- expected --------------------------------- */

const VIEWS = [
  { value: "open", label: "Waiting" },
  { value: "today", label: "Due today" },
  { value: "overdue", label: "Overdue" },
  { value: "done", label: "Received" },
  { value: "all", label: "All" },
];

const ist = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const daysLate = (iso: string) => Math.round((Date.parse(`${ist(new Date())}T00:00:00Z`) - Date.parse(`${ist(new Date(iso))}T00:00:00Z`)) / 86_400_000);

export function ExpectedTab() {
  const list = useList<Promise_>("/follow-ups", { initialSort: "expectedDate", initialFilters: { purpose: "payment", view: "open", by: "expected" } });
  const can = useCan();
  const canUpdate = can("enquiries.enquiry.update");
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Promise_ | null>(null);
  const [seen, setSeen] = useState<Promise_ | null>(null);
  const [del, setDel] = useState<Promise_ | null>(null);
  const view = list.filters.view ?? "open";

  const receive = useReceivePromise(list.refetch);

  const columns = useMemo<AppColumn<Promise_>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => (
        <div className="flex gap-0.5">
          <button type="button" aria-label="View details" title="View details" className={iconBtn} onClick={() => setSeen(row.original)}><Eye className="size-4" /></button>
          {canUpdate && row.original.status === "pending" && <button type="button" aria-label="Mark received" title="Mark received (record the payment)" className={cn(iconBtn, "hover:text-emerald-600")} onClick={() => receive.start(row.original)}><Check className="size-4" /></button>}
          {canUpdate && row.original.status === "pending" && <button type="button" aria-label="Edit" title="Edit" className={iconBtn} onClick={() => setEdit(row.original)}><Pencil className="size-4" /></button>}
          {canUpdate && <button type="button" aria-label="Delete" title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={() => setDel(row.original)}><Trash2 className="size-4" /></button>}
        </div>
      ),
    },
    {
      accessorKey: "dueAt", header: "Expected on",
      cell: ({ row }) => {
        const r = row.original;
        const late = r.expectedOverdue ? daysLate(r.dueAt) : 0;
        return (
          <div>
            <div className={cn("font-medium", r.expectedOverdue && "text-destructive")}>{formatDate(r.dueAt)}</div>
            {r.expectedOverdue && <div className="text-xs text-destructive">{late > 0 ? `${late} day${late === 1 ? "" : "s"} overdue` : "Due today"}</div>}
          </div>
        );
      },
    },
    { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <Link href={`/customers/${row.original.customerId}`} className="font-medium hover:underline">{row.original.customerName}</Link> },
    { accessorKey: "orderNumber", header: "Order", cell: ({ row }) => row.original.orderId ? <Link href={`/orders/${row.original.orderId}`} className="text-primary hover:underline">{row.original.orderNumber}</Link> : <span className="text-muted-foreground">Not linked</span> },
    { accessorKey: "promisedAmount", header: "Amount", cell: ({ row }) => row.original.promisedAmount ? <span className="tabular-nums">{formatINR(row.original.promisedAmount)}</span> : <span className="text-muted-foreground">—</span> },
    { accessorKey: "expectedMethod", header: "Method", cell: ({ row }) => row.original.expectedMethod ? PAYMENT_METHOD_LABEL[row.original.expectedMethod as PaymentMethod] ?? row.original.expectedMethod : <span className="text-muted-foreground">—</span> },
    { accessorKey: "scheduledAt", header: "Next follow-up", cell: ({ row }) => row.original.status === "pending" ? (row.original.dateOnly ? formatDate(row.original.scheduledAt) : formatDateTime(row.original.scheduledAt)) : <span className="text-muted-foreground">—</span> },
    { accessorKey: "notes", header: "Note", cell: ({ row }) => <span title={row.original.notes} className="block w-60 whitespace-normal break-words text-muted-foreground">{row.original.notes}</span> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status === "completed" ? "received" : row.original.expectedOverdue ? "overdue" : row.original.status} /> },
  ], [canUpdate, receive]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Select items={VIEWS} value={view} onValueChange={(v) => list.setFilter("view", v ?? "open")}>
          <SelectTrigger aria-label="Show" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{VIEWS.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}</SelectContent>
        </Select>
        <PermissionGate permission="enquiries.enquiry.create"><Button onClick={() => setAdding(true)}><Plus /> Expected payment</Button></PermissionGate>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No expected payments" emptyHint="When a customer says “I will pay in a day or two”, add it here with their order and a follow-up time. It will show on the dashboard when it is due." />
      {seen && (
        <ViewDialog onClose={() => setSeen(null)} title="Expected payment" subtitle={seen.customerName} amountLabel="Amount promised" amount={seen.promisedAmount ? formatINR(seen.promisedAmount) : undefined}
          status={seen.status === "completed" ? "received" : seen.expectedOverdue ? "overdue" : seen.status}
          note={seen.notes} noteLabel="What the customer said"
          facts={[
            { label: "Customer", value: seen.customerName },
            { label: "Order", value: seen.orderNumber ?? "Not linked" },
            { label: "Expected on", value: formatDate(seen.dueAt) },
            { label: "Method", value: seen.expectedMethod ? PAYMENT_METHOD_LABEL[seen.expectedMethod as PaymentMethod] ?? seen.expectedMethod : undefined },
            { label: "Next follow-up", value: seen.status === "pending" ? (seen.dateOnly ? formatDate(seen.scheduledAt) : formatDateTime(seen.scheduledAt)) : undefined },
            { label: "Order balance", value: seen.orderOutstanding != null ? formatINR(seen.orderOutstanding) : undefined },
            { label: "Assigned to", value: seen.assignedToName },
            { label: "Outcome", value: seen.result },
          ]}
          links={[{ href: `/customers/${seen.customerId}`, label: "Open customer" }, ...(seen.orderId ? [{ href: `/orders/${seen.orderId}`, label: "Open order" }] : [])]} />
      )}
      {adding && <PromiseDialog open onOpenChange={(o) => { if (!o) setAdding(false); }} onSaved={list.refetch} />}
      {edit && <PromiseDialog open promise={edit} onOpenChange={(o) => { if (!o) setEdit(null); }} onSaved={list.refetch} />}
      {del && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDel(null); }} destructive title="Delete this expected payment?" confirmLabel="Delete"
          description={<>This removes the note for {del.customerName}{del.promisedAmount ? ` (${formatINR(del.promisedAmount)})` : ""}. Payments already recorded are not affected.</>}
          onConfirm={async () => { await api("DELETE", `/follow-ups/${del._id}`); toast.success("Deleted"); list.refetch(); }} />
      )}
      {receive.node}
    </>
  );
}

/* ---------------------------------- to collect ---------------------------------- */

interface DueRow { customerId: string; customerName?: string; mobile?: string; due: number; orders: number; oldest: string; orderId?: string }

const initialsOf = (name = "") => name.replace(/[^A-Za-z0-9 ]/g, " ").split(/s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/** Phone card: who owes, how to reach them, how much, and the one action. The amount is the focal point. */
function DueCard({ r, onPay }: { r: DueRow; onPay: () => void }) {
  const name = r.customerName ?? "Customer";
  return (
    <article className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.12)]">
      <div className="flex items-start gap-3 p-4 pb-3">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold text-foreground/70">{initialsOf(name)}</span>
        <div className="min-w-0 flex-1">
          <Link href={`/customers/${r.customerId}`} className="block break-words text-[15px] font-semibold leading-snug hover:underline">{name}</Link>
          {r.mobile
            ? <a href={`tel:${r.mobile}`} className="mt-1 inline-flex items-center gap-1.5 text-sm tabular-nums text-muted-foreground hover:text-foreground"><Phone className="size-3.5" />{r.mobile}</a>
            : <p className="mt-1 text-sm text-muted-foreground">No mobile number yet</p>}
        </div>
      </div>
      <div className="mx-4 border-t pt-3">
        <p className="text-xs text-muted-foreground">Amount to receive</p>
        <p className="break-words text-2xl font-semibold leading-tight tabular-nums text-destructive">{formatINR(r.due)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{r.orders} open {r.orders === 1 ? "order" : "orders"} · Since {formatDate(r.oldest)}</p>
      </div>
      <div className="p-4 pt-3">
        <PermissionGate permission="payments.payment.create">
          <Button className="h-11 w-full text-[15px]" onClick={onPay}><Check /> Record payment</Button>
        </PermissionGate>
      </div>
    </article>
  );
}

/** Every party that still owes money, biggest balance first, with a one-click way to record what they paid. */
function OutstandingTab() {
  const list = useList<DueRow>("/payments/dues", { initialSort: "due" });
  const [paying, setPaying] = useState<{ customer: { id: string; name: string }; partyDue: number } | null>(null);
  const totalDue = typeof list.meta?.totalDue === "number" ? list.meta.totalDue : null;
  const columns = useMemo<AppColumn<DueRow>[]>(() => [
    {
      id: "actions", header: "",
      cell: ({ row }) => <Link href={`/customers/${row.original.customerId}`} aria-label={`Open ${row.original.customerName ?? "customer"}`} title="Open customer" className={iconBtn}><Eye className="size-4" /></Link>,
    },
    { accessorKey: "customerName", header: "Party", cell: ({ row }) => <Link href={`/customers/${row.original.customerId}`} className="block min-w-56 whitespace-normal break-words font-medium hover:underline">{row.original.customerName}</Link> },
    { accessorKey: "mobile", header: "Mobile", cell: ({ row }) => row.original.mobile ? <a href={`tel:${row.original.mobile}`} className="tabular-nums hover:underline">{row.original.mobile}</a> : <span className="text-muted-foreground">—</span> },
    { accessorKey: "orders", header: "Open orders", cell: ({ row }) => <span className="tabular-nums">{row.original.orders}</span> },
    { accessorKey: "oldest", header: "Since", cell: ({ row }) => formatDate(row.original.oldest) },
    { accessorKey: "due", header: "Amount to receive", cell: ({ row }) => <span className="font-semibold tabular-nums text-destructive">{formatINR(row.original.due)}</span> },
    {
      id: "cta", header: "",
      cell: ({ row }) => (
        <PermissionGate permission="payments.payment.create">
          <Button size="sm" onClick={() => setPaying({ customer: { id: row.original.customerId, name: row.original.customerName ?? "Customer" }, partyDue: row.original.due })}><Check /> Record payment</Button>
        </PermissionGate>
      ),
    },
  ], []);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <input type="search" value={list.searchInput} onChange={(e) => list.setSearchInput(e.target.value)} placeholder="Search party…" aria-label="Search party" className="h-9 w-full max-w-xs rounded-xl border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        {totalDue != null && <p className="text-sm text-muted-foreground">{list.total} {list.total === 1 ? "party" : "parties"} owe you <span className="font-semibold tabular-nums text-foreground">{formatINR(totalDue)}</span></p>}
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        renderCard={(r) => <DueCard r={r} onPay={() => setPaying({ customer: { id: r.customerId, name: r.customerName ?? "Customer" }, partyDue: r.due })} />}
        emptyTitle="Nobody owes you anything" emptyHint="Orders with money still due show up here, grouped by party." />
      {paying && <PaymentDialog customerId={paying.customer.id} customerName={paying.customer.name} partyDue={paying.partyDue} open onOpenChange={(o) => { if (!o) setPaying(null); }} onSaved={list.refetch} />}
    </>
  );
}

export function PaymentsPage({ initial }: { initial?: ListInitialData<Row> }) {
  const t0 = useSearchParams().get("tab");
  const initialTab = t0 === "expected" || t0 === "outstanding" ? t0 : "received";
  const [tab, setTab] = useState<"received" | "expected" | "outstanding">(initialTab);
  const tabs = [{ v: "received" as const, label: "Received" }, { v: "outstanding" as const, label: "To collect" }, { v: "expected" as const, label: "Expected" }];
  return (
    <>
      <PageHeader title="Payments" description="Money received, money still to collect from each party, and payments customers have promised. Each one is linked to its customer and order." />
      <div role="tablist" aria-label="Payments" className="mb-5 inline-flex max-w-full overflow-x-auto rounded-xl bg-muted p-1">
        {tabs.map((t) => (
          <button key={t.v} role="tab" type="button" aria-selected={tab === t.v} onClick={() => { if (t.v === tab) return; clearListParams(); writeUrlParams({ tab: t.v === "received" ? undefined : t.v }); setTab(t.v); }}
            className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors sm:px-4", tab === t.v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{t.label}</button>
        ))}
      </div>
      {tab === "received" ? <ReceivedTab initial={initial} /> : tab === "outstanding" ? <OutstandingTab /> : <ExpectedTab />}
    </>
  );
}
