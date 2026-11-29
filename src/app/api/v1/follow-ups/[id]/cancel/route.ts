import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { cancelFollowUp } from "@/modules/enquiries/crm-activity.service";

export const POST = route({
  permission: "enquiries.enquiry.update",
  handler: async ({ ctx, scope, params }) => ok(await cancelFollowUp(ctx, scope!, assertObjectId(params.id).toString()), { message: "Follow-up cancelled" }),
});
