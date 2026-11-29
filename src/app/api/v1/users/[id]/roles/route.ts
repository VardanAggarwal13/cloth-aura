import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId, objectId } from "@/lib/api/pagination";
import { UserRole } from "@/modules/permissions/rbac.model";
import { setUserRoles } from "@/modules/permissions/role.service";

export const GET = route({
  permission: "employees.employee.read",
  handler: async ({ params }) => ok(await UserRole.find({ userId: assertObjectId(params.id) }).distinct("roleId")),
});

export const PUT = route({
  permission: "roles.role.manage",
  body: z.object({ roleIds: z.array(objectId).max(10) }),
  handler: async ({ ctx, params, body }) =>
    ok(await setUserRoles(ctx, assertObjectId(params.id).toString(), body.roleIds), { message: "Roles updated" }),
});
