import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { rejectDispatch, reasonInput } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.approve",
  body: reasonInput,
  handler: async ({ ctx, scope, req, params, body }) => {
    void req;
    return ok(await rejectDispatch(ctx, scope!, assertObjectId(params.id).toString(), body.reason), { message: "Dispatch rejected" });
  },
});
