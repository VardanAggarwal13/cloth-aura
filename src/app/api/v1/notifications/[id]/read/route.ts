import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { markRead } from "@/modules/notifications/notification.service";

export const PATCH = route({ permission: null, handler: async ({ ctx, params }) => { await markRead(ctx.employeeId, assertObjectId(params.id).toString()); return ok(null, { message: "Marked as read" }); } });
