import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deletePayment, getPayment, paymentPatch, updatePayment } from "@/modules/payments/payment.service";

export const GET = route({
  permission: "payments.payment.read",
  handler: async ({ ctx, scope, params }) => ok(await getPayment(ctx, scope!, assertObjectId(params.id).toString())),
});

/** Corrects a payment's details. Changing the amount also moves the order's balance. */
export const PATCH = route({
  permission: "payments.payment.update",
  body: paymentPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updatePayment(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Payment updated" }),
});

/** Deletes a payment entered by mistake (not allowed once part of it was refunded). */
export const DELETE = route({
  permission: "payments.payment.delete",
  handler: async ({ ctx, scope, params }) => ok(await deletePayment(ctx, scope!, assertObjectId(params.id).toString()), { message: "Payment deleted" }),
});
