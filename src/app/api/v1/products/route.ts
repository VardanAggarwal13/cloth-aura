import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createProduct, listProducts, productCreate, productListQuery } from "@/modules/products/product.service";

export const GET = route({
  permission: "products.product.read",
  query: productListQuery,
  handler: async ({ query }) => {
    const { rows, meta } = await listProducts(query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "products.product.create",
  body: productCreate,
  handler: async ({ ctx, body }) => created(await createProduct(ctx, body), "Product created successfully"),
});
