"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { ActionDialog } from "@/components/common/action-dialog";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useNewFlag } from "@/hooks/use-new-flag";
import { EnquiryForm, type EditableEnquiry } from "./enquiry-form";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { sourceLabel } from "@/config/lead-sources";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface EnquiryRow {
  _id: string;
  enquiryNumber: string;
  customerName?: string;
  enquiryType: "B2B" | "B2C";
  source: string;
  sourceDetail?: string;
  status: string;
  assignedToName?: string;
  nextFollowUpAt?: string;
}

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";
// A converted or lost enquiry can no longer be edited (the API refuses it), so the pencil is hidden for those.
const LOCKED = ["converted", "lost"];

const baseColumns: AppColumn<EnquiryRow>[] = [
  { accessorKey: "enquiryNumber", header: "Enquiry", cell: ({ row }) => <span className="font-mono text-xs">{row.original.enquiryNumber}</span> },
  { accessorKey: "customerName", header: "Customer", cell: ({ row }) => <span className="font-medium">{row.original.customerName}</span> },
  { accessorKey: "enquiryType", header: "Type", cell: ({ row }) => <StatusBadge status={row.original.enquiryType} /> },
  { accessorKey: "source", header: "Source", cell: ({ row }) => <span>{sourceLabel(row.original.source, row.original.sourceDetail)}</span> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { accessorKey: "assignedToName", header: "Assigned to" },
  { accessorKey: "nextFollowUpAt", header: "Next follow-up", cell: ({ row }) => formatDateTime(row.original.nextFollowUpAt) },
];

const ALL = "all";
const STATUS_ITEMS = [ALL, "new", "contacted", "interested", "quotation_sent", "converted", "lost"].map((v) => ({ value: v, label: v === ALL ? "All statuses" : v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }));


/** Editing needs the full record (requirements are not in the list), so load it first. */
function EditEnquiry({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [e, setE] = useState<EditableEnquiry | null>(null);
  useEffect(() => {
    api<EditableEnquiry & { customer?: { name: string; companyName?: string } }>("GET", `/enquiries/${id}`)
      .then((r) => setE({ ...r.data, customerName: r.data.customer?.companyName || r.data.customer?.name }))
      .catch(() => { toast.error("Could not load the enquiry"); onClose(); });
  }, [id, onClose]);
  if (!e) return null;
  return <EnquiryForm open onOpenChange={(o) => { if (!o) onClose(); }} enquiry={e} onSaved={onSaved} />;
}

export function EnquiriesPage({ initial }: { initial?: ListInitialData<EnquiryRow> }) {
  const list = useList<EnquiryRow>("/enquiries", { initial });
  const can = useCan();
  const canEdit = can("enquiries.enquiry.update");
  const canDelete = can("enquiries.enquiry.delete");
  const [editId, setEditId] = useState<string | null>(null);
  const [del, setDel] = useState<EnquiryRow | null>(null);
  const columns = useMemo<AppColumn<EnquiryRow>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => (
        <div className="flex gap-0.5">
          <Link href={`/enquiries/${row.original._id}`} aria-label={`View ${row.original.enquiryNumber}`} title="View" className={iconBtn}><Eye className="size-4" /></Link>
          {canEdit && !LOCKED.includes(row.original.status) && <button type="button" aria-label={`Edit ${row.original.enquiryNumber}`} title="Edit" className={iconBtn} onClick={() => setEditId(row.original._id)}><Pencil className="size-4" /></button>}
          {canDelete && <button type="button" aria-label={`Delete ${row.original.enquiryNumber}`} title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={() => setDel(row.original)}><Trash2 className="size-4" /></button>}
        </div>
      ),
    },
    ...baseColumns,
  ], [canEdit, canDelete]);
  const [open, setOpen] = useState(useNewFlag());
  return (
    <>
      <PageHeader title="Enquiries" description="Every customer enquiry, who owns it, and what happens next."
        actions={<PermissionGate permission="enquiries.enquiry.create"><Button onClick={() => setOpen(true)}><Plus /> New enquiry</Button></PermissionGate>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search enquiry number" />
        <Select items={STATUS_ITEMS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUS_ITEMS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle="No enquiries yet" emptyHint="Create one when a customer calls or walks in." />
      <EnquiryForm open={open} onOpenChange={setOpen} />
      {editId && <EditEnquiry id={editId} onClose={() => setEditId(null)} onSaved={list.refetch} />}
      {del && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDel(null); }} destructive title={`Delete ${del.enquiryNumber}?`} confirmLabel="Delete enquiry"
          description={<>This removes the enquiry for {del.customerName} and its follow-ups. The customer stays. Use it only for an enquiry entered by mistake; if it already has a quotation, mark it Lost instead.</>}
          onConfirm={async () => { await api("DELETE", `/enquiries/${del._id}`); toast.success("Enquiry deleted"); list.refetch(); }} />
      )}
    </>
  );
}
