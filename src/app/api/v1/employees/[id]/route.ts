import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { assertObjectId } from "@/lib/api/pagination";
import { notFound } from "@/lib/errors/app-error";
import { Employee } from "@/modules/employees/employee.model";
import { employeePatch, updateEmployee } from "@/modules/employees/employee.service";

export const GET = route({
  permission: "employees.employee.read",
  handler: async ({ params }) => {
    const e = await Employee.findById(assertObjectId(params.id)).lean();
    if (!e) throw notFound("Employee");
    return ok(e);
  },
});

export const PATCH = route({
  permission: "employees.employee.manage",
  body: employeePatch,
  handler: async ({ ctx, params, body }) =>
    ok(await updateEmployee(ctx, assertObjectId(params.id).toString(), body), { message: "Employee updated" }),
});
