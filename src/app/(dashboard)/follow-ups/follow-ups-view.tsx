"use client";

import Link from "next/link";
import { useState } from "react";
import { AlarmClock, CalendarCheck, CalendarX2, Check, ChevronLeft, CircleCheck, ChevronRight, Eye, IndianRupee, MessageSquareText, Pencil, Plus, ShoppingBag, Trash2, TriangleAlert, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionDialog } from "@/components/common/action-dialog";
import { FilterTile as Tile } from "@/components/common/filter-tile";
import { PageHeader } from "@/components/common/page-header";
import { ViewDialog } from "@/components/common/view-dialog";
import { PromiseDialog } from "@/components/sales/promise-dialog";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/config/payment-methods";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { useReceivePromise } from "@/components/sales/receive-promise";
import { useNewFlag } from "@/hooks/use-new-flag";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { api } from "@/lib/api/client";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CompleteFollowUpDialog, EditFollowUpDialog, FollowUpDialog, PURPOSES } from "./follow-up-dialogs";

interface Row {
  _id: string;
  customerId: string;
  customerName?: string;
  enquiryId?: string;
  assignedToName?: string;
  scheduledAt: string;
  status: string;
  purpose?: string;
  purposeDetail?: string;
  promisedAmount?: number;
  orderId?: string;
  orderNumber?: string;
  expectedMethod?: string;
  dateOnly?: boolean;
  notes?: string;
  result?: string;
  expectedDate?: string;
  isOverdue: boolean;
}

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

interface Counts { open: number; dueToday: number; overdue: number; completed: number; byPurpose: Record<"payment" | "enquiry" | "order" | "other", { n: number; amount: number }> }

const VIEWS = [
  { value: "open", label: "To do" },
  { value: "today", label: "Due today" },
  { value: "overdue", label: "Overdue" },
  { value: "done", label: "Completed" },
  { value: "all", label: "All" },
];

const ist = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** Whole calendar days (Indian time) between the due day and today. */
const daysLate = (iso: string) => Math.round((Date.parse(`${ist(new Date())}T00:00:00Z`) - Date.parse(`${ist(new Date(iso))}T00:00:00Z`)) / 86_400_000);

const PURPOSE_ICON: Record<string, React.ReactNode> = {
  payment: <IndianRupee className="size-5" />,
  enquiry: <MessageSquareText className="size-5" />,
  order: <ShoppingBag className="size-5" />,
};

const purposeLabel = (r: Row) => (r.purpose === "other" ? r.purposeDetail || "Follow-up" : PURPOSES.find((p) => p.value === r.purpose)?.label ?? "Follow-up");

function TypeChip({ label, n, extra, active, onClick }: { label: string; n?: number; extra?: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground")}>
      {label}
      {n != null && <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", active ? "bg-primary-foreground/20" : "bg-muted text-foreground")}>{n}</span>}
      {extra && <span className={cn("text-xs tabular-nums", active ? "opacity-90" : "text-emerald-700")}>{extra}</span>}
    </button>
  );
}

function FollowUpCard({ r, canUpdate, onReceive, onDone, onView, onEdit, onDelete }: { r: Row; canUpdate: boolean; onReceive: () => void; onDone: () => void; onView: () => void; onEdit: () => void; onDelete: () => void }) {
  const pending = r.status === "pending";
  const late = r.isOverdue ? daysLate(r.scheduledAt) : 0;
  const text = r.status === "completed" && r.result ? r.result : r.notes;
  const isPayment = r.purpose === "payment";
  return (
    <li className="relative flex flex-col gap-3 overflow-hidden rounded-2xl border bg-card p-4 pl-5 shadow-[0_1px_4px_rgb(80_60_160/0.06)] transition-shadow hover:shadow-[0_4px_16px_rgb(80_60_160/0.10)] sm:flex-row sm:items-center sm:gap-4">
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1.5", !pending ? "bg-muted" : r.isOverdue ? "bg-red-500" : "bg-primary/60")} />
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", isPayment ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40" : "bg-primary/10 text-primary")}>
        {PURPOSE_ICON[r.purpose ?? ""] ?? <CalendarCheck className="size-5" />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={r.enquiryId ? `/enquiries/${r.enquiryId}` : `/customers/${r.customerId}`} className="truncate text-base font-semibold hover:text-primary hover:underline">{r.customerName}</Link>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{purposeLabel(r)}</span>
          {isPayment && r.promisedAmount ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{formatINR(r.promisedAmount)}</span> : null}
          {isPayment && (r.orderId
            ? <Link href={`/orders/${r.orderId}`} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary hover:underline">{r.orderNumber ?? "Order"}</Link>
            : <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground">No order</span>)}
        </div>
        {text && <p title={text} className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{text}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className={cn("inline-flex items-center gap-1.5 font-medium", r.isOverdue ? "text-destructive" : "text-foreground")}>
            {r.isOverdue ? <CalendarX2 className="size-3.5" /> : <AlarmClock className="size-3.5 text-muted-foreground" />}
            {r.dateOnly ? formatDate(r.scheduledAt) : formatDateTime(r.scheduledAt)}
            {r.isOverdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">{late > 0 ? `${late} day${late === 1 ? "" : "s"} overdue` : "Overdue today"}</span>}
          </span>
          {r.assignedToName && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><UserRound className="size-3.5" />{r.assignedToName}</span>}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t pt-3 sm:min-w-44 sm:flex-col sm:items-end sm:justify-center sm:gap-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <StatusBadge status={r.isOverdue ? "overdue" : r.status} />
        <div className="flex items-center gap-0.5">
          <button type="button" aria-label="View details" title="View details" className={iconBtn} onClick={onView}><Eye className="size-4" /></button>
          {canUpdate && pending && <button type="button" aria-label="Edit" title="Edit" className={iconBtn} onClick={onEdit}><Pencil className="size-4" /></button>}
          {canUpdate && <button type="button" aria-label="Delete" title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={onDelete}><Trash2 className="size-4" /></button>}
        </div>
        {canUpdate && pending && <Button size="sm" onClick={isPayment ? onReceive : onDone}><Check /> {isPayment ? "Received" : "Done"}</Button>}
      </div>
    </li>
  );
}

export function FollowUpsPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/follow-ups", { initialSort: "scheduledAt", initial, initialFilters: { view: "open" } });
  const can = useCan();
  const canUpdate = can("enquiries.enquiry.update");
  const [completing, setCompleting] = useState<string | null>(null);
  const [creating, setCreating] = useState(useNewFlag());
  const [seen, setSeen] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const { setFilter, refetch } = list;
  // Payment promises are closed by recording the money (same flow as Payments > Expected), so both pages always agree.
  const receive = useReceivePromise(refetch);
  const view = list.filters.view ?? "open";
  const counts = (list.meta?.counts ?? {}) as Partial<Counts>;
  const byPurpose = counts.byPurpose;
  const countOf = (v: string) => (v === "open" ? counts.open : v === "today" ? counts.dueToday : v === "overdue" ? counts.overdue : v === "done" ? counts.completed : undefined) ?? 0;
  const purpose = list.filters.purpose ?? "";

  const from = list.total === 0 ? 0 : (list.page - 1) * 20 + 1;
  const to = Math.min(list.page * 20, list.total);

  return (
    <>
      <PageHeader title="Follow-ups" description="Calls to make and payments to chase, in the order they are due."
        actions={<PermissionGate permission="enquiries.enquiry.create"><Button onClick={() => setCreating(true)}><Plus /> New follow-up</Button></PermissionGate>} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="To do" value={counts.open} hint="Waiting for action" icon={<CalendarCheck className="size-5" />} tone="primary" active={view === "open"} onClick={() => setFilter("view", "open")} />
        <Tile label="Due today" value={counts.dueToday} hint="Still ahead today" icon={<AlarmClock className="size-5" />} tone="amber" active={view === "today"} onClick={() => setFilter("view", "today")} />
        <Tile label="Overdue" value={counts.overdue} hint="Past their time" icon={<TriangleAlert className="size-5" />} tone="red" active={view === "overdue"} onClick={() => setFilter("view", "overdue")} />
        <Tile label="Completed" value={counts.completed} hint="Done so far" icon={<CircleCheck className="size-5" />} tone="green" active={view === "done"} onClick={() => setFilter("view", "done")} />
      </div>

      {byPurpose && (
        <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Filter by type">
          <span className="mr-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Type</span>
          <TypeChip label="All" active={!purpose} onClick={() => setFilter("purpose", undefined)} />
          <TypeChip label="Payments" n={byPurpose.payment.n} extra={byPurpose.payment.amount ? formatINR(byPurpose.payment.amount) : undefined} active={purpose === "payment"} onClick={() => setFilter("purpose", "payment")} />
          <TypeChip label="Enquiries" n={byPurpose.enquiry.n} active={purpose === "enquiry"} onClick={() => setFilter("purpose", "enquiry")} />
          <TypeChip label="Orders" n={byPurpose.order.n} active={purpose === "order"} onClick={() => setFilter("purpose", "order")} />
          <TypeChip label="Other" n={byPurpose.other.n} active={purpose === "other"} onClick={() => setFilter("purpose", "other")} />
        </div>
      )}

      <div role="tablist" aria-label="Show" className="mb-5 flex max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1 [scrollbar-width:none] sm:w-fit">
        {VIEWS.map((v) => {
          const n = v.value === "today" || v.value === "overdue" ? countOf(v.value) : 0;
          return (
            <button key={v.value} role="tab" type="button" aria-selected={view === v.value} onClick={() => setFilter("view", v.value)}
              className={cn("flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-medium transition-colors", view === v.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {v.label}
              {n > 0 && <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", v.value === "overdue" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700")}>{n}</span>}
            </button>
          );
        })}
      </div>

      {list.error ? (
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm">
          <p className="mb-3 text-destructive">{list.error}</p>
          <Button variant="outline" size="sm" onClick={refetch}>Try again</Button>
        </div>
      ) : list.loading && list.rows.length === 0 ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      ) : list.rows.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-3xl border border-dashed bg-card px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><CalendarCheck className="size-7" /></span>
          <h2 className="text-base font-semibold">Nothing here</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{view === "open" ? "You are all caught up. Use “New follow-up” to note a promise a customer made, for example a payment date." : "No follow-ups match this view."}</p>
        </div>
      ) : (
        <>
          <ul className={cn("grid gap-3", list.loading && "opacity-60 transition-opacity")}>
            {list.rows.map((r) => (
              <FollowUpCard key={r._id} r={r} canUpdate={canUpdate}
                onReceive={() => receive.start(r)} onDone={() => setCompleting(r._id)} onView={() => setSeen(r)} onEdit={() => setEditing(r)} onDelete={() => setDeleting(r)} />
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>{from}–{to} of {list.total}</span>
            {list.totalPages > 1 && (
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={list.page <= 1 || list.loading} onClick={() => list.setPage(list.page - 1)}><ChevronLeft /></Button>
                <span className="px-2 tabular-nums">{list.page} / {list.totalPages}</span>
                <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={list.page >= list.totalPages || list.loading} onClick={() => list.setPage(list.page + 1)}><ChevronRight /></Button>
              </div>
            )}
          </div>
        </>
      )}

      {completing && <CompleteFollowUpDialog open onOpenChange={(o) => { if (!o) setCompleting(null); }} followUpId={completing} onSaved={list.refetch} />}
      {receive.node}
      {seen && (
        <ViewDialog onClose={() => setSeen(null)} title={seen.purpose === "payment" ? "Payment promise" : purposeLabel(seen)} subtitle={seen.customerName}
          status={seen.isOverdue ? "overdue" : seen.status} amountLabel={seen.purpose === "payment" ? "Amount promised" : "Follow-up"}
          amount={seen.purpose === "payment" ? (seen.promisedAmount ? formatINR(seen.promisedAmount) : undefined) : (seen.dateOnly ? formatDate(seen.scheduledAt) : formatDateTime(seen.scheduledAt))}
          note={seen.notes} noteLabel="What the customer said"
          facts={[
            { label: "Customer", value: seen.customerName },
            { label: "About", value: purposeLabel(seen) },
            { label: "Due", value: seen.dateOnly ? formatDate(seen.scheduledAt) : formatDateTime(seen.scheduledAt) },
            { label: "Assigned to", value: seen.assignedToName },
            ...(seen.purpose === "payment" ? [
              { label: "Order", value: seen.orderNumber ?? "Not linked" },
              { label: "Method", value: seen.expectedMethod ? PAYMENT_METHOD_LABEL[seen.expectedMethod as PaymentMethod] ?? seen.expectedMethod : undefined },
            ] : []),
            { label: "Outcome", value: seen.result },
          ]}
          links={[{ href: seen.enquiryId ? `/enquiries/${seen.enquiryId}` : `/customers/${seen.customerId}`, label: seen.enquiryId ? "Open enquiry" : "Open customer" }, ...(seen.orderId ? [{ href: `/orders/${seen.orderId}`, label: "Open order" }] : [])]} />
      )}
      {editing && (editing.purpose === "payment"
        ? <PromiseDialog open promise={{ ...editing, expectedDate: editing.expectedDate ?? editing.scheduledAt }} onOpenChange={(o) => { if (!o) setEditing(null); }} onSaved={refetch} />
        : <EditFollowUpDialog followUp={editing} onClose={() => setEditing(null)} onSaved={refetch} />)}
      {deleting && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDeleting(null); }} destructive title="Delete this follow-up?" confirmLabel="Delete"
          description={<>This removes the follow-up for {deleting.customerName}{deleting.promisedAmount ? ` (${formatINR(deleting.promisedAmount)})` : ""}. Payments already recorded are not affected.</>}
          onConfirm={async () => { await api("DELETE", `/follow-ups/${deleting._id}`); toast.success("Follow-up deleted"); refetch(); }} />
      )}
      <FollowUpDialog open={creating} onOpenChange={setCreating} onSaved={list.refetch} />
    </>
  );
}
