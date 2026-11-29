import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { dashboardOverview } from "@/modules/reports/report.service";

export const GET = route({
  permission: "dashboard.dashboard.read",
  handler: async ({ ctx }) => ok(await dashboardOverview(ctx)),
});
