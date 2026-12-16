/**
 * Sends ONE sample pop-up to the browsers that one person turned reminders on for:
 *   npm run reminders:test-push -- you@example.com
 * It does not touch any follow-up or dispatch and creates no bell entry, so it is safe to run against live data.
 */
import { config } from "dotenv";

config({ path: ".env.local" });

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run reminders:test-push -- your-login-email@example.com");
  process.exit(1);
}

const { connectDb } = await import("../src/lib/database/mongo");
const mongoose = (await import("mongoose")).default;
const { Employee } = await import("../src/modules/employees/employee.model");
const { PushSubscription } = await import("../src/modules/push/push.model");
const { sendPush, vapidPublicKey } = await import("../src/modules/push/push.service");

if (!vapidPublicKey() || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) {
  console.error("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set in .env.local (npm run reminders:secrets prints them).");
  process.exit(1);
}

await connectDb();
const person = await Employee.findOne({ email }).select("_id name").lean<{ _id: import("mongoose").Types.ObjectId; name: string }>();
if (!person) {
  console.error(`No employee with the email ${email}.`);
  process.exit(1);
}
const browsers = await PushSubscription.countDocuments({ userId: person._id });
if (!browsers) {
  console.error(`${person.name} has not turned on pop-up reminders in any browser yet. Open the CRM, allow notifications, then run this again.`);
  process.exit(1);
}
const sent = await sendPush([person._id], { title: "Test reminder", body: "If you can read this, pop-up reminders work on this computer.", url: "/dashboard", tag: "test-reminder" });
console.log(`Saved browsers: ${browsers}. Pop-ups sent: ${sent}.`);
if (!sent) console.log("None were accepted by the browser's push service: the saved browser may be stale, or was set up with different VAPID keys.");
await mongoose.disconnect();
process.exit(0);
