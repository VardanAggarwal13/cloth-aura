import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { completeOrder } from "@/modules/orders/order.service";

export const POST = route({
  permission: "orders.order.complete",
  handler: async ({ ctx, scope, params }) => ok(await completeOrder(ctx, scope!, assertObjectId(params.id).toString()), { message: "Order completed" }),
});
