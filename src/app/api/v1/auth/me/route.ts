import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { getMe } from "@/modules/permissions/me";

/** Permissions returned here are for UI rendering only; every API enforces them again server-side. */
export const GET = route({
  permission: null,
  handler: async ({ ctx }) => ok(await getMe(ctx)),
});
