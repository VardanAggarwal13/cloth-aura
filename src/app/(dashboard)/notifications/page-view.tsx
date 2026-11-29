"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, Check, CheckCheck, ExternalLink, Eye, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { Pager } from "@/components/common/pager";
import { useFetch } from "@/hooks/use-fetch";
import { entityHref } from "@/config/navigation";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 10;
interface Notice { _id: string; title: string; message: string; readAt?: string | null; entityType?: string; entityId?: string; createdAt: string }

export default function NotificationsPage() {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [clearing, setClearing] = useState(false);
  const [selected, setSelected] = useState<Notice | null>(null);
  /** Notices read in this session: shown as read at once, without waiting for the list to reload. */
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const isRead = (n: Notice) => !!n.readAt || readIds.has(n._id);
  const { data, loading, error, meta, refetch } = useFetch<Notice[]>(`/notifications?limit=${PAGE_SIZE}&page=${page}`);
  const total = (meta as { pagination?: { total: number } } | undefined)?.pagination?.total ?? 0;
  const rows = data ?? [];
  const unread = rows.filter((n) => !isRead(n)).length;
  const reload = () => refetch();

  async function markRead(n: Notice) {
    if (isRead(n)) return;
    setReadIds((r) => new Set(r).add(n._id)); // optimistic
    try { await api("PATCH", `/notifications/${n._id}/read`); }
    catch (e) { setReadIds((r) => { const c = new Set(r); c.delete(n._id); return c; }); toast.error(e instanceof Error ? e.message : "Could not mark as read"); }
  }
  /** Opening a notification shows it in full and marks it as read. */
  function open(n: Notice) { setSelected(n); void markRead(n); }
  async function readAll() {
    try { await api("POST", "/notifications/read-all"); toast.success("All caught up"); setReadIds(new Set()); reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  }
  async function remove(n: Notice) {
    try {
      await api("DELETE", `/notifications/${n._id}`);
      setSelected(null);
      if (rows.length === 1 && page > 1) setPage(page - 1); // that was the last one on this page
      toast.success("Notification deleted");
      refetch();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not delete"); }
  }

  return (
    <>
      <PageHeader title="Notifications" description="Things that happened on your work: new orders, status changes, dispatches, payments and assignments. Each one is kept for 7 days."
        actions={
          <>
            {unread > 0 && <Button variant="outline" onClick={readAll}><CheckCheck /> Mark all as read</Button>}
            {rows.length > 0 && <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setClearing(true)}><Trash2 /> Clear all</Button>}
          </>
        } />
      <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]">
        {rows.length === 0 && !loading && (
          <div className="grid place-items-center gap-2 px-4 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary"><Bell className="size-5" /></span>
            <p className="text-sm font-medium">You’re all caught up</p>
            <p className="max-w-sm text-sm text-muted-foreground">New orders, status changes and dispatches that concern you will appear here.</p>
          </div>
        )}
        <ul className="divide-y">
          {rows.map((n) => (
            <li key={n._id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 py-4 transition-colors hover:bg-muted/40 sm:flex-nowrap">
              <span aria-hidden className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", isRead(n) ? "bg-transparent" : "bg-primary")} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm", !isRead(n) && "font-semibold")}>{n.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{n.message}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
              </div>
              <div className="flex w-full shrink-0 items-center gap-2 pl-5 sm:w-auto sm:pl-0">
                {!isRead(n)
                  ? <Button size="sm" variant="outline" onClick={() => markRead(n)}><Check /> Mark as read</Button>
                  : <span className="inline-flex items-center gap-1 px-1 text-xs text-muted-foreground"><CheckCheck className="size-3.5 text-emerald-600" /> Read</span>}
                <Button size="sm" onClick={() => open(n)}><Eye /> View</Button>
                <button type="button" aria-label={`Delete notification: ${n.title}`} title="Delete" onClick={() => remove(n)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"><Trash2 className="size-4" /></button>
              </div>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="p-3 text-sm text-destructive">{error}</p>}
        <Pager page={page} pageSize={PAGE_SIZE} total={total} loading={loading} noun="notifications" onPageChange={setPage} />
      </div>
      {selected && (() => {
        const href = entityHref(selected.entityType, selected.entityId);
        return (
          <Dialog open onOpenChange={(o) => { if (!o) { setSelected(null); refetch(); } }}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>{formatDateTime(selected.createdAt)}</DialogDescription>
              </DialogHeader>
              <p className="whitespace-pre-wrap break-words rounded-2xl bg-muted/40 p-4 text-sm leading-relaxed">{selected.message}</p>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCheck className="size-3.5 text-emerald-600" /> Marked as read</p>
              <DialogFooter>
                <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(selected)}><Trash2 /> Delete</Button>
                {href && <Button onClick={() => router.push(href)}><ExternalLink /> Open {selected.entityType === "Dispatch" ? "dispatch" : selected.entityType === "Order" ? "order" : "details"}</Button>}
                {!href && <Button onClick={() => { setSelected(null); refetch(); }}>Close</Button>}
              </DialogFooter>
            </DialogContent>
          </Dialog>
        );
      })()}
      {clearing && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setClearing(false); }} destructive title="Clear all notifications?" description="Every notification in your list is deleted. This only affects your own list." confirmLabel="Clear all"
          onConfirm={async () => { await api("DELETE", "/notifications"); toast.success("Notifications cleared"); reload(); }} />
      )}
    </>
  );
}
