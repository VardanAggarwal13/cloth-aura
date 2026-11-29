import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { globalSearch, searchQuery } from "@/modules/reports/search.service";

/** Any signed-in employee may search; results are limited to the modules and records they may read. */
export const GET = route({
  permission: null,
  query: searchQuery,
  handler: async ({ ctx, query }) => ok(await globalSearch(ctx, query.q)),
});
