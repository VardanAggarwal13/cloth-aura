import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { customerSummary } from "@/modules/customers/customer-insights.service";

export const GET = route({
  permission: "customers.customer.read",
  handler: async ({ ctx, scope, params }) => ok(await customerSummary(ctx, scope!, assertObjectId(params.id).toString())),
});
