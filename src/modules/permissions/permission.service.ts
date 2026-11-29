import { Types, type QueryFilter } from "mongoose";
import { PERMISSION_KEYS, SCOPE_RANK, type Scope } from "@/config/permissions";
import { forbidden } from "@/lib/errors/app-error";
import { Role, RolePermission, UserRole } from "./rbac.model";
import { Employee } from "@/modules/employees/employee.model";

export interface AuthContext {
  /** Better Auth user id === Employee._id */
  userId: string;
  employeeId: Types.ObjectId;
  name: string;
  email: string;
  departmentId?: string;
  /** Employee must mark attendance (check in / out). */
  attendanceRequired?: boolean;
  requestId: string;
  ip?: string;
  /** Request-scoped memo of effective permissions: key -> highest scope */
  _perms?: Promise<Map<string, Scope>>;
  _deptUsers?: Promise<Types.ObjectId[]>;
}

/**
 * Effective permissions = union over the user's ACTIVE roles; highest scope wins per permission.
 * One aggregation (user roles -> active roles -> grants) instead of three sequential queries.
 */
export async function loadPermissions(employeeId: Types.ObjectId): Promise<Map<string, Scope>> {
  const grants = await UserRole.aggregate<{ key: string; scope: Scope }>([
    { $match: { userId: employeeId } },
    { $lookup: { from: Role.collection.name, localField: "roleId", foreignField: "_id", pipeline: [{ $match: { isActive: true } }, { $project: { _id: 1 } }], as: "active" } },
    { $match: { "active.0": { $exists: true } } },
    { $lookup: { from: RolePermission.collection.name, localField: "roleId", foreignField: "roleId", pipeline: [{ $project: { _id: 0, key: 1, scope: 1 } }], as: "grants" } },
    { $unwind: "$grants" },
    { $replaceRoot: { newRoot: "$grants" } },
  ]);
  const map = new Map<string, Scope>();
  for (const g of grants) {
    if (!PERMISSION_KEYS.has(g.key)) continue; // ignore stale keys no longer in the catalogue
    const cur = map.get(g.key);
    if (!cur || SCOPE_RANK[g.scope] > SCOPE_RANK[cur]) map.set(g.key, g.scope);
  }
  return map;
}

/** Request-scoped memo: the first caller triggers the load, everyone else in the same request reuses it. */
export function effectivePermissions(ctx: AuthContext): Promise<Map<string, Scope>> {
  ctx._perms ??= loadPermissions(ctx.employeeId);
  return ctx._perms;
}

export async function scopeFor(ctx: AuthContext, key: string): Promise<Scope | null> {
  return (await effectivePermissions(ctx)).get(key) ?? null;
}

/** Deny-by-default. Returns the granted scope so callers can narrow queries. */
export async function authorize(ctx: AuthContext, key: string): Promise<Scope> {
  const scope = await scopeFor(ctx, key);
  if (!scope) throw forbidden();
  return scope;
}

function departmentUsers(ctx: AuthContext) {
  ctx._deptUsers ??= ctx.departmentId
    ? Employee.find({ departmentId: ctx.departmentId, status: "active" })
        .distinct("_id")
        .then((ids) => ids as Types.ObjectId[])
    : Promise.resolve([ctx.employeeId]);
  return ctx._deptUsers;
}

interface FieldNames {
  assignedField?: string;
  ownerField?: string;
}

/** Mongo filter restricting a list query to what `scope` allows. Always AND this into the query. */
export async function scopeFilter(
  ctx: AuthContext,
  scope: Scope,
  { assignedField = "assignedTo", ownerField = "createdBy" }: FieldNames = {},
): Promise<QueryFilter<unknown>> {
  switch (scope) {
    case "all":
    case "branch": // single physical location today: branch === all
      return {};
    case "department": {
      const ids = await departmentUsers(ctx);
      return { $or: [{ [assignedField]: { $in: ids } }, { [ownerField]: { $in: ids } }] };
    }
    case "assigned":
      return { [assignedField]: ctx.employeeId };
    case "own":
      return { [ownerField]: ctx.employeeId };
  }
}

/** Single-record scope check (resource-level access control). */
export async function canAccessRecord(
  ctx: AuthContext,
  scope: Scope,
  record: { assignedTo?: unknown; createdBy?: unknown },
): Promise<boolean> {
  const eq = (a: unknown, b: unknown) => a != null && String(a) === String(b);
  switch (scope) {
    case "all":
    case "branch":
      return true;
    case "assigned":
      return eq(record.assignedTo, ctx.employeeId);
    case "own":
      return eq(record.createdBy, ctx.employeeId);
    case "department": {
      const ids = (await departmentUsers(ctx)).map(String);
      return ids.includes(String(record.assignedTo)) || ids.includes(String(record.createdBy));
    }
  }
}

export async function assertAccess(
  ctx: AuthContext,
  scope: Scope,
  record: { assignedTo?: unknown; createdBy?: unknown },
) {
  if (!(await canAccessRecord(ctx, scope, record))) throw forbidden();
}

export const toObjectId = (id: string | Types.ObjectId) => new Types.ObjectId(String(id));
