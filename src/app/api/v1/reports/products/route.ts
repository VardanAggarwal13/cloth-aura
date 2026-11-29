import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { productsReport, rangeQuery } from "@/modules/reports/report.service";

export const GET = route({
  permission: "reports.report.read",
  query: rangeQuery,
  handler: async ({ ctx, scope, query }) => ok(await productsReport(ctx, scope!, query)),
});
