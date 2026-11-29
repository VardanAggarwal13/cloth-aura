import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteFollowUp, followUpPatch, updateFollowUp } from "@/modules/enquiries/crm-activity.service";

export const PATCH = route({
  permission: "enquiries.enquiry.update",
  body: followUpPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateFollowUp(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Follow-up updated" }),
});

/** Deletes the follow-up / payment promise. */
export const DELETE = route({
  permission: "enquiries.enquiry.update",
  handler: async ({ ctx, scope, params }) => ok(await deleteFollowUp(ctx, scope!, assertObjectId(params.id).toString()), { message: "Deleted" }),
});
