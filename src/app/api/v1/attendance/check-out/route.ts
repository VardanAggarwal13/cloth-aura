import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { checkOut, geoInput } from "@/modules/attendance/attendance.service";

export const POST = route({
  permission: null,
  handler: async ({ ctx, req }) => {
    const text = await req.text();
    return ok(await checkOut(ctx, geoInput.parse(text ? JSON.parse(text) : undefined)), { message: "Checked out" });
  },
});
