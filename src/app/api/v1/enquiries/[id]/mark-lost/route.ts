import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { changeEnquiryStatus } from "@/modules/enquiries/enquiry.service";

export const POST = route({
  permission: "enquiries.enquiry.update",
  body: z.object({ reason: z.string().trim().min(2).max(500) }),
  handler: async ({ ctx, scope, params, body }) =>
    ok(await changeEnquiryStatus(ctx, scope!, assertObjectId(params.id).toString(), "lost", { lostReason: body.reason }), { message: "Enquiry marked as lost" }),
});
