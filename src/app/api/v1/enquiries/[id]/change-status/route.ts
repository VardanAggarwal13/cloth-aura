import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { ENQUIRY_STATUSES } from "@/modules/enquiries/enquiry.model";
import { changeEnquiryStatus } from "@/modules/enquiries/enquiry.service";

export const POST = route({
  permission: "enquiries.enquiry.update",
  body: z.object({ status: z.enum(ENQUIRY_STATUSES), lostReason: z.string().trim().max(500).optional() }),
  handler: async ({ ctx, scope, params, body }) =>
    ok(await changeEnquiryStatus(ctx, scope!, assertObjectId(params.id).toString(), body.status, { lostReason: body.lostReason }), { message: "Status updated" }),
});
