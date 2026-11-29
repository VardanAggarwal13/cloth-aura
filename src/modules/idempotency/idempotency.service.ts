import mongoose, { Schema } from "mongoose";
import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import type { AuthContext } from "@/modules/permissions/permission.service";

const schema = new Schema(
  {
    key: { type: String, required: true },
    actorId: { type: String, required: true },
    operation: { type: String, required: true },
    payloadHash: { type: String, required: true },
    status: { type: String, enum: ["processing", "completed"], default: "processing" },
    response: Schema.Types.Mixed,
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 },
  },
  { versionKey: false },
);
schema.index({ actorId: 1, operation: 1, key: 1 }, { unique: true });
export const IdempotencyRecord = mongoose.models.IdempotencyRecord || mongoose.model("IdempotencyRecord", schema);

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v ?? null)).digest("hex");
const isDup = (e: unknown) => (e as { code?: number })?.code === 11000;

/**
 * Makes a retry-sensitive operation safe to repeat.
 * - same key + same payload  -> returns the original result
 * - same key + other payload -> IDEMPOTENCY_CONFLICT
 * - same key still running   -> TRANSACTION_CONFLICT (409)
 * No key supplied -> runs normally (callers also rely on their own natural guards).
 */
export async function withIdempotency<T>(ctx: AuthContext, key: string | null | undefined, operation: string, payload: unknown, fn: () => Promise<T>): Promise<T> {
  if (!key) return fn();
  if (key.length > 128) throw new AppError("VALIDATION_ERROR", "Idempotency-Key is too long");
  const base = { key, actorId: ctx.userId, operation };
  const payloadHash = hash(payload);
  try {
    await IdempotencyRecord.create({ ...base, payloadHash });
  } catch (e) {
    if (!isDup(e)) throw e;
    const existing = await IdempotencyRecord.findOne(base).lean<{ payloadHash: string; status: string; response: unknown }>();
    if (existing) {
      if (existing.payloadHash !== payloadHash) throw new AppError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used with a different request");
      if (existing.status === "completed") return existing.response as T;
      throw new AppError("TRANSACTION_CONFLICT", "A request with this Idempotency-Key is still being processed");
    }
  }
  try {
    const result = await fn();
    await IdempotencyRecord.updateOne(base, { status: "completed", response: JSON.parse(JSON.stringify(result ?? null)) });
    return result;
  } catch (e) {
    await IdempotencyRecord.deleteOne({ ...base, status: "processing" }); // failed attempts may be retried
    throw e;
  }
}
