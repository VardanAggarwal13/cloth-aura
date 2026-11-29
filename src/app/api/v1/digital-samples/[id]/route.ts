import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getSample } from "@/modules/digital-samples/digital-sample.service";

export const GET = route({
  permission: "digital_samples.request.read",
  handler: async ({ ctx, scope, params }) => ok(await getSample(ctx, scope!, assertObjectId(params.id).toString())),
});
