import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { submitForApproval } from "@/modules/dispatches/dispatch.service";

export const POST = route({
  permission: "dispatch.dispatch.create",
  handler: async ({ ctx, scope, req, params }) => {
    void req;
    return ok(await submitForApproval(ctx, scope!, assertObjectId(params.id).toString()), { message: "Submitted for approval" });
  },
});
