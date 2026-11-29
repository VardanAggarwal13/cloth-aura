import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { resetEmployeePassword } from "@/modules/employees/employee.service";

/** Admin-initiated reset (email-based reset arrives with the Resend integration). Revokes all sessions. */
export const POST = route({
  permission: "employees.employee.manage",
  body: z.object({ password: z.string().min(8).max(128) }),
  handler: async ({ ctx, params, body }) => {
    await resetEmployeePassword(ctx, assertObjectId(params.id).toString(), body.password);
    return ok(null, { message: "Password reset and sessions revoked" });
  },
});
