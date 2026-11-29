import { load, toListInitial } from "@/lib/server/load";
import { dispatchListQuery, listDispatches } from "@/modules/dispatches/dispatch.service";
import { DispatchesPage } from "./dispatches-view";

// Server Component: the first page of data is read straight from the service layer (same permission + scope rules as the API).
export default async function Page() {
  const initial = toListInitial(await load("dispatch.dispatch.read", (ctx, scope) => listDispatches(ctx, scope, dispatchListQuery.parse({}))));
  return <DispatchesPage initial={initial} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
