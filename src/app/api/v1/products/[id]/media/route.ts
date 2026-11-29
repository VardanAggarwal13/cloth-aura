import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { z } from "zod";
import { attachMedia, attachMediaInput, detachMedia } from "@/modules/products/media.service";

export const POST = route({
  permission: "products.product.update",
  body: attachMediaInput,
  handler: async ({ ctx, params, body }) => created(await attachMedia(ctx, assertObjectId(params.id).toString(), body), "Media attached"),
});

export const DELETE = route({
  permission: "products.product.update",
  query: z.object({ publicId: z.string().min(3).max(200) }),
  handler: async ({ ctx, params, query }) => ok(await detachMedia(ctx, assertObjectId(params.id).toString(), query.publicId), { message: "Media removed from product" }),
});
