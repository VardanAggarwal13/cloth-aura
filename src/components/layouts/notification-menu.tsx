"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { entityHref } from "@/config/navigation";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Notice {
  _id: string;
  title: string;
  message: string;
  readAt?: string | null;
  entityType?: string;
  entityId?: string;
  createdAt: string;
}

export function NotificationMenu() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<Notice[] | null>(null);

  const refreshCount = useCallback(() => {
    api<{ count: number }>("GET", "/notifications/unread-count").then((r) => setCount(r.data.count)).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshCount();
    const t = setInterval(refreshCount, 60_000); // light polling; push delivery is a later enhancement
    return () => clearInterval(t);
  }, [refreshCount]);

  const load = () => api<Notice[]>("GET", "/notifications?limit=10").then((r) => setItems(r.data)).catch(() => setItems([]));

  async function open(n: Notice) {
    if (!n.readAt) {
      setItems((cur) => (cur ?? []).map((x) => (x._id === n._id ? { ...x, readAt: new Date().toISOString() } : x)));
      setCount((c) => Math.max(0, c - 1));
      await api("PATCH", `/notifications/${n._id}/read`).catch(() => undefined);
      refreshCount();
    }
    const href = entityHref(n.entityType, n.entityId);
    if (href) router.push(href);
  }

  async function remove(n: Notice) {
    await api("DELETE", `/notifications/${n._id}`).catch(() => undefined);
    setItems((cur) => (cur ?? []).filter((x) => x._id !== n._id));
    refreshCount();
  }

  async function readAll() {
    await api("POST", "/notifications/read-all").catch(() => undefined);
    setCount(0);
    load();
  }

  return (
    <DropdownMenu onOpenChange={(o) => { if (o) { load(); refreshCount(); } }}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={count ? `Notifications, ${count} unread` : "Notifications"} />}>
        <Bell />
        {count > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">{count > 9 ? "9+" : count}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))]">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>Notifications</span>
            {count > 0 && <button type="button" onClick={readAll} className="flex items-center gap-1 text-xs font-normal text-muted-foreground hover:text-foreground"><CheckCheck className="size-3" /> Mark all read</button>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <div className="max-h-96 overflow-y-auto">
          {items === null && <p className="px-3 py-4 text-sm text-muted-foreground">Loading…</p>}
          {items?.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">You’re all caught up.</p>}
          {items?.map((n) => (
            <DropdownMenuItem key={n._id} onClick={() => open(n)} className="group/n items-start gap-2 whitespace-normal">
              <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-primary")} />
              <span className="min-w-0">
                <span className={cn("block text-sm", !n.readAt && "font-medium")}>{n.title}</span>
                <span className="block text-xs text-muted-foreground">{n.message}</span>
                <span className="block text-[11px] text-muted-foreground">{formatDateTime(n.createdAt)}</span>
              </span>
              <span role="button" tabIndex={0} aria-label={`Delete notification: ${n.title}`} title="Delete" onClick={(e) => { e.stopPropagation(); remove(n); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); remove(n); } }} className="ml-auto mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-60 hover:bg-destructive/10 hover:text-destructive group-hover/n:opacity-100"><X className="size-3.5" /></span>
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
