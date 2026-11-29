import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { getCustomer } from "@/modules/customers/customer.service";
import { resolveInput, resolvePrices } from "@/modules/pricing/pricing.service";

/** Server-resolved prices for a customer's quotation or order lines. Requires access to that customer. */
export const POST = route({
  permission: null,
  body: resolveInput,
  handler: async ({ ctx, body }) => {
    const scope = await scopeFor(ctx, "customers.customer.read");
    if (!scope) throw forbidden();
    await getCustomer(ctx, scope, body.customerId); // enforces record-level scope
    return ok(await resolvePrices(body.customerId, body.items));
  },
});
