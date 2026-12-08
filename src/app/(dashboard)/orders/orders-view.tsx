"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionDialog } from "@/components/common/action-dialog";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { api } from "@/lib/api/client";
import { formatDate, formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Row {
  _id: string; orderNumber: string; customerType: "B2B" | "B2C"; customerSnapshot?: { name?: string; companyName?: string };
  grandTotal: number; outstandingAmount: number; status: string; paymentStatus: string; assignedToName?: string; createdAt: string;
}

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40";
const danger = "text-destructive hover:bg-destructive/10 hover:text-destructive";
/** "Ready for dispatch" is what the team calls "Packed". */
const LABEL: Record<string, string> = { ready_for_dispatch: "Packed" };
const pretty = (s: string) => LABEL[s] ?? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

type Change = { key: string; label: string; perm: string; endpoint: "confirm" | "hold" | "resume" | "cancel" | "complete" | "status"; status?: string; reason?: string; destructive?: boolean };
const C = {
  confirm: { key: "confirm", label: "Confirm order", perm: "orders.order.confirm", endpoint: "confirm" },
  processing: { key: "processing", label: "Processing", perm: "orders.order.update", endpoint: "status", status: "processing" },
  packed: { key: "packed", label: "Packed (ready for dispatch)", perm: "orders.order.update", endpoint: "status", status: "ready_for_dispatch" },
  dispatched: { key: "dispatched", label: "Dispatched", perm: "orders.order.update", endpoint: "status", status: "dispatched" },
  delivered: { key: "delivered", label: "Delivered", perm: "orders.order.update", endpoint: "status", status: "delivered" },
  complete: { key: "complete", label: "Completed", perm: "orders.order.complete", endpoint: "complete" },
  hold: { key: "hold", label: "Put on hold", perm: "orders.order.hold", endpoint: "hold", reason: "Reason for the hold" },
  resume: { key: "resume", label: "Resume order", perm: "orders.order.hold", endpoint: "resume" },
  cancel: { key: "cancel", label: "Cancel order", perm: "orders.order.cancel", endpoint: "cancel", reason: "Why is it being cancelled?", destructive: true },
} satisfies Record<string, Change>;
/** What each status can move to. Mirrors the server's lifecycle; the server still decides. */
const NEXT: Record<string, Change[]> = {
  draft: [C.confirm, C.cancel],
  pending_confirmation: [C.confirm, C.hold, C.cancel],
  confirmed: [C.processing, C.packed, C.dispatched, C.hold, C.cancel],
  processing: [C.packed, C.dispatched, C.hold, C.cancel],
  ready_for_dispatch: [C.dispatched, C.hold, C.cancel],
  partially_dispatched: [C.processing, C.dispatched, C.delivered, C.hold],
  dispatched: [C.delivered, C.processing],
  delivered: [C.complete],
  on_hold: [C.resume, C.cancel],
};

/** The status badge doubles as the "change status" button. */
function StatusMenu({ row, onPick }: { row: Row; onPick: (c: Change) => void }) {
  const can = useCan();
  const options = (NEXT[row.status] ?? []).filter((o) => can(o.perm));
  const badge = <StatusBadge status={row.status} label={LABEL[row.status]} />;
  if (!options.length) return badge;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label={`Change status of ${row.orderNumber}`} title="Change status" className="inline-flex items-center gap-1 rounded-full pr-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" />}>
        {badge}<ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuGroup><DropdownMenuLabel>Change status to</DropdownMenuLabel></DropdownMenuGroup>
        <DropdownMenuSeparator />
        {options.map((o) => <DropdownMenuItem key={o.key} className={cn(o.destructive && "text-destructive")} onClick={() => onPick(o)}>{o.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ALL = "all";
const mk = (all: string, vals: string[]) => [ALL, ...vals].map((v) => ({ value: v, label: v === ALL ? all : pretty(v) }));
const STATUS = mk("All statuses", ["draft", "confirmed", "processing", "ready_for_dispatch", "partially_dispatched", "dispatched", "delivered", "completed", "on_hold", "cancelled"]);
const PAY = mk("Any payment", ["unpaid", "partially_paid", "paid", "refunded"]);

export function OrdersPage({ initial }: { initial?: ListInitialData<Row> }) {
  const router = useRouter();
  const can = useCan();
  const list = useList<Row>("/orders", { initial });
  const [change, setChange] = useState<{ row: Row; to: Change } | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const canEdit = can("orders.order.update");
  const canDelete = can("orders.order.cancel");

  const columns = useMemo<AppColumn<Row>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => {
        const o = row.original;
        const draft = o.status === "draft";
        return (
          <div className="flex gap-0.5">
            <Link href={`/orders/${o._id}`} aria-label={`View ${o.orderNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link>
            {canEdit && <button type="button" disabled={!draft} aria-label={`Edit ${o.orderNumber}`} title={draft ? "Edit" : "Only draft orders can be edited"} className={iconBtn} onClick={() => router.push(`/orders/${o._id}/edit`)}><Pencil className="size-4" /></button>}
            {canDelete && <button type="button" disabled={!draft} aria-label={`Delete ${o.orderNumber}`} title={draft ? "Delete" : "Only draft orders can be deleted. Use the status menu to cancel."} className={cn(iconBtn, draft && danger)} onClick={() => setDel(o)}><Trash2 className="size-4" /></button>}
          </div>
        );
      },
    },
    { accessorKey: "orderNumber", header: "Order", cell: ({ row }) => <span className="font-mono text-xs">{row.original.orderNumber}</span> },
    { id: "customer", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.customerSnapshot?.companyName || row.original.customerSnapshot?.name}</span> },
    { accessorKey: "customerType", header: "Type", cell: ({ row }) => <StatusBadge status={row.original.customerType} /> },
    { accessorKey: "grandTotal", header: "Amount", cell: ({ row }) => <span className="tabular-nums">{formatINR(row.original.grandTotal)}</span> },
    { accessorKey: "paymentStatus", header: "Payment", cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusMenu row={row.original} onPick={(to) => setChange({ row: row.original, to })} /> },
    { accessorKey: "assignedToName", header: "Owner" },
    { accessorKey: "createdAt", header: "Created", cell: ({ row }) => formatDate(row.original.createdAt) },
  ], [canEdit, canDelete, router]);

  async function applyChange(reason: string) {
    if (!change) return;
    const { row, to } = change;
    await api("POST", `/orders/${row._id}/${to.endpoint}`, to.endpoint === "status" ? { status: to.status } : to.reason ? { reason } : undefined, to.endpoint === "confirm" ? { headers: { "Idempotency-Key": `confirm-${row._id}` } } : undefined);
    toast.success(`${row.orderNumber}: ${to.endpoint === "status" ? pretty(to.status!) : to.label}`);
    list.refetch();
  }

  return (
    <>
      <PageHeader title="Orders" description="B2B and B2C orders in one place. Use the status badge to move an order along."
        actions={<PermissionGate permission="orders.order.create"><Button onClick={() => router.push("/orders/new")}><Plus /> New order</Button></PermissionGate>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search order or customer" />
        <Select items={STATUS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select items={PAY} value={list.filters.paymentStatus ?? ALL} onValueChange={(v) => list.setFilter("paymentStatus", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Payment status" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{PAY.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No orders yet" emptyHint="Orders come from accepted quotations or can be created directly." />

      {change && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setChange(null); }} destructive={change.to.destructive} title={`${change.row.orderNumber}: ${change.to.label}`}
          description={change.to.endpoint === "status" ? `Changes the status from "${pretty(change.row.status)}" to "${pretty(change.to.status!)}". It is recorded in the order history.` : `Current status: ${pretty(change.row.status)}.`}
          confirmLabel={change.to.label} reasonLabel={change.to.reason} onConfirm={applyChange} />
      )}
      {del && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDel(null); }} destructive title={`Delete draft ${del.orderNumber}?`} description="The draft is removed from the list. A copy is kept in the audit log." confirmLabel="Delete draft" reasonLabel="Reason for deleting"
          onConfirm={async (reason) => { await api("DELETE", `/orders/${del._id}?reason=${encodeURIComponent(reason)}`); toast.success("Draft deleted"); list.refetch(); }} />
      )}
    </>
  );
}
