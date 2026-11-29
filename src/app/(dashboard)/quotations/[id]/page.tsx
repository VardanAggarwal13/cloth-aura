import type { ComponentProps } from "react";
import { load, requireObjectId } from "@/lib/server/load";
import { getQuotation } from "@/modules/quotations/quotation.service";
import { QuotationDetailPage } from "./quotations-detail-view";

// Server Component: loads the record on the server. Unknown or malformed ids render the 404 page.
export default async function Page({ params }: PageProps<"/quotations/[id]">) {
  const id = requireObjectId((await params).id);
  const initial = await load("quotations.quotation.read", (ctx, scope) => getQuotation(ctx, scope, id));
  return <QuotationDetailPage initial={(initial ?? undefined) as ComponentProps<typeof QuotationDetailPage>["initial"]} /* JSON-serialised service result: same shape the API returns */ />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
