import { z } from "zod";
import { route } from "@/lib/api/handler";
import { created } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { forbidden } from "@/lib/errors/app-error";
import { lineRequest } from "@/modules/orders/line-pricing";
import { getEnquiry } from "@/modules/enquiries/enquiry.service";
import { scopeFor } from "@/modules/permissions/permission.service";
import { createQuotation } from "@/modules/quotations/quotation.service";

export const POST = route({
  permission: "quotations.quotation.create",
  body: z.object({ items: z.array(lineRequest).min(1).max(200), validUntil: z.coerce.date().optional(), notes: z.string().trim().max(2000).optional() }),
  handler: async ({ ctx, params, body }) => {
    const scope = await scopeFor(ctx, "enquiries.enquiry.read");
    if (!scope) throw forbidden();
    const enquiry = await getEnquiry(ctx, scope, assertObjectId(params.id).toString()); // enforces access to this enquiry
    return created(await createQuotation(ctx, { ...body, customerId: String(enquiry.customerId), enquiryId: assertObjectId(params.id).toString() }), "Quotation created from enquiry");
  },
});
