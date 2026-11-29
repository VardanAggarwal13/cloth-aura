"use client";

import { Fragment, useState } from "react";
import { CalendarRange, ChevronDown, ChevronRight, Eraser, Inbox, ScrollText, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ActionDialog } from "@/components/common/action-dialog";
import { useCan } from "@/components/common/session-provider";
import { api } from "@/lib/api/client";
import { AUDIT_RETENTION_DAYS } from "@/config/audit";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { Pager } from "@/components/common/pager";
import { useFetch } from "@/hooks/use-fetch";
import { buildQuery } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Entry { _id: string; action: string; module: string; entityType: string; actorName?: string; reason?: string; createdAt: string; before?: unknown; after?: unknown }

const PAGE_SIZE = 20;
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const MODULES = ["all", "customers", "enquiries", "products", "digital_samples", "quotations", "orders", "payments", "dispatch", "tasks", "employees", "roles", "settings"].map((v) => ({ value: v, label: v === "all" ? "All modules" : titleCase(v) }));

const TONES = ["bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
const toneOf = (name: string) => TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];

/** The verb of "order.status_change" is "status change"; its colour says what kind of change it was. */
function verbOf(action: string) { const [, ...rest] = action.split("."); return (rest.join(" ") || action).replace(/_/g, " "); }
function kindOf(action: string): "create" | "change" | "remove" | "other" {
  const v = action.toLowerCase();
  if (/(delete|cancel|reject|fail|remove|revoke)/.test(v)) return "remove";
  if (/(create|add|new|issued|received|approve)/.test(v)) return "create";
  if (/(update|edit|change|status|confirm|dispatch|deliver|pack|hold|resume|complete|assign|set)/.test(v)) return "change";
  return "other";
}
const KIND_STYLE = { create: "bg-emerald-100 text-emerald-800", change: "bg-sky-100 text-sky-800", remove: "bg-red-100 text-red-800", other: "bg-muted text-muted-foreground" } as const;

const dayOf = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** What changed: the values before and after, side by side. */
function Changes({ before, after }: { before?: unknown; after?: unknown }) {
  const none = before === undefined && after === undefined;
  if (none) return <p className="text-sm text-muted-foreground">No before/after values were recorded for this entry.</p>;
  const block = (title: string, v: unknown, tone: string) => (
    <div className="min-w-0 rounded-xl border bg-card">
      <p className={cn("rounded-t-xl px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider", tone)}>{title}</p>
      <pre className="max-h-64 overflow-auto p-3 text-xs leading-relaxed">{v === undefined ? "—" : JSON.stringify(v, null, 2)}</pre>
    </div>
  );
  return <div className="grid gap-3 md:grid-cols-2">{block("Before", before, "bg-red-50 text-red-800")}{block("After", after, "bg-emerald-50 text-emerald-800")}</div>;
}

export default function AuditPage() {
  const [module, setModule] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const q = buildQuery({
    page, limit: PAGE_SIZE, module: module === "all" ? undefined : module,
    from: from ? new Date(`${from}T00:00:00+05:30`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59+05:30`).toISOString() : undefined,
  });
  const canDelete = useCan()("audit.log.delete");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<"selected" | "older" | null>(null);
  const [age, setAge] = useState("90");
  const { data, loading, error, meta, refetch } = useFetch<Entry[]>(`/audit-logs${q}`);
  const total = (meta as { pagination?: { total: number } } | undefined)?.pagination?.total ?? 0;
  const rows = data ?? [];
  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); setOpen(null); setPicked(new Set()); };
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r._id));
  const togglePage = (on: boolean) => setPicked((cur) => { const n = new Set(cur); for (const r of rows) { if (on) n.add(r._id); else n.delete(r._id); } return n; });
  const toggleOne = (id: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const AGES = [{ value: "30", label: "30 days" }, { value: "90", label: "3 months" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }];

  async function removeSelected(reason: string) {
    const r = await api<{ deleted: number }>("DELETE", "/audit-logs", { ids: [...picked], reason });
    toast.success(`${r.data.deleted} ${r.data.deleted === 1 ? "entry" : "entries"} deleted`);
    setPicked(new Set());
    if (rows.length === picked.size && page > 1) setPage(page - 1);
    refetch();
  }
  async function removeOlder(reason: string) {
    const r = await api<{ deleted: number }>("DELETE", "/audit-logs", { olderThanDays: Number(age), ...(module === "all" ? {} : { module }), reason });
    toast.success(`${r.data.deleted} ${r.data.deleted === 1 ? "entry" : "entries"} deleted`);
    setPicked(new Set());
    setPage(1);
    refetch();
  }

  return (
    <>
      <PageHeader title="Audit log" description={`A record of who did what, and when. Entries can’t be edited, and each one is removed automatically after ${AUDIT_RETENTION_DAYS} days.`} />

      <section className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-2xl border bg-card p-4 shadow-[0_1px_3px_rgb(80_60_160/0.06)]" aria-label="Filters">
        <div className="grid gap-1 text-xs font-medium text-muted-foreground">
          <span>Module</span>
          <Select items={MODULES} value={module} onValueChange={(v) => filter(setModule)(v ?? "all")}>
            <SelectTrigger aria-label="Module" className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>{MODULES.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span className="flex items-center gap-1"><CalendarRange className="size-3" /> From</span><Input type="date" value={from} max={to || undefined} onChange={(e) => filter(setFrom)(e.target.value)} className="w-44" /></label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground"><span className="flex items-center gap-1"><CalendarRange className="size-3" /> To</span><Input type="date" value={to} min={from || undefined} onChange={(e) => filter(setTo)(e.target.value)} className="w-44" /></label>
        {(module !== "all" || from || to) && <button type="button" className="mb-1.5 text-xs font-medium text-primary hover:underline" onClick={() => { setModule("all"); setFrom(""); setTo(""); setPage(1); }}>Clear filters</button>}
        {canDelete ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {picked.size > 0 && <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDialog("selected")}><Trash2 /> Delete selected ({picked.size})</Button>}
            <Button variant="outline" onClick={() => setDialog("older")}><Eraser /> Delete older entries</Button>
          </div>
        ) : <p className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-emerald-600" /> Read-only</p>}
      </section>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {canDelete && <th className="w-10 px-3 py-3"><Checkbox aria-label="Select all on this page" checked={allOnPage} onCheckedChange={(c) => togglePage(!!c)} /></th>}<th className="w-10 px-3 py-3" aria-label="Expand" /><th className="whitespace-nowrap px-4 py-3 text-left">When</th><th className="px-4 py-3 text-left">Who</th><th className="px-4 py-3 text-left">Action</th><th className="px-4 py-3 text-left">Record</th><th className="px-4 py-3 text-left">Reason</th>
              </tr>
            </thead>
            <tbody className={cn("divide-y", loading && "opacity-60 transition-opacity")}>
              {loading && !data && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={7} className="px-4 py-3.5"><Skeleton className="h-5 w-full" /></td></tr>)}
              {rows.map((a) => {
                const kind = kindOf(a.action);
                const isOpen = open === a._id;
                const who = a.actorName ?? "System";
                return (
                  <Fragment key={a._id}>
                    <tr className={cn("cursor-pointer transition-colors hover:bg-primary/[0.03]", (isOpen || picked.has(a._id)) && "bg-primary/[0.04]")} onClick={() => setOpen(isOpen ? null : a._id)}>
                      {canDelete && <td className="px-3 py-3.5" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`Select entry ${a.action}`} checked={picked.has(a._id)} onCheckedChange={(c) => toggleOne(a._id, !!c)} /></td>}
                      <td className="px-3 py-3.5 text-muted-foreground">
                        <button type="button" aria-expanded={isOpen} aria-label={isOpen ? "Hide details" : "Show details"} className="grid size-6 place-items-center rounded-md hover:bg-muted" onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : a._id); }}>{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5"><p className="font-medium">{dayOf(a.createdAt)}</p><p className="text-xs text-muted-foreground">{timeOf(a.createdAt)}</p></td>
                      <td className="px-4 py-3.5"><div className="flex items-center gap-2.5"><span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold", a.actorName ? toneOf(who) : "bg-muted text-muted-foreground")}>{who.trim().charAt(0).toUpperCase()}</span><span className="font-medium">{who}</span></div></td>
                      <td className="px-4 py-3.5"><span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize", KIND_STYLE[kind])}>{verbOf(a.action)}</span><p className="mt-0.5 text-[11px] text-muted-foreground">{titleCase(a.module)}</p></td>
                      <td className="px-4 py-3.5 font-medium">{a.entityType}</td>
                      <td className="max-w-xs px-4 py-3.5 text-muted-foreground"><span className="line-clamp-2">{a.reason || "—"}</span></td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-muted/20"><td colSpan={7} className="px-6 py-4">
                        <p className="mb-3 flex items-center gap-2 text-xs text-muted-foreground"><ScrollText className="size-3.5" /> <span className="font-mono">{a.action}</span> · {formatDateTime(a.createdAt)}</p>
                        <Changes before={a.before} after={a.after} />
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {error && <div role="alert" className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-destructive"><TriangleAlert className="size-4" /> {error}</div>}
        {!loading && !error && rows.length === 0 && <div className="flex flex-col items-center gap-2 px-4 py-14 text-center"><Inbox className="size-6 text-muted-foreground" /><p className="text-sm font-medium">No entries match</p><p className="text-sm text-muted-foreground">Try another module or a wider date range.</p></div>}
        <Pager page={page} pageSize={PAGE_SIZE} total={total} loading={loading} noun="entries" onPageChange={(p) => { setPage(p); setOpen(null); }} />
      </div>
      {dialog === "selected" && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDialog(null); }} destructive title={`Delete ${picked.size} ${picked.size === 1 ? "entry" : "entries"}?`} confirmLabel="Delete permanently" reasonLabel="Why are you deleting them?"
          description="They are removed for good and cannot be brought back. This deletion itself is recorded in the audit log." onConfirm={removeSelected} />
      )}
      {dialog === "older" && (
        <ActionDialog open onOpenChange={(o) => { if (!o) setDialog(null); }} destructive title="Delete older entries" confirmLabel="Delete permanently" reasonLabel="Why are you deleting them?"
          description={`Removes every entry older than the period below${module === "all" ? "" : ` in the ${titleCase(module)} module`}. This cannot be undone, and the deletion itself is recorded in the audit log.`} onConfirm={removeOlder}>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Older than</span>
            <Select items={AGES} value={age} onValueChange={(v) => setAge(v ?? "90")}>
              <SelectTrigger aria-label="Older than" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{AGES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </ActionDialog>
      )}
    </>
  );
}
