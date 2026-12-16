/**
 * Controlled index deployment (spec: do not rely on automatic index creation in production).
 *   npm run db:indexes
 * Creates missing indexes and drops ones no longer declared in the schemas. Review the printed
 * plan before running against production, and check for duplicate data before adding unique indexes.
 */
import { config } from "dotenv";

config({ path: ".env.local" });

const { connectDb } = await import("../src/lib/database/mongo");
const mongoose = (await import("mongoose")).default;

// Importing a module registers its models. EVERY module that declares a model with indexes must be listed here,
// otherwise its indexes (including unique business-number constraints) are never created in production.
await Promise.all([
  import("../src/modules/counters/counter.model"),
  import("../src/modules/permissions/rbac.model"),
  import("../src/modules/employees/employee.model"),
  import("../src/modules/audit/audit.model"),
  import("../src/modules/customers/customer.model"),
  import("../src/modules/products/product.model"),
  import("../src/modules/enquiries/enquiry.model"),
  import("../src/modules/orders/order.model"),
  import("../src/modules/payments/payment.model"),
  import("../src/modules/quotations/quotation.model"),
  import("../src/modules/dispatches/dispatch.model"),
  import("../src/modules/idempotency/idempotency.service"),
  import("../src/modules/notifications/notification.service"),
  import("../src/modules/digital-samples/digital-sample.service"),
  import("../src/modules/tasks/task.service"),
  import("../src/modules/attendance/attendance.service"),
  import("../src/modules/payments/webhook-event.model"),
  import("../src/modules/push/push.model"),
]);

await connectDb();
for (const name of mongoose.modelNames().sort()) {
  const model = mongoose.model(name);
  const dropped = await model.syncIndexes();
  const now = await model.collection.indexes();
  console.log(`${name.padEnd(18)} ${now.length} indexes${dropped.length ? `  (dropped: ${dropped.join(", ")})` : ""}`);
}
// Better Auth owns these collections (they are not Mongoose models, so syncIndexes() above never sees them) and creates
// no indexes of its own. Every authenticated request looks a session up by token and every sign-in looks a user up by
// email, so without these they are full collection scans that get slower as sessions pile up.
// createIndex is idempotent (an identical index is a no-op) and this step only ever CREATES, it never drops.
const db = mongoose.connection.db!;
const authIndexes: [string, Record<string, 1>, Record<string, unknown>][] = [
  ["session", { token: 1 }, { unique: true, name: "token_1" }],
  ["session", { userId: 1 }, { name: "userId_1" }],
  // The database deletes a session as soon as it expires, so the collection cannot grow without bound.
  ["session", { expiresAt: 1 }, { expireAfterSeconds: 0, name: "expiresAt_ttl" }],
  ["account", { userId: 1 }, { name: "userId_1" }],
  ["user", { email: 1 }, { unique: true, name: "email_1" }],
];
for (const [collection, keys, options] of authIndexes) {
  const name = await db.collection(collection).createIndex(keys, options);
  console.log(`${collection.padEnd(18)} index ${name}`);
}
await mongoose.disconnect();
process.exit(0);
