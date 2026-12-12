/**
 * Idempotent initial setup: department, role templates (from the SRS RBAC matrix),
 * and the first owner account. Roles are DATA, not code: owners can edit them in the UI.
 *   npm run seed
 */
import { config } from "dotenv";
import { randomBytes } from "node:crypto";

config({ path: ".env.local" });

const { connectDb } = await import("../src/lib/database/mongo");
const { Role, RolePermission, UserRole, Department } = await import("../src/modules/permissions/rbac.model");
const { Employee } = await import("../src/modules/employees/employee.model");
const { createEmployee } = await import("../src/modules/employees/employee.service");
const { PERMISSION_CATALOGUE } = await import("../src/config/permissions");
type Scope = import("../src/config/permissions").Scope;

await connectDb();

const all = (filter: (k: string) => boolean = () => true, scope: Scope = "all") =>
  PERMISSION_CATALOGUE.filter((p) => filter(p.key)).map((p) => ({ key: p.key, scope }));
const mod = (...mods: string[]) => (k: string) => mods.includes(k.split(".")[0]);
const read = (k: string) => k.endsWith(".read");

const TEMPLATES: { name: string; description: string; isSystem?: boolean; grants: { key: string; scope: Scope }[] }[] = [
  { name: "Owner", description: "Full access to everything", isSystem: true, grants: all() },
  {
    name: "Showroom Manager",
    description: "Runs daily operations; cannot change roles or settings",
    grants: all((k) => !k.startsWith("roles.") && !k.startsWith("settings.") && !k.startsWith("employees.employee.manage")),
  },
  {
    name: "Sales Executive",
    description: "Handles own assigned customers, enquiries, quotations, orders and dispatches",
    grants: [
      ...all(mod("customers", "enquiries", "quotations", "orders", "digital_samples", "tasks"), "assigned").filter(
        (g) => !g.key.endsWith(".delete") && !g.key.endsWith(".assign") && !g.key.endsWith(".confirm") && !g.key.endsWith(".cancel"),
      ),
      ...all((k) => ["dispatch.dispatch.read", "dispatch.dispatch.create", "dispatch.dispatch.execute"].includes(k), "assigned"),
      ...all((k) => ["products.product.read", "dashboard.dashboard.read"].includes(k)),
    ],
  },
  {
    name: "Product Manager",
    description: "Manages the product catalogue",
    grants: [
      ...all(mod("products")),
      ...all((k) => ["dispatch.dispatch.read", "dispatch.dispatch.create", "dispatch.dispatch.execute"].includes(k), "own"),
      ...all((k) => k === "tasks.task.read", "assigned"),
      ...all((k) => k === "dashboard.dashboard.read"),
    ],
  },
  {
    name: "Dispatch Executive",
    description: "Creates and executes dispatches (approval is a separate permission)",
    grants: [
      ...all((k) => ["dispatch.dispatch.read", "dispatch.dispatch.create", "dispatch.dispatch.execute", "orders.order.read", "dashboard.dashboard.read"].includes(k)),
      ...all((k) => k === "tasks.task.read", "assigned"),
    ],
  },
  {
    name: "Accounts Executive",
    description: "Payments received against orders",
    grants: [
      ...all(mod("payments")),
      ...all((k) => ["dispatch.dispatch.read", "dispatch.dispatch.create", "dispatch.dispatch.execute"].includes(k), "own"),
      ...all((k) => k === "tasks.task.read", "assigned"),
      ...all((k) => ["orders.order.read", "customers.customer.read", "reports.report.read", "dashboard.dashboard.read"].includes(k)),
    ],
  },
  { name: "Read-only Viewer", description: "View access only", grants: all(read) },
];

const key = (n: string) => n.trim().toLowerCase();

const dept = await Department.findOneAndUpdate(
  { nameKey: "sales" },
  { $setOnInsert: { name: "Sales", nameKey: "sales" } },
  { upsert: true, returnDocument: "after" },
);
await Department.findOneAndUpdate({ nameKey: "operations" }, { $setOnInsert: { name: "Operations", nameKey: "operations" } }, { upsert: true });

const roleIds: Record<string, string> = {};
for (const t of TEMPLATES) {
  const role = await Role.findOneAndUpdate(
    { nameKey: key(t.name) },
    { $setOnInsert: { name: t.name, nameKey: key(t.name), description: t.description, isSystem: !!t.isSystem, isActive: true } },
    { upsert: true, returnDocument: "after" },
  );
  roleIds[t.name] = String(role._id);
  // Brand-new roles get the full template. Existing roles only ever GAIN permissions that were added to the
  // catalogue since (never removed, never re-scoped), so edits an owner made in the UI are never overwritten.
  const have = new Set(await RolePermission.distinct("key", { roleId: role._id }));
  const isNew = have.size === 0;
  const missing = t.grants.filter((g) => !have.has(g.key));
  // Owner (system role) always holds the whole catalogue; other roles get new template grants only when new.
  const toAdd = t.isSystem ? missing : isNew ? missing : [];
  if (toAdd.length) {
    await RolePermission.insertMany(
      toAdd.map((g) => {
        const d = PERMISSION_CATALOGUE.find((p) => p.key === g.key)!;
        return { roleId: role._id, key: d.key, module: d.module, resource: d.resource, action: d.action, scope: d.scoped ? g.scope : "all" };
      }),
    );
    console.log(`  ${t.name}: added ${toAdd.length} permission(s)`);
  }
  // Opt-in: SEED_SYNC_TEMPLATES=1 tops up non-system template roles with template permissions they lack. NOTE: this cannot tell "new" from "an admin removed it on purpose", so it re-adds both.
  if (process.env.SEED_SYNC_TEMPLATES === "1" && !t.isSystem && !isNew && missing.length) {
    await RolePermission.insertMany(
      missing.map((g) => {
        const d = PERMISSION_CATALOGUE.find((p) => p.key === g.key)!;
        return { roleId: role._id, key: d.key, module: d.module, resource: d.resource, action: d.action, scope: d.scoped ? g.scope : "all" };
      }),
    );
    console.log(`  ${t.name}: synced ${missing.length} new template permission(s)`);
  }
}

// Pricing rules were removed: drop the permission rows that still point at them.
const droppedKeys = await RolePermission.deleteMany({ key: { $in: ["pricing.rule.read", "pricing.rule.manage"] } });
if (droppedKeys.deletedCount) console.log(`Removed ${droppedKeys.deletedCount} old pricing-rule permission(s)`);

const email = (process.env.SEED_ADMIN_EMAIL ?? "owner@showroom.local").toLowerCase();
const existing = await Employee.findOne({ email }).lean();
if (existing) {
  console.log(`Owner account already exists (${email}); nothing to create.`);
} else {
  const password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString("base64url");
  const bootstrapActor = { employeeId: undefined } as never; // no actor exists yet for the very first account
  const owner = await createEmployee(bootstrapActor, {
    name: "Showroom Owner",
    attendanceRequired: false,
    email,
    departmentId: String(dept._id),
    password,
    roleIds: [roleIds["Owner"]],
  });
  console.log("\nCreated owner account:");
  console.log(`  email:    ${email}`);
  console.log(`  password: ${password}   (change it after first login)`);
  void owner;
}
void UserRole;

// Payment promises saved before "expected date" existed: the day they were due is their follow-up day. Safe to re-run.
const { FollowUp } = await import("../src/modules/enquiries/enquiry.model");
const filled = await FollowUp.updateMany({ purpose: "payment", expectedDate: { $exists: false } }, [{ $set: { expectedDate: "$scheduledAt" } }], { updatePipeline: true });
if (filled.modifiedCount) console.log(`Payment promises given an expected date: ${filled.modifiedCount}`);

console.log("Seed complete.");
process.exit(0);
