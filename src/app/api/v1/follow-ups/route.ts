import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createFollowUp, followUpCreate, followUpQuery, listFollowUps } from "@/modules/enquiries/crm-activity.service";

export const GET = route({
  permission: "enquiries.enquiry.read",
  query: followUpQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listFollowUps(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "enquiries.enquiry.create",
  body: followUpCreate,
  handler: async ({ ctx, body }) => created(await createFollowUp(ctx, body), "Follow-up scheduled"),
});
