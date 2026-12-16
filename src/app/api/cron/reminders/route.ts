import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectDb } from "@/lib/database/mongo";
import { runReminders } from "@/modules/reminders/reminder.service";

/**
 * Called by the external scheduler (cron-job.org) every few minutes during working hours. When it runs is decided there.
 * Not a user endpoint: it is locked with `Authorization: Bearer <CRON_SECRET>` and answers only with counts.
 */
async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    console.error("[cron] CRON_SECRET is not set (or shorter than 16 characters): reminders are switched off");
    return NextResponse.json({ success: false }, { status: 503 });
  }
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return NextResponse.json({ success: false }, { status: 401 });

  const started = performance.now();
  try {
    await connectDb();
    const counts = await runReminders();
    return NextResponse.json({ success: true, ...counts, ms: Math.round(performance.now() - started) });
  } catch (e) {
    console.error("[cron] reminders failed", e);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
