import mongoose, { Schema } from "mongoose";
import { LEAD_SOURCES } from "@/config/lead-sources";
import { PAYMENT_METHODS } from "@/config/payment-methods";

export const ENQUIRY_STATUSES = ["new", "contacted", "interested", "quotation_sent", "converted", "lost"] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

const enquirySchema = new Schema(
  {
    enquiryNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    source: { type: String, enum: LEAD_SOURCES, default: "phone" },
    /** When the source is "other": the platform the person typed (Telegram, JustDial, ...). */
    sourceDetail: { type: String, trim: true, maxlength: 100 },
    enquiryType: { type: String, enum: ["B2B", "B2C"], required: true },
    requirements: {
      description: { type: String, maxlength: 2000 },
      products: [{ type: Schema.Types.ObjectId, ref: "Product" }],
      estimatedQuantity: Number,
      expectedBudget: Number, // paise
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    status: { type: String, enum: ENQUIRY_STATUSES, default: "new" },
    nextFollowUpAt: Date,
    lostReason: String,
    quotationIds: [{ type: Schema.Types.ObjectId, ref: "Quotation" }],
  },
  { timestamps: true },
);
enquirySchema.index({ enquiryNumber: 1 }, { unique: true });
enquirySchema.index({ customerId: 1, createdAt: -1 });
enquirySchema.index({ assignedTo: 1, status: 1, nextFollowUpAt: 1 });
enquirySchema.index({ status: 1, createdAt: -1 });

const followUpSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    enquiryId: { type: Schema.Types.ObjectId, ref: "Enquiry" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    scheduledAt: { type: Date, required: true },
    /** What the follow-up is about. "payment" = the customer promised to pay on a date. */
    purpose: { type: String, enum: ["payment", "enquiry", "order", "other"], default: "other" },
    /** What "other" means, typed by the employee. */
    purposeDetail: { type: String, maxlength: 100 },
    /** Amount the customer promised (paise). Only used when purpose is "payment". */
    promisedAmount: { type: Number, min: 0 },
    /** The customer only gave a day, not a time: it stays due until the end of that day (IST). */
    dateOnly: { type: Boolean, default: false },
    /** Payment promises: the order the money is for (optional), the day the customer said it will arrive, and how. */
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    expectedDate: Date,
    expectedMethod: { type: String, enum: PAYMENT_METHODS },
    /** Set when the promise was kept and the money was recorded as a payment. */
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment" },
    status: { type: String, enum: ["pending", "completed", "cancelled", "missed"], default: "pending" },
    notes: { type: String, maxlength: 2000 },
    result: { type: String, maxlength: 1000 },
    completedAt: Date,
    completedBy: { type: Schema.Types.ObjectId, ref: "Employee" },
    /** When the "it is coming up" reminder went out. Cleared when the date/time changes so the new time is reminded too. */
    reminderSentAt: Date,
  },
  { timestamps: true },
);
// The reminder job only looks at open follow-ups: a small index.
followUpSchema.index({ scheduledAt: 1 }, { partialFilterExpression: { status: "pending" } }); // ($exists:false is not allowed in partial indexes)
followUpSchema.index({ assignedTo: 1, status: 1, scheduledAt: 1 });
followUpSchema.index({ customerId: 1, createdAt: -1 });
followUpSchema.index({ enquiryId: 1, createdAt: -1 });
followUpSchema.index({ purpose: 1, status: 1, expectedDate: 1 });
followUpSchema.index({ orderId: 1 }, { sparse: true });

export const Enquiry = mongoose.models.Enquiry || mongoose.model("Enquiry", enquirySchema);
export const FollowUp = mongoose.models.FollowUp || mongoose.model("FollowUp", followUpSchema);
