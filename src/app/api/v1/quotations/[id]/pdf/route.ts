import { NextResponse } from "next/server";
import { route } from "@/lib/api/handler";
import { assertObjectId } from "@/lib/api/pagination";
import { quotationPdf } from "@/modules/quotations/quotation.service";

export const GET = route({
  permission: "quotations.quotation.read",
  handler: async ({ ctx, scope, params }) => {
    const pdf = await quotationPdf(ctx, scope!, assertObjectId(params.id).toString());
    return new NextResponse(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="quotation-${params.id}.pdf"` } });
  },
});
