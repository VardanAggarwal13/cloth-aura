import type { Types } from "mongoose";
import { permissionByKey, type Scope } from "@/config/permissions";
import { Role, UserRole } from "./rbac.model";
import { getSettings } from "@/modules/settings/settings.service";
import { effectivePermissions, type AuthContext } from "./permission.service";

export interface Me {
  user: { id: string; name: string; email: string; departmentId?: string; attendanceRequired: boolean };
  roles: { id: string; name: string }[];
  permissions: { key: string; module: string; resource: string; action: string; scope: Scope }[];
  /** Sidebar order and hidden links, as set in Settings. */
  menu: { order: string[]; hidden: string[] };
}

/** Used by GET /auth/me and the dashboard layout. UI hints only; every API re-checks. */
export async function getMe(ctx: AuthContext): Promise<Me> {
  // The user's active roles come back in ONE query (a join), alongside permissions and settings: a single round-trip.
  const [perms, roles, settings] = await Promise.all([
    effectivePermissions(ctx),
    UserRole.aggregate<{ _id: Types.ObjectId; name: string }>([
      { $match: { userId: ctx.employeeId } },
      { $lookup: { from: Role.collection.name, localField: "roleId", foreignField: "_id", pipeline: [{ $match: { isActive: true } }, { $project: { name: 1 } }], as: "role" } },
      { $unwind: "$role" },
      { $replaceRoot: { newRoot: "$role" } },
      { $sort: { _id: 1 } },
    ]),
    getSettings(),
  ]);
  return {
    menu: { order: settings.menuOrder, hidden: settings.menuHidden },
    user: { id: ctx.userId, name: ctx.name, email: ctx.email, departmentId: ctx.departmentId, attendanceRequired: !!ctx.attendanceRequired },
    roles: roles.map((r) => ({ id: String(r._id), name: r.name })),
    permissions: [...perms].map(([key, scope]) => {
      const d = permissionByKey(key)!;
      return { key, module: d.module, resource: d.resource, action: d.action, scope };
    }),
  };
}
