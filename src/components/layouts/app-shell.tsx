"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, Loader2, LogOut, Menu, PanelLeft } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { BrandLogo } from "@/components/common/brand-logo";
import { useCan, useMe } from "@/components/common/session-provider";
import { GlobalSearch } from "@/components/layouts/global-search";
import { NotificationMenu } from "@/components/layouts/notification-menu";
import { PushPrompt } from "@/components/layouts/push-prompt";
import { NAV_EXTRA, NAV_ITEMS, type NavItem } from "@/config/navigation";
import { PUSH_ENDPOINT_HEADER, takePushEndpointForSignOut } from "@/hooks/use-push";
import { useUnreadCount } from "@/hooks/use-unread-count";
import { authClient } from "@/lib/auth/auth-client";
import { cn } from "@/lib/utils";

/** Rendered inside a <Link>: lights the link up the instant it is clicked, before the server has answered. */
function NavBody({ item, active, collapsed }: { item: NavItem; active: boolean; collapsed?: boolean }) {
  const { pending } = useLinkStatus();
  const lit = active || pending;
  return (
    <>
      <span
        aria-hidden
        className={cn("pointer-events-none absolute inset-0 rounded-xl transition-colors", lit ? "bg-sidebar-accent" : "group-hover/nav:bg-sidebar-accent/60")}
      />
      {lit && <span aria-hidden className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary" />}
      {pending && !active ? <Loader2 className="relative size-[19px] shrink-0 animate-spin" /> : <item.icon className="relative size-[19px] shrink-0" />}
      {!collapsed && <span className="relative flex-1 truncate">{item.label}</span>}
    </>
  );
}

function NavLink({ item, active, collapsed, unread, onNavigate }: { item: NavItem; active: boolean; collapsed?: boolean; unread: number; onNavigate?: () => void }) {
  const badge = item.badge === "notifications" && unread > 0 ? unread : 0;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/nav relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-sidebar-foreground/75 transition-colors hover:text-sidebar-accent-foreground",
        active && "text-sidebar-accent-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <NavBody item={item} active={active} collapsed={collapsed} />
      {badge > 0 && (
        <span className={cn("relative grid min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold leading-5 text-white", collapsed && "absolute right-1 top-1 min-w-4 px-1 text-[10px] leading-4")}>{badge > 9 ? "9+" : badge}</span>
      )}
    </Link>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const can = useCan();
  const { count: unread } = useUnreadCount();
  const { user, menu } = useMe();
  const visible = (i: NavItem) => (i.needs === "attendance" ? user.attendanceRequired : !i.permission || can(i.permission));
  const isActive = (i: NavItem) => pathname === i.href || pathname.startsWith(i.href + "/");
  // Settings > Menu: hidden links are removed, and the saved order wins over the default one.
  const arrange = (items: NavItem[]) => {
    const rank = (i: NavItem) => { const k = menu.order.indexOf(i.href); return k < 0 ? Number.MAX_SAFE_INTEGER : k; };
    return items.filter((i) => visible(i) && (i.href === "/settings" || !menu.hidden.includes(i.href))).map((i, k) => ({ i, k })).sort((a, b) => rank(a.i) - rank(b.i) || a.k - b.k).map((x) => x.i);
  };
  const main = arrange(NAV_ITEMS);
  const extra = arrange(NAV_EXTRA);
  return (
    <nav aria-label="Main" className="grid gap-1">
      {main.map((i) => <NavLink key={i.href} item={i} active={isActive(i)} collapsed={collapsed} unread={unread} onNavigate={onNavigate} />)}
      {extra.length > 0 && <div aria-hidden className="my-2 border-t" />}
      {extra.map((i) => <NavLink key={i.href} item={i} active={isActive(i)} collapsed={collapsed} unread={unread} onNavigate={onNavigate} />)}
    </nav>
  );
}

const STORAGE_KEY = "cloth-aura.sidebar.collapsed";
const listeners = new Set<() => void>();
const subscribeCollapsed = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const readCollapsed = () => { try { return localStorage.getItem(STORAGE_KEY) === "1"; } catch { return false; } };
const writeCollapsed = (v: boolean) => { try { localStorage.setItem(STORAGE_KEY, v ? "1" : "0"); } catch { /* storage unavailable: not persisted */ } listeners.forEach((l) => l()); };

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Preference lives in localStorage; the server render and first paint use the expanded default.
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const toggle = () => writeCollapsed(!collapsed);

  const initials = me.user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const role = me.roles[0]?.name ?? "No role";

  const [signingOut, setSigningOut] = useState(false);
  async function logout() {
    if (signingOut) return;
    setSigningOut(true); // the overlay below appears immediately; the sign-out request runs behind it
    const endpoint = await takePushEndpointForSignOut(); // local and instant; the server drops it inside the sign-out request itself
    const { error } = await authClient.signOut(endpoint ? { fetchOptions: { headers: { [PUSH_ENDPOINT_HEADER]: endpoint } } } : undefined).catch(() => ({ error: { message: "network" } }));
    if (error) {
      setSigningOut(false);
      toast.error("Could not sign out. Please check your connection and try again.");
      return;
    }
    // A full page load (not router.replace + refresh, which is two more server trips) also wipes every in-memory copy of
    // this user's data, which is exactly what should happen on sign-out.
    window.location.replace("/login");
  }

  return (
    <div className="flex min-h-dvh">
      {signingOut && (
        <div role="status" aria-live="polite" className="fixed inset-0 z-[100] grid place-items-center bg-background/80 backdrop-blur-sm">
          <p className="flex items-center gap-2 text-sm font-medium"><Loader2 className="size-4 animate-spin" /> Signing out…</p>
        </div>
      )}
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col gap-5 overflow-y-auto border-r bg-sidebar p-3 transition-[width] duration-200 md:flex", collapsed ? "w-[76px]" : "w-[250px]")}>
        <div className="px-1 pt-1"><BrandLogo collapsed={collapsed} /></div>
        <SidebarNav collapsed={collapsed} />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 overflow-y-auto bg-sidebar p-3">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="grid gap-5 pt-1"><BrandLogo /><SidebarNav onNavigate={() => setMobileOpen(false)} /></div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[72px] items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:px-6">
          <Button variant="outline" size="icon" className="size-10 rounded-full bg-card md:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
          <Button variant="outline" size="icon" className="hidden size-10 rounded-full bg-card md:inline-flex" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} onClick={toggle}><PanelLeft /></Button>
          <div className="flex min-w-0 flex-1 justify-center md:justify-start md:pl-2"><GlobalSearch /></div>
          <div className="flex items-center gap-2">
            <NotificationMenu />
            <PushPrompt />
            <span aria-hidden className="mx-1 hidden h-8 w-px bg-border sm:block" />
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" className="h-12 gap-2.5 rounded-full px-1.5 sm:pr-3" aria-label="Account menu" />}>
                <Avatar className="size-10"><AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">{initials}</AvatarFallback></Avatar>
                <span className="hidden text-left leading-tight sm:block"><span className="block max-w-36 truncate text-sm font-semibold">{me.user.name}</span><span className="block max-w-36 truncate text-xs font-normal text-muted-foreground">{role}</span></span>
                <ChevronDown className="hidden size-4 text-muted-foreground sm:block" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="grid gap-0.5">
                    <span className="text-sm font-medium text-foreground">{me.user.name}</span>
                    <span className="text-xs font-normal text-muted-foreground">{me.user.email}</span>
                    <span className="text-xs font-normal text-muted-foreground">{me.roles.map((r) => r.name).join(", ") || "No role assigned"}</span>
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout}><LogOut /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
