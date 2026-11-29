import { route } from "@/lib/api/handler";
import { created } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { refundInput, refundPayment } from "@/modules/payments/payment.service";

export const POST = route({
  permission: "payments.payment.refund",
  body: refundInput,
  handler: async ({ ctx, scope, req, params, body }) => {
    const id = assertObjectId(params.id).toString();
    return created(await withIdempotency(ctx, req.headers.get("idempotency-key"), "payment.refund", { id, ...body }, () => refundPayment(ctx, scope!, id, body)), "Refund recorded");
  },
});
