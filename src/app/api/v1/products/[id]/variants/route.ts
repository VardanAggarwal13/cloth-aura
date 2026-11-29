import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { ProductVariant } from "@/modules/products/product.model";
import { createVariant, variantCreate } from "@/modules/products/product.service";

export const GET = route({
  permission: "products.product.read",
  handler: async ({ params }) => ok(await ProductVariant.find({ productId: assertObjectId(params.id) }).sort({ sku: 1 }).lean()),
});

export const POST = route({
  permission: "products.product.update",
  body: variantCreate,
  handler: async ({ ctx, params, body }) =>
    created(await createVariant(ctx, assertObjectId(params.id).toString(), body), "Variant created"),
});
