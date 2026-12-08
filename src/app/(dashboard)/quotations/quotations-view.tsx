"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, FileType2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { formatDate, formatINR } from "@/lib/format";

interface Row { _id: string; quotationNumber: string; customerSnapshot?: { name?: string; companyName?: string }; grandTotal: number; status: string; validUntil?: string; createdAt: string }

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

const columns: AppColumn<Row>[] = [
  {
    id: "actions", header: "Actions",
    cell: ({ row }) => (
      <div className="flex gap-0.5">
        <Link href={`/quotations/${row.original._id}`} aria-label={`View ${row.original.quotationNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link>
        {row.original.status === "draft" && <Link href={`/quotations/${row.original._id}/edit`} aria-label={`Edit ${row.original.quotationNumber}`} title="Edit" className={iconBtn}><Pencil className="size-4" /></Link>}
        <a href={`/api/v1/quotations/${row.original._id}/docx`} aria-label={`Download ${row.original.quotationNumber} as Word`} title="Download Word" className={iconBtn}><FileType2 className="size-4" /></a>
      </div>
    ),
  },
  { accessorKey: "quotationNumber", header: "Quotation", cell: ({ row }) => <span className="font-mono text-xs">{row.original.quotationNumber}</span> },
  { id: "customer", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.customerSnapshot?.companyName || row.original.customerSnapshot?.name}</span> },
  { accessorKey: "grandTotal", header: "Total", cell: ({ row }) => <span className="tabular-nums">{formatINR(row.original.grandTotal)}</span> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { accessorKey: "validUntil", header: "Valid until", cell: ({ row }) => formatDate(row.original.validUntil) },
  { accessorKey: "createdAt", header: "Created", cell: ({ row }) => formatDate(row.original.createdAt) },
];

const ALL = "all";
const STATUS = [ALL, "draft", "sent", "accepted", "rejected", "expired", "converted"].map((v) => ({ value: v, label: v === ALL ? "All statuses" : v.replace(/^\w/, (c) => c.toUpperCase()) }));

export function QuotationsPage({ initial }: { initial?: ListInitialData<Row> }) {
  const router = useRouter();
  const list = useList<Row>("/quotations", { initial });
  return (
    <>
      <PageHeader title="Quotations" description="Prices come from the product list; you can adjust them on each line."
        actions={<PermissionGate permission="quotations.quotation.create"><Button onClick={() => router.push("/quotations/new")}><Plus /> New quotation</Button></PermissionGate>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search number or customer" />
        <Select items={STATUS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No quotations yet" />
    </>
  );
}
