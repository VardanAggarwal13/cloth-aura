"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { AlarmClock, ArrowRight, ArrowUp, ArrowDown, CalendarCheck, Check, CheckSquare, FileText, IndianRupee, MessageSquareText, Package, ShoppingBag, ShoppingCart, Truck, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan, useMe } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { CheckInCard, type MyAttendance } from "@/components/attendance/check-in-card";
import { todayIst } from "@/components/attendance/format";
import { useFetch } from "@/hooks/use-fetch";
import { formatDate, formatINR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CompleteFollowUpDialog, PURPOSES } from "../follow-ups/follow-up-dialogs";

interface Trend { value: number; changePct: number }
export interface Home {
  stats: { customers: Trend | null; enquiries: Trend | null; ordersReceived: Trend | null; confirmedOrders: Trend | null; pendingDispatches: Trend | null };
  orderBreakdown: { total: number; b2b: number; b2c: number } | null;
  orderPipeline: { total: number; stages: { key: string; label: string; count: number; value: number }[] } | null;
  pendingActivities: { type: string; title: string; at: string; href: Route; badge: number }[];
  recentOrders: { _id: string; orderNumber: string; customer?: string; amount: number; status: string; createdAt: string }[] | null;
  topProducts: { productId: string; name?: string; thumbnail: string | null; unitsSold: number; revenue: number }[] | null;
  followUpsDue: { dueToday: number; overdue: number; rows: { _id: string; customer?: string; purpose: string; amount: number | null; dueAt: string; dateOnly: boolean; overdue: boolean; notes?: string; href: Route }[] } | null;
  paymentsDue: { dueToday: { count: number; amount: number }; overdue: { count: number; amount: number }; rows: { _id: string; customer?: string; orderNumber?: string; amount: number | null; dueAt: string; dateOnly: boolean; overdue: boolean; notes?: string; href: Route }[] } | null;
  attendance: { totals: { required: number; present: number; working: number; absent: number; missingCheckout: number }; present: { employeeId: string; name: string; checkInAt: string; checkOutAt: string | null }[]; notIn: string[] } | null;
}

const RANGES = [{ value: "1", label: "Last 24 Hours" }, { value: "7", label: "Last 7 Days" }, { value: "30", label: "Last 30 Days" }, { value: "90", label: "Last 90 Days" }];
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening"; };
const noopSubscribe = () => () => undefined;
const money = (paise: number) => formatINR(paise).replace(/\.00$/, "");
const initialsOf = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(iso));
const when = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const t = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  const sameDay = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 86_400_000).toDateString() === d.toDateString();
  return `${sameDay ? "Today" : tomorrow ? "Tomorrow" : formatDate(iso)}, ${t}`;
};
const istDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** "Overdue 2 days" / "Overdue today" / "Due today" for a follow-up. */
function dueText(r: { overdue: boolean; dueAt: string; dateOnly: boolean }) {
  if (!r.overdue) return `Due today${r.dateOnly ? "" : ` · ${timeOf(r.dueAt)}`}`;
  const late = Math.round((Date.parse(`${istDay(new Date())}T00:00:00Z`) - Date.parse(`${istDay(new Date(r.dueAt))}T00:00:00Z`)) / 86_400_000);
  return late > 0 ? `Overdue ${late} day${late === 1 ? "" : "s"}` : "Overdue today";
}

function Card({ title, action, children, className }: { title: ReactNode; action?: { label: string; href: Route }; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border bg-card p-4 shadow-[0_1px_3px_rgb(80_60_160/0.06)] sm:p-5", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 text-[17px] font-semibold">{title}</h2>
        {action && <Link href={action.href} className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">{action.label} <ArrowRight className="size-3.5" /></Link>}
      </div>
      {children}
    </section>
  );
}

const TILE: Record<string, string> = { violet: "bg-violet-100 text-violet-600", green: "bg-emerald-100 text-emerald-600", blue: "bg-sky-100 text-sky-600", orange: "bg-orange-100 text-orange-500" };

function StatTile({ icon: Icon, tone, label, value, change }: { icon: LucideIcon; tone: keyof typeof TILE; label: string; value: string; change: number }) {
  const up = change >= 0;
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-4 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
      <span className={cn("grid size-14 shrink-0 place-items-center rounded-2xl", TILE[tone])}><Icon className="size-7" /></span>
      <div className="min-w-0">
        <p className="text-sm leading-snug text-muted-foreground">{label}</p>
        <p className="truncate text-[1.65rem] font-semibold leading-tight tabular-nums">{value}</p>
        <p className={cn("flex items-center gap-0.5 text-sm font-medium", change === 0 || value === "0" ? "text-muted-foreground" : up ? "text-emerald-600" : "text-red-600")}>
          {change !== 0 && value !== "0" && (up ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />)}{value === "0" ? "No change" : `${Math.abs(change)}%`}
        </p>
      </div>
    </div>
  );
}

const ACTIVITY_ICON: Record<string, { icon: LucideIcon; tone: string }> = {
  follow_up: { icon: CalendarCheck, tone: "bg-violet-100 text-violet-600" },
  dispatch: { icon: Truck, tone: "bg-orange-100 text-orange-500" },
  payment: { icon: IndianRupee, tone: "bg-emerald-100 text-emerald-600" },
  quotation: { icon: FileText, tone: "bg-sky-100 text-sky-600" },
};

/** Colour per order stage, so the same stage looks the same everywhere. */
const STAGE_COLOR: Record<string, string> = { new: "bg-slate-400", confirmed: "bg-sky-500", processing: "bg-violet-500", dispatched: "bg-orange-500", delivered: "bg-emerald-500", on_hold: "bg-amber-500" };

// Recharts is heavy: load it on demand, in the browser only, with a same-size placeholder to avoid layout shift.
const DonutChart = dynamic(() => import("@/components/charts/donut-chart"), { ssr: false, loading: () => <Skeleton className="size-44 rounded-full" /> });

export function DashboardPage({ initial }: { initial?: Home }) {
  const me = useMe();
  const can = useCan();
  const [days, setDays] = useState("30");
  const { data: h, loading, error, refetch } = useFetch<Home>(`/dashboard/home?days=${days}`, { initial: days === "30" ? initial : undefined });
  // Staff who must mark attendance can do it straight after logging in; no request is made for everyone else.
  const mustMark = me.user.attendanceRequired;
  const mine = useFetch<MyAttendance>(mustMark ? `/attendance/me?month=${todayIst().slice(0, 7)}` : null);
  const [completing, setCompleting] = useState<string | null>(null);
  const hello = useSyncExternalStore(noopSubscribe, greeting, () => "Welcome");

  const s = h?.stats;
  const split = h?.orderBreakdown;
  const pctOf = (n: number) => (split && split.total ? Math.round((n / split.total) * 100) : 0);

  // The few things an admin does all day, in the order they usually happen.
  const actions: { label: string; href: Route; icon: LucideIcon; perm: string }[] = [
    { label: "Add Follow-up", href: "/follow-ups?new=1", icon: CalendarCheck, perm: "enquiries.enquiry.create" },
    { label: "Add Enquiry", href: "/enquiries?new=1", icon: MessageSquareText, perm: "enquiries.enquiry.create" },
    { label: "Create Quotation", href: "/quotations/new", icon: FileText, perm: "quotations.quotation.create" },
    { label: "Create Order", href: "/orders/new", icon: ShoppingCart, perm: "orders.order.create" },
    { label: "Add Customer", href: "/customers?new=1", icon: UserPlus, perm: "customers.customer.create" },
    { label: "Add Task", href: "/tasks?new=1", icon: CheckSquare, perm: "tasks.task.manage" },
  ];
  const shownActions = actions.filter((a) => can(a.perm));
  const maxStage = Math.max(1, ...(h?.orderPipeline?.stages.map((x) => x.count) ?? [1]));

  return (
    <>
      <div className="mb-5 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{hello}, {me.user.name.split(" ")[0]}! <span aria-hidden>👋</span></h1>
          <p className="mt-0.5 text-muted-foreground">Here’s what’s happening with your showroom today.</p>
        </div>
        <Select items={RANGES} value={days} onValueChange={(v) => setDays(v ?? "30")}>
          <SelectTrigger aria-label="Date range" className="h-11 w-full rounded-xl bg-card sm:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>{RANGES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {mustMark && <CheckInCard data={mine.data} loading={mine.loading} refetch={mine.refetch} />}
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}

      {shownActions.length > 0 && (
        <nav aria-label="Quick actions" className="mb-5 flex flex-wrap gap-2">
          {shownActions.map((a, i) => (
            <Link key={a.label} href={a.href} className={cn("inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium shadow-xs transition-colors", i === 0 ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card hover:border-primary/40 hover:bg-accent")}>
              <a.icon className="size-4" />{a.label}
            </Link>
          ))}
        </nav>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3 sm:gap-4">
        {loading && !h && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        {s?.customers && <StatTile icon={Users} tone="violet" label="Total Customers" value={s.customers.value.toLocaleString("en-IN")} change={s.customers.changePct} />}
        {s?.enquiries && <StatTile icon={MessageSquareText} tone="green" label="New Enquiries" value={s.enquiries.value.toLocaleString("en-IN")} change={s.enquiries.changePct} />}
        {s?.ordersReceived && <StatTile icon={ShoppingCart} tone="violet" label="Orders Received" value={s.ordersReceived.value.toLocaleString("en-IN")} change={s.ordersReceived.changePct} />}
        {s?.confirmedOrders && <StatTile icon={ShoppingBag} tone="blue" label="Confirmed Orders" value={s.confirmedOrders.value.toLocaleString("en-IN")} change={s.confirmedOrders.changePct} />}
        {s?.pendingDispatches && <StatTile icon={Truck} tone="orange" label="Pending Dispatches" value={s.pendingDispatches.value.toLocaleString("en-IN")} change={s.pendingDispatches.changePct} />}
      </div>

      {(h?.attendance || h?.orderPipeline) && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2 xl:[&>*:only-child]:col-span-2">
          {h.attendance && (
            <Card title="Employees Present Today" action={{ label: "View All", href: "/attendance" }}>
              <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                <span><b className="text-2xl tabular-nums">{h.attendance.totals.present}</b> <span className="text-muted-foreground">of {h.attendance.totals.required} present</span></span>
                <span className="text-muted-foreground">{h.attendance.totals.working} working now</span>
                {h.attendance.totals.absent > 0 && <span className="text-amber-700">{h.attendance.totals.absent} not in yet</span>}
              </div>
              {h.attendance.totals.required === 0 ? <p className="py-4 text-sm text-muted-foreground">No employee has attendance switched on. Turn it on from the Employees page.</p> : h.attendance.present.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Nobody has checked in yet today.</p> : (
                <ul className="divide-y">
                  {h.attendance.present.map((p) => (
                    <li key={p.employeeId} className="flex items-center gap-3 py-2">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet-100 text-xs font-semibold text-violet-600">{initialsOf(p.name)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">in {timeOf(p.checkInAt)}{p.checkOutAt ? ` · out ${timeOf(p.checkOutAt)}` : ""}</span>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs", p.checkOutAt ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800")}>{p.checkOutAt ? "Done" : "Working"}</span>
                    </li>
                  ))}
                </ul>
              )}
              {h.attendance.notIn.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Not in yet: {h.attendance.notIn.join(", ")}</p>}
            </Card>
          )}

          {h.orderPipeline && (
            <Card title="Orders by Stage" action={{ label: "View All", href: "/orders" }}>
              <p className="mb-3 text-sm text-muted-foreground"><b className="text-2xl tabular-nums text-foreground">{h.orderPipeline.total}</b> open {h.orderPipeline.total === 1 ? "order" : "orders"} right now</p>
              <ul className="grid gap-1">
                {h.orderPipeline.stages.map((st) => (
                  <li key={st.key}>
                    <Link href="/orders" className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 rounded-lg px-1 py-1.5 hover:bg-accent/50">
                      <span className="flex items-center gap-2 text-sm"><i className={cn("size-2.5 rounded-full", STAGE_COLOR[st.key])} />{st.label}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", STAGE_COLOR[st.key])} style={{ width: `${(st.count / maxStage) * 100}%` }} /></span>
                      <span className="flex items-baseline gap-2 text-right"><b className="min-w-6 text-sm tabular-nums">{st.count}</b><span className="hidden w-24 text-xs tabular-nums text-muted-foreground sm:block">{st.count ? money(st.value) : "—"}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {(h?.followUpsDue || h?.paymentsDue) && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2 xl:[&>*:only-child]:col-span-2">
          {h.followUpsDue && (
            <Card title="Follow-ups Due" action={{ label: "View All", href: "/follow-ups" }}>
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <span className="flex items-center gap-1.5 text-amber-700"><AlarmClock className="size-4" /><b className="tabular-nums">{h.followUpsDue.dueToday}</b> due today</span>
                <span className="flex items-center gap-1.5 text-red-700"><AlarmClock className="size-4" /><b className="tabular-nums">{h.followUpsDue.overdue}</b> overdue</span>
              </div>
              {h.followUpsDue.rows.length === 0 ? <p className="py-4 text-sm text-muted-foreground">No follow-ups are due. When a customer gives you a date, add it with “Add Follow-up”.</p> : (
                <ul className="divide-y">
                  {h.followUpsDue.rows.map((r) => (
                    <li key={r._id} className="flex items-center gap-3 py-2.5">
                      <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", r.overdue ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-600")}>{r.purpose === "payment" ? <IndianRupee className="size-4" /> : <CalendarCheck className="size-4" />}</span>
                      <Link href={r.href} className="min-w-0 flex-1 hover:opacity-80">
                        <span className="block truncate text-sm font-medium">{r.customer}</span>
                        <span className="block truncate text-xs text-muted-foreground">{r.purpose !== "other" ? `${PURPOSES.find((p) => p.value === r.purpose)?.label}${r.amount ? ` · ${money(r.amount)}` : ""}` : ""}{r.purpose !== "other" && r.notes ? " · " : ""}{r.notes}</span>
                      </Link>
                      <span className={cn("hidden shrink-0 text-xs sm:block", r.overdue ? "font-medium text-red-600" : "text-muted-foreground")}>{dueText(r)}</span>
                      {can("enquiries.enquiry.update") && <Button size="sm" variant="outline" className="shrink-0" onClick={() => setCompleting(r._id)}><Check /> Done</Button>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {h.paymentsDue && (
            <Card title="Payments Due" action={{ label: "View All", href: "/payments?tab=expected" }}>
              <div className="mb-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-amber-50 p-3"><p className="flex items-center gap-1.5 text-xs font-medium text-amber-800"><AlarmClock className="size-3.5" /> Due today</p><p className="mt-1 text-lg font-semibold tabular-nums">{h.paymentsDue.dueToday.amount ? money(h.paymentsDue.dueToday.amount) : "—"}</p><p className="text-xs text-muted-foreground">{h.paymentsDue.dueToday.count} {h.paymentsDue.dueToday.count === 1 ? "customer" : "customers"}</p></div>
                <div className="rounded-xl bg-red-50 p-3"><p className="flex items-center gap-1.5 text-xs font-medium text-red-800"><AlarmClock className="size-3.5" /> Overdue</p><p className="mt-1 text-lg font-semibold tabular-nums">{h.paymentsDue.overdue.amount ? money(h.paymentsDue.overdue.amount) : "—"}</p><p className="text-xs text-muted-foreground">{h.paymentsDue.overdue.count} {h.paymentsDue.overdue.count === 1 ? "customer" : "customers"}</p></div>
              </div>
              {h.paymentsDue.rows.length === 0 ? <p className="py-4 text-sm text-muted-foreground">No expected payments are due. Add them under Payments → Expected when a customer gives you a date.</p> : (
                <ul className="divide-y">
                  {h.paymentsDue.rows.map((r) => (
                    <li key={r._id}>
                      <Link href={r.href} className="flex items-center gap-3 py-2.5 hover:opacity-80">
                        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", r.overdue ? "bg-red-100 text-red-600" : "bg-emerald-100 text-emerald-600")}><IndianRupee className="size-4" /></span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.customer}</span><span className="block truncate text-xs text-muted-foreground">{r.orderNumber ? `Order ${r.orderNumber}` : "No order linked"}{r.notes ? ` · ${r.notes}` : ""}</span></span>
                        <span className="shrink-0 text-right"><span className="block text-sm font-semibold tabular-nums">{r.amount ? money(r.amount) : "—"}</span><span className={cn("block text-xs", r.overdue ? "font-medium text-red-600" : "text-muted-foreground")}>{dueText(r)}</span></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-2 xl:[&>*:only-child]:col-span-2">
        {split && (
          <Card title="Order Breakdown">
            <div className="flex flex-wrap items-center justify-center gap-6 py-2">
              <DonutChart data={[{ name: "B2B", value: split.b2b, color: "var(--chart-1)" }, { name: "B2C", value: split.b2c, color: "var(--chart-2)" }]} center={String(split.total)} sub="Total Orders" />
              <ul className="grid gap-3 text-sm">
                <li className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-[var(--chart-1)]" /><span className="w-8">B2B</span><span className="font-semibold tabular-nums">{pctOf(split.b2b)}%</span></li>
                <li className="flex items-center gap-2"><i className="size-2.5 rounded-full bg-[var(--chart-2)]" /><span className="w-8">B2C</span><span className="font-semibold tabular-nums">{pctOf(split.b2c)}%</span></li>
              </ul>
            </div>
          </Card>
        )}

        {h && (
          <Card title="Pending Activities" action={{ label: "View All", href: can("tasks.task.read") ? "/tasks" : "/follow-ups" }}>
            {h.pendingActivities.length === 0 ? <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><CheckSquare className="size-4" /> Nothing is waiting on you.</p> : (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-4">
                {h.pendingActivities.map((a, i) => {
                  const m = ACTIVITY_ICON[a.type] ?? ACTIVITY_ICON.follow_up;
                  return (
                    <li key={i}>
                      <Link href={a.href} className="flex min-w-0 items-center gap-3 hover:opacity-80">
                        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", m.tone)}><m.icon className="size-[18px]" /></span>
                        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.title}</span><span className="block text-xs text-muted-foreground">{when(a.at)}</span></span>
                        {a.badge > 0 && <span className="grid size-6 place-items-center rounded-full bg-destructive text-xs font-semibold text-white">{a.badge}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:[&>*:only-child]:col-span-2">
        {h?.recentOrders && (
          <Card title="Recent Orders" action={{ label: "View All", href: "/orders" }}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-muted/60 text-left text-xs font-semibold"><th className="rounded-l-lg px-3 py-2">Order #</th><th className="px-3">Customer</th><th className="px-3">Amount</th><th className="px-3">Status</th><th className="rounded-r-lg px-3">Date</th></tr></thead>
                <tbody>
                  {h.recentOrders.map((o) => (
                    <tr key={o._id} className="border-b last:border-0">
                      <td className="px-3 py-3 font-medium"><Link href={`/orders/${o._id}`} className="hover:underline">{o.orderNumber}</Link></td>
                      <td className="px-3">{o.customer}</td>
                      <td className="px-3 tabular-nums">{money(o.amount)}</td>
                      <td className="px-3"><StatusBadge status={o.status} /></td>
                      <td className="px-3 whitespace-nowrap text-muted-foreground">{formatDate(o.createdAt)}</td>
                    </tr>
                  ))}
                  {h.recentOrders.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">No orders yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {h?.topProducts && (
          <Card title="Top Products" action={{ label: "View All", href: "/products" }}>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="bg-muted/60 text-left text-xs font-semibold"><th className="rounded-l-lg px-3 py-2">Product</th><th className="px-3 text-right">Units Sold</th><th className="rounded-r-lg px-3 text-right">Revenue</th></tr></thead>
              <tbody>
                {h.topProducts.map((p) => (
                  <tr key={p.productId} className="border-b last:border-0">
                    <td className="px-3 py-2.5"><Link href={`/products/${p.productId}`} className="flex items-center gap-3 hover:underline">
                      {p.thumbnail ? <Image src={p.thumbnail} alt="" width={36} height={36} className="size-9 rounded-md object-cover" /> : <span className="grid size-9 place-items-center rounded-md bg-violet-100 text-violet-600"><Package className="size-4" /></span>}
                      <span className="font-medium">{p.name}</span></Link></td>
                    <td className="px-3 text-right tabular-nums">{p.unitsSold.toLocaleString("en-IN")}</td>
                    <td className="px-3 text-right tabular-nums">{money(p.revenue)}</td>
                  </tr>
                ))}
                {h.topProducts.length === 0 && <tr><td colSpan={3} className="py-8 text-center text-muted-foreground">No product sales in this period.</td></tr>}
              </tbody>
            </table></div>
          </Card>
        )}
      </div>

      {h && !s?.customers && !h.recentOrders && !h.attendance && !h.paymentsDue && !h.followUpsDue && !h.orderPipeline && <p className="mt-6 text-sm text-muted-foreground"><Wallet className="mr-2 inline size-4" />Your role doesn’t include any dashboard widgets yet. Ask an administrator to grant access.</p>}
      {completing && <CompleteFollowUpDialog open onOpenChange={(o) => { if (!o) setCompleting(null); }} followUpId={completing} onSaved={refetch} />}
    </>
  );
}
