import mongoose, { Schema } from "mongoose";

/** One row per processed gateway event: the unique index is what makes webhook handling idempotent. */
const eventSchema = new Schema(
  { provider: String, eventId: String, type: String, payload: Schema.Types.Mixed, status: { type: String, default: "received" } },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
eventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

export const WebhookEvent = mongoose.models.WebhookEvent || mongoose.model("WebhookEvent", eventSchema, "webhookEvents");
