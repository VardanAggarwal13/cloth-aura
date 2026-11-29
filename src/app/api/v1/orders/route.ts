import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createOrder, listOrders, orderCreate, orderListQuery } from "@/modules/orders/order.service";

export const GET = route({
  permission: "orders.order.read",
  query: orderListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listOrders(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "orders.order.create",
  body: orderCreate,
  handler: async ({ ctx, body }) => created(await createOrder(ctx, body), "Order created successfully"),
});
