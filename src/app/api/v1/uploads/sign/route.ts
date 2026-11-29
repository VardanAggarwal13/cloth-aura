import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { z } from "zod";
import { signUpload } from "@/modules/products/media.service";

/** Returns signed Cloudinary upload parameters (503-style error if Cloudinary is not configured). */
export const POST = route({
  permission: "products.product.update",
  body: z.object({ kind: z.enum(["image", "video"]).default("image") }),
  handler: async ({ body }) => ok(signUpload(body.kind)),
});
