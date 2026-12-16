import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { pushSubscriptionInput, pushUnsubscribeInput, removePushSubscription, savePushSubscription } from "@/modules/push/push.service";

/** Reminders are personal: any signed-in employee manages only their own browsers. */
export const POST = route({
  permission: null,
  body: pushSubscriptionInput,
  handler: async ({ ctx, body, req }) => {
    await savePushSubscription(ctx.employeeId, body, req.headers.get("user-agent") ?? undefined);
    return ok({ subscribed: true }, { message: "Reminders are on for this device" });
  },
});

export const DELETE = route({
  permission: null,
  body: pushUnsubscribeInput,
  handler: async ({ ctx, body }) => {
    await removePushSubscription(ctx.employeeId, body.endpoint);
    return ok({ subscribed: false }, { message: "Reminders are off for this device" });
  },
});
