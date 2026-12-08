import mongoose, { Schema, Types } from "mongoose";
import { z } from "zod";
import { AppError, forbidden, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, sortSpec } from "@/lib/api/pagination";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { Customer } from "@/modules/customers/customer.model";
import { Employee } from "@/modules/employees/employee.model";
import { Enquiry } from "@/modules/enquiries/enquiry.model";
import { notifyLater } from "@/modules/notifications/notification.service";
import { assertAccess, scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import { Product } from "@/modules/products/product.model";
import type { Scope } from "@/config/permissions";

export const SAMPLE_STATUSES = ["requested", "preparing", "shared", "feedback_pending", "approved", "rejected", "closed"] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];

const requestSchema = new Schema(
  {
    requestNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    enquiryId: { type: Schema.Types.ObjectId, ref: "Enquiry" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    products: [
      {
        productId: { type: Schema.Types.ObjectId, required: true },
        variantId: { type: Schema.Types.ObjectId, default: null },
        productName: String,
        sharedImages: { type: [String], default: [] },
        sharedVideos: { type: [String], default: [] },
        decision: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
        _id: false,
      },
    ],
    status: { type: String, enum: SAMPLE_STATUSES, default: "requested" },
    responseDeadline: Date,
    feedback: String,
  },
  { timestamps: true },
);
requestSchema.index({ requestNumber: 1 }, { unique: true });
requestSchema.index({ customerId: 1, createdAt: -1 });
requestSchema.index({ assignedTo: 1, status: 1 });

/** Every share action is recorded. "shared" means the employee recorded it as sent, NOT delivered or viewed. */
const eventSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: "DigitalSampleRequest", required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    channel: { type: String, enum: ["whatsapp", "email", "sms", "in_person", "other"], required: true },
    /** What "other" means, typed by the employee (e.g. "Telegram"). */
    channelDetail: { type: String, maxlength: 100 },
    products: [{ productId: Schema.Types.ObjectId, mediaIds: [String], _id: false }],
    message: String,
    sharedBy: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    deliveryStatus: { type: String, enum: ["recorded", "delivered", "read"], default: "recorded" },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
eventSchema.index({ requestId: 1, createdAt: -1 });

export const DigitalSampleRequest = mongoose.models.DigitalSampleRequest || mongoose.model("DigitalSampleRequest", requestSchema, "digitalSampleRequests");
export const DigitalShareEvent = mongoose.models.DigitalShareEvent || mongoose.model("DigitalShareEvent", eventSchema, "digitalShareEvents");

const TRANSITIONS: Record<SampleStatus, SampleStatus[]> = {
  requested: ["preparing", "shared", "closed"],
  preparing: ["shared", "closed"],
  shared: ["feedback_pending", "approved", "rejected", "closed"],
  feedback_pending: ["approved", "rejected", "closed"],
  approved: ["closed"],
  rejected: ["closed"],
  closed: [],
};
const assertMove = (from: SampleStatus, to: SampleStatus) => {
  if (!TRANSITIONS[from]?.includes(to)) throw new AppError("INVALID_STATUS_TRANSITION", `A sample request that is "${from}" cannot become "${to}"`);
};

export const sampleCreate = z.object({
  customerId: objectId,
  enquiryId: objectId.optional(),
  assignedTo: objectId.optional(),
  products: z.array(z.object({ productId: objectId, variantId: objectId.nullable().optional() })).min(1).max(50),
  responseDeadline: z.coerce.date().optional(),
});
export const sampleListQuery = listQuery(["createdAt", "requestNumber", "responseDeadline"] as const, "createdAt").extend({
  status: z.enum(SAMPLE_STATUSES).optional(),
  customerId: objectId.optional(),
});
export const shareInput = z.object({
  channel: z.enum(["whatsapp", "email", "sms", "in_person", "other"]),
  channelDetail: z.string().trim().max(100).optional(),
  products: z.array(z.object({ productId: objectId, mediaIds: z.array(z.string().min(1).max(200)).min(1).max(30) })).min(1).max(50),
  message: z.string().trim().max(1000).optional(),
});
export const feedbackInput = z.object({
  decisions: z.array(z.object({ productId: objectId, decision: z.enum(["approved", "rejected"]) })).min(1).max(50),
  feedback: z.string().trim().max(2000).optional(),
});

type ReqDoc = { _id: Types.ObjectId; status: SampleStatus; customerId: Types.ObjectId; assignedTo: Types.ObjectId; createdBy: Types.ObjectId; requestNumber: string; products: { productId: Types.ObjectId; sharedImages: string[]; sharedVideos: string[]; decision: string }[] };

export async function createSample(ctx: AuthContext, input: z.infer<typeof sampleCreate>) {
  const cs = await scopeFor(ctx, "customers.customer.read");
  if (!cs) throw forbidden();
  const customer = await Customer.findById(input.customerId).lean();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, cs, customer);
  if (input.enquiryId && !(await Enquiry.exists({ _id: input.enquiryId, customerId: input.customerId }))) throw new AppError("VALIDATION_ERROR", "Enquiry does not belong to this customer");
  const ids = input.products.map((p) => p.productId);
  const products = await Product.find({ _id: { $in: ids } }).select("name").lean();
  if (new Set(ids).size !== products.length) throw new AppError("VALIDATION_ERROR", "One or more products were not found");
  let assignedTo = ctx.employeeId;
  if (input.assignedTo && input.assignedTo !== String(ctx.employeeId)) {
    if (!(await Employee.exists({ _id: input.assignedTo, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
    assignedTo = new Types.ObjectId(input.assignedTo);
  }
  const names = new Map(products.map((p) => [String(p._id), p.name]));
  const requestNumber = await nextCode("digital-sample", "DSR");
  const r = await DigitalSampleRequest.create({
    requestNumber, customerId: customer._id, enquiryId: input.enquiryId, assignedTo, createdBy: ctx.employeeId, responseDeadline: input.responseDeadline,
    products: input.products.map((p) => ({ productId: p.productId, variantId: p.variantId ?? null, productName: names.get(p.productId) })),
  });
  await recordAudit({ actorId: ctx.employeeId, action: "digital_sample.create", module: "digital_samples", entityType: "DigitalSampleRequest", entityId: r._id, after: { requestNumber } });
  notifyLater([assignedTo], { title: "Digital sample requested", message: `${requestNumber} was assigned to you`, type: "sample.assigned", entityType: "DigitalSampleRequest", entityId: r._id }, ctx.employeeId);
  return r.toObject();
}

const LIST_FIELDS = "requestNumber customerId assignedTo status responseDeadline createdAt products.productName";
/** Type-only: the row shape the list returns, so aggregate() results keep the type the pages already use. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => DigitalSampleRequest.find({}).select(LIST_FIELDS).lean();

export async function listSamples(ctx: AuthContext, scope: Scope, q: z.infer<typeof sampleListQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  if (q.status) filter.status = q.status;
  if (q.customerId) filter.customerId = q.customerId;
  const [rows, total] = await Promise.all([
    // One round-trip: the page of requests plus customer and assignee names (joined after the limit).
    DigitalSampleRequest.aggregate<RowOf<typeof rowProbe> & { _customer?: { name: string; companyName?: string }; _assignee?: { name: string } }>([
      { $match: castFilter(DigitalSampleRequest, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"),
    ]),
    DigitalSampleRequest.countDocuments(filter),
  ]);
  return { rows: rows.map(({ _customer, _assignee, ...r }) => ({ ...r, customerName: _customer?.companyName || _customer?.name, assignedToName: _assignee?.name, isOverdue: !!r.responseDeadline && r.responseDeadline < new Date() && !["approved", "rejected", "closed"].includes(r.status) })), meta: pageMeta(q, total) };
}

export async function getSample(ctx: AuthContext, scope: Scope, id: string) {
  const r = await loadScoped<ReqDoc>(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  const [events, customer] = await Promise.all([
    DigitalShareEvent.find({ requestId: id }).sort({ createdAt: -1 }).limit(50).lean(),
    Customer.findById(r.customerId).select("name companyName mobile customerCode").lean(),
  ]);
  return { ...r, customer, events };
}

async function move(id: string, from: SampleStatus, to: SampleStatus, set: Record<string, unknown> = {}) {
  assertMove(from, to);
  const res = await DigitalSampleRequest.findOneAndUpdate({ _id: id, status: from }, { status: to, ...set }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The request changed. Reload and try again.");
  return res;
}

export async function prepareSample(ctx: AuthContext, scope: Scope, id: string) {
  const r = await loadScoped<ReqDoc>(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  return move(id, r.status, "preparing");
}

export async function shareSample(ctx: AuthContext, scope: Scope, id: string, input: z.infer<typeof shareInput>) {
  const r = await loadScoped<ReqDoc>(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  assertMove(r.status, "shared");
  const products = await Product.find({ _id: { $in: input.products.map((p) => p.productId) } }).select("images videos").lean<{ _id: Types.ObjectId; images: { publicId: string }[]; videos: { publicId: string }[] }[]>();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const inRequest = new Set(r.products.map((p) => String(p.productId)));
  for (const sel of input.products) {
    const p = byId.get(sel.productId);
    if (!p || !inRequest.has(sel.productId)) throw new AppError("VALIDATION_ERROR", "Product is not part of this request", [{ field: "products", message: sel.productId }]);
    const imageIds = new Set(p.images.map((i) => i.publicId));
    const videoIds = new Set((p.videos ?? []).map((v) => v.publicId));
    for (const m of sel.mediaIds) {
      // Only media that actually belongs to the product's library can be shared (no arbitrary URLs).
      if (!imageIds.has(m) && !videoIds.has(m)) throw new AppError("VALIDATION_ERROR", "Media does not belong to this product", [{ field: "mediaIds", message: m }]);
    }
  }
  await DigitalShareEvent.create({ requestId: id, customerId: r.customerId, channel: input.channel, channelDetail: input.channel === "other" ? input.channelDetail || undefined : undefined, products: input.products, message: input.message, sharedBy: ctx.employeeId });
  const updated = await DigitalSampleRequest.findOneAndUpdate({ _id: id, status: r.status }, { status: "shared" }, { returnDocument: "after" });
  if (!updated) throw new AppError("TRANSACTION_CONFLICT", "The request changed. Reload and try again.");
  for (const sel of input.products) {
    const entry = updated.products.find((p: { productId: Types.ObjectId }) => String(p.productId) === sel.productId);
    if (!entry) continue;
    const allImages = byId.get(sel.productId)!.images.map((i) => i.publicId);
    entry.sharedImages = [...new Set([...(entry.sharedImages ?? []), ...sel.mediaIds.filter((m) => allImages.includes(m))])];
    entry.sharedVideos = [...new Set([...(entry.sharedVideos ?? []), ...sel.mediaIds.filter((m) => !allImages.includes(m))])];
  }
  await updated.save();
  await Customer.updateOne({ _id: r.customerId }, { lastInteractionAt: new Date() });
  await recordAudit({ actorId: ctx.employeeId, action: "digital_sample.share", module: "digital_samples", entityType: "DigitalSampleRequest", entityId: id, after: { channel: input.channel, products: input.products.length } });
  return updated.toObject();
}

export async function recordFeedback(ctx: AuthContext, scope: Scope, id: string, input: z.infer<typeof feedbackInput>) {
  const r = await loadScoped<ReqDoc>(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  if (!["shared", "feedback_pending"].includes(r.status)) throw new AppError("INVALID_STATUS_TRANSITION", "Feedback can be recorded only after the media has been shared");
  const doc = await DigitalSampleRequest.findById(id);
  for (const d of input.decisions) {
    const p = doc.products.find((x: { productId: Types.ObjectId }) => String(x.productId) === d.productId);
    if (!p) throw new AppError("VALIDATION_ERROR", "Product is not part of this request", [{ field: "decisions", message: d.productId }]);
    p.decision = d.decision;
  }
  const decided = doc.products.filter((p: { decision: string }) => p.decision !== "pending");
  doc.feedback = input.feedback ?? doc.feedback;
  doc.status = decided.length === doc.products.length ? (doc.products.some((p: { decision: string }) => p.decision === "approved") ? "approved" : "rejected") : "feedback_pending";
  await doc.save();
  await recordAudit({ actorId: ctx.employeeId, action: "digital_sample.feedback", module: "digital_samples", entityType: "DigitalSampleRequest", entityId: id, after: { status: doc.status } });
  return doc.toObject();
}

export async function closeSample(ctx: AuthContext, scope: Scope, id: string) {
  const r = await loadScoped<ReqDoc>(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  return move(id, r.status, "closed");
}

export async function sampleEvents(ctx: AuthContext, scope: Scope, id: string) {
  await loadScoped(DigitalSampleRequest, id, scope, ctx, "Digital sample request");
  return DigitalShareEvent.find({ requestId: id }).sort({ createdAt: -1 }).limit(100).lean();
}
