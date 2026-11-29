import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { salesReport, rangeQuery, startOfMonth } from "@/modules/reports/report.service";

/** Last six months, grouped by month. */
export const GET = route({
  permission: "dashboard.dashboard.read",
  handler: async ({ ctx }) => {
    const scope = await scopeFor(ctx, "orders.order.read");
    if (!scope) throw forbidden();
    const d = startOfMonth();
    d.setMonth(d.getMonth() - 5);
    return ok(await salesReport(ctx, scope, rangeQuery.parse({ from: d.toISOString(), groupBy: "month" })));
  },
});
