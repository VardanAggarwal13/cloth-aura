/**
 * Run ONCE when the reminders feature is first deployed:  npm run reminders:backfill
 * Marks everything that is already past due as "reminded", so the first call of the reminder job does not send a pile
 * of old pop-ups. Today's items and anything in the future are left alone and will be reminded normally.
 * Safe to run again (it only touches items that have not been reminded yet).
 */
import { config } from "dotenv";

config({ path: ".env.local" });

const { connectDb } = await import("../src/lib/database/mongo");
const mongoose = (await import("mongoose")).default;
const { FollowUp } = await import("../src/modules/enquiries/enquiry.model");
const { Dispatch } = await import("../src/modules/dispatches/dispatch.model");

await connectDb();
const now = new Date();
const IST = 5.5 * 60 * 60 * 1000;
const startOfTodayIst = new Date(Math.floor((now.getTime() + IST) / 86_400_000) * 86_400_000 - IST);

const followUps = await FollowUp.updateMany(
  { status: "pending", reminderSentAt: { $exists: false }, $or: [{ dateOnly: { $ne: true }, scheduledAt: { $lt: now } }, { dateOnly: true, scheduledAt: { $lt: startOfTodayIst } }] },
  { $set: { reminderSentAt: now } },
);
const dispatches = await Dispatch.updateMany(
  { reminderSentAt: { $exists: false }, expectedDeliveryDate: { $lt: startOfTodayIst } },
  { $set: { reminderSentAt: now } },
);
console.log(`Marked as already reminded: ${followUps.modifiedCount} follow-ups, ${dispatches.modifiedCount} dispatches.`);
await mongoose.disconnect();
process.exit(0);
