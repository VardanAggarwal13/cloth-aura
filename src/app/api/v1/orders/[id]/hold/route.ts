import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { reasonInput } from "@/modules/dispatches/dispatch.service";
import { holdOrder } from "@/modules/orders/order.service";

export const POST = route({
  permission: "orders.order.hold",
  body: reasonInput,
  handler: async ({ ctx, scope, params, body }) => ok(await holdOrder(ctx, scope!, assertObjectId(params.id).toString(), body.reason), { message: "Order put on hold" }),
});
