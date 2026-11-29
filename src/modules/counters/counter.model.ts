import mongoose, { Schema, type ClientSession } from "mongoose";

const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
export const Counter = mongoose.models.Counter || mongoose.model("Counter", counterSchema);

/** Atomically allocates the next human-readable business number, e.g. CUS-00001. */
export async function nextCode(key: string, prefix: string, pad = 5, session?: ClientSession) {
  const doc = await Counter.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  ).lean<{ seq: number }>();
  return `${prefix}-${String(doc!.seq).padStart(pad, "0")}`;
}
