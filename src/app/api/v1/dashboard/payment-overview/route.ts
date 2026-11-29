import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { paymentOverview } from "@/modules/reports/report.service";

export const GET = route({
  permission: "dashboard.dashboard.read",
  handler: async ({ ctx }) => {
    const scope = await scopeFor(ctx, "payments.payment.read");
    if (!scope) throw forbidden();
    return ok(await paymentOverview(ctx, scope));
  },
});
