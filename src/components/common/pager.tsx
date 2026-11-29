"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pageWindow } from "@/components/common/data-table";

/** "Showing 21-40 of 96" with numbered pages, for lists that are not a DataTable. */
export function Pager({ page, pageSize, total, onPageChange, loading, noun = "records" }: { page: number; pageSize: number; total: number; onPageChange: (p: number) => void; loading?: boolean; noun?: string }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
      <span>Showing <span className="font-medium text-foreground tabular-nums">{from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")}</span> of <span className="tabular-nums">{total.toLocaleString("en-IN")}</span> {noun}</span>
      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex max-w-full flex-wrap items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => onPageChange(page - 1)}><ChevronLeft /></Button>
          {pageWindow(page, totalPages).map((p, i) => p === "…"
            ? <span key={`gap${i}`} className="px-1.5">…</span>
            : <Button key={p} variant={p === page ? "default" : "outline"} size="icon-sm" aria-label={`Page ${p}`} aria-current={p === page ? "page" : undefined} disabled={loading} onClick={() => onPageChange(p)} className="tabular-nums">{p}</Button>)}
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= totalPages || loading} onClick={() => onPageChange(page + 1)}><ChevronRight /></Button>
        </nav>
      )}
    </div>
  );
}

/** Pages through a list that is already in memory. Goes back to page 1 when `resetKey` changes (a filter, a new report). */
export function usePaged<T>(rows: T[], pageSize: number, resetKey: string = "") {
  const [state, setState] = useState({ page: 1, key: resetKey });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(state.key === resetKey ? state.page : 1, pages);
  return { page, pageSize, total: rows.length, slice: rows.slice((page - 1) * pageSize, page * pageSize), setPage: (p: number) => setState({ page: p, key: resetKey }) };
}
