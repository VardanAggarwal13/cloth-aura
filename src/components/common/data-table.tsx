"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { tableFeatures, useTable, type ColumnDef, type RowData } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, Inbox, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** 1 2 3 … 9 style window around the current page. */
export function pageWindow(page: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, 2, total - 1, total, page - 1, page, page + 1].filter((n) => n >= 1 && n <= total));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push("…"); out.push(n); });
  return out;
}

/** Core-only table: pagination, sorting and filtering are owned by the server (see useList). */
export const tableCoreFeatures = tableFeatures({});
export type AppColumn<T extends RowData> = ColumnDef<typeof tableCoreFeatures, T>;

interface DataTableProps<T extends RowData> {
  /** Keep this array at module scope (or memoised): a new array each render rebuilds the row model. */
  columns: AppColumn<T>[];
  data: T[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
  /** Rows per page. Give both to show the "Rows per page" choice in the footer. */
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  emptyTitle?: string;
  emptyHint?: string;
  onRowClick?: (row: T) => void;
  /** Where a row leads. The destination is prefetched on hover/focus and the row works with the keyboard. */
  rowHref?: (row: T) => string;
  /** A purpose-built card for a record (phones and tablets, in two columns from lg), instead of the generic label/value card. Wide desktops (xl) keep the table. */
  renderCard?: (row: T) => React.ReactNode;
}

/** One table for every module: server-side pagination, loading skeleton, empty + error states. */
/** True when the click came from a button, link or field inside the row: those do their own thing and must not also open the row. */
function fromControl(e: React.SyntheticEvent) {
  const el = (e.target as HTMLElement).closest("a, button, input, select, textarea, [role=button], [role=checkbox], [data-no-row]");
  return !!el && el !== e.currentTarget && e.currentTarget.contains(el);
}

export function DataTable<T extends RowData>({
  columns,
  data,
  loading,
  error,
  onRetry,
  page,
  totalPages,
  total,
  onPageChange,
  pageSize,
  onPageSizeChange,
  emptyTitle = "Nothing here yet",
  emptyHint,
  onRowClick,
  rowHref,
  renderCard,
}: DataTableProps<T>) {
  const router = useRouter();
  const table = useTable({ features: tableCoreFeatures, columns, data });

  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]">
      {/* Phones: one card per record (label/value pairs) instead of a sideways-scrolling table */}
      <ul className={cn("grid divide-y md:hidden", renderCard && "gap-3 divide-y-0 bg-muted/30 p-3 max-md:grid-cols-1 md:grid md:grid-cols-1 lg:grid-cols-2 xl:hidden")} aria-busy={loading || undefined}>
        {loading && !data.length
          ? Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="grid gap-2 p-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-4 w-3/5" />
              </li>
            ))
          : renderCard
            ? table.getRowModel().rows.map((row) => <li key={row.id} className={cn(loading && "opacity-60 transition-opacity")}>{renderCard(row.original)}</li>)
            : table.getRowModel().rows.map((row) => {
              const cells = row.getAllCells();
              const open = rowHref ? () => router.push(rowHref(row.original) as Route) : onRowClick ? () => onRowClick(row.original) : undefined;
              const go = open ? (e?: React.SyntheticEvent) => { if (!(e && fromControl(e))) open(); } : undefined;
              return (
                <li
                  key={row.id}
                  className={cn("grid gap-1.5 p-4 text-sm", go && "cursor-pointer active:bg-muted/50", loading && "opacity-60 transition-opacity")}
                  {...(go ? { onClick: go, ...(rowHref ? { role: "link", tabIndex: 0, onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && e.key === "Enter") go(); } } : {}) } : {})}
                >
                  {/* An "actions" column is shown at the top right of the card; the first other column is the card's title. */}
                  {(() => {
                    const actions = cells.find((c) => c.column.id === "actions");
                    const rest = cells.filter((c) => c.column.id !== "actions");
                    return (
                      <>
                        {rest.map((cell, i) => {
                          const label = typeof cell.column.columnDef.header === "string" ? cell.column.columnDef.header : "";
                          return (
                            <div key={cell.id} className={cn("flex min-w-0 items-center justify-between gap-3", i === 0 && "text-base font-semibold")}>
                              {label && i > 0 && <span className="shrink-0 text-xs text-muted-foreground">{label}</span>}
                              <span className={cn("min-w-0 break-words", i > 0 && label && "text-right",)}><table.FlexRender cell={cell} /></span>
                              {i === 0 && actions && <span className="ml-auto shrink-0"><table.FlexRender cell={actions} /></span>}
                            </div>
                          );
                        })}
                      </>
                    );
                  })()}
                </li>
              );
            })}
      </ul>

      <div className={cn("hidden overflow-x-auto", renderCard ? "xl:block" : "md:block")}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead key={h.id} className="h-11 whitespace-nowrap bg-muted/40 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {h.isPlaceholder ? null : <table.FlexRender header={h} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading && !data.length
              ? Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    {columns.map((_, j) => (
                      <TableCell key={j} className="px-4 py-3.5">
                        <Skeleton className="h-5 w-full max-w-40" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              : table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    className={cn((onRowClick || rowHref) ? "cursor-pointer focus-visible:bg-muted/50 focus-visible:outline-none"   : "hover:bg-primary/[0.03]", loading && "opacity-60 transition-opacity")}
                    {...(rowHref
                      ? {
                          tabIndex: 0,
                          role: "link",
                          onMouseEnter: () => router.prefetch(rowHref(row.original) as Route),
                          onFocus: () => router.prefetch(rowHref(row.original) as Route),
                          onClick: (e: React.MouseEvent) => { if (!fromControl(e)) router.push(rowHref(row.original) as Route); },
                          onKeyDown: (e: React.KeyboardEvent) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); router.push(rowHref(row.original) as Route); } },
                        }
                      : onRowClick
                        ? { onClick: (e: React.MouseEvent) => { if (!fromControl(e)) onRowClick(row.original); } }
                        : {})}
                    aria-busy={loading || undefined}
                  >
                    {row.getAllCells().map((cell) => (
                      <TableCell key={cell.id} className="px-4 py-3.5">
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </div>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-2 px-4 py-10 text-center">
          <TriangleAlert className="size-6 text-destructive" />
          <p className="text-sm font-medium">Couldn’t load this list</p>
          <p className="text-sm text-muted-foreground">{error}</p>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      ) : !loading && !data.length ? (
        <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
          <Inbox className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">{emptyTitle}</p>
          {emptyHint && <p className="max-w-sm text-sm text-muted-foreground">{emptyHint}</p>}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span>
            {total.toLocaleString("en-IN")} {total === 1 ? "record" : "records"}
          </span>
          {pageSize && onPageSizeChange && (
            <label className="flex items-center gap-2">
              <span>Rows per page</span>
              <select
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                disabled={loading}
                className="h-8 rounded-lg border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
        </div>
        <nav aria-label="Pagination" className="flex max-w-full flex-wrap items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft />
          </Button>
          {pageWindow(page, totalPages).map((p, i) =>
            p === "…" ? (
              <span key={`gap${i}`} className="px-1.5">…</span>
            ) : (
              <Button key={p} variant={p === page ? "default" : "outline"} size="icon-sm" aria-label={`Page ${p}`} aria-current={p === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(p)} className="tabular-nums">
                {p}
              </Button>
            ),
          )}
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= totalPages || loading} onClick={() => onPageChange(page + 1)}>
            <ChevronRight />
          </Button>
        </nav>
      </div>
    </div>
  );
}
