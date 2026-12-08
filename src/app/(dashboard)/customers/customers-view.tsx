"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNewFlag } from "@/hooks/use-new-flag";
import { CustomerEdit, type EditableCustomer } from "./customer-edit";
import { CustomerForm } from "./customer-form";
import { DeleteCustomerDialog } from "./customer-delete";

interface CustomerRow {
  _id: string;
  customerCode: string;
  name: string;
  companyName?: string;
  customerType: "B2B" | "B2C";
  mobile: string;
  status: string;
  assignedToName?: string;
  createdAt: string;
}

const baseColumns: AppColumn<CustomerRow>[] = [
  { accessorKey: "customerCode", header: "Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.customerCode}</span> },
  {
    accessorKey: "name",
    header: "Customer",
    cell: ({ row }) => (
      <div className="min-w-0">
        <div className="font-medium">{row.original.name}</div>
        {row.original.companyName && row.original.companyName !== row.original.name && (
          <div className="text-xs text-muted-foreground">{row.original.companyName}</div>
        )}
      </div>
    ),
  },
  { accessorKey: "customerType", header: "Type", cell: ({ row }) => <StatusBadge status={row.original.customerType} /> },
  { accessorKey: "mobile", header: "Mobile", cell: ({ row }) => row.original.mobile ? <a href={`tel:${row.original.mobile}`} className="tabular-nums hover:underline">{row.original.mobile}</a> : <span className="text-muted-foreground">—</span> },
  { accessorKey: "assignedToName", header: "Assigned to", cell: ({ row }) => row.original.assignedToName ?? <span className="text-muted-foreground">Unassigned</span> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  { accessorKey: "createdAt", header: "Added", cell: ({ row }) => formatDate(row.original.createdAt) },
];

/** Row actions (first column): View, Edit, Delete. Rows themselves are not clickable; every action is an explicit icon. */
function actionsColumn(a: { canEdit: boolean; canDelete: boolean; onEdit: (id: string) => void; onDelete: (c: CustomerRow) => void }): AppColumn<CustomerRow> {
  return {
    id: "actions",
    header: "Actions",
    cell: ({ row }) => {
      const c = row.original;
      const name = c.companyName || c.name;
      return (
        <div className="flex justify-start gap-0.5">
          <Link href={`/customers/${c._id}`} title="View customer" aria-label={`View ${name}`} className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}><Eye /></Link>
          {a.canEdit && <Button variant="ghost" size="icon-sm" title="Edit customer" aria-label={`Edit ${name}`} onClick={(e) => { e.stopPropagation(); a.onEdit(c._id); }}><Pencil /></Button>}
          {a.canDelete && <Button variant="ghost" size="icon-sm" title="Delete customer" aria-label={`Delete ${name}`} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={(e) => { e.stopPropagation(); a.onDelete(c); }}><Trash2 /></Button>}
        </div>
      );
    },
  };
}

/** Loads the full customer record (the list only holds a summary), then shows the same edit panel as the customer page. */
function EditFromList({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { data, error } = useFetch<EditableCustomer>(`/customers/${id}`);
  useEffect(() => {
    if (error) { toast.error(error); onClose(); }
  }, [error, onClose]);
  if (!data) return null;
  return <CustomerEdit key={id} customer={data} open onOpenChange={(o) => { if (!o) onClose(); }} onSaved={onSaved} />;
}

const ALL = "all";
const TYPE_ITEMS = [{ value: ALL, label: "All types" }, { value: "B2B", label: "B2B" }, { value: "B2C", label: "B2C" }];
const STATUS_ITEMS = [{ value: ALL, label: "All statuses" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "blocked", label: "Blocked" }];

export function CustomersPage({ initial }: { initial?: ListInitialData<CustomerRow> }) {
  const list = useList<CustomerRow>("/customers", { initial });
  const [open, setOpen] = useState(useNewFlag());
  const can = useCan();
  const canEdit = can("customers.customer.update");
  const canDelete = can("customers.customer.delete");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CustomerRow | null>(null);
  const columns = useMemo(
    () => [actionsColumn({ canEdit, canDelete, onEdit: setEditingId, onDelete: setDeleting }), ...baseColumns],
    [canEdit, canDelete],
  );

  return (
    <>
      <PageHeader
        title="Customers"
        description="B2B and B2C customers you have access to."
        actions={
          <PermissionGate permission="customers.customer.create">
            <Button onClick={() => setOpen(true)}>
              <Plus /> New customer
            </Button>
          </PermissionGate>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search name, code or mobile" />
        <Select items={TYPE_ITEMS} value={list.filters.customerType ?? ALL} onValueChange={(v) => list.setFilter("customerType", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Customer type" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All types</SelectItem>
            <SelectItem value="B2B">B2B</SelectItem>
            <SelectItem value="B2C">B2C</SelectItem>
          </SelectContent>
        </Select>
        <Select items={STATUS_ITEMS} value={list.filters.status ?? ALL} onValueChange={(v) => list.setFilter("status", v === ALL ? undefined : (v as string))}>
          <SelectTrigger aria-label="Status" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
            <SelectItem value="blocked">Blocked</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.refetch}
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle={list.searchInput || Object.values(list.filters).some(Boolean) ? "No customers match your filters" : "No customers yet"}
        emptyHint="Customers assigned to you or created by you appear here, depending on your access."
      />
      <CustomerForm open={open} onOpenChange={setOpen} onSaved={list.refetch} />
      {editingId && <EditFromList id={editingId} onClose={() => setEditingId(null)} onSaved={list.refetch} />}
      {deleting && <DeleteCustomerDialog customer={deleting} onClose={() => setDeleting(null)} onDone={list.refetch} />}
    </>
  );
}
