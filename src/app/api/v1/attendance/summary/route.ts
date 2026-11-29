import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { monthlySummary, summaryQuery } from "@/modules/attendance/attendance.service";

export const GET = route({
  permission: "attendance.record.read",
  query: summaryQuery,
  handler: async ({ query }) => ok(await monthlySummary(query)),
});
