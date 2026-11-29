import { load, toListInitial } from "@/lib/server/load";
import { listSamples, sampleListQuery } from "@/modules/digital-samples/digital-sample.service";
import { DigitalSamplesPage } from "./digital-samples-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("digital_samples.request.read", (ctx, scope) => listSamples(ctx, scope, sampleListQuery.parse({}))));
  return <DigitalSamplesPage initial={initial} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
