import type { Types } from "mongoose";
import { sendNotification, setVapidDetails } from "web-push";
import { z } from "zod";
import { PushSubscription } from "./push.model";

export const pushSubscriptionInput = z.object({
  endpoint: z.string().url().max(600).refine((u) => u.startsWith("https://"), "Push address must be https"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
});
export const pushUnsubscribeInput = z.object({ endpoint: z.string().url().max(600) });

export interface PushPayload {
  title: string;
  body: string;
  /** Page opened when the pop-up is clicked. */
  url: string;
  /** Same tag = the newer pop-up replaces the older one instead of stacking. */
  tag?: string;
}

/** The public half of the key pair; the browser needs it to subscribe. Null when push is not set up on this server. */
export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;

let configured: boolean | undefined;
function ready() {
  if (configured === undefined) {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    configured = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
    if (configured) setVapidDetails(VAPID_SUBJECT!, VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
    else console.warn("[push] VAPID keys are not set: browser pop-ups are disabled (in-app notifications still work)");
  }
  return configured;
}

/** One browser per endpoint. Saving an endpoint that already belongs to someone else (shared computer) moves it to the current user. */
export async function savePushSubscription(userId: Types.ObjectId, sub: z.infer<typeof pushSubscriptionInput>, userAgent?: string) {
  await PushSubscription.updateOne({ endpoint: sub.endpoint }, { $set: { userId, keys: sub.keys, userAgent: userAgent?.slice(0, 300) }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
}

export async function removePushSubscription(userId: Types.ObjectId, endpoint: string) {
  await PushSubscription.deleteOne({ endpoint, userId });
}

/**
 * Pops a notification up on every browser these people turned reminders on for. Best effort and never throws: a dead
 * browser (the service answers 404/410) is forgotten, any other failure just skips that browser. Returns how many were sent.
 */
export async function sendPush(userIds: (Types.ObjectId | string)[], payload: PushPayload): Promise<number> {
  if (!userIds.length || !ready()) return 0;
  try {
    const subs = await PushSubscription.find({ userId: { $in: userIds } }).select("endpoint keys").lean<{ _id: Types.ObjectId; endpoint: string; keys: { p256dh: string; auth: string } }[]>();
    const body = JSON.stringify(payload);
    const results = await Promise.allSettled(
      subs.map((s) => sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 60 * 60, urgency: "high", timeout: 10_000 })),
    );
    const dead: Types.ObjectId[] = [];
    let sent = 0;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") sent++;
      else if ([404, 410].includes((r.reason as { statusCode?: number })?.statusCode ?? 0)) dead.push(subs[i]._id);
    });
    if (dead.length) await PushSubscription.deleteMany({ _id: { $in: dead } });
    return sent;
  } catch (e) {
    console.error("[push] failed", e);
    return 0;
  }
}
