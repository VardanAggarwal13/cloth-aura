"use client";

import Link from "next/link";
import { Eye } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { formatDateTime } from "@/lib/format";

interface Row { _id: string; dispatchNumber: string; orderNumber?: string; customerName?: string; totalQuantity: number; status: string; courier?: { provider?: string; trackingNumber?: string }; createdAt: string; dispatchedAt?: string }

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

const columns: AppColumn<Row>[] = [
  { id: "actions", header: "Actions", cell: ({ row }) => <Link href={`/dispatches/${row.original._id}`} aria-label={`View ${row.original.dispatchNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link> },
  { accessorKey: "dispatchNumber", header: "Dispatch", cell: ({ row }) => <span className="font-mono text-xs">{row.original.dispatchNumber}</span> },
  { accessorKey: "orderNumber", header: "Order" },
  { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.customerName}</span> },
  { accessorKey: "totalQuantity", header: "Pieces", cell: ({ row }) => <span className="tabular-nums">{row.original.totalQuantity}</span> },
  { id: "courier", header: "Courier", cell: ({ row }) => [row.original.courier?.provider, row.original.courier?.trackingNumber].filter(Boolean).join(" · ") || "—" },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { accessorKey: "createdAt", header: "Created", cell: ({ row }) => formatDateTime(row.original.createdAt) },
];

const ALL = "all";
const STATUS = [ALL, "pending_approval", "approved", "packed", "dispatched", "delivered", "failed", "cancelled"].map((v) => ({ value: v, label: v === ALL ? "All statuses" : v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }));

export function DispatchesPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/dispatches", { initial });
  return (
    <>
      <PageHeader title="Dispatches" description="Partial and complete shipments. Create a dispatch from the order it belongs to." />
      <div className="mb-4">
        <Select items={STATUS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No dispatches yet" />
    </>
  );
}
