import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { markDone } from "@/modules/dispatches/dispatch.service";

/** The only step after creating a dispatch: it has gone out. A second request is refused, so nothing is counted twice. */
export const POST = route({
  permission: "dispatch.dispatch.execute",
  handler: async ({ ctx, scope, params }) => ok(await markDone(ctx, scope!, assertObjectId(params.id).toString()), { message: "Marked as done" }),
});
