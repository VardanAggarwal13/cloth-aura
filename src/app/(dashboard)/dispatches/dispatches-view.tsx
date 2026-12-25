"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { DirectDispatchDialog } from "@/components/sales/direct-dispatch-dialog";
import {
  DeleteDispatchDialog,
  DispatchBadge,
  EditDispatchDialog,
  MarkDoneDialog,
  canDeleteDispatch,
  canEditDispatch,
  isDispatchOpen,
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

const ALL = "all";
const STATUS = [{ value: ALL, label: "All" }, { value: "open", label: "Pending" }, { value: "delivered", label: "Done" }];

export function DispatchesPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/dispatches", { initial });
  const router = useRouter();
  const can = useCan();
  const canModify = can("dispatch.dispatch.create");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [finishing, setFinishing] = useState<Row | null>(null);
  const canExecute = can("dispatch.dispatch.execute");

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
    { accessorKey: "status", header: "Status", cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <DispatchBadge status={row.original.status} />
        {canExecute && isDispatchOpen(row.original.status) && <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={() => setFinishing(row.original)}>Mark done</Button>}
      </div>
    ) },
    { accessorKey: "createdAt", header: "Created", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  ], [canModify, canExecute]);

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
      {finishing && <MarkDoneDialog dispatch={finishing} onClose={() => setFinishing(null)} onDone={list.refetch} />}
    </>
  );
}
