import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { getCustomer } from "@/modules/customers/customer.service";
import { listOrders, orderListQuery } from "@/modules/orders/order.service";

export const GET = route({
  permission: "orders.order.read",
  query: orderListQuery,
  handler: async ({ ctx, scope, params, query }) => {
    const id = assertObjectId(params.id).toString();
    const cs = await scopeFor(ctx, "customers.customer.read");
    if (!cs) throw forbidden();
    await getCustomer(ctx, cs, id);
    const { rows, meta } = await listOrders(ctx, scope!, { ...query, customerId: id });
    return ok(rows, { meta });
  },
});
