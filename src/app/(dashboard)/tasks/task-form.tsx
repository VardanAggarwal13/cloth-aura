"use client";

import { useState } from "react";
import { ClipboardPlus, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

export const PRIORITIES = [
  { value: "low", label: "Low", dot: "bg-slate-400", ring: "border-slate-400 bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-200" },
  { value: "medium", label: "Medium", dot: "bg-sky-500", ring: "border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200" },
  { value: "high", label: "High", dot: "bg-amber-500", ring: "border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" },
  { value: "urgent", label: "Urgent", dot: "bg-red-500", ring: "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200" },
] as const;

/** What the form needs from a task row to edit it. */
export interface EditableTask { _id: string; title: string; description?: string; priority: string; dueAt?: string; assignedTo?: string; assignedToName?: string }

const pad = (n: number) => String(n).padStart(2, "0");
/** A Date in the browser's own time as "yyyy-mm-ddThh:mm", for <input type="datetime-local">. */
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const at = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return toLocalInput(d); };
const nextMonday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(10, 0, 0, 0); return toLocalInput(d); };

/**
 * Create a task, or edit `task`. It is mounted fresh each time, so it always starts from the saved values.
 * Editing can also move the task to another person.
 */
export function TaskForm({ task, onClose, onSaved }: { task?: EditableTask | null; onClose: () => void; onSaved: () => void }) {
  const editing = !!task;
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [priority, setPriority] = useState(task?.priority ?? "medium");
  const [due, setDue] = useState(task?.dueAt ? toLocalInput(new Date(task.dueAt)) : "");
  const [assignee, setAssignee] = useState<PickerOption | null>(task?.assignedTo ? { id: task.assignedTo, label: task.assignedToName ?? "Assigned" } : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const chips = [
    ...(new Date().getHours() < 17 ? [{ label: "Today, 6 pm", value: at(0, 18) }] : []),
    { label: "Tomorrow, 10 am", value: at(1, 10) },
    { label: "In 3 days", value: at(3, 10) },
    { label: "Next Monday", value: nextMonday() },
  ];

  async function save() {
    setError(null);
    if (title.trim().length < 2) return setError("Give the task a title (at least 2 letters).");
    setBusy(true);
    try {
      const dueIso = due ? new Date(due).toISOString() : undefined;
      if (task) {
        await api("PATCH", `/tasks/${task._id}`, { title: title.trim(), description: description.trim() || null, priority, dueAt: dueIso ?? null });
        if (assignee && assignee.id !== task.assignedTo) await api("POST", `/tasks/${task._id}/assign`, { assignedTo: assignee.id });
        toast.success("Task updated");
      } else {
        await api("POST", "/tasks", { title: title.trim(), description: description.trim() || undefined, priority, dueAt: dueIso, assignedTo: assignee?.id });
        toast.success("Task created");
      }
      onClose();
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? (e.fieldErrors[0]?.message ?? e.message) : "Could not save the task");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">{editing ? <Pencil className="size-5" /> : <ClipboardPlus className="size-5" />}</span>
            <div className="min-w-0">
              <DialogTitle className="text-lg">{editing ? "Edit task" : "New task"}</DialogTitle>
              <DialogDescription>{editing ? "Change anything. Moving it to someone else notifies them." : "The person you assign it to is notified straight away."}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="grid gap-5">
          <FormField label="What needs to be done?" htmlFor="t-title" required hint={`${title.length}/160`}>
            <Input id="t-title" autoFocus maxLength={160} placeholder="e.g. Call Sharma & Sons about the festival order" className="h-10 text-base" value={title} onChange={(e) => setTitle(e.target.value)} />
          </FormField>

          <FormField label="Details" htmlFor="t-desc" hint="Optional">
            <Textarea id="t-desc" rows={3} maxLength={2000} placeholder="Anything the person should know before starting" value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>

          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Priority</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Priority">
              {PRIORITIES.map((p) => (
                <button key={p.value} type="button" role="radio" aria-checked={priority === p.value} onClick={() => setPriority(p.value)}
                  className={cn("flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", priority === p.value ? p.ring : "bg-card text-muted-foreground")}>
                  <span className={cn("size-2.5 rounded-full", p.dot)} aria-hidden /> {p.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid items-start gap-5 sm:grid-cols-2">
            <div className="grid gap-2">
              <FormField label="Due" htmlFor="t-due" hint="Optional">
                <Input id="t-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
              </FormField>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Due date shortcuts">
                {chips.map((c) => (
                  <button key={c.label} type="button" onClick={() => setDue(c.value)}
                    className={cn("rounded-full border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", due === c.value && "border-primary bg-primary/10 text-primary")}>{c.label}</button>
                ))}
                {due && <button type="button" onClick={() => setDue("")} className="rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground">Clear</button>}
              </div>
            </div>
            <FormField label="Assign to" htmlFor="t-assignee" hint={assignee ? undefined : "Left empty, it is yours"}>
              <SearchSelect<{ _id: string; name: string; email: string }> id="t-assignee" path="/employees" extraQuery={{ status: "active" }} value={assignee} onChange={setAssignee} placeholder="Me" toOption={(e) => ({ id: e._id, label: e.name, hint: e.email })} />
            </FormField>
          </div>

          {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editing ? "Save changes" : "Create task"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
