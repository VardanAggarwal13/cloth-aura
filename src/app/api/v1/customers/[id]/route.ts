import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { customerPatch } from "@/modules/customers/customer.schema";
import { deleteCustomer, getCustomer, updateCustomer } from "@/modules/customers/customer.service";

export const GET = route({
  permission: "customers.customer.read",
  handler: async ({ ctx, scope, params }) => ok(await getCustomer(ctx, scope!, assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "customers.customer.update",
  body: customerPatch,
  handler: async ({ ctx, scope, params, body }) =>
    ok(await updateCustomer(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Customer updated" }),
});

/**
 * Permanently deletes a customer who has no orders, quotations or payments (their follow-ups, calls, enquiries and
 * negotiated prices go with them). Otherwise answers 422 and the customer should be marked Inactive instead.
 */
export const DELETE = route({
  permission: "customers.customer.delete",
  handler: async ({ ctx, scope, params }) =>
    ok(await deleteCustomer(ctx, scope!, assertObjectId(params.id).toString()), { message: "Customer deleted" }),
});
