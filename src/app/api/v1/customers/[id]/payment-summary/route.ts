import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { customerPaymentSummary } from "@/modules/customers/customer-insights.service";

export const GET = route({
  permission: "payments.payment.read",
  handler: async ({ ctx, params }) => {
    const cs = await scopeFor(ctx, "customers.customer.read");
    if (!cs) throw forbidden();
    return ok(await customerPaymentSummary(ctx, cs, assertObjectId(params.id).toString()));
  },
});
