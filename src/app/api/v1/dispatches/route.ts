import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createDispatch, dispatchCreate, dispatchListQuery, listDispatches } from "@/modules/dispatches/dispatch.service";

export const GET = route({
  permission: "dispatch.dispatch.read",
  query: dispatchListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listDispatches(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "dispatch.dispatch.create",
  body: dispatchCreate,
  handler: async ({ ctx, scope, body }) => created(await createDispatch(ctx, scope!, body), "Dispatch created"),
});
