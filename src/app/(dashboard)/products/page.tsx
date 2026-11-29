import { load, toListInitial } from "@/lib/server/load";
import { listProducts, productListQuery } from "@/modules/products/product.service";
import { ProductsPage } from "./products-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("products.product.read", () => listProducts(productListQuery.parse({}))));
  return <ProductsPage initial={initial} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
