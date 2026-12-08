import mongoose, { Schema, Types } from "mongoose";
import { z } from "zod";
import { AppError, forbidden, notFound } from "@/lib/errors/app-error";
import { containsRegex, listQuery, objectId, pageMeta, sortSpec } from "@/lib/api/pagination";
import { lookupOne } from "@/lib/database/lookup";
import { recordAudit } from "@/modules/audit/audit.service";
import { Employee } from "@/modules/employees/employee.model";
import { notifyLater } from "@/modules/notifications/notification.service";
import { assertAccess, scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, maxlength: 2000 },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    relatedEntityType: { type: String, enum: ["Customer", "Enquiry", "Quotation", "Order", "Dispatch", "Internal"] },
    relatedEntityId: Schema.Types.ObjectId,
    priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "medium" },
    status: { type: String, enum: ["pending", "in_progress", "completed", "cancelled"], default: "pending" },
    dueAt: Date,
    completedAt: Date,
    history: { type: [{ action: String, at: Date, by: Schema.Types.ObjectId, note: String, _id: false }], default: [] },
  },
  { timestamps: true },
);
taskSchema.index({ assignedTo: 1, status: 1, dueAt: 1 });
taskSchema.index({ relatedEntityType: 1, relatedEntityId: 1 });
export const Task = mongoose.models.Task || mongoose.model("Task", taskSchema);

export const taskCreate = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  assignedTo: objectId.optional(),
  relatedEntityType: z.enum(["Customer", "Enquiry", "Quotation", "Order", "Dispatch", "Internal"]).optional(),
  relatedEntityId: objectId.optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  dueAt: z.coerce.date().optional(),
});
export const taskPatch = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).nullable(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  dueAt: z.coerce.date().nullable(),
  status: z.enum(["pending", "in_progress"]),
}).partial();
export const taskListQuery = listQuery(["dueAt", "createdAt", "priority"] as const, "dueAt").extend({
  status: z.enum(["pending", "in_progress", "completed", "cancelled"]).optional(),
  assignedTo: objectId.optional(),
  overdue: z.enum(["true"]).optional(),
  relatedEntityId: objectId.optional(),
  /** open (default) | today | overdue | done | all. Replaces status/overdue for the page. */
  view: z.enum(["open", "today", "overdue", "done", "all"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  /** Only tasks assigned to the signed-in user. */
  mine: z.enum(["true"]).optional(),
});

const IST_OFFSET_MS = 330 * 60_000;
const startOfTodayIst = (now = new Date()) => new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / 86_400_000) * 86_400_000 - IST_OFFSET_MS);
const OPEN = ["pending", "in_progress"];

const log = (action: string, by: Types.ObjectId, note?: string) => ({ action, at: new Date(), by, note });

export async function listTasks(ctx: AuthContext, scope: Scope, q: z.infer<typeof taskListQuery>) {
  const scoped = await scopeFilter(ctx, scope);
  const now = new Date();
  const endOfToday = new Date(startOfTodayIst(now).getTime() + 86_400_000);
  const filter: Record<string, unknown> = { ...scoped };
  if (q.status) filter.status = q.status;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.mine) filter.assignedTo = ctx.employeeId;
  if (q.priority) filter.priority = q.priority;
  if (q.relatedEntityId) filter.relatedEntityId = q.relatedEntityId;
  if (q.search) filter.title = containsRegex(q.search);
  if (q.overdue) Object.assign(filter, { status: { $in: OPEN }, dueAt: { $lt: now } });
  // The page's views. Nothing chosen = what is still to do.
  const view = q.view ?? (q.status || q.overdue ? "all" : "open");
  if (view === "open") filter.status = { $in: OPEN };
  else if (view === "today") Object.assign(filter, { status: { $in: OPEN }, dueAt: { $gte: now, $lt: endOfToday } });
  else if (view === "overdue") Object.assign(filter, { status: { $in: OPEN }, dueAt: { $lt: now } });
  else if (view === "done") filter.status = "completed";

  // Soonest due first, and tasks without a due date after the dated ones (a plain ascending sort would put them first).
  const asc = q.sortBy === "dueAt" && !(view === "done" || view === "all");
  const sort = { ...sortSpec({ ...q, sortOrder: q.sortBy === "dueAt" ? (view === "done" || view === "all" ? q.sortOrder : "asc") : q.sortOrder }) } as Record<string, 1 | -1>;
  const [rows, total, groups] = await Promise.all([
    Task.aggregate<Record<string, unknown> & { _id: Types.ObjectId; assignedTo: Types.ObjectId; status: string; dueAt?: Date; _assignee?: { name: string } }>([
      { $match: filter },
      ...(asc ? [{ $addFields: { _noDue: { $cond: [{ $ifNull: ["$dueAt", false] }, 0, 1] } } }, { $sort: { _noDue: 1 as const, ...sort } }] : [{ $sort: sort }]),
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: { _noDue: 0 } },
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"), // names joined in the same round-trip, after the limit
    ]),
    Task.countDocuments(filter),
    // Everything the user may see, for the summary cards (independent of the page's filters).
    Task.aggregate<{ _id: string; n: number; overdue: number; today: number }>([
      { $match: scoped },
      { $group: { _id: "$status", n: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $lt: ["$dueAt", now] }, { $gt: ["$dueAt", null] }] }, 1, 0] } }, today: { $sum: { $cond: [{ $and: [{ $gte: ["$dueAt", now] }, { $lt: ["$dueAt", endOfToday] }] }, 1, 0] } } } },
    ]),
  ]);
  const counts = { open: 0, overdue: 0, dueToday: 0, completed: 0 };
  for (const g of groups) {
    if (OPEN.includes(g._id)) { counts.open += g.n; counts.overdue += g.overdue; counts.dueToday += g.today; }
    else if (g._id === "completed") counts.completed += g.n;
  }
  return { rows: rows.map(({ _assignee, ...r }) => ({ ...r, assignedToName: _assignee?.name, isOverdue: OPEN.includes(r.status) && !!r.dueAt && r.dueAt < now })), meta: { ...pageMeta(q, total), counts } };
}

export const getTask = (ctx: AuthContext, scope: Scope, id: string) => loadScoped(Task, id, scope, ctx, "Task");

async function resolveAssignee(ctx: AuthContext, requested?: string) {
  if (!requested || requested === String(ctx.employeeId)) return ctx.employeeId;
  if (!(await Employee.exists({ _id: requested, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
  return new Types.ObjectId(requested);
}

export async function createTask(ctx: AuthContext, input: z.infer<typeof taskCreate>) {
  const assignedTo = await resolveAssignee(ctx, input.assignedTo);
  const t = await Task.create({ ...input, assignedTo, createdBy: ctx.employeeId, history: [log("created", ctx.employeeId)] });
  notifyLater([assignedTo], { title: "Task assigned", message: input.title, type: "task.assigned", entityType: "Task", entityId: t._id }, ctx.employeeId);
  await recordAudit({ actorId: ctx.employeeId, action: "task.create", module: "tasks", entityType: "Task", entityId: t._id, after: { title: input.title, assignedTo: String(assignedTo) } });
  return t.toObject();
}

export async function updateTask(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof taskPatch>) {
  const t = await Task.findById(id);
  if (!t) throw notFound("Task");
  await assertAccess(ctx, scope, t);
  if (["completed", "cancelled"].includes(t.status)) throw new AppError("INVALID_STATUS_TRANSITION", `A ${t.status} task can no longer be edited`);
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) t.set(k, v === null ? undefined : v);
  t.history.push(log("updated", ctx.employeeId));
  await t.save();
  return t.toObject();
}

export async function assignTask(ctx: AuthContext, scope: Scope, id: string, assigneeId: string) {
  const t = await Task.findById(id);
  if (!t) throw notFound("Task");
  await assertAccess(ctx, scope, t);
  if (["completed", "cancelled"].includes(t.status)) throw new AppError("INVALID_STATUS_TRANSITION", "This task is closed");
  const assignedTo = await resolveAssignee(ctx, assigneeId);
  t.history.push(log("reassigned", ctx.employeeId, `${t.assignedTo} -> ${assignedTo}`));
  t.assignedTo = assignedTo;
  await t.save();
  notifyLater([assignedTo], { title: "Task assigned to you", message: t.title, type: "task.assigned", entityType: "Task", entityId: t._id }, ctx.employeeId);
  return t.toObject();
}

/** The assignee may always complete their own task; completing someone else's needs the manage permission. */
export async function completeTask(ctx: AuthContext, id: string) {
  const t = await Task.findById(id).lean<{ assignedTo: Types.ObjectId; createdBy: Types.ObjectId; title: string }>();
  if (!t) throw notFound("Task");
  const isAssignee = String(t.assignedTo) === String(ctx.employeeId);
  if (!isAssignee) {
    const manage = await scopeFor(ctx, "tasks.task.manage");
    if (!manage) throw forbidden();
    await assertAccess(ctx, manage, t);
  }
  const res = await Task.findOneAndUpdate({ _id: id, status: { $in: ["pending", "in_progress"] } }, { status: "completed", completedAt: new Date(), $push: { history: log("completed", ctx.employeeId) } }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("INVALID_STATUS_TRANSITION", "This task is already closed");
  notifyLater([t.createdBy], { title: "Task completed", message: t.title, type: "task.completed", entityType: "Task", entityId: id }, ctx.employeeId);
  return res;
}

export async function cancelTask(ctx: AuthContext, scope: Scope, id: string) {
  await loadScoped(Task, id, scope, ctx, "Task");
  const res = await Task.findOneAndUpdate({ _id: id, status: { $in: ["pending", "in_progress"] } }, { status: "cancelled", $push: { history: log("cancelled", ctx.employeeId) } }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("INVALID_STATUS_TRANSITION", "This task is already closed");
  return res;
}

/** Removes a task for good (for example one created by mistake). The audit log keeps what was removed. */
export async function deleteTask(ctx: AuthContext, scope: Scope, id: string) {
  const t = (await loadScoped(Task, id, scope, ctx, "Task")) as { _id: Types.ObjectId; title: string; status: string; assignedTo: Types.ObjectId };
  await Task.deleteOne({ _id: t._id });
  await recordAudit({ actorId: ctx.employeeId, action: "task.delete", module: "tasks", entityType: "Task", entityId: t._id, before: { title: t.title, status: t.status, assignedTo: String(t.assignedTo) }, after: { deleted: true } });
  return { _id: String(t._id) };
}
