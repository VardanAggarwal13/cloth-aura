import mongoose, { Schema } from "mongoose";

const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true, unique: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const productSchema = new Schema(
  {
    productCode: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "ProductCategory", required: true },
    description: { type: String, trim: true },
    /** Cloudinary references, never binary data. */
    images: {
      type: [{ url: { type: String, required: true }, publicId: { type: String, required: true }, alt: String, _id: false }],
      default: [],
      validate: [(v: unknown[]) => v.length <= 20, "Too many images"],
    },
    videos: {
      type: [{ url: { type: String, required: true }, publicId: { type: String, required: true }, alt: String, _id: false }],
      default: [],
      validate: [(v: unknown[]) => v.length <= 10, "Too many videos"],
    },
    basePrice: { type: Number, required: true, min: 0, validate: Number.isInteger }, // paise
    defaultUnit: { type: String, default: "piece", trim: true },
    taxRate: { type: Number, default: 0, min: 0, max: 100 }, // GST %
    hasVariants: { type: Boolean, default: false },
    /** Optional MOQ (ADR-03). null = not enforced. */
    moq: { type: Number, default: null, min: 1 },
    status: { type: String, enum: ["active", "inactive", "archived"], default: "active" },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee" },
  },
  { timestamps: true },
);
productSchema.index({ productCode: 1 }, { unique: true });
productSchema.index({ categoryId: 1, status: 1 });
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ name: 1 });

const variantSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    sku: { type: String, required: true, uppercase: true, trim: true },
    attributes: {
      size: String,
      color: String,
      material: String,
      design: String,
      custom: { type: Map, of: String },
    },
    priceAdjustment: { type: Number, default: 0, validate: Number.isInteger }, // paise, may be negative
    moq: { type: Number, default: null, min: 1 },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
  },
  { timestamps: true },
);
variantSchema.index({ sku: 1 }, { unique: true });
variantSchema.index({ productId: 1, status: 1 });

export const ProductCategory = mongoose.models.ProductCategory || mongoose.model("ProductCategory", categorySchema);
export const Product = mongoose.models.Product || mongoose.model("Product", productSchema);
export const ProductVariant = mongoose.models.ProductVariant || mongoose.model("ProductVariant", variantSchema);
