import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { dailyBoard, dailyQuery } from "@/modules/attendance/attendance.service";

export const GET = route({
  permission: "attendance.record.read",
  query: dailyQuery,
  handler: async ({ query }) => ok(await dailyBoard(query)),
});
