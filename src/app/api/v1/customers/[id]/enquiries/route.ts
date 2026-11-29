import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { forbidden } from "@/lib/errors/app-error";
import { scopeFor } from "@/modules/permissions/permission.service";
import { getCustomer } from "@/modules/customers/customer.service";
import { enquiryListQuery, listEnquiries } from "@/modules/enquiries/enquiry.service";

export const GET = route({
  permission: "enquiries.enquiry.read",
  query: enquiryListQuery,
  handler: async ({ ctx, scope, params, query }) => {
    const id = assertObjectId(params.id).toString();
    const cs = await scopeFor(ctx, "customers.customer.read");
    if (!cs) throw forbidden();
    await getCustomer(ctx, cs, id);
    const { rows, meta } = await listEnquiries(ctx, scope!, { ...query, customerId: id });
    return ok(rows, { meta });
  },
});
