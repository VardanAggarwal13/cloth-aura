import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getRolePermissions, replaceRolePermissions, rolePermissionsInput } from "@/modules/permissions/role.service";

export const GET = route({
  permission: "roles.role.read",
  handler: async ({ params }) => ok(await getRolePermissions(assertObjectId(params.id).toString())),
});

export const PUT = route({
  permission: "roles.role.manage",
  body: rolePermissionsInput,
  handler: async ({ ctx, params, body }) => {
    const count = await replaceRolePermissions(ctx, assertObjectId(params.id).toString(), body);
    return ok({ count }, { message: "Permissions updated" });
  },
});
