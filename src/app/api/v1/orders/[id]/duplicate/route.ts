import { route } from "@/lib/api/handler";
import { created } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { duplicateOrder } from "@/modules/orders/order.service";

export const POST = route({
  permission: "orders.order.create",
  handler: async ({ ctx, scope, params }) => created(await duplicateOrder(ctx, scope!, assertObjectId(params.id).toString()), "Draft order created with current prices"),
});
