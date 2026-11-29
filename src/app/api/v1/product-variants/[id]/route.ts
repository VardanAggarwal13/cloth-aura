import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { updateVariant, variantPatch } from "@/modules/products/product.service";

export const PATCH = route({
  permission: "products.product.update",
  body: variantPatch,
  handler: async ({ ctx, params, body }) =>
    ok(await updateVariant(ctx, assertObjectId(params.id).toString(), body), { message: "Variant updated" }),
});
