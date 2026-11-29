import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { listPayments, paymentCreate, paymentListQuery, recordPayment } from "@/modules/payments/payment.service";

export const GET = route({
  permission: "payments.payment.read",
  query: paymentListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listPayments(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

/** Send an Idempotency-Key header so a retried request can never record the money twice. */
export const POST = route({
  permission: "payments.payment.create",
  body: paymentCreate,
  handler: async ({ ctx, scope, req, body }) =>
    created(await withIdempotency(ctx, req.headers.get("idempotency-key"), "payment.create", body, () => recordPayment(ctx, scope!, body)), "Payment recorded"),
});
