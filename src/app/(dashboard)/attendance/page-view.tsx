"use client";

import { UrlTabs } from "@/components/common/url-tabs";
import { useMemo, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Clock, Download, ExternalLink, Eye, MapPin, MapPinOff, Pencil, Plus, Search, Trash2, UserCheck, UserMinus, UserRoundCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { Pager, usePaged } from "@/components/common/pager";
import { useCan } from "@/components/common/session-provider";
import { StatCard } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import { GeoLine, GeoPin } from "@/components/attendance/geo-pin";
import { fmtDay, fmtDuration, fmtTime, geoLink, geoWhy, istToIso, monthLabel, toIstTime, todayIst, type AttendanceRecord, type Geo } from "@/components/attendance/format";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

interface DailyRow { employeeId: string; name: string; email: string; state: string; record: AttendanceRecord | null }
interface Daily { date: string; totals: { required: number; present: number; working: number; absent: number; missingCheckout: number }; rows: DailyRow[] }
interface SummaryRow { employeeId: string; name: string; email: string; daysPresent: number; totalMinutes: number; avgMinutesPerDay: number; missingCheckouts: number }
interface Summary { month: string; daysInMonth: number; note: string; rows: SummaryRow[] }
interface EmployeeMonth { employee: { _id: string; name: string; email: string } | null; month: string; records: AttendanceRecord[] }

const STATE_LABEL: Record<string, string> = { working: "Working", completed: "Completed", absent: "Absent", not_checked_in: "Not checked in", missing_checkout: "Missing check-out" };
const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40";
const danger = "text-destructive hover:bg-destructive/10 hover:text-destructive";

/** One day's record for one employee, with everything the dialogs need. */
type Target = { employeeId: string; name: string; email?: string; date: string; record: AttendanceRecord | null; state?: string; dateEditable?: boolean };

const TONES = ["bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
function Avatar({ name }: { name: string }) {
  const i = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length;
  return <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold", TONES[i])} aria-hidden>{name.trim().charAt(0).toUpperCase() || "?"}</span>;
}

/** Day arithmetic on a yyyy-mm-dd key, without time zones getting in the way. */
const shiftDate = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const shiftMonth = (m: string, n: number) => { const x = new Date(`${m}-01T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); };
const longDay = (d: string) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const stateOf = (r: AttendanceRecord | null, date: string) => (!r ? "absent" : r.checkOutAt ? "completed" : date === todayIst() ? "working" : "missing_checkout");

/* ---------------------------------------------------------------- dialogs */

/** Add a missed day or correct times. The server needs a reason and records who changed what. */
function EditDialog({ target, onClose, onSaved }: { target: Target; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(target.date);
  const [inTime, setInTime] = useState(toIstTime(target.record?.checkInAt) || "09:00");
  const [outTime, setOutTime] = useState(toIstTime(target.record?.checkOutAt));

  async function save(reason: string) {
    if (!inTime) throw new Error("Enter the check-in time");
    const checkInAt = istToIso(date, inTime);
    let checkOutAt: string | null = null;
    if (outTime) {
      // A check-out earlier than the check-in means the shift ran past midnight.
      const sameDay = new Date(istToIso(date, outTime)).getTime() > new Date(checkInAt).getTime();
      checkOutAt = sameDay ? istToIso(date, outTime) : new Date(new Date(istToIso(date, outTime)).getTime() + 86_400_000).toISOString();
    }
    await api("PUT", "/attendance/records", { employeeId: target.employeeId, date, checkInAt, checkOutAt, reason });
    toast.success("Attendance saved");
    onSaved();
  }

  return (
    <ActionDialog open onOpenChange={(o) => { if (!o) onClose(); }} title={target.record ? "Edit attendance" : "Add attendance"}
      description={<>{target.name} · times are in Indian time. The change is recorded in the audit log.</>}
      confirmLabel="Save changes" reasonLabel="Reason for this change" onConfirm={save}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5"><Label htmlFor="att-date">Date</Label><Input id="att-date" type="date" value={date} max={todayIst()} disabled={!target.dateEditable} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="att-in">Check-in</Label><Input id="att-in" type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="att-out">Check-out</Label><Input id="att-out" type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} /></div>
      </div>
      <p className="text-xs text-muted-foreground">Leave check-out empty if the employee is still working. A check-out earlier than check-in counts as the next morning (night shift).</p>
    </ActionDialog>
  );
}

function DeleteDialog({ target, onClose, onDone }: { target: Target; onClose: () => void; onDone: () => void }) {
  return (
    <ActionDialog open onOpenChange={(o) => { if (!o) onClose(); }} destructive title="Delete this attendance record?"
      description={<>{target.name} · {fmtDay(target.date)}{target.record ? ` · ${fmtTime(target.record.checkInAt)} → ${fmtTime(target.record.checkOutAt)}` : ""}. The day will count as absent. A copy is kept in the audit log.</>}
      confirmLabel="Delete record" reasonLabel="Reason for deleting" onConfirm={async (reason) => {
        if (!target.record) return;
        await api("DELETE", `/attendance/records/${target.record._id}?reason=${encodeURIComponent(reason)}`);
        toast.success("Attendance record deleted");
        onDone();
      }} />
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: "warn" }) {
  return (
    <div className={cn("rounded-2xl border bg-card p-3", tone === "warn" && "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-bold tabular-nums leading-tight">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function PlaceCard({ title, geo }: { title: string; geo: Geo | null | undefined }) {
  const link = geoLink(geo);
  return (
    <div className="rounded-2xl border bg-card p-3 text-sm">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{link ? <MapPin className="size-3.5 text-emerald-600" /> : <MapPinOff className="size-3.5 text-amber-600" />} {title}</p>
      {link && geo ? (
        <>
          <p className="break-words font-medium leading-snug">{geo.address ?? "Address not available"}</p>
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">{geo.lat}, {geo.lng}{geo.accuracyM != null ? ` · accurate to about ${geo.accuracyM} m` : ""}</p>
          <a href={link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><ExternalLink className="size-3" /> Open in Google Maps</a>
        </>
      ) : <p className="text-muted-foreground">{geo ? geoWhy[geo.status] : "No location was recorded"}</p>}
    </div>
  );
}

/** Read-only details of one day: times, hours, where it was marked from, and who changed it. */
function RecordView({ target, canManage, onClose, onEdit, onDelete }: { target: Target; canManage: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const r = target.record;
  const state = target.state ?? stateOf(r, target.date);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <Avatar name={target.name} />
            <div className="min-w-0">
              <DialogTitle className="truncate">{target.name}</DialogTitle>
              <DialogDescription className="truncate">{target.email ? `${target.email} · ` : ""}{longDay(target.date)}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="grid max-h-[65vh] gap-4 overflow-y-auto">
          <div className="flex items-center gap-2"><StatusBadge status={state} label={STATE_LABEL[state]} /><span className="text-xs text-muted-foreground">{r?.source === "admin" ? "Added or corrected by an administrator" : r ? "Marked by the employee" : "No attendance on this day"}</span></div>
          {r ? (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <Tile label="Check-in" value={fmtTime(r.checkInAt)} />
                <Tile label="Check-out" value={r.checkOutAt ? fmtTime(r.checkOutAt) : "—"} sub={r.checkOutAt ? undefined : state === "working" ? "Still working" : "Not recorded"} tone={!r.checkOutAt && state === "missing_checkout" ? "warn" : undefined} />
                <Tile label="Worked" value={fmtDuration(r.workedMinutes)} />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <PlaceCard title="Check-in location" geo={r.checkInGeo} />
                <PlaceCard title="Check-out location" geo={r.checkOutAt ? r.checkOutGeo : null} />
              </div>
              {r.source === "admin" && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/20">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">Changed by an administrator</p>
                  <p className="mt-0.5 break-words">{r.correctionReason || "No reason was recorded."}</p>
                </div>
              )}
            </>
          ) : <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">There is no check-in for this employee on this day.</p>}
        </div>
        <DialogFooter>
          {canManage && r && <Button variant="outline" className={danger} onClick={onDelete}><Trash2 /> Delete</Button>}
          {canManage && <Button variant="outline" onClick={onEdit}>{r ? <><Pencil /> Edit</> : <><Plus /> Add attendance</>}</Button>}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Holds which of the View / Edit / Delete dialogs is open, and renders it. */
function useRecordDialogs(canManage: boolean, onChanged: () => void) {
  const [view, setView] = useState<Target | null>(null);
  const [edit, setEdit] = useState<Target | null>(null);
  const [del, setDel] = useState<Target | null>(null);
  const dialogs = (
    <>
      {view && <RecordView key={`v${view.employeeId}${view.date}`} target={view} canManage={canManage} onClose={() => setView(null)} onEdit={() => { setEdit(view); setView(null); }} onDelete={() => { setDel(view); setView(null); }} />}
      {edit && <EditDialog key={`e${edit.employeeId}${edit.date}${edit.record?._id ?? "new"}`} target={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onChanged(); }} />}
      {del && <DeleteDialog key={`d${del.employeeId}${del.date}`} target={del} onClose={() => setDel(null)} onDone={() => { setDel(null); onChanged(); }} />}
    </>
  );
  return { openView: setView, openEdit: setEdit, openDelete: setDel, anyOpen: !!(view || edit || del), dialogs };
}

/** View, Edit and Delete icons for one row. The width is fixed so every row lines up whatever is available. */
function RowActions({ target, canManage, h }: { target: Target; canManage: boolean; h: ReturnType<typeof useRecordDialogs> }) {
  const r = target.record;
  return (
    <div className="flex w-[6.75rem] shrink-0 items-center gap-0.5">
      {r ? <button type="button" aria-label={`View ${target.name}, ${fmtDay(target.date)}`} title="View" className={iconBtn} onClick={() => h.openView(target)}><Eye className="size-4" /></button> : <span className="size-8" aria-hidden />}
      {canManage ? (
        <button type="button" aria-label={`${r ? "Edit" : "Add attendance for"} ${target.name}, ${fmtDay(target.date)}`} title={r ? "Edit" : "Add attendance"} className={iconBtn} onClick={() => h.openEdit(target)}>{r ? <Pencil className="size-4" /> : <Plus className="size-4" />}</button>
      ) : <span className="size-8" aria-hidden />}
      {canManage && r ? <button type="button" aria-label={`Delete ${target.name}, ${fmtDay(target.date)}`} title="Delete" className={cn(iconBtn, danger)} onClick={() => h.openDelete(target)}><Trash2 className="size-4" /></button> : <span className="size-8" aria-hidden />}
    </div>
  );
}

/** A small navigation bar: previous, a picker, next. */
function Stepper({ label, children, onPrev, onNext, nextDisabled }: { label: string; children: React.ReactNode; onPrev: () => void; onNext: () => void; nextDisabled: boolean }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <Button variant="outline" size="icon" aria-label={`Previous ${label}`} onClick={onPrev}><ChevronLeft /></Button>
      {children}
      <Button variant="outline" size="icon" aria-label={`Next ${label}`} onClick={onNext} disabled={nextDisabled}><ChevronRight /></Button>
    </div>
  );
}

/* -------------------------------------------------------------------- daily */

type Filter = "all" | "present" | "working" | "absent" | "missing";
const FILTERS: { key: Filter; label: string }[] = [{ key: "all", label: "Everyone" }, { key: "present", label: "Present" }, { key: "working", label: "Working now" }, { key: "absent", label: "Absent" }, { key: "missing", label: "Missing check-out" }];
const matches = (f: Filter, r: DailyRow) => f === "all" || (f === "present" && !!r.record) || (f === "working" && r.state === "working") || (f === "absent" && !r.record) || (f === "missing" && r.state === "missing_checkout");

function DailyTab({ canManage }: { canManage: boolean }) {
  const [date, setDate] = useState(todayIst());
  const { data, loading, error, refetch } = useFetch<Daily>(`/attendance/daily?date=${date}`);
  const h = useRecordDialogs(canManage, refetch);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const t = data?.totals;
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, data?.rows.filter((r) => matches(f.key, r)).length ?? 0])) as Record<Filter, number>, [data]);
  const rows = (data?.rows ?? []).filter((r) => matches(filter, r) && (!q.trim() || `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase())));
  const paged = usePaged(rows, 10, `${date}|${filter}|${q}`);
  const targetOf = (r: DailyRow): Target => ({ employeeId: r.employeeId, name: r.name, email: r.email, date, record: r.record, state: r.state });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
        <Stepper label="day" onPrev={() => setDate(shiftDate(date, -1))} onNext={() => setDate(shiftDate(date, 1))} nextDisabled={date >= todayIst()}>
          <Input type="date" aria-label="Date" value={date} max={todayIst()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />
        </Stepper>
        <div className="flex items-center gap-3">
          <p className="hidden text-sm font-medium sm:block">{longDay(date)}</p>
          <Button variant="outline" onClick={() => setDate(todayIst())} disabled={date === todayIst()}>Today</Button>
        </div>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard title="Attendance required" value={t?.required ?? "—"} icon={Users} />
        <StatCard title="Present" value={t?.present ?? "—"} icon={UserCheck} />
        <StatCard title="Working now" value={t?.working ?? "—"} icon={UserRoundCheck} />
        <StatCard title="Absent / not in" value={t?.absent ?? "—"} icon={UserMinus} tone={t?.absent ? "warn" : undefined} hint={t?.missingCheckout ? `${t.missingCheckout} missing check-out` : undefined} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
              className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", filter === f.key && "border-primary bg-primary/10 text-primary")}>
              {f.label}<span className={cn("rounded-full bg-muted px-1.5 text-[10px] tabular-nums", filter === f.key && "bg-primary/15")}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search employees" placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
        </div>
      </div>

      {loading && !data ? <Skeleton className="h-64 rounded-2xl" /> : (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
          {/* desktop: a table whose columns never move */}
          <div className="hidden md:block">
            <div className="grid grid-cols-[6.75rem_minmax(0,1.6fr)_9.5rem_6rem_6rem_6rem_minmax(0,1.6fr)] items-center gap-x-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground">
              <span>Actions</span><span>Employee</span><span>Status</span><span className="text-right">Check-in</span><span className="text-right">Check-out</span><span className="text-right">Worked</span><span>Location</span>
            </div>
            <ul className="divide-y">
              {paged.slice.map((r) => (
                <li key={r.employeeId} className="grid grid-cols-[6.75rem_minmax(0,1.6fr)_9.5rem_6rem_6rem_6rem_minmax(0,1.6fr)] items-center gap-x-4 px-4 py-3 text-sm transition-colors hover:bg-muted/30">
                  <RowActions target={targetOf(r)} canManage={canManage} h={h} />
                  <div className="flex min-w-0 items-center gap-3"><Avatar name={r.name} /><div className="min-w-0"><p className="truncate font-medium">{r.name}</p><p className="truncate text-xs text-muted-foreground">{r.email}</p></div></div>
                  <div><StatusBadge status={r.state} label={STATE_LABEL[r.state]} /></div>
                  <span className="text-right tabular-nums">{r.record ? fmtTime(r.record.checkInAt) : <span className="text-muted-foreground">—</span>}</span>
                  <span className="text-right tabular-nums">{r.record?.checkOutAt ? fmtTime(r.record.checkOutAt) : <span className="text-muted-foreground">—</span>}</span>
                  <span className="text-right font-semibold tabular-nums">{r.record ? fmtDuration(r.record.workedMinutes) : <span className="font-normal text-muted-foreground">—</span>}</span>
                  <div className="grid min-w-0 gap-1.5">
                    {r.record && (r.record.checkInGeo || r.record.source !== "admin") ? <><GeoLine geo={r.record.checkInGeo} label="In" tone="in" />{r.record.checkOutAt && <GeoLine geo={r.record.checkOutGeo} label="Out" tone="out" />}</> : <span className="text-xs text-muted-foreground">{r.record?.source === "admin" ? "Added by admin" : "—"}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {/* phones: one card per employee */}
          <ul className="divide-y md:hidden">
            {paged.slice.map((r) => (
              <li key={r.employeeId} className="grid gap-3 p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3"><Avatar name={r.name} /><div className="min-w-0"><p className="truncate font-medium">{r.name}</p><p className="truncate text-xs text-muted-foreground">{r.email}</p></div></div>
                  <StatusBadge status={r.state} label={STATE_LABEL[r.state]} />
                </div>
                {r.record && (
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/40 p-2.5 text-center">
                    <div><p className="text-[10px] uppercase text-muted-foreground">In</p><p className="font-semibold tabular-nums">{fmtTime(r.record.checkInAt)}</p></div>
                    <div><p className="text-[10px] uppercase text-muted-foreground">Out</p><p className="font-semibold tabular-nums">{r.record.checkOutAt ? fmtTime(r.record.checkOutAt) : "—"}</p></div>
                    <div><p className="text-[10px] uppercase text-muted-foreground">Worked</p><p className="font-semibold tabular-nums">{fmtDuration(r.record.workedMinutes)}</p></div>
                  </div>
                )}
                {r.record && (r.record.checkInGeo || r.record.source !== "admin") && <div className="flex flex-wrap gap-1.5"><GeoPin geo={r.record.checkInGeo} label="In" />{r.record.checkOutAt && <GeoPin geo={r.record.checkOutGeo} label="Out" />}</div>}
                <div className="-ml-1"><RowActions target={targetOf(r)} canManage={canManage} h={h} /></div>
              </li>
            ))}
          </ul>
          <Pager page={paged.page} pageSize={paged.pageSize} total={rows.length} onPageChange={paged.setPage} noun="employees" />
          {rows.length === 0 && (
            <div className="grid place-items-center gap-1 px-4 py-12 text-center text-sm text-muted-foreground">
              <Clock className="size-6" />
              {data?.rows.length === 0 ? <p>No employee has “Attendance required” switched on. Turn it on from the Employees page.</p> : <p>Nobody matches this filter{q ? " and search" : ""}.</p>}
            </div>
          )}
        </div>
      )}
      {h.dialogs}
    </>
  );
}

/* ------------------------------------------------------------------ monthly */

const csvCell = (v: string | number) => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // stops a name like "=cmd" from running as a spreadsheet formula
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function downloadCsv(s: Summary) {
  const head = ["Employee", "Email", "Days present", "Total hours", "Total time", "Avg hours per day", "Missing check-outs"];
  const rows = s.rows.map((r) => [r.name, r.email, r.daysPresent, (r.totalMinutes / 60).toFixed(2), fmtDuration(r.totalMinutes), (r.avgMinutesPerDay / 60).toFixed(2), r.missingCheckouts]);
  const csv = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `attendance-${s.month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Every day of one employee's month, each with View / Edit / Delete. */
function MonthDialog({ employee, month, canManage, onClose }: { employee: { id: string; name: string; email: string }; month: string; canManage: boolean; onClose: () => void }) {
  const { data, loading, refetch } = useFetch<EmployeeMonth>(`/attendance/records?employeeId=${employee.id}&month=${month}`);
  const h = useRecordDialogs(canManage, refetch);
  const targetOf = (r: AttendanceRecord): Target => ({ employeeId: employee.id, name: employee.name, email: employee.email, date: r.date, record: r });
  const total = data?.records.reduce((a, r) => a + (r.workedMinutes ?? 0), 0) ?? 0;
  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o && !h.anyOpen) onClose(); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <div className="flex items-center gap-3"><Avatar name={employee.name} /><div className="min-w-0"><DialogTitle className="truncate">{employee.name}</DialogTitle><DialogDescription>{monthLabel(month)}{data ? ` · ${data.records.length} day${data.records.length === 1 ? "" : "s"} · ${fmtDuration(total)} worked` : ""}</DialogDescription></div></div>
          </DialogHeader>
          {canManage && <div><Button size="sm" variant="outline" onClick={() => h.openEdit({ employeeId: employee.id, name: employee.name, email: employee.email, date: todayIst().startsWith(month) ? todayIst() : `${month}-01`, record: null, dateEditable: true })}><Plus /> Add a day</Button></div>}
          {loading && !data ? <Skeleton className="h-32" /> : (
            <ul className="max-h-[55vh] divide-y overflow-y-auto rounded-xl border">
              {data?.records.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">No attendance this month.</li>}
              {data?.records.map((r) => (
                <li key={r._id} className="grid grid-cols-[6.75rem_1fr] items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm sm:grid-cols-[6.75rem_7rem_1fr_auto]">
                  <RowActions target={targetOf(r)} canManage={canManage} h={h} />
                  <span className="font-medium">{fmtDay(r.date)}</span>
                  <span className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-muted-foreground sm:col-span-1">
                    {fmtTime(r.checkInAt)} → {r.checkOutAt ? fmtTime(r.checkOutAt) : <span className="text-red-700">no check-out</span>}
                    {r.source === "admin" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">Edited by admin</span>}
                  </span>
                  <b className="col-span-2 tabular-nums sm:col-span-1 sm:text-right">{fmtDuration(r.workedMinutes)}</b>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      {h.dialogs}
    </>
  );
}

function MonthlyTab({ canManage }: { canManage: boolean }) {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const { data, loading, error, refetch } = useFetch<Summary>(`/attendance/summary?month=${month}`);
  const [view, setView] = useState<{ id: string; name: string; email: string } | null>(null);
  const [q, setQ] = useState("");
  const rows = (data?.rows ?? []).filter((r) => !q.trim() || `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const thisMonth = todayIst().slice(0, 7);
  const paged = usePaged(rows, 10, `${month}|${q}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
        <Stepper label="month" onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} nextDisabled={month >= thisMonth}>
          <Input type="month" aria-label="Month" value={month} max={thisMonth} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
        </Stepper>
        <div className="flex items-center gap-2">
          <div className="relative hidden w-56 sm:block"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search employees" placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" /></div>
          <Button variant="outline" disabled={!data?.rows.length} onClick={() => data && downloadCsv(data)}><Download /> Export CSV</Button>
        </div>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      {loading && !data ? <Skeleton className="h-64 rounded-2xl" /> : (
        <>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
            <div className="hidden grid-cols-[4rem_minmax(0,1.5fr)_minmax(0,1.4fr)_6rem_6rem_8rem] items-center gap-x-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-semibold text-muted-foreground md:grid">
              <span>Actions</span><span>Employee</span><span>Days present</span><span className="text-right">Total hours</span><span className="text-right">Avg / day</span><span>Check-outs</span>
            </div>
            <ul className="divide-y">
              {paged.slice.map((r) => {
                const pct = data ? Math.min(100, Math.round((r.daysPresent / Math.max(1, data.daysInMonth)) * 100)) : 0;
                const open = () => setView({ id: r.employeeId, name: r.name, email: r.email });
                return (
                  <li key={r.employeeId} className="grid gap-x-4 gap-y-3 px-4 py-3 text-sm transition-colors hover:bg-muted/30 md:grid-cols-[4rem_minmax(0,1.5fr)_minmax(0,1.4fr)_6rem_6rem_8rem] md:items-center">
                    <div className="hidden md:block"><button type="button" aria-label={`View days of ${r.name}`} title="View days" className={iconBtn} onClick={open}><Eye className="size-4" /></button></div>
                    <div className="flex min-w-0 items-center gap-3"><Avatar name={r.name} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{r.name}</p><p className="truncate text-xs text-muted-foreground">{r.email}</p></div><button type="button" aria-label={`View days of ${r.name}`} className={cn(iconBtn, "md:hidden")} onClick={open}><Eye className="size-4" /></button></div>
                    <div className="min-w-0">
                      <div className="mb-1 flex items-baseline justify-between"><b className="tabular-nums">{r.daysPresent}<span className="font-normal text-muted-foreground"> / {data?.daysInMonth}</span></b><span className="text-xs tabular-nums text-muted-foreground">{pct}%</span></div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Days present"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
                    </div>
                    <p className="flex justify-between md:block md:text-right"><span className="text-xs text-muted-foreground md:hidden">Total hours</span><b className="tabular-nums">{fmtDuration(r.totalMinutes)}</b></p>
                    <p className="flex justify-between md:block md:text-right"><span className="text-xs text-muted-foreground md:hidden">Avg / day</span><b className="tabular-nums">{fmtDuration(r.avgMinutesPerDay)}</b></p>
                    <div>{r.missingCheckouts > 0 ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">{r.missingCheckouts} missing</span> : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">All recorded</span>}</div>
                  </li>
                );
              })}
            </ul>
            <Pager page={paged.page} pageSize={paged.pageSize} total={rows.length} onPageChange={paged.setPage} noun="employees" />
            {rows.length === 0 && (
              <div className="grid place-items-center gap-1 px-4 py-12 text-center text-sm text-muted-foreground"><CalendarClock className="size-6" /><p>{data?.rows.length === 0 ? "No employee has “Attendance required” switched on yet." : "Nobody matches your search."}</p></div>
            )}
          </div>
          {data && <p className="mt-3 text-xs text-muted-foreground">{data.note}</p>}
        </>
      )}
      {view && <MonthDialog employee={view} month={month} canManage={canManage} onClose={() => { setView(null); refetch(); }} />}
    </>
  );
}

export default function AttendancePage() {
  const canManage = useCan()("attendance.record.manage");
  return (
    <>
      <PageHeader title="Attendance" description="Check-ins and check-outs of employees who have “Attendance required” switched on. Use the monthly view for salary." />
      <UrlTabs defaultValue="daily">
        <TabsList><TabsTrigger value="daily">Daily</TabsTrigger><TabsTrigger value="monthly">Monthly summary</TabsTrigger></TabsList>
        <TabsContent value="daily" className="mt-4"><DailyTab canManage={canManage} /></TabsContent>
        <TabsContent value="monthly" className="mt-4"><MonthlyTab canManage={canManage} /></TabsContent>
      </UrlTabs>
    </>
  );
}
