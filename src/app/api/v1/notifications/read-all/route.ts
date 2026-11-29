import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { markAllRead } from "@/modules/notifications/notification.service";

export const POST = route({ permission: null, handler: async ({ ctx }) => { await markAllRead(ctx.employeeId); return ok(null, { message: "All notifications marked as read" }); } });
