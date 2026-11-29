import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { setOrderStatus } from "@/modules/orders/order.service";

// Declared here (not imported) so the schema always exists when this route starts, whatever order the modules load in.
const body = z.object({ status: z.enum(["processing", "ready_for_dispatch", "dispatched", "delivered"]), reason: z.string().trim().max(500).optional() });

export const POST = route({
  permission: "orders.order.update",
  body,
  handler: async ({ ctx, scope, params, body: b }) => ok(await setOrderStatus(ctx, scope!, assertObjectId(params.id).toString(), b.status, b.reason), { message: "Order status updated" }),
});
