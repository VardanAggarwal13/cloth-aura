import { z } from "zod";
import { Types } from "mongoose";
import { PERMISSION_KEYS, SCOPES, permissionByKey } from "@/config/permissions";
import { AppError, businessRule, notFound } from "@/lib/errors/app-error";
import { withTransaction } from "@/lib/database/mongo";
import { recordAudit } from "@/modules/audit/audit.service";
import { Employee } from "@/modules/employees/employee.model";
import { Role, RolePermission, UserRole, Department } from "./rbac.model";
import type { AuthContext } from "./permission.service";

export const roleInput = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  isActive: z.boolean().optional(),
});
export const rolePatch = roleInput.partial();

export const rolePermissionsInput = z.object({
  permissions: z
    .array(z.object({ key: z.string(), scope: z.enum(SCOPES) }))
    .max(200)
    .refine((p) => new Set(p.map((x) => x.key)).size === p.length, "Duplicate permission in request"),
});

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

export async function listRoles() {
  const roles = await Role.find().sort({ name: 1 }).lean();
  const [grantCounts, userCounts] = await Promise.all([
    RolePermission.aggregate([{ $group: { _id: "$roleId", n: { $sum: 1 } } }]),
    UserRole.aggregate([{ $group: { _id: "$roleId", n: { $sum: 1 } } }]),
  ]);
  const g = new Map(grantCounts.map((x) => [String(x._id), x.n]));
  const u = new Map(userCounts.map((x) => [String(x._id), x.n]));
  return roles.map((r) => ({ ...r, permissionCount: g.get(String(r._id)) ?? 0, userCount: u.get(String(r._id)) ?? 0 }));
}

export async function createRole(ctx: AuthContext, input: z.infer<typeof roleInput>) {
  const key = nameKey(input.name);
  if (await Role.exists({ nameKey: key })) throw new AppError("DUPLICATE_RESOURCE", "A role with this name already exists");
  const role = await Role.create({ ...input, nameKey: key });
  await recordAudit({ actorId: ctx.employeeId, action: "role.create", module: "roles", entityType: "Role", entityId: role._id, after: input });
  return role.toObject();
}

export async function updateRole(ctx: AuthContext, id: string, input: z.infer<typeof rolePatch>) {
  const role = await Role.findById(id);
  if (!role) throw notFound("Role");
  const before = role.toObject();
  if (input.name && nameKey(input.name) !== role.nameKey) {
    if (await Role.exists({ nameKey: nameKey(input.name), _id: { $ne: role._id } }))
      throw new AppError("DUPLICATE_RESOURCE", "A role with this name already exists");
    role.name = input.name;
    role.nameKey = nameKey(input.name);
  }
  if (input.description !== undefined) role.description = input.description;
  if (input.isActive !== undefined) {
    if (!input.isActive) await assertNotLastAdminRole(role._id);
    role.isActive = input.isActive;
  }
  await role.save();
  await recordAudit({ actorId: ctx.employeeId, action: "role.update", module: "roles", entityType: "Role", entityId: role._id, before, after: role.toObject() });
  return role.toObject();
}

export async function getRolePermissions(roleId: string) {
  if (!(await Role.exists({ _id: roleId }))) throw notFound("Role");
  return RolePermission.find({ roleId }).select("key module resource action scope -_id").lean();
}

/**
 * Replaces a role's grants. Keys must exist in the server catalogue. Unscoped permissions are stored as "all".
 * Refuses a change that would leave nobody able to manage roles (lock-out protection).
 */
export async function replaceRolePermissions(ctx: AuthContext, roleId: string, input: z.infer<typeof rolePermissionsInput>) {
  const role = await Role.findById(roleId).lean();
  if (!role) throw notFound("Role");
  for (const p of input.permissions) {
    if (!PERMISSION_KEYS.has(p.key)) throw new AppError("VALIDATION_ERROR", `Unknown permission "${p.key}"`);
  }
  const docs = input.permissions.map((p) => {
    const def = permissionByKey(p.key)!;
    return { roleId: role._id, key: def.key, module: def.module, resource: def.resource, action: def.action, scope: def.scoped ? p.scope : "all" };
  });

  const before = await RolePermission.find({ roleId }).select("key scope -_id").lean();
  if (!docs.some((d) => d.key === "roles.role.manage")) await assertNotLastAdminRole(role._id);

  await withTransaction(async (session) => {
    await RolePermission.deleteMany({ roleId }, { session });
    if (docs.length) await RolePermission.insertMany(docs, { session });
    await recordAudit(
      { actorId: ctx.employeeId, action: "role.permissions.replace", module: "roles", entityType: "Role", entityId: role._id, before, after: docs.map((d) => ({ key: d.key, scope: d.scope })) },
      session,
    );
  });
  return docs.length;
}

/** Throws if removing `roleId`'s manage-roles power (or deactivating it) would leave no active user able to manage roles. */
async function assertNotLastAdminRole(roleId: Types.ObjectId) {
  const grantsManage = await RolePermission.exists({ roleId, key: "roles.role.manage" });
  if (!grantsManage) return;
  const otherAdminRoles = await RolePermission.distinct("roleId", { key: "roles.role.manage", roleId: { $ne: roleId } });
  const activeOther = await Role.find({ _id: { $in: otherAdminRoles }, isActive: true }).distinct("_id");
  const holders = await UserRole.find({ roleId: { $in: activeOther } }).distinct("userId");
  const activeHolders = await Employee.countDocuments({ _id: { $in: holders }, status: "active" });
  if (activeHolders === 0)
    throw businessRule("This change would leave no active employee able to manage roles and permissions");
}

export async function setUserRoles(ctx: AuthContext, userId: string, roleIds: string[]) {
  if (userId === String(ctx.employeeId))
    throw new AppError("PERMISSION_DENIED", "You cannot change your own roles"); // prevents self privilege elevation
  const employee = await Employee.findById(userId).lean();
  if (!employee) throw notFound("Employee");
  const unique = [...new Set(roleIds)];
  const found = await Role.find({ _id: { $in: unique }, isActive: true }).select("_id").lean();
  if (found.length !== unique.length) throw new AppError("VALIDATION_ERROR", "One or more roles do not exist or are inactive");

  const before = await UserRole.find({ userId }).distinct("roleId");
  await withTransaction(async (session) => {
    await UserRole.deleteMany({ userId }, { session });
    if (unique.length)
      await UserRole.insertMany(unique.map((roleId) => ({ userId, roleId, assignedBy: ctx.employeeId })), { session });
    await recordAudit(
      { actorId: ctx.employeeId, action: "user.roles.replace", module: "roles", entityType: "Employee", entityId: userId, before, after: unique },
      session,
    );
  });
  return unique;
}

export async function listDepartments() {
  return Department.find().sort({ name: 1 }).lean();
}

export async function createDepartment(ctx: AuthContext, name: string) {
  const key = nameKey(name);
  if (await Department.exists({ nameKey: key })) throw new AppError("DUPLICATE_RESOURCE", "Department already exists");
  const dept = await Department.create({ name: name.trim(), nameKey: key });
  await recordAudit({ actorId: ctx.employeeId, action: "department.create", module: "roles", entityType: "Department", entityId: dept._id, after: { name } });
  return dept.toObject();
}
