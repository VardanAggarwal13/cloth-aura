import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { completeFollowUp, followUpComplete } from "@/modules/enquiries/crm-activity.service";

export const POST = route({
  permission: "enquiries.enquiry.update",
  body: followUpComplete,
  handler: async ({ ctx, scope, params, body }) => ok(await completeFollowUp(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Follow-up completed" }),
});
