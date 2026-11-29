import { z } from "zod";
import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createDepartment, listDepartments } from "@/modules/permissions/role.service";

export const GET = route({
  permission: "employees.employee.read",
  handler: async () => ok(await listDepartments()),
});

export const POST = route({
  permission: "employees.employee.manage",
  body: z.object({ name: z.string().trim().min(2).max(80) }),
  handler: async ({ ctx, body }) => created(await createDepartment(ctx, body.name), "Department created"),
});
