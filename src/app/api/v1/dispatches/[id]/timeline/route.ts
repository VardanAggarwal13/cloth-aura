import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getDispatch } from "@/modules/dispatches/dispatch.service";

export const GET = route({
  permission: "dispatch.dispatch.read",
  handler: async ({ ctx, scope, params }) => ok((await getDispatch(ctx, scope!, assertObjectId(params.id).toString())).timeline ?? []),
});
