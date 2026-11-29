import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createEnquiry, enquiryCreate, enquiryListQuery, listEnquiries } from "@/modules/enquiries/enquiry.service";

export const GET = route({
  permission: "enquiries.enquiry.read",
  query: enquiryListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listEnquiries(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "enquiries.enquiry.create",
  body: enquiryCreate,
  handler: async ({ ctx, body }) => created(await createEnquiry(ctx, body), "Enquiry created successfully"),
});
