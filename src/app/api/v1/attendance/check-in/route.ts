import { route } from "@/lib/api/handler";
import { created } from "@/lib/api/response";
import { checkIn, geoInput } from "@/modules/attendance/attendance.service";

/** Only the employee themself, only when "Attendance required" is on for them. The server clock sets the time; the body (optional) carries the browser's location. */
export const POST = route({
  permission: null,
  handler: async ({ ctx, req }) => {
    const text = await req.text();
    return created(await checkIn(ctx, geoInput.parse(text ? JSON.parse(text) : undefined)), "Checked in");
  },
});
