import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError, notFound } from "@/lib/errors/app-error";
import { recordAudit } from "@/modules/audit/audit.service";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { Product } from "./product.model";

const FOLDER = "showroom/products";

function cloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new AppError("BUSINESS_RULE_VIOLATION", "Media uploads are not configured yet (set the CLOUDINARY_* environment variables).");
  return { cloudName, apiKey, apiSecret };
}

/** Signed upload parameters: the browser uploads straight to Cloudinary; the API secret never leaves the server. */
export function signUpload(kind: "image" | "video") {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = `folder=${FOLDER}&timestamp=${timestamp}`;
  const signature = createHash("sha1").update(toSign + apiSecret).digest("hex");
  return { cloudName, apiKey, timestamp, signature, folder: FOLDER, uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${kind}/upload`, maxBytes: kind === "image" ? 10 * 1024 * 1024 : 100 * 1024 * 1024 };
}

export const attachMediaInput = z.object({
  kind: z.enum(["image", "video"]),
  url: z.string().url().max(500),
  publicId: z.string().min(3).max(200),
  alt: z.string().trim().max(200).optional(),
});

/** Never trust a client-supplied URL as owned media: it must be on our Cloudinary account and in our folder. */
export async function attachMedia(ctx: AuthContext, productId: string, input: z.infer<typeof attachMediaInput>) {
  const { cloudName } = cloudinaryConfig();
  if (!input.url.startsWith(`https://res.cloudinary.com/${cloudName}/`) || !input.publicId.startsWith(`${FOLDER}/`))
    throw new AppError("VALIDATION_ERROR", "This file is not in the showroom media library", [{ field: "url", message: "Not an owned upload" }]);
  const field = input.kind === "image" ? "images" : "videos";
  const product = await Product.findById(productId).select(field).lean<Record<string, { publicId: string }[]>>();
  if (!product) throw notFound("Product");
  if ((product[field] ?? []).some((m) => m.publicId === input.publicId)) throw new AppError("DUPLICATE_RESOURCE", "This file is already attached");
  const res = await Product.findOneAndUpdate({ _id: productId }, { $push: { [field]: { url: input.url, publicId: input.publicId, alt: input.alt } } }, { returnDocument: "after", runValidators: true }).lean();
  await recordAudit({ actorId: ctx.employeeId, action: `product.media.add`, module: "products", entityType: "Product", entityId: productId, after: { kind: input.kind, publicId: input.publicId } });
  return res;
}

/** Removes the reference only. Cloudinary assets are never deleted while any record may still reference them. */
export async function detachMedia(ctx: AuthContext, productId: string, publicId: string) {
  const res = await Product.findOneAndUpdate({ _id: productId }, { $pull: { images: { publicId }, videos: { publicId } } }, { returnDocument: "after" }).lean();
  if (!res) throw notFound("Product");
  await recordAudit({ actorId: ctx.employeeId, action: "product.media.remove", module: "products", entityType: "Product", entityId: productId, after: { publicId } });
  return res;
}
