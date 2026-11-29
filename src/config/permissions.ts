/**
 * Server-defined permission catalogue. Administrators grant these to roles
 * (with a scope) but cannot invent actions the backend does not implement.
 */
export const SCOPES = ["own", "assigned", "department", "branch", "all"] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_RANK: Record<Scope, number> = { own: 1, assigned: 2, department: 3, branch: 4, all: 5 };

export interface PermissionDef {
  key: string; // module.resource.action
  module: string;
  resource: string;
  action: string;
  label: string;
  /** false => scope is meaningless (settings, roles...) and is always stored as "all" */
  scoped: boolean;
}

const def = (module: string, resource: string, action: string, label: string, scoped = true): PermissionDef => ({
  key: `${module}.${resource}.${action}`,
  module,
  resource,
  action,
  label,
  scoped,
});

export const PERMISSION_CATALOGUE: PermissionDef[] = [
  def("dashboard", "dashboard", "read", "View dashboard"),

  def("customers", "customer", "read", "View customers"),
  def("customers", "customer", "create", "Create customers"),
  def("customers", "customer", "update", "Edit customers"),
  def("customers", "customer", "delete", "Delete customers"),
  def("customers", "customer", "assign", "Reassign customers"),

  def("enquiries", "enquiry", "read", "View enquiries"),
  def("enquiries", "enquiry", "create", "Create enquiries"),
  def("enquiries", "enquiry", "update", "Edit enquiries"),
  def("enquiries", "enquiry", "assign", "Assign enquiries"),
  def("enquiries", "enquiry", "delete", "Delete enquiries"),

  def("products", "product", "read", "View products", false),
  def("products", "product", "create", "Create products", false),
  def("products", "product", "update", "Edit products", false),
  def("products", "product", "archive", "Archive products", false),

  def("pricing", "price", "override", "Override prices manually", false),


  def("attendance", "record", "read", "View employee attendance", false),
  def("attendance", "record", "manage", "Correct employee attendance", false),

  def("digital_samples", "request", "read", "View digital sample requests"),
  def("digital_samples", "request", "manage", "Manage digital sample requests"),

  def("quotations", "quotation", "read", "View quotations"),
  def("quotations", "quotation", "create", "Create quotations"),
  def("quotations", "quotation", "update", "Edit quotations"),
  def("quotations", "quotation", "send", "Send / accept / reject quotations"),

  def("orders", "order", "read", "View orders"),
  def("orders", "order", "create", "Create orders"),
  def("orders", "order", "update", "Edit orders"),
  def("orders", "order", "confirm", "Confirm orders"),
  def("orders", "order", "cancel", "Cancel orders"),
  def("orders", "order", "hold", "Hold / resume orders"),
  def("orders", "order", "complete", "Complete orders"),


  def("payments", "payment", "read", "View payments"),
  def("payments", "payment", "create", "Record payments"),
  def("payments", "payment", "refund", "Refund payments"),
  def("payments", "payment", "update", "Edit payments"),
  def("payments", "payment", "delete", "Delete payments"),

  def("dispatch", "dispatch", "read", "View dispatches"),
  def("dispatch", "dispatch", "create", "Create dispatches"),
  def("dispatch", "dispatch", "approve", "Approve dispatches"),
  def("dispatch", "dispatch", "execute", "Mark dispatched / delivered"),

  def("tasks", "task", "read", "View tasks"),
  def("tasks", "task", "manage", "Manage tasks"),

  def("reports", "report", "read", "View reports"),

  def("employees", "employee", "read", "View employees", false),
  def("employees", "employee", "manage", "Manage employees", false),

  def("roles", "role", "read", "View roles", false),
  def("roles", "role", "manage", "Manage roles and permissions", false),

  def("settings", "settings", "read", "View settings", false),
  def("settings", "settings", "manage", "Change settings", false),

  def("audit", "log", "read", "View audit logs", false),
  def("audit", "log", "delete", "Delete audit log entries", false),
];

export const PERMISSION_KEYS = new Set(PERMISSION_CATALOGUE.map((p) => p.key));
export const permissionByKey = (key: string) => PERMISSION_CATALOGUE.find((p) => p.key === key);
