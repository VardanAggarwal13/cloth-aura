"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, CheckCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { entityHref } from "@/config/navigation";
import { api } from "@/lib/api/client";
import { usePush } from "@/hooks/use-push";
import { useUnreadCount } from "@/hooks/use-unread-count";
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
  const [items, setItems] = useState<Notice[] | null>(null);

  const { count, setCount, refresh: refreshCount } = useUnreadCount();
  const push = usePush();

  async function togglePush() {
    const problem = push.state === "on" ? await push.disable() : await push.enable();
    if (problem) toast.error(problem);
    else toast.success(push.state === "on" ? "Reminders are off on this computer" : "Reminders are on. You will get a pop-up before a follow-up, payment or dispatch is due.");
  }

  const load = () => api<Notice[]>("GET", "/notifications?limit=10").then((r) => setItems(r.data)).catch(() => setItems([]));

  // Every action below updates the screen FIRST and tells the server in the background, so the click feels instant even
  // on a slow connection. If the server says no, the change is undone and the person is told.
  function open(n: Notice) {
    if (!n.readAt) {
      setItems((cur) => (cur ?? []).map((x) => (x._id === n._id ? { ...x, readAt: new Date().toISOString() } : x)));
      setCount(Math.max(0, count - 1));
      void api("PATCH", `/notifications/${n._id}/read`).then(refreshCount, refreshCount); // navigation never waits for this
    }
    const href = entityHref(n.entityType, n.entityId);
    if (href) router.push(href);
  }

  function remove(n: Notice) {
    setItems((cur) => (cur ?? []).filter((x) => x._id !== n._id));
    if (!n.readAt) setCount(Math.max(0, count - 1));
    api("DELETE", `/notifications/${n._id}`).then(refreshCount, () => {
      // put it back where it was (newest first) and resync the badge
      setItems((cur) => [...(cur ?? []), n].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      refreshCount();
      toast.error("Could not delete the notification. Please try again.");
    });
  }

  function readAll() {
    const now = new Date().toISOString();
    setItems((cur) => (cur ?? []).map((x) => ({ ...x, readAt: x.readAt ?? now })));
    setCount(0);
    api("POST", "/notifications/read-all").then(refreshCount, () => {
      load(); // show what the server really has
      refreshCount();
      toast.error("Could not mark notifications as read. Please try again.");
    });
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
            {!!items?.length && <button type="button" onClick={readAll} disabled={count === 0} className="-mr-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-normal text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:py-2"><CheckCheck className="size-3.5" /> Mark all read</button>}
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
        {push.state !== "unsupported" && push.state !== "checking" && (
          <>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5">
              {push.state === "install" ? (
                <p className="flex items-start gap-2 text-xs text-muted-foreground"><BellRing className="mt-0.5 size-3.5 shrink-0" /> For pop-up reminders on iPhone or iPad: tap Share, then Add to Home Screen, then open Cloth-Aura from your Home Screen and turn them on there.</p>
              ) : push.state === "blocked" ? (
                <p className="flex items-start gap-2 text-xs text-muted-foreground"><BellRing className="mt-0.5 size-3.5 shrink-0" /> Pop-up reminders are blocked in this browser. Allow notifications for this site in the browser settings to get them.</p>
              ) : (
                <button type="button" disabled={push.busy} onClick={togglePush} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs font-medium hover:bg-muted disabled:opacity-60">
                  <BellRing className="size-3.5 shrink-0" />
                  <span className="flex-1">{push.state === "on" ? "Pop-up reminders are on for this computer" : "Turn on pop-up reminders on this computer"}</span>
                  <span className="text-muted-foreground">{push.busy ? "…" : push.state === "on" ? "Turn off" : "Turn on"}</span>
                </button>
              )}
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
