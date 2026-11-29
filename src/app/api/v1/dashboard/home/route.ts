import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { dashboardHome, homeQuery } from "@/modules/reports/dashboard-home.service";

export const GET = route({
  permission: "dashboard.dashboard.read",
  query: homeQuery,
  handler: async ({ ctx, query }) => ok(await dashboardHome(ctx, query.days)),
});
