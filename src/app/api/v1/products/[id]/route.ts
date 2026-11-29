import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getProduct, productPatch, updateProduct } from "@/modules/products/product.service";

export const GET = route({
  permission: "products.product.read",
  handler: async ({ params }) => ok(await getProduct(assertObjectId(params.id).toString())),
});

export const PATCH = route({
  permission: "products.product.update",
  body: productPatch,
  handler: async ({ ctx, params, body }) =>
    ok(await updateProduct(ctx, assertObjectId(params.id).toString(), body), { message: "Product updated" }),
});

/** Archives the product (history is never deleted). */
export const DELETE = route({
  permission: "products.product.archive",
  handler: async ({ ctx, params }) =>
    ok(await updateProduct(ctx, assertObjectId(params.id).toString(), { status: "archived" }), { message: "Product archived" }),
});
