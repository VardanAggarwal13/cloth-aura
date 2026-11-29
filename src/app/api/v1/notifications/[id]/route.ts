import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteNotification } from "@/modules/notifications/notification.service";

export const DELETE = route({ permission: null, handler: async ({ ctx, params }) => { await deleteNotification(ctx.employeeId, assertObjectId(params.id).toString()); return ok(null, { message: "Notification deleted" }); } });
