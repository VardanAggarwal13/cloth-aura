import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { markDispatched, markDispatchedInput } from "@/modules/dispatches/dispatch.service";

/** Records the shipment exactly once: a guarded status change plus an optional Idempotency-Key. */
export const POST = route({
  permission: "dispatch.dispatch.execute",
  body: markDispatchedInput,
  handler: async ({ ctx, scope, req, params, body }) => {
    const id = assertObjectId(params.id).toString();
    return ok(await withIdempotency(ctx, req.headers.get("idempotency-key"), "dispatch.execute", { id, ...body }, () => markDispatched(ctx, scope!, id, body)), { message: "Marked as dispatched" });
  },
});
