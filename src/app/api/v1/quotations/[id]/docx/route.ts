import { NextResponse } from "next/server";
import { route } from "@/lib/api/handler";
import { assertObjectId } from "@/lib/api/pagination";
import { quotationDocx } from "@/modules/quotations/quotation.service";

/** The quotation as an editable Word document (.docx). Same permission and scope rules as the PDF. */
export const GET = route({
  permission: "quotations.quotation.read",
  handler: async ({ ctx, scope, params }) => {
    const { buffer, number } = await quotationDocx(ctx, scope!, assertObjectId(params.id).toString());
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": `attachment; filename="Quotation-${number}.docx"`,
        "cache-control": "no-store",
      },
    });
  },
});
