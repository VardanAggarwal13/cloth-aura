import type { Types } from "mongoose";
import { REMINDER_BATCH, REMINDER_LEAD_MINUTES } from "@/config/reminders";
import { Customer } from "@/modules/customers/customer.model";
import { Dispatch } from "@/modules/dispatches/dispatch.model";
import { FollowUp } from "@/modules/enquiries/enquiry.model";
import { notify, usersWithPermission } from "@/modules/notifications/notification.service";
import { Order } from "@/modules/orders/order.model";
import { sendPush } from "@/modules/push/push.service";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const startOfDayIst = (d: Date) => new Date(Math.floor((d.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
const TZ = "Asia/Kolkata";
const timeText = (d: Date) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ }).format(d).toUpperCase();
const dayText = (d: Date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ }).format(d);

/** "today", "tomorrow" or "14 Dec", plus the time when the item has one: "today at 4:30 PM". */
function whenText(due: Date, withTime: boolean, now: Date) {
  const days = Math.round((startOfDayIst(due).getTime() - startOfDayIst(now).getTime()) / DAY_MS);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : dayText(due);
  return withTime ? `${day} at ${timeText(due)}` : day;
}
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Several at once, but not hundreds: keeps one call quick without flooding the database connection pool. */
async function inChunks<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

interface FollowUpDoc { _id: Types.ObjectId; customerId: Types.ObjectId; assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; purpose?: string; promisedAmount?: number; scheduledAt: Date; dateOnly?: boolean; notes?: string }
interface DispatchDoc { _id: Types.ObjectId; dispatchNumber: string; orderId?: Types.ObjectId | null; partyName?: string; createdBy?: Types.ObjectId; expectedDeliveryDate: Date }

async function remindFollowUps(now: Date) {
  const lead = new Date(now.getTime() + REMINDER_LEAD_MINUTES * 60_000);
  const endOfTodayIst = new Date(startOfDayIst(now).getTime() + DAY_MS);
  // Open and not yet reminded. With a time of day: from 30 minutes before it. Date only: from the start of that day (IST).
  const due = await FollowUp.find({
    status: "pending",
    reminderSentAt: { $exists: false },
    $or: [{ dateOnly: { $ne: true }, scheduledAt: { $lte: lead } }, { dateOnly: true, scheduledAt: { $lt: endOfTodayIst } }],
  }).sort({ scheduledAt: 1 }).limit(REMINDER_BATCH).select("customerId assignedTo createdBy purpose promisedAmount scheduledAt dateOnly notes").lean<FollowUpDoc[]>();
  if (!due.length) return { sent: 0, pushed: 0 };

  const customers = await Customer.find({ _id: { $in: [...new Set(due.map((f) => String(f.customerId)))] } }).select("name companyName").lean<{ _id: Types.ObjectId; name: string; companyName?: string }[]>();
  const nameOf = new Map(customers.map((c) => [String(c._id), c.companyName || c.name]));
  let sent = 0;
  let pushed = 0;
  await inChunks(due, 10, async (f) => {
    // Claim it first: a second call running at the same moment finds nothing to claim and stays quiet.
    const claimed = await FollowUp.updateOne({ _id: f._id, status: "pending", reminderSentAt: { $exists: false } }, { $set: { reminderSentAt: now } });
    if (!claimed.modifiedCount) return;
    const who = nameOf.get(String(f.customerId)) ?? "a customer";
    const when = whenText(f.scheduledAt, !f.dateOnly, now);
    const payment = f.purpose === "payment";
    const title = payment ? "Payment reminder" : "Follow-up reminder";
    const body = payment
      ? `${who}${f.promisedAmount ? ` promised ${rupees(f.promisedAmount)}` : " promised a payment"} · follow up ${when}`
      : `${who} · follow up ${when}${f.notes ? ` · ${f.notes.slice(0, 80)}` : ""}`;
    const recipients = await notify([f.assignedTo ?? f.createdBy], { title, message: body, type: payment ? "payment.reminder" : "followup.reminder", entityType: "FollowUp", entityId: f._id });
    sent++;
    pushed += await sendPush(recipients, { title, body, url: "/follow-ups", tag: `followup-${f._id}` });
  });
  return { sent, pushed };
}

async function remindDispatches(now: Date) {
  const endOfTodayIst = new Date(startOfDayIst(now).getTime() + DAY_MS);
  // The deliver-by day (a date without a time) has started and the shipment is not finished.
  const due = await Dispatch.find({
    status: { $nin: ["delivered", "failed", "cancelled"] },
    reminderSentAt: { $exists: false },
    expectedDeliveryDate: { $lt: endOfTodayIst },
  }).sort({ expectedDeliveryDate: 1 }).limit(REMINDER_BATCH).select("dispatchNumber orderId partyName createdBy expectedDeliveryDate").lean<DispatchDoc[]>();
  if (!due.length) return { sent: 0, pushed: 0 };

  const [orders, approvers] = await Promise.all([
    Order.find({ _id: { $in: due.flatMap((d) => (d.orderId ? [d.orderId] : [])) } }).select("orderNumber customerSnapshot").lean<{ _id: Types.ObjectId; orderNumber: string; customerSnapshot?: { name?: string; companyName?: string } }[]>(),
    usersWithPermission("dispatch.dispatch.approve"),
  ]);
  const orderOf = new Map(orders.map((o) => [String(o._id), o]));
  let sent = 0;
  let pushed = 0;
  await inChunks(due, 10, async (d) => {
    const claimed = await Dispatch.updateOne({ _id: d._id, reminderSentAt: { $exists: false }, status: { $nin: ["delivered", "failed", "cancelled"] } }, { $set: { reminderSentAt: now } });
    if (!claimed.modifiedCount) return;
    const o = d.orderId ? orderOf.get(String(d.orderId)) : undefined;
    const who = o?.customerSnapshot?.companyName || o?.customerSnapshot?.name || d.partyName || "a party";
    const title = "Dispatch due";
    const body = `${d.dispatchNumber} for ${who}${o ? ` (${o.orderNumber})` : ""} is due to be delivered ${whenText(d.expectedDeliveryDate, false, now)}`;
    const recipients = await notify([d.createdBy, ...approvers], { title, message: body, type: "dispatch.reminder", entityType: "Dispatch", entityId: d._id });
    sent++;
    pushed += await sendPush(recipients, { title, body, url: `/dispatches/${d._id}`, tag: `dispatch-${d._id}` });
  });
  return { sent, pushed };
}

/**
 * One pass of the reminder job (the external scheduler calls it every few minutes). Each item is reminded exactly once.
 * Returns only counts, so the answer to the caller reveals nothing about the data.
 */
export async function runReminders(now = new Date()) {
  const [followUps, dispatches] = await Promise.all([remindFollowUps(now), remindDispatches(now)]);
  return { followUps: followUps.sent, dispatches: dispatches.sent, pushed: followUps.pushed + dispatches.pushed };
}
