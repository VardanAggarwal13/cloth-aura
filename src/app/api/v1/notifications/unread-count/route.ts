import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { unreadCount } from "@/modules/notifications/notification.service";

export const GET = route({ permission: null, handler: async ({ ctx }) => ok({ count: await unreadCount(ctx.employeeId) }) });
