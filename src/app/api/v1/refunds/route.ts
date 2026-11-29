import { route } from "@/lib/api/handler";
import { created } from "@/lib/api/response";
import { z } from "zod";
import { objectId } from "@/lib/api/pagination";
import { refundInput, refundPayment } from "@/modules/payments/payment.service";

export const POST = route({
  permission: "payments.payment.refund",
  body: z.object({ paymentId: objectId }).and(refundInput),
  handler: async ({ ctx, scope, body }) => created(await refundPayment(ctx, scope!, body.paymentId, { amount: body.amount, reason: body.reason }), "Refund recorded"),
});
