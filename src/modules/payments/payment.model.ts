import mongoose, { Schema } from "mongoose";
import { PAYMENT_METHODS } from "@/config/payment-methods";

/**
 * Money received from a customer against an order. Invoices are issued in the client's own billing software,
 * so payments here are tracked per order only: the order carries paidAmount / outstandingAmount / paymentStatus.
 */
const paymentSchema = new Schema(
  {
    paymentNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    /** Missing = money received "on account": an old balance from before the system, not tied to any order. */
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    amount: { type: Number, required: true, min: 1 },
    refundedAmount: { type: Number, default: 0 },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    /** When the method is "other": what the user typed (Paytm wallet, gift voucher, ...). */
    paymentMethodDetail: { type: String, trim: true, maxlength: 100 },
    status: { type: String, enum: ["completed", "partially_refunded", "refunded"], default: "completed" },
    transactionReference: String,
    receivedBy: { type: Schema.Types.ObjectId, ref: "Employee" },
    paidAt: { type: Date, default: Date.now },
    notes: String,
  },
  { timestamps: true },
);
paymentSchema.index({ paymentNumber: 1 }, { unique: true });
paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ paidAt: -1, status: 1 }); // cash collected in the reports
paymentSchema.index({ orderId: 1, status: 1 });
// The same bank/UPI reference can't be recorded twice against one order.
paymentSchema.index({ orderId: 1, transactionReference: 1 }, { unique: true, partialFilterExpression: { transactionReference: { $type: "string" } } });

const refundSchema = new Schema(
  {
    refundNumber: { type: String, required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    amount: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true },
    refundedBy: { type: Schema.Types.ObjectId, ref: "Employee" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
refundSchema.index({ refundNumber: 1 }, { unique: true });
refundSchema.index({ paymentId: 1 });

export const Payment = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
export const Refund = mongoose.models.Refund || mongoose.model("Refund", refundSchema);
