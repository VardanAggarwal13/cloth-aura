import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteAttendance, deleteQuery } from "@/modules/attendance/attendance.service";

/** Removes one attendance record. Needs a reason (?reason=...); audited with a copy of what was removed. */
export const DELETE = route({
  permission: "attendance.record.manage",
  query: deleteQuery,
  handler: async ({ ctx, params, query }) => ok(await deleteAttendance(ctx, assertObjectId(params.id).toString(), query.reason), { message: "Attendance record deleted" }),
});
