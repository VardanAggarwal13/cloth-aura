"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { formatDateTime } from "@/lib/format";
import { useNewFlag } from "@/hooks/use-new-flag";
import { SampleRequestDialog } from "./sample-dialogs";

interface Row { _id: string; requestNumber: string; customerName?: string; assignedToName?: string; status: string; responseDeadline?: string; isOverdue: boolean; products: { productName?: string }[] }

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

const columns: AppColumn<Row>[] = [
  { id: "actions", header: "Actions", cell: ({ row }) => <Link href={`/digital-samples/${row.original._id}`} aria-label={`View ${row.original.requestNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link> },
  { accessorKey: "requestNumber", header: "Request", cell: ({ row }) => <span className="font-mono text-xs">{row.original.requestNumber}</span> },
  { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.customerName}</span> },
  { id: "products", header: "Products", cell: ({ row }) => <span className="line-clamp-1 max-w-64 text-muted-foreground">{row.original.products.map((p) => p.productName).join(", ")}</span> },
  { accessorKey: "assignedToName", header: "Assigned to" },
  { accessorKey: "responseDeadline", header: "Respond by", cell: ({ row }) => <span className={row.original.isOverdue ? "font-medium text-destructive" : undefined}>{formatDateTime(row.original.responseDeadline)}{row.original.isOverdue && " · overdue"}</span> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

const ALL = "all";
const STATUS = [ALL, "requested", "preparing", "shared", "feedback_pending", "approved", "rejected", "closed"].map((v) => ({ value: v, label: v === ALL ? "All statuses" : v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }));

export function DigitalSamplesPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/digital-samples", { initial });
  const [open, setOpen] = useState(useNewFlag());
  return (
    <>
      <PageHeader title="Digital samples" description="Share product photos and videos with customers and track their feedback. No physical samples are sent."
        actions={<PermissionGate permission="digital_samples.request.manage"><Button onClick={() => setOpen(true)}><Plus /> New request</Button></PermissionGate>} />
      <div className="mb-4">
        <Select items={STATUS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No sample requests yet" />
      <SampleRequestDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
