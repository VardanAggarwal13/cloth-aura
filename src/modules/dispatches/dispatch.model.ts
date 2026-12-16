import mongoose, { Schema } from "mongoose";

export const DISPATCH_STATUSES = ["draft", "pending_approval", "approved", "packed", "dispatched", "delivered", "failed", "cancelled"] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];

const dispatchSchema = new Schema(
  {
    dispatchNumber: { type: String, required: true },
    /** Null on a direct dispatch: a shipment entered straight on the Dispatches page, with no order behind it. */
    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    /** Direct dispatch: who it goes to. `customerId` is set when the party was picked from the customer list. */
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", default: null },
    partyName: { type: String, trim: true },
    /** Direct dispatch: how many packages go to the party. Order-based dispatches count pieces in `items` instead. */
    packageCount: { type: Number, default: 0, min: 0 },
    items: [
      {
        orderItemId: { type: Schema.Types.ObjectId, required: true },
        productId: { type: Schema.Types.ObjectId, required: true },
        variantId: { type: Schema.Types.ObjectId, default: null },
        productName: String,
        sku: String,
        quantity: { type: Number, required: true, min: 1 },
        _id: false,
      },
    ],
    approval: {
      required: { type: Boolean, default: false },
      status: { type: String, enum: ["not_required", "pending", "approved", "rejected"], default: "not_required" },
      decidedBy: { type: Schema.Types.ObjectId, ref: "Employee" },
      decidedAt: Date,
      reason: String,
    },
    courier: { provider: String, trackingNumber: String, trackingUrl: String },
    shippingCharge: { type: Number, default: 0 },
    expectedDeliveryDate: Date,
    /** When the "deliver-by day has arrived" reminder went out. Cleared when the deliver-by date changes. */
    reminderSentAt: Date,
    proofUrls: [String],
    status: { type: String, enum: DISPATCH_STATUSES, default: "draft" },
    failureReason: String,
    dispatchedAt: Date,
    deliveredAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    history: { type: [{ status: String, at: Date, by: Schema.Types.ObjectId, note: String, _id: false }], default: [] },
  },
  { timestamps: true },
);
dispatchSchema.index({ dispatchNumber: 1 }, { unique: true });
dispatchSchema.index({ orderId: 1, status: 1 });
dispatchSchema.index({ customerId: 1, createdAt: -1 }, { partialFilterExpression: { customerId: { $type: "objectId" } } });
dispatchSchema.index({ createdBy: 1, createdAt: -1 }); // direct dispatches are scoped by who created them
dispatchSchema.index({ status: 1, createdAt: -1 });
dispatchSchema.index({ expectedDeliveryDate: 1 }, { partialFilterExpression: { expectedDeliveryDate: { $type: "date" } } });
dispatchSchema.index({ "courier.trackingNumber": 1 }, { partialFilterExpression: { "courier.trackingNumber": { $type: "string" } } });

export const Dispatch = mongoose.models.Dispatch || mongoose.model("Dispatch", dispatchSchema);
