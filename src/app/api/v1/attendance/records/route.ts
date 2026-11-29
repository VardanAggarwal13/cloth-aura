import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { correctAttendance, correctionInput, employeeMonth, recordsQuery } from "@/modules/attendance/attendance.service";

/** One employee's days for a month. */
export const GET = route({
  permission: "attendance.record.read",
  query: recordsQuery,
  handler: async ({ query }) => ok(await employeeMonth(query)),
});

/** Add a missed day or correct times (upsert by employee + date). Needs a reason; audited. */
export const PUT = route({
  permission: "attendance.record.manage",
  body: correctionInput,
  handler: async ({ ctx, body }) => ok(await correctAttendance(ctx, body), { message: "Attendance saved" }),
});
