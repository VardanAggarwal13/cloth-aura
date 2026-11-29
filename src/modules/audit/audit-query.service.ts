import { z } from "zod";
import { MAX_LIMIT, objectId, pageMeta } from "@/lib/api/pagination";
import { Types } from "mongoose";
import { notFound } from "@/lib/errors/app-error";
import { Employee } from "@/modules/employees/employee.model";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { AuditLog } from "./audit.model";

export const auditQuery = z.object({
  cursor: z.string().regex(/^[0-9a-f]{24}$/).optional(),
  /** Numbered pages. When given, the answer carries the total so the screen can show 1 2 3 ... */
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(30),
  module: z.string().trim().max(40).optional(),
  actorId: objectId.optional(),
  entityType: z.string().trim().max(40).optional(),
  entityId: objectId.optional(),
  action: z.string().trim().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** Read-only by design: there is no write or delete path for audit entries through the API. */
export async function listAudit(q: z.infer<typeof auditQuery>) {
  const filter: Record<string, unknown> = {};
  for (const k of ["module", "actorId", "entityType", "entityId", "action"] as const) if (q[k]) filter[k] = q[k];
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.page) {
    const [rows, total] = await Promise.all([AuditLog.find(filter).sort({ _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), AuditLog.countDocuments(filter)]);
    const emps = await Employee.find({ _id: { $in: rows.map((r) => r.actorId).filter(Boolean) } }).select("name").lean();
    const names = new Map(emps.map((e) => [String(e._id), e.name]));
    return { rows: rows.map((r) => ({ ...r, actorName: r.actorId ? names.get(String(r.actorId)) : undefined })), meta: pageMeta({ page: q.page, limit: q.limit } as never, total) };
  }
  if (q.cursor) filter._id = { $lt: new Types.ObjectId(q.cursor) };
  const rows = await AuditLog.find(filter).sort({ _id: -1 }).limit(q.limit + 1).lean();
  const hasNextPage = rows.length > q.limit;
  const page = hasNextPage ? rows.slice(0, q.limit) : rows;
  const emps = await Employee.find({ _id: { $in: page.map((r) => r.actorId).filter(Boolean) } }).select("name").lean();
  const names = new Map(emps.map((e) => [String(e._id), e.name]));
  return { rows: page.map((r) => ({ ...r, actorName: r.actorId ? names.get(String(r.actorId)) : undefined })), meta: { nextCursor: hasNextPage ? String(page[page.length - 1]._id) : null, hasNextPage } };
}

/** Either some chosen entries, or everything older than a number of days (optionally within one module). A reason is always needed. */
export const auditDelete = z.object({
  ids: z.array(objectId).min(1).max(200).optional(),
  olderThanDays: z.number().int().min(1).max(3650).optional(),
  module: z.string().trim().max(40).optional(),
  reason: z.string().trim().min(3).max(300),
}).refine((v) => !!v.ids !== (v.olderThanDays !== undefined), { message: "Choose entries, or an age, not both" });

/**
 * Removes audit entries. This is the one place they can be deleted, it needs its own permission, and the removal itself is
 * written down as a new entry (who, how many, why), so deleting history never happens silently.
 */
export async function deleteAudit(ctx: AuthContext, input: z.infer<typeof auditDelete>) {
  const filter: Record<string, unknown> = input.ids
    ? { _id: { $in: input.ids.map((i) => new Types.ObjectId(i)) } }
    : { createdAt: { $lt: new Date(Date.now() - input.olderThanDays! * 86_400_000) }, ...(input.module ? { module: input.module } : {}) };
  const r = await AuditLog.deleteMany(filter);
  await AuditLog.create({
    actorId: ctx.employeeId, action: "audit.delete", module: "audit", entityType: "AuditLog", reason: input.reason, ipAddress: ctx.ip,
    after: { deleted: r.deletedCount, ...(input.ids ? { selected: input.ids.length } : { olderThanDays: input.olderThanDays, module: input.module ?? "all" }) },
  });
  return { deleted: r.deletedCount };
}

export async function getAudit(id: string) {
  const a = await AuditLog.findById(id).lean();
  if (!a) throw notFound("Audit entry");
  return a;
}
