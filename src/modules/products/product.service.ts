import { z } from "zod";
import { AppError, notFound } from "@/lib/errors/app-error";
import { containsRegex, listQuery, objectId, pageMeta, prefixRegex, sortSpec } from "@/lib/api/pagination";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { Product, ProductCategory, ProductVariant } from "./product.model";

const paise = z.number().int().min(0).max(1_000_000_000);

export const categoryInput = z.object({ name: z.string().trim().min(2).max(80) });

const productFields = z.object({
  name: z.string().trim().min(2).max(160),
  categoryId: objectId,
  description: z.string().trim().max(2000).optional(),
  basePrice: paise,
  defaultUnit: z.string().trim().min(1).max(20),
  taxRate: z.number().min(0).max(100),
  hasVariants: z.boolean(),
  moq: z.number().int().min(1).nullable().optional(),
  status: z.enum(["active", "inactive"]),
});
export const productCreate = productFields.extend({
  defaultUnit: productFields.shape.defaultUnit.default("piece"),
  taxRate: productFields.shape.taxRate.default(0),
  hasVariants: productFields.shape.hasVariants.default(false),
  status: productFields.shape.status.default("active"),
});
// An update must only touch the fields it carries. (Defaults live on the create schema only: .partial() of a schema
// with defaults would silently reset unit, GST and "has variants" whenever any other field was edited.)
export const productPatch = productFields.partial().extend({ status: z.enum(["active", "inactive", "archived"]).optional() });

export const productListQuery = listQuery(["createdAt", "name", "productCode", "basePrice"] as const, "createdAt").extend({
  categoryId: objectId.optional(),
  status: z.enum(["active", "inactive", "archived"]).optional(),
});

export const variantCreate = z.object({
  sku: z.string().trim().min(2).max(40),
  attributes: z
    .object({
      size: z.string().trim().max(40).optional(),
      color: z.string().trim().max(40).optional(),
      material: z.string().trim().max(60).optional(),
      design: z.string().trim().max(60).optional(),
    })
    .default({}),
  priceAdjustment: z.number().int().min(-1_000_000_000).max(1_000_000_000).default(0),
  moq: z.number().int().min(1).nullable().optional(),
});
export const variantPatch = variantCreate.partial().extend({
  attributes: variantCreate.shape.attributes.unwrap().optional(), // no defaults: an update only touches what it carries
  priceAdjustment: variantCreate.shape.priceAdjustment.unwrap().optional(), status: z.enum(["active", "inactive"]).optional() });

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const isDup = (e: unknown) => (e as { code?: number })?.code === 11000;

/** Categories with how many products use each one (archived products still count: they keep pointing at the category). */
export async function listCategories() {
  const [cats, counts] = await Promise.all([
    ProductCategory.find().sort({ name: 1 }).lean(),
    Product.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: "$categoryId", n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return cats.map((c) => ({ ...c, productCount: byId.get(String(c._id)) ?? 0 }));
}

export async function createCategory(ctx: AuthContext, name: string) {
  try {
    const cat = await ProductCategory.create({ name: name.trim(), nameKey: key(name) });
    await recordAudit({ actorId: ctx.employeeId, action: "category.create", module: "products", entityType: "ProductCategory", entityId: cat._id, after: { name } });
    return cat.toObject();
  } catch (e) {
    if (isDup(e)) throw new AppError("DUPLICATE_RESOURCE", "Category already exists");
    throw e;
  }
}

const LIST_FIELDS = "productCode name categoryId basePrice defaultUnit hasVariants moq status images createdAt";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Product.find({}).select(LIST_FIELDS).lean();

export async function listProducts(q: z.infer<typeof productListQuery>) {
  const filter: Record<string, unknown> = { status: q.status ?? { $ne: "archived" } };
  if (q.categoryId) filter.categoryId = q.categoryId;
  // Typed from memory at the counter: match any part of the name ("Anarkali" finds "Designer Anarkali Suit"), or the start of the code.
  if (q.search) filter.$or = [{ name: containsRegex(q.search) }, { productCode: prefixRegex(q.search) }];
  const [rows, total] = await Promise.all([
    // One round-trip: the page of products plus their category name (joined after the limit).
    Product.aggregate<RowOf<typeof rowProbe> & { _category?: { name: string } }>([
      { $match: castFilter(Product, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(ProductCategory, "categoryId", "_category", "name"),
    ]),
    Product.countDocuments(filter),
  ]);
  return {
    rows: rows.map(({ _category, ...r }) => ({ ...r, categoryName: _category?.name, thumbnail: r.images?.[0]?.url })),
    meta: pageMeta(q, total),
  };
}

export async function getProduct(id: string) {
  const product = await Product.findById(id).lean();
  if (!product) throw notFound("Product");
  const variants = await ProductVariant.find({ productId: id }).sort({ sku: 1 }).lean();
  return { ...product, variants };
}

export async function createProduct(ctx: AuthContext, input: z.infer<typeof productCreate>) {
  const [category, productCode] = await Promise.all([ProductCategory.exists({ _id: input.categoryId, isActive: true }), nextCode("product", "PRD")]);
  if (!category) throw new AppError("VALIDATION_ERROR", "Category not found", [{ field: "categoryId", message: "Category not found" }]);
  const product = await Product.create({ ...input, productCode, createdBy: ctx.employeeId });
  await recordAudit({ actorId: ctx.employeeId, action: "product.create", module: "products", entityType: "Product", entityId: product._id, after: { productCode, name: input.name, basePrice: input.basePrice } });
  return product.toObject();
}

export async function updateProduct(ctx: AuthContext, id: string, patch: z.infer<typeof productPatch>) {
  const product = await Product.findById(id);
  if (!product) throw notFound("Product");
  const before = product.toObject();
  if (patch.categoryId && !(await ProductCategory.exists({ _id: patch.categoryId, isActive: true })))
    throw new AppError("VALIDATION_ERROR", "Category not found");
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) product.set(k, v);
  await product.save();
  // Price changes only affect FUTURE quotes/orders: orders keep their own price snapshots.
  await recordAudit({ actorId: ctx.employeeId, action: "product.update", module: "products", entityType: "Product", entityId: product._id, before, after: product.toObject() });
  return product.toObject();
}

export async function createVariant(ctx: AuthContext, productId: string, input: z.infer<typeof variantCreate>) {
  const product = await Product.findById(productId).select("_id hasVariants");
  if (!product) throw notFound("Product");
  try {
    const variant = await ProductVariant.create({ ...input, productId });
    if (!product.hasVariants) await Product.updateOne({ _id: productId }, { hasVariants: true });
    await recordAudit({ actorId: ctx.employeeId, action: "variant.create", module: "products", entityType: "ProductVariant", entityId: variant._id, after: input });
    return variant.toObject();
  } catch (e) {
    if (isDup(e)) throw new AppError("DUPLICATE_RESOURCE", "A variant with this SKU already exists", [{ field: "sku", message: "SKU already in use" }]);
    throw e;
  }
}

export async function updateVariant(ctx: AuthContext, id: string, patch: z.infer<typeof variantPatch>) {
  const variant = await ProductVariant.findById(id);
  if (!variant) throw notFound("Variant");
  const before = variant.toObject();
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) variant.set(k, v);
  try {
    await variant.save();
  } catch (e) {
    if (isDup(e)) throw new AppError("DUPLICATE_RESOURCE", "A variant with this SKU already exists");
    throw e;
  }
  await recordAudit({ actorId: ctx.employeeId, action: "variant.update", module: "products", entityType: "ProductVariant", entityId: variant._id, before, after: variant.toObject() });
  return variant.toObject();
}
