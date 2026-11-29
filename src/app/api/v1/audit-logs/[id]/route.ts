import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { getAudit } from "@/modules/audit/audit-query.service";

export const GET = route({
  permission: "audit.log.read",
  handler: async ({ params }) => ok(await getAudit(assertObjectId(params.id).toString())),
});
