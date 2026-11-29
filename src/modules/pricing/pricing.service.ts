import { z } from "zod";
import { AppError, notFound } from "@/lib/errors/app-error";
import { objectId } from "@/lib/api/pagination";
import { Customer } from "@/modules/customers/customer.model";
import { Product, ProductVariant } from "@/modules/products/product.model";

export const resolveInput = z.object({
  customerId: objectId,
  items: z
    .array(z.object({ productId: objectId, variantId: objectId.nullable().optional(), quantity: z.number().int().min(1).max(10_000_000) }))
    .min(1)
    .max(200),
});

export interface ResolvedLine {
  productId: string;
  variantId?: string;
  productName: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  priceSource: "default";
  moq: number | null;
  taxRate: number;
}

/**
 * The only place prices are decided. The frontend never supplies prices; quotations and orders call this and store
 * the result as an immutable snapshot on the line item. Price = the product's price + the variant's adjustment
 * (a person with permission can still override it on the line). Products and variants are loaded with one query each.
 */
export async function resolvePrices(
  customerId: string,
  items: z.infer<typeof resolveInput>["items"],
): Promise<ResolvedLine[]> {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const variantIds = [...new Set(items.map((i) => i.variantId).filter(Boolean) as string[])];
  // Customer, products and variants are independent: one round trip instead of three.
  const [customer, products, variants] = await Promise.all([
    Customer.findById(customerId).select("status").lean(),
    Product.find({ _id: { $in: productIds } }).select("name basePrice moq taxRate status hasVariants").lean(),
    variantIds.length ? ProductVariant.find({ _id: { $in: variantIds } }).select("productId sku priceAdjustment moq status").lean() : [],
  ]);
  if (!customer) throw notFound("Customer");
  if (customer.status === "blocked") throw new AppError("BUSINESS_RULE_VIOLATION", "This customer is blocked");
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const variantById = new Map(variants.map((v) => [String(v._id), v]));

  return items.map((item) => {
    const product = productById.get(item.productId);
    if (!product || product.status !== "active") throw new AppError("VALIDATION_ERROR", "Product not found or not active", [{ field: "productId", message: item.productId }]);
    const variant = item.variantId ? variantById.get(item.variantId) : undefined;
    if (item.variantId && (!variant || String(variant.productId) !== item.productId || variant.status !== "active"))
      throw new AppError("VALIDATION_ERROR", "Variant not found or not active", [{ field: "variantId", message: item.variantId }]);
    if (product.hasVariants && !variant) throw new AppError("VALIDATION_ERROR", `Select a variant for "${product.name}"`);

    const moq: number | null = variant?.moq ?? product.moq ?? null;

    return {
      productId: item.productId,
      variantId: item.variantId ?? undefined,
      productName: product.name,
      sku: variant?.sku,
      quantity: item.quantity,
      unitPrice: product.basePrice + (variant?.priceAdjustment ?? 0),
      priceSource: "default" as const,
      moq,
      taxRate: product.taxRate ?? 0,
    };
  });
}
