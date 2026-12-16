import { z } from "zod";
import { Types } from "mongoose";
import { auth } from "@/lib/auth/auth";
import { AppError, businessRule, notFound } from "@/lib/errors/app-error";
import { listQuery, pageMeta, prefixRegex, sortSpec, objectId } from "@/lib/api/pagination";
import { recordAudit } from "@/modules/audit/audit.service";
import { Role, UserRole } from "@/modules/permissions/rbac.model";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { Employee } from "./employee.model";

export const employeeListQuery = listQuery(["name", "createdAt", "email"] as const, "name").extend({
  status: z.enum(["active", "inactive"]).optional(),
  departmentId: objectId.optional(),
});

export const employeeCreate = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  mobile: z.string().trim().max(20).optional(),
  departmentId: objectId.optional(),
  password: z.string().min(8).max(128),
  roleIds: z.array(objectId).max(10).default([]),
  attendanceRequired: z.boolean().default(false),
});

export const employeePatch = z
  .object({
    name: z.string().trim().min(2).max(120),
    mobile: z.string().trim().max(20).nullable(),
    departmentId: objectId.nullable(),
    status: z.enum(["active", "inactive"]),
    attendanceRequired: z.boolean(),
  })
  .partial();

export async function listEmployees(q: z.infer<typeof employeeListQuery>) {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.departmentId) filter.departmentId = q.departmentId;
  if (q.search) filter.$or = [{ name: prefixRegex(q.search) }, { email: prefixRegex(q.search) }];

  const [rows, total] = await Promise.all([
    Employee.find(filter)
      .select("name email mobile departmentId status attendanceRequired createdAt")
      .sort(sortSpec(q))
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    Employee.countDocuments(filter),
  ]);

  // Batch-load roles for the page (no N+1).
  const links = await UserRole.find({ userId: { $in: rows.map((r) => r._id) } }).select("userId roleId").lean();
  const roles = await Role.find({ _id: { $in: links.map((l) => l.roleId) } }).select("name").lean();
  const roleName = new Map(roles.map((r) => [String(r._id), r.name]));
  const byUser = new Map<string, { id: string; name: string }[]>();
  for (const l of links) {
    const arr = byUser.get(String(l.userId)) ?? [];
    arr.push({ id: String(l.roleId), name: roleName.get(String(l.roleId)) ?? "?" });
    byUser.set(String(l.userId), arr);
  }
  return { rows: rows.map((r) => ({ ...r, roles: byUser.get(String(r._id)) ?? [] })), meta: pageMeta(q, total) };
}

export async function createEmployee(ctx: AuthContext, input: z.infer<typeof employeeCreate>) {
  const [taken, roleCount, authCtx] = await Promise.all([
    Employee.exists({ email: input.email }),
    input.roleIds.length ? Role.countDocuments({ _id: { $in: input.roleIds }, isActive: true }) : Promise.resolve(0),
    auth.$context,
  ]);
  if (taken) throw new AppError("DUPLICATE_RESOURCE", "An employee with this email already exists");
  if (input.roleIds.length && roleCount !== new Set(input.roleIds).size) throw new AppError("VALIDATION_ERROR", "One or more roles do not exist or are inactive");
  const passwordHash = authCtx.password.hash(input.password); // hashing is CPU work: do it while the user record is being written
  passwordHash.catch(() => undefined);

  const user = await authCtx.internalAdapter.createUser({ email: input.email, name: input.name, emailVerified: true }, { method: "admin" });
  try {
    await authCtx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await passwordHash,
    });
    const employee = await Employee.create({
      _id: new Types.ObjectId(user.id),
      name: input.name,
      email: input.email,
      mobile: input.mobile,
      departmentId: input.departmentId,
      attendanceRequired: input.attendanceRequired,
    });
    if (input.roleIds.length)
      await UserRole.insertMany([...new Set(input.roleIds)].map((roleId) => ({ userId: employee._id, roleId, assignedBy: ctx.employeeId })));
    await recordAudit({ actorId: ctx.employeeId, action: "employee.create", module: "employees", entityType: "Employee", entityId: employee._id, after: { name: input.name, email: input.email, roleIds: input.roleIds } });
    return employee.toObject();
  } catch (e) {
    await authCtx.internalAdapter.deleteUser(user.id).catch(() => undefined); // don't leave an orphan login
    throw e;
  }
}

export async function updateEmployee(ctx: AuthContext, id: string, patch: z.infer<typeof employeePatch>) {
  const employee = await Employee.findById(id);
  if (!employee) throw notFound("Employee");
  if (patch.status === "inactive" && id === String(ctx.employeeId)) throw businessRule("You cannot deactivate your own account");
  const before = employee.toObject();

  if (patch.name !== undefined) employee.name = patch.name;
  if (patch.mobile !== undefined) employee.mobile = patch.mobile ?? undefined;
  if (patch.departmentId !== undefined) employee.departmentId = (patch.departmentId as unknown as Types.ObjectId) ?? undefined;
  if (patch.status !== undefined) employee.status = patch.status;
  if (patch.attendanceRequired !== undefined) employee.attendanceRequired = patch.attendanceRequired;
  await employee.save();

  if (patch.status === "inactive") {
    // Deactivation takes effect immediately: revoke all live sessions.
    const authCtx = await auth.$context;
    await authCtx.internalAdapter.deleteUserSessions(id);
  }
  await recordAudit({ actorId: ctx.employeeId, action: "employee.update", module: "employees", entityType: "Employee", entityId: employee._id, before, after: employee.toObject() });
  return employee.toObject();
}

export async function resetEmployeePassword(ctx: AuthContext, id: string, password: string) {
  const employee = await Employee.findById(id).select("_id").lean();
  if (!employee) throw notFound("Employee");
  const authCtx = await auth.$context;
  await authCtx.internalAdapter.updatePassword(id, await authCtx.password.hash(password));
  await authCtx.internalAdapter.deleteUserSessions(id);
  await recordAudit({ actorId: ctx.employeeId, action: "employee.password.reset", module: "employees", entityType: "Employee", entityId: id });
}
