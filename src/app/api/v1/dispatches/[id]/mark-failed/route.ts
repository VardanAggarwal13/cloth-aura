import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { markFailed, reasonInput } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.execute",
  body: reasonInput,
  handler: async ({ ctx, scope, params, body }) => ok(await markFailed(ctx, scope!, assertObjectId(params.id).toString(), body.reason), { message: "Delivery failure recorded" }),
});
