import { route } from "@/lib/api/handler";
import { created, ok } from "@/lib/api/response";
import { createEmployee, employeeCreate, employeeListQuery, listEmployees } from "@/modules/employees/employee.service";

export const GET = route({
  permission: "employees.employee.read",
  query: employeeListQuery,
  handler: async ({ query }) => {
    const { rows, meta } = await listEmployees(query);
    return ok(rows, { meta });
  },
});

export const POST = route({
  permission: "employees.employee.manage",
  body: employeeCreate,
  handler: async ({ ctx, body }) => created(await createEmployee(ctx, body), "Employee created successfully"),
});
