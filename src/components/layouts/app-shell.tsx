"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, LogOut, Menu, PanelLeft } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { BrandLogo } from "@/components/common/brand-logo";
import { useCan, useMe } from "@/components/common/session-provider";
import { GlobalSearch } from "@/components/layouts/global-search";
import { NotificationMenu } from "@/components/layouts/notification-menu";
import { NAV_EXTRA, NAV_ITEMS, type NavItem } from "@/config/navigation";
import { api } from "@/lib/api/client";
import { authClient } from "@/lib/auth/auth-client";
import { cn } from "@/lib/utils";

function useUnread() {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => { api<{ count: number }>("GET", "/notifications/unread-count").then((r) => setCount(r.data.count)).catch(() => undefined); }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, [refresh]);
  return count;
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
        "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
        active && "bg-sidebar-accent text-sidebar-accent-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      {active && <span aria-hidden className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary" />}
      <item.icon className="size-[19px] shrink-0" />
      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
      {badge > 0 && (
        <span className={cn("grid min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold leading-5 text-white", collapsed && "absolute right-1 top-1 min-w-4 px-1 text-[10px] leading-4")}>{badge > 9 ? "9+" : badge}</span>
      )}
    </Link>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const can = useCan();
  const unread = useUnread();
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
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Preference lives in localStorage; the server render and first paint use the expanded default.
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const toggle = () => writeCollapsed(!collapsed);

  const initials = me.user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const role = me.roles[0]?.name ?? "No role";

  async function logout() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh">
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
