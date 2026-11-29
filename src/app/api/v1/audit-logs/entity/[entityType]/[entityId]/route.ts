import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { auditQuery, listAudit } from "@/modules/audit/audit-query.service";

export const GET = route({
  permission: "audit.log.read",
  query: auditQuery,
  handler: async ({ params, query }) => {
    const { rows, meta } = await listAudit({ ...query, entityType: params.entityType, entityId: assertObjectId(params.entityId).toString() });
    return ok(rows, { meta });
  },
});
