"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { BarChart3, CalendarRange, ChevronDown, Download, FileSpreadsheet, FileText, IndianRupee, Info, Package, ReceiptText, ShoppingBag, TrendingUp, UserRound, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { Pager, usePaged } from "@/components/common/pager";
import { StatCard } from "@/components/common/stat-card";
import { SERIES } from "@/components/charts/sales-series";
import { cn } from "@/lib/utils";
import { useFetch } from "@/hooks/use-fetch";
import { buildQuery } from "@/lib/api/client";
import { formatINR } from "@/lib/format";
import { downloadCsv, downloadXlsx, type ExportSheet } from "@/lib/export";
import { employeesSheet, productsSheet, salesSheet } from "@/lib/report-sheets";

const SalesBarChart = dynamic(() => import("@/components/charts/sales-bar-chart"), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> });

const iso = (d: Date) => d.toISOString().slice(0, 10);
const today = () => iso(new Date());
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const monthStart = () => today().slice(0, 8) + "01";
const yearStart = () => today().slice(0, 4) + "-01-01";
const isoFrom = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();
const isoTo = (d: string) => new Date(`${d}T23:59:59+05:30`).toISOString();

const PRESETS = [
  { id: "7", label: "Last 7 days", range: () => [daysAgo(6), today()] },
  { id: "30", label: "Last 30 days", range: () => [daysAgo(29), today()] },
  { id: "month", label: "This month", range: () => [monthStart(), today()] },
  { id: "year", label: "This year", range: () => [yearStart(), today()] },
] as const;
const GROUPS = [{ value: "day", label: "By day" }, { value: "week", label: "By week" }, { value: "month", label: "By month" }, { value: "year", label: "By year" }];
const TYPES = [{ value: "all", label: "B2B + B2C" }, { value: "B2B", label: "B2B only" }, { value: "B2C", label: "B2C only" }];

interface Sales {
  definitions: Record<string, string>;
  totals: { orders: number; grossOrderValue: number; netOrderValue: number; discounts: number; cashCollected: number };
  rows: { period: string; orders: number; grossOrderValue: number; cashCollected: number }[];
}
interface Products { note: string; rows: { rank: number; productName?: string; productCode?: string; quantitySold: number; grossRevenue: number; discounts: number; netSales: number }[] }
interface Employees { definitions: { conversionRate: string }; rows: { employeeId: string; name: string; enquiriesHandled: number; enquiriesConverted: number; conversionRate: number | null; followUpsCompleted: number; quotationsCreated: number; ordersConfirmed: number; orderValue: number }[] }

const fmtPeriod = (isoStr: string, g: string) =>
  new Intl.DateTimeFormat("en-IN", g === "year" ? { year: "numeric", timeZone: "Asia/Kolkata" } : g === "month" ? { month: "short", year: "2-digit", timeZone: "Asia/Kolkata" } : { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(isoStr));

type ReportId = "sales" | "products" | "employees";
const REPORTS: { id: ReportId; label: string; icon: typeof BarChart3 }[] = [
  { id: "sales", label: "Sales", icon: BarChart3 },
  { id: "products", label: "Products", icon: Package },
  { id: "employees", label: "Employees", icon: UserRound },
];

const card = "rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]";
const TONES = ["bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
const toneOf = (name: string) => TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];

/** A report table: soft header, roomy rows, numbers aligned to the right. */
function DataCard({ title, subtitle, heads, rows, empty, footer, pageSize = 10, resetKey = "" }: { title: string; subtitle?: string; heads: string[]; rows: React.ReactNode[][]; empty: string; footer?: React.ReactNode; pageSize?: number; resetKey?: string }) {
  const paged = usePaged(rows, pageSize, resetKey);
  return (
    <section className={cn(card, "overflow-hidden")}>
      <div className="border-b px-5 py-4"><h2 className="text-sm font-semibold">{title}</h2>{subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{heads.map((h, i) => <th key={h} className={cn("whitespace-nowrap px-5 py-3 text-left", i > 0 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {paged.slice.map((r, i) => <tr key={i} className="transition-colors hover:bg-primary/[0.03]">{r.map((c, j) => <td key={j} className={cn("whitespace-nowrap px-5 py-3.5", j > 0 && "text-right tabular-nums")}>{c}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="px-5 py-12 text-center text-sm text-muted-foreground">{empty}</p>}
      <Pager page={paged.page} pageSize={pageSize} total={rows.length} onPageChange={paged.setPage} noun="rows" />
      {footer && <div className="border-t px-5 py-3 text-xs text-muted-foreground">{footer}</div>}
    </section>
  );
}

const Loading = () => <div className="grid gap-5"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div><Skeleton className="h-80 rounded-2xl" /></div>;

export default function ReportsPage() {
  const [report, setReport] = useState<ReportId>("sales");
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [groupBy, setGroupBy] = useState("day");
  const [type, setType] = useState("all");
  const range = useMemo(() => ({ from: isoFrom(from), to: isoTo(to) }), [from, to]);
  const customerType = type === "all" ? undefined : type;
  const sales = useFetch<Sales>(`/reports/sales${buildQuery({ ...range, groupBy, customerType })}`);
  const products = useFetch<Products>(`/reports/products${buildQuery({ ...range, customerType, limit: 20 })}`);
  const employees = useFetch<Employees>(`/reports/employees${buildQuery(range)}`);
  const s = sales.data;
  const activePreset = PRESETS.find((p) => { const [a, b] = p.range(); return a === from && b === to; })?.id;

  const productRows = products.data?.rows ?? [];
  const topNet = Math.max(1, ...productRows.map((r) => r.netSales));

  /** The table of the report on screen, with the filters that are applied. */
  function currentSheet(): ExportSheet | null {
    if (report === "sales" && s) return salesSheet(s, (p) => fmtPeriod(p, groupBy), from, to, type);
    if (report === "products" && products.data) return productsSheet(products.data, from, to, type);
    if (report === "employees" && employees.data) return employeesSheet(employees.data, from, to);
    return null;
  }
  async function exportAs(kind: "csv" | "xlsx") {
    const sheet = currentSheet();
    if (!sheet) return toast.error("The report is still loading.");
    if (!sheet.rows.length) return toast.error("There is nothing to export for this period.");
    const name = `${report}-report_${from}_to_${to}`;
    try { if (kind === "csv") downloadCsv(name, sheet); else await downloadXlsx(name, sheet); toast.success(`Downloaded ${name}.${kind}`); }
    catch { toast.error("Could not create the file."); }
  }

  return (
    <>
      <PageHeader title="Reports" description="Sales, product and team performance. All dates are in Indian Standard Time."
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" aria-label="Export this report" />}><Download /> Export <ChevronDown className="size-3.5 text-muted-foreground" /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
              <DropdownMenuItem onClick={() => exportAs("xlsx")}><FileSpreadsheet /> Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportAs("csv")}><FileText /> CSV (.csv)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        } />

      {/* report switcher */}
      <div role="tablist" aria-label="Report" className="mb-5 flex max-w-full overflow-x-auto rounded-xl bg-muted p-1 sm:inline-flex">
        {REPORTS.map((r) => (
          <button key={r.id} role="tab" aria-selected={report === r.id} type="button" onClick={() => setReport(r.id)}
            className={cn("inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium text-foreground/60 transition-all hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", report === r.id && "bg-background text-foreground shadow-sm")}>
            <r.icon className="size-4" /> {r.label}
          </button>
        ))}
      </div>

      {/* filters */}
      <section className={cn(card, "mb-6 flex flex-wrap items-end gap-x-4 gap-y-3 p-4")} aria-label="Filters">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick ranges">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" onClick={() => { const [a, b] = p.range(); setFrom(a); setTo(b); }} aria-pressed={activePreset === p.id}
              className={cn("rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", activePreset === p.id && "border-primary bg-primary/10 text-primary")}>{p.label}</button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span className="flex items-center gap-1"><CalendarRange className="size-3" /> From</span><Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" /></label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span className="flex items-center gap-1"><CalendarRange className="size-3" /> To</span><Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" /></label>
          {report === "sales" && <Select items={GROUPS} value={groupBy} onValueChange={(v) => setGroupBy(v ?? "day")}><SelectTrigger aria-label="Group by" className="w-32"><SelectValue /></SelectTrigger><SelectContent>{GROUPS.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent></Select>}
          {report !== "employees" && <Select items={TYPES} value={type} onValueChange={(v) => setType(v ?? "all")}><SelectTrigger aria-label="Customer type" className="w-36"><SelectValue /></SelectTrigger><SelectContent>{TYPES.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent></Select>}
        </div>
      </section>

      {report === "sales" && (
        <div className="grid gap-6">
          {sales.error && <p role="alert" className="text-sm text-destructive">{sales.error}</p>}
          {sales.loading && !s ? <Loading /> : s && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard title="Orders" value={s.totals.orders} icon={ShoppingBag} />
                <StatCard title="Total sales" value={formatINR(s.totals.grossOrderValue)} icon={IndianRupee} hint="Order value incl. GST" />
                <StatCard title="Avg order value" value={s.totals.orders ? formatINR(Math.round(s.totals.grossOrderValue / s.totals.orders)) : "—"} icon={TrendingUp} />
                <StatCard title="Cash collected" value={formatINR(s.totals.cashCollected)} icon={Wallet} hint="Payments received, minus refunds" />
              </div>

              <section className={cn(card, "p-5")} aria-label="Sales chart">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="text-sm font-semibold">Sales over time</h2><p className="mt-0.5 text-xs text-muted-foreground">Order value against cash actually collected</p></div>
                  <ul className="flex items-center gap-4 text-xs text-muted-foreground">
                    {SERIES.map((x) => <li key={x.key} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full" style={{ background: x.color }} />{x.key}</li>)}
                  </ul>
                </div>
                {s.rows.length === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">No sales in this period.</p> : (
                  <div className="h-80"><SalesBarChart data={s.rows.map((r) => ({ period: fmtPeriod(r.period, groupBy), "Order value": r.grossOrderValue / 100, "Cash collected": r.cashCollected / 100 }))} /></div>
                )}
              </section>

              {s.rows.length > 0 && (
                <DataCard title="Breakdown" subtitle={`Per ${groupBy}`} resetKey={`${from}|${to}|${groupBy}|${type}`} heads={["Period", "Orders", "Order value", "Cash collected"]} empty=""
                  rows={s.rows.map((r) => [<span key="p" className="font-medium">{fmtPeriod(r.period, groupBy)}</span>, r.orders, formatINR(r.grossOrderValue), <span key="c" className={r.cashCollected ? "text-emerald-700" : "text-muted-foreground"}>{formatINR(r.cashCollected)}</span>])} />
              )}

              <section className="rounded-2xl border border-dashed bg-muted/20 p-5">
                <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Info className="size-4 text-primary" /> How these numbers are worked out</h2>
                <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                  {Object.entries(s.definitions).map(([k, v]) => <div key={k}><dt className="font-medium">{k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}</dt><dd className="text-muted-foreground">{v}</dd></div>)}
                </dl>
              </section>
            </>
          )}
        </div>
      )}

      {report === "products" && (
        <div className="grid gap-6">
          {products.loading && !products.data ? <Loading /> : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard title="Best seller" value={productRows[0]?.productName ?? "—"} icon={Package} hint={productRows[0] ? `${productRows[0].quantitySold} sold` : undefined} />
                <StatCard title="Pieces sold" value={productRows.reduce((a, r) => a + r.quantitySold, 0)} icon={ShoppingBag} />
                <StatCard title="Net sales" value={formatINR(productRows.reduce((a, r) => a + r.netSales, 0))} icon={ReceiptText} hint="After discounts" />
              </div>
              <DataCard title="Top products" subtitle="Ranked by net sales" resetKey={`${from}|${to}|${type}`} heads={["Product", "Qty sold", "Gross", "Discounts", "Net sales"]} empty="No product sales in this period."
                rows={productRows.map((r) => [
                  <div key="n" className="flex min-w-56 items-center gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary">{r.rank}</span>
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.productName}</p><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.round((r.netSales / topNet) * 100)}%` }} /></div></div>
                    {r.productCode && <span className="text-xs text-muted-foreground">{r.productCode}</span>}
                  </div>,
                  r.quantitySold, formatINR(r.grossRevenue), formatINR(r.discounts), <span key="s" className="font-semibold">{formatINR(r.netSales)}</span>])}
                footer={products.data?.note} />
            </>
          )}
        </div>
      )}

      {report === "employees" && (
        <div className="grid gap-6">
          {employees.error ? <p role="alert" className="text-sm text-destructive">{employees.error}</p> : employees.loading && !employees.data ? <Loading /> : (
            <DataCard title="Team performance" resetKey={`${from}|${to}`} subtitle="Enquiries, follow-ups, quotations and orders per employee" heads={["Employee", "Enquiries", "Converted", "Conversion", "Follow-ups", "Quotations", "Orders", "Order value"]} empty="No data in this period."
              rows={(employees.data?.rows ?? []).map((r) => [
                <div key="e" className="flex min-w-40 items-center gap-3"><span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold", toneOf(r.name))}>{r.name.trim().charAt(0).toUpperCase() || "?"}</span><span className="font-medium">{r.name}</span></div>,
                r.enquiriesHandled, r.enquiriesConverted,
                r.conversionRate == null ? <span key="c" className="text-muted-foreground">—</span> : <span key="c" className={cn("rounded-full px-2 py-0.5 text-xs font-medium", r.conversionRate >= 50 ? "bg-emerald-100 text-emerald-800" : r.conversionRate >= 20 ? "bg-amber-100 text-amber-800" : "bg-muted text-muted-foreground")}>{r.conversionRate}%</span>,
                r.followUpsCompleted, r.quotationsCreated, r.ordersConfirmed, <span key="v" className="font-semibold">{formatINR(r.orderValue)}</span>])}
              footer={employees.data?.definitions.conversionRate} />
          )}
        </div>
      )}
    </>
  );
}
