import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { ordersByStatus } from "@/modules/reports/report.service";

export const GET = route({
  permission: "dashboard.dashboard.read",
  handler: async ({ ctx }) => {
    const scope = await scopeFor(ctx, "orders.order.read");
    if (!scope) throw forbidden();
    return ok(await ordersByStatus(ctx, scope));
  },
});
