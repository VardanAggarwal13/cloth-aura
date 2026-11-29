import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { prepareSample } from "@/modules/digital-samples/digital-sample.service";

export const POST = route({
  permission: "digital_samples.request.manage",
  handler: async ({ ctx, scope, params }) => ok(await prepareSample(ctx, scope!, assertObjectId(params.id).toString()), { message: "Marked as preparing" }),
});
