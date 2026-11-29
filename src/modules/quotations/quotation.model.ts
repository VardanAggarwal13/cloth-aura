import mongoose, { Schema } from "mongoose";

export const QUOTATION_STATUSES = ["draft", "sent", "accepted", "rejected", "expired", "converted"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

const itemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, default: null },
    productName: { type: String, required: true },
    description: String,
    sku: String,
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true },
    discountAmount: { type: Number, default: 0 },
    taxRate: { type: Number, default: 0 },
    taxableValue: { type: Number, required: true },
    taxAmount: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
    priceSource: String,
  },
  { _id: true },
);

/**
 * What is printed on this quotation: the business block, the customer block, terms and bank details. It starts from Settings
 * and the customer record but belongs to the quotation, so the team can edit it per quotation and later changes in Settings
 * never alter a quotation that already exists.
 */
const documentSchema = new Schema(
  {
    seller: { name: String, address: String, phone: String, email: String, gstin: String, state: String },
    buyer: { companyName: String, contactName: String, address: String, mobile: String, email: String, gstNumber: String, state: String },
    terms: String,
    bankDetails: String,
    /** The date printed on the quotation (yyyy-mm-dd). Empty means the day it was created. */
    issueDate: String,
    /** Only the words this quotation changed (see lib/quotation-labels). */
    labels: Schema.Types.Mixed,
  },
  { _id: false },
);

const quotationSchema = new Schema(
  {
    quotationNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    customerType: { type: String, enum: ["B2B", "B2C"], required: true },
    customerSnapshot: { name: String, companyName: String, mobile: String, gstNumber: String },
    enquiryId: { type: Schema.Types.ObjectId, ref: "Enquiry" },
    items: { type: [itemSchema], validate: [(v: unknown[]) => v.length >= 1 && v.length <= 200, "A quotation needs 1-200 lines"] },
    subtotal: Number,
    discountTotal: Number,
    taxableTotal: Number,
    taxTotal: Number,
    grandTotal: Number,
    validUntil: Date,
    status: { type: String, enum: QUOTATION_STATUSES, default: "draft" },
    notes: { type: String, maxlength: 2000 },
    document: { type: documentSchema, default: undefined },
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    sentAt: Date,
    respondedAt: Date,
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee" },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
  },
  { timestamps: true },
);
quotationSchema.index({ quotationNumber: 1 }, { unique: true });
quotationSchema.index({ customerId: 1, createdAt: -1 });
quotationSchema.index({ status: 1, createdAt: -1 });
quotationSchema.index({ assignedTo: 1, status: 1 });

export const Quotation = mongoose.models.Quotation || mongoose.model("Quotation", quotationSchema);
