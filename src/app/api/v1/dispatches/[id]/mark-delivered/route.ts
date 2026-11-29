import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { markDelivered, markDeliveredInput } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.execute",
  body: markDeliveredInput,
  handler: async ({ ctx, scope, params, body }) => ok(await markDelivered(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Marked as delivered" }),
});
