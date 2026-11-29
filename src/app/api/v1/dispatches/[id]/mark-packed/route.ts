import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { markPacked } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.execute",
  handler: async ({ ctx, scope, req, params }) => {
    void req;
    return ok(await markPacked(ctx, scope!, assertObjectId(params.id).toString()), { message: "Marked as packed" });
  },
});
