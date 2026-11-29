import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { customerCreate, customerListQuery } from "@/modules/customers/customer.schema";
import { createCustomer, listCustomers } from "@/modules/customers/customer.service";

export const GET = route({
  permission: "customers.customer.read",
  query: customerListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listCustomers(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "customers.customer.create",
  body: customerCreate,
  handler: async ({ ctx, body }) => created(await createCustomer(ctx, body), "Customer created successfully"),
});
