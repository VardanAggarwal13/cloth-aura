import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { cancelDispatch, optionalReason } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.create",
  body: optionalReason,
  handler: async ({ ctx, scope, params, body }) => ok(await cancelDispatch(ctx, scope!, assertObjectId(params.id).toString(), body.reason), { message: "Dispatch cancelled" }),
});
