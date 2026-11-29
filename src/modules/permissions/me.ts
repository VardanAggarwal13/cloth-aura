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
  const [perms, links, settings] = await Promise.all([
    effectivePermissions(ctx),
    UserRole.find({ userId: ctx.employeeId }).select("roleId").lean(),
    getSettings(),
  ]);
  const roles = await Role.find({ _id: { $in: links.map((l) => l.roleId) }, isActive: true }).select("name").lean();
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
