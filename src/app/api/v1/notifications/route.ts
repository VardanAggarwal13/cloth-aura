import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { deleteAllNotifications, listNotifications, notificationQuery } from "@/modules/notifications/notification.service";

/** Any signed-in employee may read their OWN notifications (no permission key needed). */
export const GET = route({
  permission: null,
  query: notificationQuery,
  handler: async ({ ctx, query }) => {
    const { rows, meta } = await listNotifications(ctx.employeeId, query);
    return ok(rows, { meta });
  },
});

/** Clear all of the signed-in employee's own notifications. */
export const DELETE = route({ permission: null, handler: async ({ ctx }) => { const r = await deleteAllNotifications(ctx.employeeId); return ok({ deleted: r.deletedCount }, { message: "Notifications cleared" }); } });
