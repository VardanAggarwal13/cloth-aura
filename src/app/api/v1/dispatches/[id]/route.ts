import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteDispatch, dispatchPatch, getDispatch, updateDispatch } from "@/modules/dispatches/dispatch.service";

export const GET = route({
  permission: "dispatch.dispatch.read",
  handler: async ({ ctx, scope, params }) => ok(await getDispatch(ctx, scope!, assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "dispatch.dispatch.create",
  body: dispatchPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateDispatch(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Dispatch updated" }),
});

export const DELETE = route({
  permission: "dispatch.dispatch.create",
  handler: async ({ ctx, scope, params }) => ok(await deleteDispatch(ctx, scope!, assertObjectId(params.id).toString()), { message: "Dispatch deleted" }),
});
