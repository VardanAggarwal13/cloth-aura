import mongoose, { Schema } from "mongoose";

const addressSchema = new Schema(
  {
    label: { type: String, required: true, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    country: { type: String, default: "India", trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true },
);

const customerSchema = new Schema(
  {
    customerCode: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    companyName: { type: String, trim: true },
    customerType: { type: String, enum: ["B2B", "B2C"], required: true },
    mobile: { type: String, required: true },
    alternateMobile: String,
    email: { type: String, lowercase: true, trim: true },
    gstNumber: { type: String, uppercase: true, trim: true },
    addresses: { type: [addressSchema], default: [], validate: [(v: unknown[]) => v.length <= 20, "Too many addresses"] },
    /** Disabled by default (ADR-04). Outstanding is derived from the customer's confirmed orders. */
    creditSettings: {
      creditEnabled: { type: Boolean, default: false },
      creditLimit: { type: Number, default: null }, // paise
    },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee" },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee" },
    status: { type: String, enum: ["active", "inactive", "blocked"], default: "active" },
    lastInteractionAt: Date,
  },
  { timestamps: true },
);

customerSchema.index({ customerCode: 1 }, { unique: true });
customerSchema.index({ mobile: 1 }); // NOT unique: family/business numbers can be shared
customerSchema.index({ alternateMobile: 1 }, { sparse: true }); // the duplicate check ORs mobile and alternateMobile; without this it scans the whole collection
customerSchema.index({ customerType: 1, status: 1 });
customerSchema.index({ assignedTo: 1, status: 1 });
customerSchema.index({ gstNumber: 1 }, { partialFilterExpression: { gstNumber: { $type: "string" } } });
customerSchema.index({ createdAt: -1, _id: -1 });

export const Customer = mongoose.models.Customer || mongoose.model("Customer", customerSchema);
