import mongoose, { Schema } from "mongoose";

/** One browser (on one computer) that agreed to receive pop-up reminders for an employee. */
const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Employee", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const PushSubscription = mongoose.models.PushSubscription || mongoose.model("PushSubscription", schema);
