import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { categoryInput, createCategory, listCategories } from "@/modules/products/product.service";

export const GET = route({
  permission: "products.product.read",
  handler: async () => ok(await listCategories()),
});

export const POST = route({
  permission: "products.product.create",
  body: categoryInput,
  handler: async ({ ctx, body }) => created(await createCategory(ctx, body.name), "Category created"),
});
