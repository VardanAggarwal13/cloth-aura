import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { activityQuery, customerActivities } from "@/modules/customers/customer-insights.service";

export const GET = route({
  permission: "customers.customer.read",
  query: activityQuery,
  handler: async ({ ctx, scope, params, query }) => {
    const { rows, meta } = await customerActivities(ctx, scope!, assertObjectId(params.id).toString(), query);
    return ok(rows, { meta });
  },
});
