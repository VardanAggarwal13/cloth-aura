"use client";

import { useEffect, useMemo, useState } from "react";
import { AlarmClock, Check, CircleCheck, Eye, ListTodo, Pencil, Plus, Trash2, TriangleAlert, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionDialog } from "@/components/common/action-dialog";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { FilterTile } from "@/components/common/filter-tile";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { useNewFlag } from "@/hooks/use-new-flag";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { PRIORITIES, TaskForm, type EditableTask } from "./task-form";

interface Row { _id: string; title: string; description?: string; priority: string; status: string; dueAt?: string; assignedTo?: string; assignedToName?: string; isOverdue: boolean }
interface Counts { open: number; overdue: number; dueToday: number; completed: number }
interface Detail extends Row { createdAt?: string; completedAt?: string; history?: { action: string; at: string; note?: string }[] }

const iconBtn = "inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40";
const danger = "text-destructive hover:bg-destructive/10 hover:text-destructive";
const OPEN = ["pending", "in_progress"];
const dotOf = (p: string) => PRIORITIES.find((x) => x.value === p)?.dot ?? "bg-slate-400";

const ist = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dayDiff = (iso: string) => Math.round((Date.parse(`${ist(new Date(iso))}T00:00:00Z`) - Date.parse(`${ist(new Date())}T00:00:00Z`)) / 86_400_000);
const when = (iso?: string) => (iso ? new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(iso)) : "No due date");

/** "Overdue by 2 days", "Today", "Tomorrow", "In 3 days" for an open task. */
function dueHint(r: Pick<Row, "dueAt" | "status" | "isOverdue">): { text: string; cls: string } | null {
  if (!r.dueAt || !OPEN.includes(r.status)) return null;
  const d = dayDiff(r.dueAt);
  if (r.isOverdue) return { text: d < 0 ? `Overdue by ${-d} day${d === -1 ? "" : "s"}` : "Overdue today", cls: "text-destructive" };
  if (d === 0) return { text: "Due today", cls: "text-amber-700 dark:text-amber-300" };
  if (d === 1) return { text: "Tomorrow", cls: "text-muted-foreground" };
  return { text: `In ${d} days`, cls: "text-muted-foreground" };
}

const TONES = ["bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
function Avatar({ name, size = "size-7" }: { name?: string; size?: string }) {
  const n = name || "?";
  const i = [...n].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length;
  return <span className={cn("grid shrink-0 place-items-center rounded-full text-xs font-semibold", size, TONES[i])} aria-hidden>{n.trim().charAt(0).toUpperCase()}</span>;
}

const HISTORY: Record<string, string> = { created: "Created", updated: "Edited", reassigned: "Moved to another person", completed: "Marked done", cancelled: "Cancelled" };

/** Read-only details of one task, with what happened to it so far. */
function TaskView({ task, canManage, onClose, onEdit, onDelete, onDone }: { task: Row; canManage: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void; onDone: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  useEffect(() => { api<Detail>("GET", `/tasks/${task._id}`).then((r) => setDetail(r.data)).catch(() => undefined); }, [task._id]);
  const hint = dueHint(task);
  const open = OPEN.includes(task.status);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span className={cn("mt-1.5 size-3 shrink-0 rounded-full", dotOf(task.priority))} aria-hidden />
            <div className="min-w-0">
              <DialogTitle className="break-words leading-snug">{task.title}</DialogTitle>
              <DialogDescription className="mt-1.5 flex flex-wrap items-center gap-2"><StatusBadge status={task.status} /><StatusBadge status={task.priority} /></DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="grid max-h-[62vh] gap-4 overflow-y-auto">
          {task.description ? <p className="whitespace-pre-wrap break-words rounded-2xl border bg-muted/30 p-3 text-sm leading-relaxed">{task.description}</p> : <p className="text-sm text-muted-foreground">No details were added.</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">Assigned to</dt><dd className="mt-1 flex items-center gap-2 font-medium"><Avatar name={task.assignedToName} /> <span className="truncate">{task.assignedToName ?? "—"}</span></dd></div>
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">Due</dt><dd className="mt-1 font-medium">{when(task.dueAt)}{hint && <span className={cn("block text-xs font-normal", hint.cls)}>{hint.text}</span>}</dd></div>
            {detail?.createdAt && <div><dt className="text-xs text-muted-foreground">Created</dt><dd className="mt-1 font-medium">{when(detail.createdAt)}</dd></div>}
            {detail?.completedAt && <div><dt className="text-xs text-muted-foreground">Completed</dt><dd className="mt-1 font-medium">{when(detail.completedAt)}</dd></div>}
          </dl>
          {detail?.history && detail.history.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">History</h3>
              <ol className="grid gap-2 border-l pl-4">
                {[...detail.history].reverse().map((h, i) => (
                  <li key={i} className="relative text-sm"><span className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-primary/60" aria-hidden /><span className="font-medium">{HISTORY[h.action] ?? h.action}</span><span className="ml-2 text-xs text-muted-foreground">{when(h.at)}</span></li>
                ))}
              </ol>
            </div>
          )}
          {!detail && <Skeleton className="h-16" />}
        </div>
        <DialogFooter>
          {canManage && <Button variant="outline" className={danger} onClick={onDelete}><Trash2 /> Delete</Button>}
          {canManage && open && <Button variant="outline" onClick={onEdit}><Pencil /> Edit</Button>}
          {open && <Button variant="outline" onClick={onDone}><Check /> Mark done</Button>}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const VIEWS = [{ value: "open", label: "To do" }, { value: "today", label: "Due today" }, { value: "overdue", label: "Overdue" }, { value: "done", label: "Completed" }, { value: "all", label: "All tasks" }];
const PRIORITY_ITEMS = [{ value: "all", label: "Any priority" }, ...PRIORITIES.map((p) => ({ value: p.value, label: p.label }))];

export function TasksPage({ initial }: { initial?: ListInitialData<Row> }) {
  const list = useList<Row>("/tasks", { initialSort: "dueAt", initial });
  const can = useCan();
  const canManage = can("tasks.task.manage");
  const { refetch, setFilter } = list;
  // undefined = closed, null = new task, a task = editing it
  const [form, setForm] = useState<EditableTask | null | undefined>(useNewFlag() ? null : undefined);
  const [seen, setSeen] = useState<Row | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const view = list.filters.view ?? "open";
  const counts = (list.meta?.counts ?? {}) as Partial<Counts>;
  const mine = list.filters.mine === "true";

  const complete = async (r: Row) => {
    try { await api("POST", `/tasks/${r._id}/complete`); toast.success("Task marked done"); refetch(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not complete the task"); }
  };

  const columns = useMemo<AppColumn<Row>[]>(() => [
    {
      id: "actions", header: "Actions",
      cell: ({ row }) => {
        const r = row.original;
        const open = OPEN.includes(r.status);
        return (
          <div className="flex w-[8.75rem] shrink-0 items-center gap-0.5">
            <button type="button" aria-label={`View ${r.title}`} title="View" className={iconBtn} onClick={() => setSeen(r)}><Eye className="size-4" /></button>
            {canManage && open ? <button type="button" aria-label={`Edit ${r.title}`} title="Edit" className={iconBtn} onClick={() => setForm(r)}><Pencil className="size-4" /></button> : <span className="size-8" aria-hidden />}
            {open ? <button type="button" aria-label={`Mark ${r.title} done`} title="Mark done" className={cn(iconBtn, "hover:text-emerald-600")} onClick={() => complete(r)}><Check className="size-4" /></button> : <span className="size-8" aria-hidden />}
            {canManage ? <button type="button" aria-label={`Delete ${r.title}`} title="Delete" className={cn(iconBtn, danger)} onClick={() => setDel(r)}><Trash2 className="size-4" /></button> : <span className="size-8" aria-hidden />}
          </div>
        );
      },
    },
    {
      accessorKey: "title", header: "Task",
      cell: ({ row }) => (
        <div className="flex min-w-0 items-start gap-2.5">
          <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", dotOf(row.original.priority))} aria-hidden />
          <div className="min-w-0"><p className="break-words font-medium leading-snug">{row.original.title}</p><div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><StatusBadge status={row.original.priority} />{row.original.description && <p className="line-clamp-1 min-w-0 max-w-[16rem] text-xs text-muted-foreground">{row.original.description}</p>}</div></div>
        </div>
      ),
    },
    { accessorKey: "assignedToName", header: "Assigned to", cell: ({ row }) => <span className="flex items-center gap-2"><Avatar name={row.original.assignedToName} /><span className="truncate">{row.original.assignedToName ?? "—"}</span></span> },
    {
      accessorKey: "dueAt", header: "Due",
      cell: ({ row }) => { const h = dueHint(row.original); return <div className="leading-tight"><p className={cn("tabular-nums", row.original.isOverdue && "font-medium text-destructive")}>{when(row.original.dueAt)}</p>{h && <p className={cn("text-xs", h.cls)}>{h.text}</p>}</div>; },
    },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [canManage]);

  return (
    <>
      <PageHeader title="Tasks" description="Work assigned to you and your team, soonest due first."
        actions={<PermissionGate permission="tasks.task.manage"><Button onClick={() => setForm(null)}><Plus /> New task</Button></PermissionGate>} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FilterTile label="To do" value={counts.open} hint="Waiting for action" icon={<ListTodo className="size-5" />} tone="primary" active={view === "open"} onClick={() => setFilter("view", "open")} />
        <FilterTile label="Due today" value={counts.dueToday} hint="Still ahead today" icon={<AlarmClock className="size-5" />} tone="amber" active={view === "today"} onClick={() => setFilter("view", "today")} />
        <FilterTile label="Overdue" value={counts.overdue} hint="Past their time" icon={<TriangleAlert className="size-5" />} tone="red" active={view === "overdue"} onClick={() => setFilter("view", "overdue")} />
        <FilterTile label="Completed" value={counts.completed} hint="Done so far" icon={<CircleCheck className="size-5" />} tone="green" active={view === "done"} onClick={() => setFilter("view", "done")} />
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search tasks" />
        <Select items={PRIORITY_ITEMS} value={list.filters.priority ?? "all"} onValueChange={(v) => setFilter("priority", v === "all" ? undefined : (v as string))}>
          <SelectTrigger aria-label="Priority" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>{PRIORITY_ITEMS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
        </Select>
        <button type="button" aria-pressed={mine} onClick={() => setFilter("mine", mine ? undefined : "true")}
          className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", mine && "border-primary bg-primary/10 text-primary")}><UserRound className="size-4" /> My tasks</button>
        <button type="button" aria-pressed={view === "all"} onClick={() => setFilter("view", view === "all" ? "open" : "all")}
          className={cn("inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", view === "all" && "border-primary bg-primary/10 text-primary")}>All tasks</button>
      </div>

      <DataTable columns={columns} data={list.rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={list.total} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit}
        emptyTitle={VIEWS.find((v) => v.value === view)?.value === "open" ? "Nothing to do" : "No tasks here"} emptyHint={view === "open" ? "You are all caught up. Use “New task” to give someone a job." : "No tasks match this view."} />

      {form !== undefined && <TaskForm key={form?._id ?? "new"} task={form} onClose={() => setForm(undefined)} onSaved={refetch} />}
      {seen && <TaskView task={seen} canManage={canManage} onClose={() => setSeen(null)} onEdit={() => { setForm(seen); setSeen(null); }} onDelete={() => { setDel(seen); setSeen(null); }} onDone={() => { complete(seen); setSeen(null); }} />}
      <ActionDialog open={!!del} onOpenChange={(o) => { if (!o) setDel(null); }} destructive title="Delete this task?" confirmLabel="Delete task"
        description={del ? `“${del.title}” will be removed for everyone. This cannot be undone.` : undefined}
        onConfirm={async () => { if (!del) return; await api("DELETE", `/tasks/${del._id}`); toast.success("Task deleted"); refetch(); }} />
    </>
  );
}
