import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { Dispatch } from "@/modules/dispatches/dispatch.model";
import { Order } from "@/modules/orders/order.model";
import { loadScoped } from "@/modules/permissions/scoped";

export const GET = route({
  permission: "orders.order.read",
  handler: async ({ ctx, scope, params }) => {
    const id = assertObjectId(params.id).toString();
    await loadScoped(Order, id, scope!, ctx, "Order");
    return ok(await Dispatch.find({ orderId: id }).sort({ createdAt: -1 }).lean());
  },
});
