import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createQuotation, listQuotations, quotationCreate, quotationListQuery } from "@/modules/quotations/quotation.service";

export const GET = route({
  permission: "quotations.quotation.read",
  query: quotationListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listQuotations(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "quotations.quotation.create",
  body: quotationCreate,
  handler: async ({ ctx, body }) => created(await createQuotation(ctx, body), "Quotation created successfully"),
});
