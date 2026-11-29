import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { sendQuotation } from "@/modules/quotations/quotation.service";

export const POST = route({
  permission: "quotations.quotation.send",
  handler: async ({ ctx, scope, params }) => ok(await sendQuotation(ctx, scope!, assertObjectId(params.id).toString()), { message: "Quotation updated" }),
});
