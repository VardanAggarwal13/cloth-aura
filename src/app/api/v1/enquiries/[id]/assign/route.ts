import { z } from "zod";
import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId, objectId } from "@/lib/api/pagination";
import { assignEnquiry } from "@/modules/enquiries/enquiry.service";

export const POST = route({
  permission: "enquiries.enquiry.update",
  body: z.object({ assignedTo: objectId }),
  handler: async ({ ctx, scope, params, body }) => ok(await assignEnquiry(ctx, scope!, assertObjectId(params.id).toString(), body.assignedTo), { message: "Enquiry assigned" }),
});
