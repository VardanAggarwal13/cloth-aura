import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { sampleEvents } from "@/modules/digital-samples/digital-sample.service";

export const GET = route({
  permission: "digital_samples.request.read",
  handler: async ({ ctx, scope, params }) => ok(await sampleEvents(ctx, scope!, assertObjectId(params.id).toString())),
});
