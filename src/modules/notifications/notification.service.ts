import { after } from "next/server";
import mongoose, { Schema, Types } from "mongoose";
import { z } from "zod";
import { MAX_LIMIT } from "@/lib/api/pagination";
import { notFound } from "@/lib/errors/app-error";
import { Employee } from "@/modules/employees/employee.model";
import { categoryOfType, MAX_RETENTION_DAYS } from "@/config/notification-categories";
import { getSettings } from "@/modules/settings/settings.service";
import { Role, RolePermission, UserRole } from "@/modules/permissions/rbac.model";

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: { type: String, required: true },
    entityType: String,
    entityId: Schema.Types.ObjectId,
    readAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
schema.index({ userId: 1, readAt: 1, createdAt: -1 });
/** The database removes notifications after the longest period a setting can ask for; the chosen number of days is applied on every read. */
schema.index({ createdAt: 1 }, { expireAfterSeconds: MAX_RETENTION_DAYS * 24 * 60 * 60 });
/** Cut-off used by every read (Settings > Notifications decides the days), so a notice disappears on time. */
const since = async () => new Date(Date.now() - (await getSettings()).notificationRetentionDays * 24 * 60 * 60 * 1000);
export const Notification = mongoose.models.Notification || mongoose.model("Notification", schema);

export interface NotifyInput {
  title: string;
  message: string;
  type: string;
  entityType?: string;
  entityId?: Types.ObjectId | string;
}

/** Best-effort, called AFTER the business transaction commits. Never throws into the caller. */
export async function notify(userIds: (Types.ObjectId | string | undefined | null)[], input: NotifyInput, excludeUserId?: Types.ObjectId | string): Promise<string[]> {
  try {
    const all = [...new Set(userIds.filter(Boolean).map(String))];
    const actor = excludeUserId ? String(excludeUserId) : "";
    // The person who did it is not told about their own action, unless nobody else is involved (a one-person team still sees its activity).
    const others = all.filter((id) => id !== actor);
    let ids = others.length ? others : all;
    if (!ids.length) return [];
    // Roles can switch a kind of notification off in Settings.
    const category = categoryOfType(input.type);
    const off = category ? (await getSettings()).notificationOff[category] ?? [] : [];
    if (off.length) {
      const links = await UserRole.find({ userId: { $in: ids } }).select("userId roleId").lean();
      const roles = new Map<string, string[]>();
      for (const l of links) roles.set(String(l.userId), [...(roles.get(String(l.userId)) ?? []), String(l.roleId)]);
      ids = ids.filter((id) => { const r = roles.get(id) ?? []; return !r.length || r.some((x) => !off.includes(x)); });
      if (!ids.length) return [];
    }
    await Notification.insertMany(ids.map((userId) => ({ ...input, userId })));
    return ids;
  } catch (e) {
    console.error("[notify] failed", e);
    return [];
  }
}

/** Tells the people involved AND everyone whose role holds one of `permissionKeys` (managers, the dispatch team...). */
export async function notifyRoles(permissionKeys: string[], people: (Types.ObjectId | string | undefined | null)[], input: NotifyInput, actor?: Types.ObjectId | string) {
  try {
    const holders = (await Promise.all(permissionKeys.map((k) => usersWithPermission(k)))).flat();
    await notify([...people, ...holders], input, actor);
  } catch (e) {
    console.error("[notifyRoles] failed", e);
  }
}

/** Runs `work` once the response has been sent, so the person saving never waits for notification queries. Outside a request (scripts) it just runs. */
function later(work: () => Promise<unknown>) {
  try {
    after(work);
  } catch {
    void work();
  }
}
/** `notify`, but after the response. Pass a function when the recipients themselves need a lookup. */
export const notifyLater = (userIds: Parameters<typeof notify>[0] | (() => Promise<Parameters<typeof notify>[0]>), input: NotifyInput, actor?: Types.ObjectId | string) =>
  later(async () => notify(typeof userIds === "function" ? await userIds().catch(() => []) : userIds, input, actor));
/** `notifyRoles`, but after the response. */
export const notifyRolesLater = (...args: Parameters<typeof notifyRoles>) => later(() => notifyRoles(...args));

/** Active employees who currently hold `key` through an active role. */
export async function usersWithPermission(key: string): Promise<Types.ObjectId[]> {
  const roleIds = await RolePermission.distinct("roleId", { key });
  const activeRoles = await Role.find({ _id: { $in: roleIds }, isActive: true }).distinct("_id");
  const userIds = await UserRole.find({ roleId: { $in: activeRoles } }).distinct("userId");
  return Employee.find({ _id: { $in: userIds }, status: "active" }).distinct("_id") as Promise<Types.ObjectId[]>;
}

export const notificationQuery = z.object({
  cursor: z.string().regex(/^[0-9a-f]{24}$/).optional(),
  /** Numbered pages: the answer then carries the total. */
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(20),
  unread: z.enum(["true", "false"]).optional(),
});

/** Cursor pagination (newest first, _id tie-break) for the growing notification feed. */
export async function listNotifications(userId: Types.ObjectId, q: z.infer<typeof notificationQuery>) {
  const filter: Record<string, unknown> = { userId, createdAt: { $gte: await since() } };
  if (q.unread === "true") filter.readAt = null;
  if (q.page) {
    const [rows, total] = await Promise.all([Notification.find(filter).sort({ _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), Notification.countDocuments(filter)]);
    return { rows, meta: { pagination: { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) } } };
  }
  if (q.cursor) filter._id = { $lt: new Types.ObjectId(q.cursor) };
  const rows = await Notification.find(filter).sort({ _id: -1 }).limit(q.limit + 1).lean();
  const hasNextPage = rows.length > q.limit;
  const page = hasNextPage ? rows.slice(0, q.limit) : rows;
  return { rows: page, meta: { nextCursor: hasNextPage ? String(page[page.length - 1]._id) : null, hasNextPage } };
}

export const unreadCount = async (userId: Types.ObjectId) => Notification.countDocuments({ userId, readAt: null, createdAt: { $gte: await since() } });

export async function markRead(userId: Types.ObjectId, id: string) {
  const r = await Notification.updateOne({ _id: id, userId, readAt: null }, { readAt: new Date() });
  if (!r.matchedCount && !(await Notification.exists({ _id: id, userId }))) throw notFound("Notification");
}
export const markAllRead = (userId: Types.ObjectId) => Notification.updateMany({ userId, readAt: null }, { readAt: new Date() });
export async function deleteNotification(userId: Types.ObjectId, id: string) {
  const r = await Notification.deleteOne({ _id: id, userId });
  if (!r.deletedCount) throw notFound("Notification");
}

/** "Clear all": removes every notification of this user. */
export const deleteAllNotifications = (userId: Types.ObjectId) => Notification.deleteMany({ userId });
