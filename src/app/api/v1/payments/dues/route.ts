import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { dueListQuery, listDues } from "@/modules/payments/payment.service";

/** Parties that still owe money (open orders grouped by customer). */
export const GET = route({
  permission: "payments.payment.read",
  query: dueListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listDues(ctx, scope!, query);
    return ok(rows, { meta });
  },
});
