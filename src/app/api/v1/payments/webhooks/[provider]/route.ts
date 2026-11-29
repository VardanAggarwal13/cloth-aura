import { NextResponse, type NextRequest } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { connectDb } from "@/lib/database/mongo";
import { WebhookEvent } from "@/modules/payments/webhook-event.model";

/**
 * Payment-gateway webhook skeleton (the gateway is not finalised yet).
 * Enforced today: HMAC signature verification, per-event idempotency, persisted event log, and
 * "never trust the browser". It does NOT change payment records yet: wire that in once a provider is chosen.
 */
const SECRETS: Record<string, { env: string; signatureHeader: string; eventHeader: string }> = {
  razorpay: { env: "RAZORPAY_WEBHOOK_SECRET", signatureHeader: "x-razorpay-signature", eventHeader: "x-razorpay-event-id" },
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const cfg = SECRETS[provider];
  if (!cfg) return NextResponse.json({ success: false, error: { code: "RESOURCE_NOT_FOUND", message: "Unknown payment provider" } }, { status: 404 });
  const secret = process.env[cfg.env];
  if (!secret) return NextResponse.json({ success: false, error: { code: "INTERNAL_ERROR", message: "Webhook is not configured" } }, { status: 503 });

  const raw = await req.text(); // the signature is over the exact raw body
  const given = req.headers.get(cfg.signatureHeader) ?? "";
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b))
    return NextResponse.json({ success: false, error: { code: "PERMISSION_DENIED", message: "Invalid signature" } }, { status: 401 });

  const eventId = req.headers.get(cfg.eventHeader);
  if (!eventId) return NextResponse.json({ success: false, error: { code: "VALIDATION_ERROR", message: "Missing event id" } }, { status: 400 });

  let payload: { event?: string } = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ success: false, error: { code: "VALIDATION_ERROR", message: "Invalid JSON" } }, { status: 400 });
  }
  await connectDb();
  try {
    await WebhookEvent.create({ provider, eventId, type: payload.event, payload });
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) return NextResponse.json({ success: true, data: { duplicate: true } }); // already processed: acknowledge, do nothing
    throw e;
  }
  return NextResponse.json({ success: true, data: { received: true } });
}
