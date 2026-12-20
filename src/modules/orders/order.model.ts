import mongoose, { Schema } from "mongoose";
import { ORDER_STATUSES } from "./order.logic";

const addressSnapshot = new Schema(
  { label: String, addressLine1: String, addressLine2: String, city: String, state: String, pincode: String, country: String },
  { _id: false },
);

/** Line items are immutable price/tax snapshots; only the quantity-tracking counters change afterwards. */
const itemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  variantId: { type: Schema.Types.ObjectId, ref: "ProductVariant", default: null },
  productName: { type: String, required: true },
  sku: String,
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  discountAmount: { type: Number, default: 0, min: 0 },
  taxRate: { type: Number, default: 0 },
  taxableValue: { type: Number, required: true },
  taxAmount: { type: Number, required: true },
  lineTotal: { type: Number, required: true },
  priceSource: { type: String, default: "default" },
  override: { by: Schema.Types.ObjectId, reason: String, originalUnitPrice: Number },
  cancelledQuantity: { type: Number, default: 0 },
  /** Claimed by dispatches that are not failed/cancelled. Guards against over-dispatch. */
  dispatchReservedQuantity: { type: Number, default: 0 },
  dispatchedQuantity: { type: Number, default: 0 },
  deliveredQuantity: { type: Number, default: 0 },
});

const orderSchema = new Schema(
  {
    orderNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    customerType: { type: String, enum: ["B2B", "B2C"], required: true },
    quotationId: { type: Schema.Types.ObjectId, ref: "Quotation" },
    customerSnapshot: {
      name: String,
      companyName: String,
      mobile: String,
      email: String,
      gstNumber: String,
      billingAddress: addressSnapshot,
      shippingAddress: addressSnapshot,
    },
    items: { type: [itemSchema], validate: [(v: unknown[]) => v.length <= 200, "An order can have at most 200 lines"] },
    /** What was ordered, typed as plain text (record only: no product records). Used when the order has no product lines. */
    itemsText: { type: String, maxlength: 4000 },
    subtotal: { type: Number, required: true },
    discountTotal: { type: Number, default: 0 },
    taxableTotal: { type: Number, required: true },
    taxTotal: { type: Number, required: true },
    grandTotal: { type: Number, required: true },

    status: { type: String, enum: ORDER_STATUSES, default: "draft" },
    previousStatus: String, // restored on resume
    paymentStatus: { type: String, enum: ["unpaid", "partially_paid", "paid", "refunded"], default: "unpaid" },
    paidAmount: { type: Number, default: 0 },
    outstandingAmount: { type: Number, default: 0 },

    source: { type: String, default: "phone" },
    notes: { type: String, maxlength: 2000 },
    expectedDeliveryDate: Date,
    holdReason: String,
    cancelReason: String,
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee" },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    confirmedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    /** Bounded lifecycle trail for the timeline view. */
    statusHistory: {
      type: [{ status: String, at: Date, by: Schema.Types.ObjectId, reason: String, _id: false }],
      default: [],
    },
  },
  { timestamps: true },
);
orderSchema.pre("validate", function () {
  if (!this.items?.length && !this.itemsText?.trim()) this.invalidate("itemsText", "Write what was ordered");
});
orderSchema.index({ orderNumber: 1 }, { unique: true });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ assignedTo: 1, status: 1 });
orderSchema.index({ confirmedAt: -1, status: 1 }); // sales and product reports filter on the confirmation date
orderSchema.index({ "customerSnapshot.name": 1 }); // the order list searches by customer name
orderSchema.index({ createdAt: -1 }); // the default order of the list
// "Who owes money": open balances only, so the index stays small however many paid orders there are.
orderSchema.index({ customerId: 1, outstandingAmount: 1 }, { partialFilterExpression: { outstandingAmount: { $gt: 0 } } });
// One order per quotation: makes conversion idempotent at the database level.
orderSchema.index({ quotationId: 1 }, { unique: true, partialFilterExpression: { quotationId: { $type: "objectId" } } });

export const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
