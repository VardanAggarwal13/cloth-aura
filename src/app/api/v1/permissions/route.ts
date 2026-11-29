import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { PERMISSION_CATALOGUE, SCOPES } from "@/config/permissions";

export const GET = route({
  permission: "roles.role.read",
  handler: async () => ok({ permissions: PERMISSION_CATALOGUE, scopes: SCOPES }),
});
