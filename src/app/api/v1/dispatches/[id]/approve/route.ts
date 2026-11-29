import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { approveDispatch, optionalReason } from "@/modules/dispatches/dispatch.service";

/** Approval is its own configurable permission (dispatch.dispatch.approve), never tied to a role name. */
export const POST = route({
  permission: "dispatch.dispatch.approve",
  body: optionalReason,
  handler: async ({ ctx, scope, params, body }) => ok(await approveDispatch(ctx, scope!, assertObjectId(params.id).toString(), body.reason), { message: "Dispatch approved" }),
});
