"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Eye, Loader2, Package, Pencil, Plus, Tags, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { ProductForm, type Category, type FullProduct } from "./product-form";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { ActionDialog } from "@/components/common/action-dialog";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { api } from "@/lib/api/client";
import { formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";

interface ProductRow {
  _id: string;
  productCode: string;
  name: string;
  categoryName?: string;
  basePrice: number;
  defaultUnit: string;
  moq?: number | null;
  status: string;
  thumbnail?: string;
}
interface Media { url: string; publicId: string; alt?: string }
interface DetailProduct extends FullProduct { productCode: string; description?: string; hasVariants: boolean; images: Media[]; videos: Media[]; variants?: unknown[] }

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

const baseColumns: AppColumn<ProductRow>[] = [
  { accessorKey: "productCode", header: "Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.productCode}</span> },
  { accessorKey: "name", header: "Product", cell: ({ row }) => (
    <span className="flex items-center gap-3">
      {row.original.thumbnail
        ? <Image src={row.original.thumbnail} alt="" width={40} height={40} className="size-10 shrink-0 rounded-lg border object-cover" />
        : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Package className="size-4" /></span>}
      <span className="min-w-0 break-words font-medium">{row.original.name}</span>
    </span>
  ) },
  { accessorKey: "categoryName", header: "Category" },
  { accessorKey: "basePrice", header: "Default price", cell: ({ row }) => <span className="tabular-nums">{formatINR(row.original.basePrice)} / {row.original.defaultUnit}</span> },
  { accessorKey: "moq", header: "MOQ", cell: ({ row }) => row.original.moq ?? <span className="text-muted-foreground">—</span> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

/** Read-only summary of one product. Variants and media are managed on the product's own page (linked at the bottom). */
function ProductViewDialog({ row, onClose }: { row: ProductRow; onClose: () => void }) {
  const [p, setP] = useState<DetailProduct | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<DetailProduct>("GET", `/products/${row._id}`).then((r) => setP(r.data)).catch(() => setFailed(true));
  }, [row._id]);

  const gst = p?.taxRate ?? 0;
  const withGst = p ? Math.round(p.basePrice * (1 + gst / 100)) : null;
  const cover = p?.images?.[0];
  const facts: { label: string; value: React.ReactNode }[] = [
    { label: "Category", value: row.categoryName },
    { label: "Sold per", value: p?.defaultUnit ?? row.defaultUnit },
    { label: "GST", value: p ? `${gst}%` : undefined },
    { label: "Minimum order", value: p ? (p.moq ?? "Not set") : undefined },
    { label: "Variants", value: p ? (p.variants?.length ? `${p.variants.length}` : "None") : undefined },
    { label: "Photos & videos", value: p ? `${p.images.length} photo${p.images.length === 1 ? "" : "s"}, ${p.videos.length} video${p.videos.length === 1 ? "" : "s"}` : undefined },
  ];
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-3"><DialogTitle>{row.name}</DialogTitle><StatusBadge status={row.status} /></div>
          <DialogDescription className="font-mono text-xs">{row.productCode}</DialogDescription>
        </DialogHeader>
        {failed ? <p role="alert" className="text-sm text-destructive">Could not load this product. Close and try again.</p> : (
          <div className="grid max-h-[65vh] gap-4 overflow-y-auto">
            <div className="flex items-center gap-4 rounded-2xl bg-primary/5 p-4">
              {cover
                ? <Image src={cover.url} alt={cover.alt ?? row.name} width={80} height={80} className="size-20 shrink-0 rounded-xl border object-cover" />
                : <span className="grid size-20 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Package className="size-7" /></span>}
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Default price</p>
                <p className="text-2xl font-bold tabular-nums text-primary">{formatINR(row.basePrice)} <span className="text-sm font-normal text-muted-foreground">/ {row.defaultUnit}</span></p>
                {withGst != null && <p className="text-xs text-muted-foreground">{formatINR(withGst)} with {gst}% GST</p>}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
              {facts.map((x) => (
                <div key={x.label} className="min-w-0"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className="mt-0.5 break-words text-sm font-medium">{x.value ?? <span className="text-muted-foreground">…</span>}</dd></div>
              ))}
            </dl>
            {p?.description && (
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Description</p>
                <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl border bg-muted/30 p-3 text-sm leading-relaxed">{p.description}</p>
              </div>
            )}
            {!!p?.images.length && (
              <div>
                <p className="mb-1.5 text-xs text-muted-foreground">Photos</p>
                <ul className="flex gap-2 overflow-x-auto pb-1">
                  {p.images.map((m) => <li key={m.publicId} className="shrink-0"><Image src={m.url} alt={m.alt ?? row.name} width={64} height={64} className="size-16 rounded-lg border object-cover" /></li>)}
                </ul>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Link href={`/products/${row._id}`} className="inline-flex h-9 items-center rounded-xl border px-3 text-sm font-medium hover:bg-muted">Variants & media</Link>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Rename or delete categories. A category that products still use cannot be deleted (move those products first). */
function CategoriesDialog({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  const can = useCan();
  const canEdit = can("products.product.update");
  const canDelete = can("products.product.archive");
  const [cats, setCats] = useState<Category[] | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [del, setDel] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Category[]>("GET", "/product-categories").then((r) => setCats(r.data)).catch(() => toast.error("Could not load categories"));
  useEffect(() => { if (open) load(); }, [open]);

  async function rename() {
    if (!editing || editing.name.trim().length < 2) return;
    setBusy(true);
    try {
      await api("PATCH", `/product-categories/${editing.id}`, { name: editing.name });
      toast.success("Category renamed");
      setEditing(null);
      await load();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not rename");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Categories</DialogTitle>
            <DialogDescription>Rename a category and every product in it updates. Add new ones from the New product form.</DialogDescription>
          </DialogHeader>
          {!cats ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : cats.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No categories yet.</p>
          ) : (
            <ul className="grid max-h-[55vh] gap-1.5 overflow-y-auto">
              {cats.map((c) => (
                <li key={c._id} className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2">
                  {editing?.id === c._id ? (
                    <>
                      <Input autoFocus aria-label="Category name" className="h-8" value={editing.name} maxLength={80} onChange={(e) => setEditing({ id: c._id, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setEditing(null); }} />
                      <button type="button" aria-label="Save name" title="Save" className={cn(iconBtn, "text-emerald-600")} onClick={rename} disabled={busy}><Check className="size-4" /></button>
                      <button type="button" aria-label="Cancel" title="Cancel" className={iconBtn} onClick={() => setEditing(null)}><X className="size-4" /></button>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.name}</p>
                        <p className="text-xs text-muted-foreground">{c.productCount ?? 0} product{c.productCount === 1 ? "" : "s"}</p>
                      </div>
                      {canEdit && <button type="button" aria-label={`Rename ${c.name}`} title="Rename" className={iconBtn} onClick={() => setEditing({ id: c._id, name: c.name })}><Pencil className="size-4" /></button>}
                      {canDelete && <button type="button" aria-label={`Delete ${c.name}`} title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={() => setDel(c)}><Trash2 className="size-4" /></button>}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      <ActionDialog open={!!del} onOpenChange={(o) => { if (!o) setDel(null); }} destructive title="Delete this category?" confirmLabel="Delete category"
        description={del ? (del.productCount ? `"${del.name}" is used by ${del.productCount} product${del.productCount === 1 ? "" : "s"}, so it cannot be deleted. Edit those products to use another category first.` : `"${del.name}" has no products and will be removed.`) : undefined}
        onConfirm={async () => { if (!del) return; if (del.productCount) throw new Error("This category still has products."); await api("DELETE", `/product-categories/${del._id}`); toast.success("Category deleted"); await load(); onChanged(); }} />
    </>
  );
}

export function ProductsPage({ initial }: { initial?: ListInitialData<ProductRow> }) {
  const list = useList<ProductRow>("/products", { initial });
  const can = useCan();
  const canEdit = can("products.product.update");
  const canDelete = can("products.product.archive");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<{ product: FullProduct; categories: Category[] } | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [del, setDel] = useState<ProductRow | null>(null);
  const [view, setView] = useState<ProductRow | null>(null);
  const [catsOpen, setCatsOpen] = useState(false);
  async function startEdit(id: string) {
    setLoadingId(id);
    try {
      const [product, categories] = await Promise.all([api<FullProduct>("GET", `/products/${id}`), api<Category[]>("GET", "/product-categories")]);
      setEditing({ product: product.data, categories: categories.data });
    } catch {
      toast.error("Could not load the product. Try again.");
    } finally {
      setLoadingId(null);
    }
  }
  const columns = useMemo<AppColumn<ProductRow>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => (
        <div className="flex gap-0.5">
          <button type="button" aria-label={`View ${row.original.name}`} title="View" className={iconBtn} onClick={() => setView(row.original)}><Eye className="size-4" /></button>
          {canEdit && <button type="button" aria-label={`Edit ${row.original.name}`} title="Edit" className={iconBtn} disabled={loadingId === row.original._id} onClick={() => startEdit(row.original._id)}>{loadingId === row.original._id ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}</button>}
          {canDelete && <button type="button" aria-label={`Delete ${row.original.name}`} title="Delete" className={cn(iconBtn, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={() => setDel(row.original)}><Trash2 className="size-4" /></button>}
        </div>
      ),
    },
    ...baseColumns,
  ], [canEdit, canDelete, loadingId]);
  return (
    <>
      <PageHeader
        title="Products"
        description="Catalogue with default prices. Prices are stored in paise and shown in rupees."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCatsOpen(true)}><Tags /> Categories</Button>
            <PermissionGate permission="products.product.create">
              <Button onClick={() => setOpen(true)}><Plus /> New product</Button>
            </PermissionGate>
          </div>
        }
      />
      <div className="mb-4">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search name or code" />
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
        emptyTitle={list.searchInput ? "No products match your search" : "No products yet"}
        emptyHint="Create your first product to start building the catalogue."
      />
      {open && <ProductForm key="new" onClose={() => setOpen(false)} onSaved={list.refetch} />}
      {editing && <ProductForm key={editing.product._id} product={editing.product} initialCategories={editing.categories} onClose={() => setEditing(null)} onSaved={list.refetch} />}
      {view && <ProductViewDialog key={view._id} row={view} onClose={() => setView(null)} />}
      <CategoriesDialog open={catsOpen} onOpenChange={setCatsOpen} onChanged={list.refetch} />
      <ActionDialog open={!!del} onOpenChange={(o) => { if (!o) setDel(null); }} destructive title="Delete this product?" confirmLabel="Delete product"
        description={del ? `"${del.name}" will be removed from the catalogue and can no longer be added to new quotations or orders. Existing quotations, orders and invoices keep it.` : undefined}
        onConfirm={async () => { if (!del) return; await api("DELETE", `/products/${del._id}`); toast.success("Product deleted"); list.refetch(); }} />
    </>
  );
}
