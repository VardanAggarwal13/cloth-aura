import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { auditDelete, auditQuery, deleteAudit, listAudit } from "@/modules/audit/audit-query.service";

export const GET = route({
  permission: "audit.log.read",
  query: auditQuery,
  handler: async ({ query }) => {
    const { rows, meta } = await listAudit(query);
    return ok(rows, { meta });
  },
});

export const DELETE = route({
  permission: "audit.log.delete",
  body: auditDelete,
  handler: async ({ ctx, body }) => ok(await deleteAudit(ctx, body), { message: "Audit entries deleted" }),
});
