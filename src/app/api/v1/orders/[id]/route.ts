import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { z } from "zod";
import { deleteDraftOrder, getOrder, orderPatch, updateOrder } from "@/modules/orders/order.service";

export const GET = route({
  permission: "orders.order.read",
  handler: async ({ ctx, scope, params }) => ok(await getOrder(ctx, scope!, assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "orders.order.update",
  body: orderPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateOrder(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Order updated" }),
});

export const DELETE = route({
  permission: "orders.order.cancel",
  query: z.object({ reason: z.string().trim().min(3).max(500) }),
  handler: async ({ ctx, scope, params, query }) => { await deleteDraftOrder(ctx, scope!, assertObjectId(params.id).toString(), query.reason); return ok({ deleted: true }, { message: "Order deleted" }); },
});
