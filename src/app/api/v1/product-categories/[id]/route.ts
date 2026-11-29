import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { z } from "zod";
import { AppError, notFound } from "@/lib/errors/app-error";
import { recordAudit } from "@/modules/audit/audit.service";
import { Product, ProductCategory } from "@/modules/products/product.model";

export const PATCH = route({
  permission: "products.product.update",
  body: z.object({ name: z.string().trim().min(2).max(80), isActive: z.boolean() }).partial(),
  handler: async ({ ctx, params, body }) => {
    const cat = await ProductCategory.findById(assertObjectId(params.id));
    if (!cat) throw notFound("Category");
    if (body.name) {
      const key = body.name.trim().toLowerCase().replace(/\s+/g, " ");
      if (await ProductCategory.exists({ nameKey: key, _id: { $ne: cat._id } })) throw new AppError("DUPLICATE_RESOURCE", "Category already exists");
      cat.name = body.name;
      cat.nameKey = key;
    }
    if (body.isActive !== undefined) cat.isActive = body.isActive;
    await cat.save();
    await recordAudit({ actorId: ctx.employeeId, action: "category.update", module: "products", entityType: "ProductCategory", entityId: cat._id, after: body });
    return ok(cat.toObject(), { message: "Category updated" });
  },
});

/** Removes a category, but only when no product uses it (otherwise those products would lose their category). */
export const DELETE = route({
  permission: "products.product.archive",
  handler: async ({ ctx, params }) => {
    const cat = await ProductCategory.findById(assertObjectId(params.id));
    if (!cat) throw notFound("Category");
    const used = await Product.countDocuments({ categoryId: cat._id });
    if (used > 0) throw new AppError("BUSINESS_RULE_VIOLATION", `${used} product${used === 1 ? " uses" : "s use"} this category. Move them to another category first.`);
    await cat.deleteOne();
    await recordAudit({ actorId: ctx.employeeId, action: "category.delete", module: "products", entityType: "ProductCategory", entityId: cat._id, before: { name: cat.name } });
    return ok({ _id: cat._id }, { message: "Category deleted" });
  },
});
