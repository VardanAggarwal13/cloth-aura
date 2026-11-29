import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { orderFulfillment } from "@/modules/orders/order.service";

export const GET = route({
  permission: "orders.order.read",
  handler: async ({ ctx, scope, params }) => ok(await orderFulfillment(ctx, scope!, assertObjectId(params.id).toString())),
});
