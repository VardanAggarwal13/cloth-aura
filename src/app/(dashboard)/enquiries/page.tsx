import { load, toListInitial } from "@/lib/server/load";
import { enquiryListQuery, listEnquiries } from "@/modules/enquiries/enquiry.service";
import { EnquiriesPage } from "./enquiries-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("enquiries.enquiry.read", (ctx, scope) => listEnquiries(ctx, scope, enquiryListQuery.parse({}))));
  return <EnquiriesPage initial={initial} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
