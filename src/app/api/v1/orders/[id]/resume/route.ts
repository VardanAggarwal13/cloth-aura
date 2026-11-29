import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { resumeOrder } from "@/modules/orders/order.service";

export const POST = route({
  permission: "orders.order.hold",
  handler: async ({ ctx, scope, params }) => ok(await resumeOrder(ctx, scope!, assertObjectId(params.id).toString()), { message: "Order resumed" }),
});
