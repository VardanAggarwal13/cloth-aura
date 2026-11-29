import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { meQuery, myAttendance } from "@/modules/attendance/attendance.service";

/** Any signed-in employee; the service reports `required: false` when attendance is not enabled for them. */
export const GET = route({
  permission: null,
  query: meQuery,
  handler: async ({ ctx, query }) => ok(await myAttendance(ctx, query)),
});
