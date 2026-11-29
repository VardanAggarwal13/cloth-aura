import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { notFound } from "@/lib/errors/app-error";
import { Role } from "@/modules/permissions/rbac.model";
import { rolePatch, updateRole } from "@/modules/permissions/role.service";

export const GET = route({
  permission: "roles.role.read",
  handler: async ({ params }) => {
    const role = await Role.findById(assertObjectId(params.id)).lean();
    if (!role) throw notFound("Role");
    return ok(role);
  },
});

export const PATCH = route({
  permission: "roles.role.manage",
  body: rolePatch,
  handler: async ({ ctx, params, body }) => ok(await updateRole(ctx, assertObjectId(params.id).toString(), body), { message: "Role updated" }),
});

/** Roles are deactivated, never deleted. */
export const DELETE = route({
  permission: "roles.role.manage",
  handler: async ({ ctx, params }) =>
    ok(await updateRole(ctx, assertObjectId(params.id).toString(), { isActive: false }), { message: "Role deactivated" }),
});
