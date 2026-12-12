"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronDown, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { DirectDispatchDialog } from "@/components/sales/direct-dispatch-dialog";
import {
  DeleteDispatchDialog,
  DispatchStatusDialog,
  EditDispatchDialog,
  ReviewDialog,
  ShipDialog,
  canDeleteDispatch,
  canEditDispatch,
  type DispatchAction,
  type DispatchRecordLike,
} from "@/components/sales/dispatch-dialogs";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Row extends DispatchRecordLike {
  totalQuantity: number;
  createdAt: string;
  dispatchedAt?: string;
}

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40";
const danger = "text-destructive hover:bg-destructive/10 hover:text-destructive";

type StatusOption = { action: DispatchAction; label: string; perm: string; destructive?: boolean };
const OPT: Record<DispatchAction, StatusOption> = {
  submit: { action: "submit", label: "Submit for approval", perm: "dispatch.dispatch.create" },
  review: { action: "review", label: "Review & decide", perm: "dispatch.dispatch.approve" },
  pack: { action: "pack", label: "Mark packed", perm: "dispatch.dispatch.execute" },
  ship: { action: "ship", label: "Mark dispatched", perm: "dispatch.dispatch.execute" },
  deliver: { action: "deliver", label: "Mark delivered", perm: "dispatch.dispatch.execute" },
  fail: { action: "fail", label: "Delivery failed", perm: "dispatch.dispatch.execute", destructive: true },
  cancel: { action: "cancel", label: "Cancel dispatch", perm: "dispatch.dispatch.create", destructive: true },
};
const NEXT: Record<string, StatusOption[]> = {
  draft: [OPT.submit, OPT.cancel],
  pending_approval: [OPT.review, OPT.cancel],
  approved: [OPT.pack, OPT.cancel],
  packed: [OPT.ship, OPT.cancel],
  dispatched: [OPT.deliver, OPT.fail],
};

/** The status badge doubles as a quick status-update menu when the user holds permission for any next step. */
function StatusMenu({ row, onPick }: { row: Row; onPick: (action: DispatchAction) => void }) {
  const can = useCan();
  const options = (NEXT[row.status] ?? []).filter((o) => can(o.perm));
  const badge = <StatusBadge status={row.status} />;
  if (!options.length) return badge;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label={`Update status of ${row.dispatchNumber}`} title="Update status" className="inline-flex items-center gap-1 rounded-full pr-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" />}>
        {badge}<ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <DropdownMenuGroup><DropdownMenuLabel>Update status</DropdownMenuLabel></DropdownMenuGroup>
        <DropdownMenuSeparator />
        {options.map((o) => (
          <DropdownMenuItem key={o.action} className={cn(o.destructive && "text-destructive")} onClick={() => onPick(o.action)}>
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ALL = "all";
const STATUS = [ALL, "pending_approval", "approved", "packed", "dispatched", "delivered", "failed", "cancelled"].map((v) => ({ value: v, label: v === ALL ? "All statuses" : v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }));

export function DispatchesPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/dispatches", { initial });
  const router = useRouter();
  const can = useCan();
  const canModify = can("dispatch.dispatch.create");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [statusAct, setStatusAct] = useState<{ row: Row; action: DispatchAction } | null>(null);

  const columns = useMemo<AppColumn<Row>[]>(() => [
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const d = row.original;
        const editable = canEditDispatch(d.status);
        const deletable = canDeleteDispatch(d);
        return (
          <div className="flex gap-0.5">
            <Link href={`/dispatches/${d._id}`} aria-label={`View ${d.dispatchNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link>
            {canModify && (
              <button
                type="button"
                disabled={!editable}
                aria-label={`Edit ${d.dispatchNumber}`}
                title={editable ? "Edit" : "Closed dispatches can't be edited"}
                className={iconBtn}
                onClick={() => setEditing(d)}
              >
                <Pencil className="size-4" />
              </button>
            )}
            {canModify && (
              <button
                type="button"
                disabled={!deletable}
                aria-label={`Delete ${d.dispatchNumber}`}
                title={deletable ? "Delete" : "Sent or delivered order dispatches can't be deleted"}
                className={cn(iconBtn, deletable && danger)}
                onClick={() => setDeleting(d)}
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        );
      },
    },
    { accessorKey: "dispatchNumber", header: "Dispatch", cell: ({ row }) => <span className="font-mono text-xs">{row.original.dispatchNumber}</span> },
    { accessorKey: "orderNumber", header: "Order", cell: ({ row }) => row.original.orderNumber ?? <span className="text-xs text-muted-foreground">Direct</span> },
    { accessorKey: "customerName", header: "Party", cell: ({ row }) => <span className="font-medium">{row.original.customerName}</span> },
    { accessorKey: "packageCount", header: "Packages", cell: ({ row }) => <span className="tabular-nums">{row.original.packageCount || "—"}</span> },
    { accessorKey: "totalQuantity", header: "Pieces", cell: ({ row }) => <span className="tabular-nums">{row.original.totalQuantity || "—"}</span> },
    { accessorKey: "expectedDeliveryDate", header: "Deliver by", cell: ({ row }) => formatDate(row.original.expectedDeliveryDate) || "—" },
    { id: "courier", header: "Courier", cell: ({ row }) => [row.original.courier?.provider, row.original.courier?.trackingNumber].filter(Boolean).join(" · ") || "—" },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusMenu row={row.original} onPick={(action) => setStatusAct({ row: row.original, action })} /> },
    { accessorKey: "createdAt", header: "Created", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  ], [canModify]);

  return (
    <>
      <PageHeader title="Dispatches" description="Packages going out. Create one here for any party, or from the order it belongs to."
        actions={
          <PermissionGate permission="dispatch.dispatch.create">
            <Button onClick={() => setCreating(true)}><Plus className="size-4" /> New dispatch</Button>
          </PermissionGate>
        }
      />
      <div className="mb-4">
        <Select items={STATUS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No dispatches yet" />
      <DirectDispatchDialog open={creating} onOpenChange={setCreating} onSaved={(id) => router.push(`/dispatches/${id}`)} />
      {editing && <EditDispatchDialog dispatch={editing} onClose={() => setEditing(null)} onSaved={list.refetch} />}
      {deleting && <DeleteDispatchDialog dispatch={deleting} onClose={() => setDeleting(null)} onDeleted={list.refetch} />}
      {statusAct?.action === "review" && (
        <ReviewDialog
          id={statusAct.row._id}
          number={statusAct.row.dispatchNumber}
          orderNumber={statusAct.row.orderNumber}
          partyName={statusAct.row.partyName ?? statusAct.row.customerName}
          onClose={() => setStatusAct(null)}
          onDone={list.refetch}
        />
      )}
      {statusAct?.action === "ship" && (
        <ShipDialog dispatch={statusAct.row} onClose={() => setStatusAct(null)} onDone={list.refetch} />
      )}
      {statusAct && statusAct.action !== "review" && statusAct.action !== "ship" && (
        <DispatchStatusDialog
          dispatch={statusAct.row}
          action={statusAct.action}
          onClose={() => setStatusAct(null)}
          onDone={list.refetch}
        />
      )}
    </>
  );
}
