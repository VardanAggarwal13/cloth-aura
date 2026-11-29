import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getQuotation, quotationPatch, updateQuotation } from "@/modules/quotations/quotation.service";

export const GET = route({
  permission: "quotations.quotation.read",
  handler: async ({ ctx, scope, params }) => ok(await getQuotation(ctx, scope!, assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "quotations.quotation.update",
  body: quotationPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateQuotation(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Quotation updated" }),
});
