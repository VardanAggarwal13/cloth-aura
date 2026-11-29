import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { withIdempotency } from "@/modules/idempotency/idempotency.service";
import { convertQuotation } from "@/modules/quotations/quotation.service";

/** Idempotent by design: repeating it returns the same order (also enforced by a unique index). */
export const POST = route({
  permission: "orders.order.create",
  handler: async ({ ctx, scope, req, params }) => {
    const id = assertObjectId(params.id).toString();
    const r = await withIdempotency(ctx, req.headers.get("idempotency-key"), "quotation.convert", { id }, () => convertQuotation(ctx, scope!, id));
    return ok(r, { message: r.alreadyConverted ? "Quotation was already converted" : "Order created from quotation", status: r.alreadyConverted ? 200 : 201 });
  },
});
