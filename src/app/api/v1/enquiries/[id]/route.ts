import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { deleteEnquiry, enquiryPatch, getEnquiry, updateEnquiry } from "@/modules/enquiries/enquiry.service";

export const GET = route({
  permission: "enquiries.enquiry.read",
  handler: async ({ ctx, scope, params }) => ok(await getEnquiry(ctx, scope!, assertObjectId(params.id).toString())),
});

export const DELETE = route({
  permission: "enquiries.enquiry.delete",
  handler: async ({ ctx, scope, params }) => {
    await deleteEnquiry(ctx, scope!, assertObjectId(params.id).toString());
    return ok({ deleted: true }, { message: "Enquiry deleted" });
  },
});

export const PATCH = route({
  permission: "enquiries.enquiry.update",
  body: enquiryPatch,
  handler: async ({ ctx, scope, params, body }) => ok(await updateEnquiry(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Enquiry updated" }),
});
