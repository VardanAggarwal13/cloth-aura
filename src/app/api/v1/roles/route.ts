import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createRole, listRoles, roleInput } from "@/modules/permissions/role.service";

export const GET = route({
  permission: "roles.role.read",
  handler: async () => ok(await listRoles()),
});

export const POST = route({
  permission: "roles.role.manage",
  body: roleInput,
  handler: async ({ ctx, body }) => created(await createRole(ctx, body), "Role created successfully"),
});
