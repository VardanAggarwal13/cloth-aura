import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createSample, listSamples, sampleCreate, sampleListQuery } from "@/modules/digital-samples/digital-sample.service";

export const GET = route({
  permission: "digital_samples.request.read",
  query: sampleListQuery,
  handler: async ({ ctx, scope, query }) => {
    const { rows, meta } = await listSamples(ctx, scope!, query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "digital_samples.request.manage",
  body: sampleCreate,
  handler: async ({ ctx, body }) => created(await createSample(ctx, body), "Digital sample request created"),
});
