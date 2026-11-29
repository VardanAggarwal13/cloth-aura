import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { confirmOrder } from "@/modules/orders/order.service";

/** Safe to retry: send an Idempotency-Key header and a repeat returns the original result. */
export const POST = route({
  permission: "orders.order.confirm",
  handler: async ({ ctx, scope, req, params }) => {
    const id = assertObjectId(params.id).toString();
    const result = await withIdempotency(ctx, req.headers.get("idempotency-key"), "order.confirm", { id }, () => confirmOrder(ctx, scope!, id));
    return ok(result, { message: "Order confirmed" });
  },
});
