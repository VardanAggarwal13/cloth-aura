import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { shareSample, shareInput } from "@/modules/digital-samples/digital-sample.service";

export const POST = route({
  permission: "digital_samples.request.manage",
  body: shareInput,
  handler: async ({ ctx, scope, params, body }) => ok(await shareSample(ctx, scope!, assertObjectId(params.id).toString(), body), { message: "Share recorded" }),
});
