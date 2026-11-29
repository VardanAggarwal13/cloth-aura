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
]);

await connectDb();
for (const name of mongoose.modelNames().sort()) {
  const model = mongoose.model(name);
  const dropped = await model.syncIndexes();
  const now = await model.collection.indexes();
  console.log(`${name.padEnd(18)} ${now.length} indexes${dropped.length ? `  (dropped: ${dropped.join(", ")})` : ""}`);
}
await mongoose.disconnect();
process.exit(0);
