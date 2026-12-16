import { z } from "zod";
import { Types } from "mongoose";
import { AppError, businessRule, forbidden, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, prefixRegex, sortSpec } from "@/lib/api/pagination";
import { renderDocx } from "@/lib/docx/documents";
import { LABEL_KEYS, withLabels } from "@/lib/quotation-labels";
import { renderPdf, type DocData } from "@/lib/pdf/documents";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { Customer } from "@/modules/customers/customer.model";
import { Employee } from "@/modules/employees/employee.model";
import { Enquiry } from "@/modules/enquiries/enquiry.model";
import { advanceEnquiry } from "@/modules/enquiries/enquiry.service";
import { buildPricedLines, lineRequest } from "@/modules/orders/line-pricing";
import { createOrder } from "@/modules/orders/order.service";
import { Order } from "@/modules/orders/order.model";
import { assertAccess, scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";
import { getSettings } from "@/modules/settings/settings.service";
import { Quotation, QUOTATION_STATUSES, type QuotationStatus } from "./quotation.model";

const docText = (max: number) => z.string().trim().max(max).optional();
const docGstin = z.string().trim().toUpperCase().max(15).refine((v) => !v || /^[0-9A-Z]{15}$/.test(v), "GSTIN must be 15 letters or digits").optional();
/** The printed details of a quotation, all optional text. Empty means "print nothing here". */
export const documentInput = z.object({
  seller: z.object({ name: docText(120), address: docText(300), phone: docText(30), email: docText(100), gstin: docGstin, state: docText(60) }).optional(),
  buyer: z.object({ companyName: docText(160), contactName: docText(120), address: docText(400), mobile: docText(30), email: docText(100), gstNumber: docGstin, state: docText(60) }).optional(),
  terms: docText(1500),
  bankDetails: docText(400),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").optional(),
  labels: z.object(Object.fromEntries(LABEL_KEYS.map((k) => [k, z.string().trim().max(k === "footer" ? 300 : 80).optional()]))).optional(),
});

export const quotationCreate = z.object({
  customerId: objectId,
  enquiryId: objectId.optional(),
  items: z.array(lineRequest).min(1).max(200),
  validUntil: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
  document: documentInput.optional(),
});
export const quotationPatch = z.object({ items: z.array(lineRequest).min(1).max(200), validUntil: z.coerce.date().nullable(), notes: z.string().trim().max(2000).nullable(), document: documentInput }).partial();

type CustomerForDoc = { name: string; companyName?: string; mobile: string; email?: string; gstNumber?: string; addresses?: { addressLine1: string; addressLine2?: string; city: string; state: string; pincode: string; isDefault?: boolean }[] };
/** The starting point for a quotation's printed details: Settings for the business, the customer record for the buyer. */
function defaultDocument(s: Awaited<ReturnType<typeof getSettings>>, c: CustomerForDoc) {
  const a = c.addresses?.find((x) => x.isDefault) ?? c.addresses?.[0];
  return {
    seller: { name: s.businessName, address: s.businessAddress, phone: s.businessPhone, email: s.businessEmail, gstin: s.businessGstin, state: s.businessState },
    buyer: {
      companyName: c.companyName || c.name, contactName: c.companyName && c.name !== c.companyName ? c.name : "", mobile: c.mobile, email: c.email ?? "", gstNumber: c.gstNumber ?? "",
      state: a?.state ?? "", address: a ? [a.addressLine1, a.addressLine2, a.city, `${a.state} ${a.pincode}`].filter(Boolean).join(", ") : "",
    },
    terms: s.quotationTerms,
    bankDetails: s.businessBankDetails,
  };
}
export const quotationListQuery = listQuery(["createdAt", "quotationNumber", "grandTotal", "validUntil"] as const, "createdAt").extend({
  status: z.enum(QUOTATION_STATUSES).optional(),
  customerId: objectId.optional(),
  enquiryId: objectId.optional(),
});

const TRANSITIONS: Record<QuotationStatus, QuotationStatus[]> = {
  draft: ["sent", "expired"],
  sent: ["accepted", "rejected", "expired"],
  accepted: ["converted", "expired"],
  rejected: [],
  expired: [],
  converted: [],
};
const assertQ = (from: QuotationStatus, to: QuotationStatus) => {
  if (!TRANSITIONS[from]?.includes(to)) throw new AppError("INVALID_STATUS_TRANSITION", `A quotation that is "${from}" cannot become "${to}"`);
};

/** Lazily flips an overdue quotation to expired (no cron needed for correctness). */
async function expireIfNeeded<T extends { _id: Types.ObjectId; status: QuotationStatus; validUntil?: Date | null }>(q: T): Promise<T> {
  if (["draft", "sent", "accepted"].includes(q.status) && q.validUntil && q.validUntil < new Date()) {
    await Quotation.updateOne({ _id: q._id, status: q.status }, { status: "expired" });
    return { ...q, status: "expired" };
  }
  return q;
}

export async function createQuotation(ctx: AuthContext, input: z.infer<typeof quotationCreate>) {
  const cs = await scopeFor(ctx, "customers.customer.read");
  if (!cs) throw forbidden();
  // Four independent reads: one round trip instead of four in a row.
  const [customer, enquiryOk, settings, priced] = await Promise.all([
    Customer.findById(input.customerId).lean(),
    input.enquiryId ? Enquiry.exists({ _id: input.enquiryId, customerId: input.customerId }) : Promise.resolve(true),
    getSettings(),
    buildPricedLines(ctx, input.customerId, input.items),
  ]);
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, cs, customer);
  if (!enquiryOk) throw new AppError("VALIDATION_ERROR", "Enquiry does not belong to this customer", [{ field: "enquiryId", message: "Mismatch" }]);

  const validUntil = input.validUntil ?? new Date(Date.now() + settings.quotationValidityDays * 86_400_000);
  if (validUntil < new Date()) throw new AppError("VALIDATION_ERROR", "Valid-until must be in the future", [{ field: "validUntil", message: "In the past" }]);
  const quotationNumber = await nextCode("quotation", "QTN");
  const q = await Quotation.create({
    quotationNumber,
    customerId: customer._id,
    customerType: customer.customerType,
    customerSnapshot: { name: customer.name, companyName: customer.companyName, mobile: customer.mobile, gstNumber: customer.gstNumber },
    enquiryId: input.enquiryId,
    items: priced.lines.map((l) => ({ ...l, override: undefined })),
    ...priced.totals,
    validUntil,
    notes: input.notes,
    document: { ...defaultDocument(settings, customer as unknown as CustomerForDoc), ...(input.document ?? {}) },
    assignedTo: ctx.employeeId,
    createdBy: ctx.employeeId,
  });
  await recordAudit({ actorId: ctx.employeeId, action: "quotation.create", module: "quotations", entityType: "Quotation", entityId: q._id, after: { quotationNumber, grandTotal: priced.totals.grandTotal } });
  await Promise.all([
    ...priced.overrides.map((o) => recordAudit({ actorId: ctx.employeeId, action: "quotation.price_override", module: "quotations", entityType: "Quotation", entityId: q._id, before: { unitPrice: o.from }, after: { unitPrice: o.to, discount: o.discount, product: o.productName }, reason: o.reason })),
    input.enquiryId ? Enquiry.updateOne({ _id: input.enquiryId }, { $addToSet: { quotationIds: q._id } }) : Promise.resolve(),
  ]);
  return q.toObject();
}

export async function listQuotations(ctx: AuthContext, scope: Scope, q: z.infer<typeof quotationListQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  for (const k of ["status", "customerId", "enquiryId"] as const) if (q[k]) filter[k] = q[k];
  if (q.search) filter.$and = [{ $or: [{ quotationNumber: prefixRegex(q.search) }, { "customerSnapshot.name": prefixRegex(q.search) }, { "customerSnapshot.companyName": prefixRegex(q.search) }] }];
  const [rows, total] = await Promise.all([
    Quotation.find(filter).select("quotationNumber customerId customerSnapshot.name customerSnapshot.companyName grandTotal status validUntil createdAt assignedTo orderId").sort(sortSpec(q)).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Quotation.countDocuments(filter),
  ]);
  const now = new Date();
  return { rows: rows.map((r) => (["draft", "sent", "accepted"].includes(r.status) && r.validUntil && r.validUntil < now ? { ...r, status: "expired" } : r)), meta: pageMeta(q, total) };
}

export async function getQuotation(ctx: AuthContext, scope: Scope, id: string) {
  const q = await loadScoped<{ _id: Types.ObjectId; status: QuotationStatus; validUntil?: Date | null; assignedTo?: Types.ObjectId }>(Quotation, id, scope, ctx, "Quotation");
  const fresh = await expireIfNeeded(q);
  const assignee = q.assignedTo ? await Employee.findById(q.assignedTo).select("name").lean() : null;
  return { ...fresh, assignedToName: assignee?.name };
}

export async function updateQuotation(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof quotationPatch>) {
  const q = await Quotation.findById(id);
  if (!q) throw notFound("Quotation");
  await assertAccess(ctx, scope, q);
  if (q.status !== "draft") throw businessRule("Only a draft quotation can be edited");
  if (patch.items) {
    const priced = await buildPricedLines(ctx, String(q.customerId), patch.items);
    q.set("items", priced.lines.map((l) => ({ ...l, override: undefined })));
    Object.assign(q, priced.totals);
    await Promise.all(priced.overrides.map((o) => recordAudit({ actorId: ctx.employeeId, action: "quotation.price_override", module: "quotations", entityType: "Quotation", entityId: q._id, after: { unitPrice: o.to, product: o.productName }, reason: o.reason })));
  }
  if (patch.validUntil !== undefined) q.validUntil = patch.validUntil ?? undefined;
  if (patch.notes !== undefined) q.notes = patch.notes ?? undefined;
  if (patch.document) q.set("document", { ...(q.toObject().document ?? {}), ...patch.document });
  await q.save();
  await recordAudit({ actorId: ctx.employeeId, action: "quotation.update", module: "quotations", entityType: "Quotation", entityId: q._id, after: { grandTotal: q.grandTotal } });
  return q.toObject();
}

async function transition(ctx: AuthContext, scope: Scope, id: string, to: QuotationStatus, set: Record<string, unknown> = {}) {
  const q = await loadScoped<{ _id: Types.ObjectId; status: QuotationStatus; validUntil?: Date | null; enquiryId?: Types.ObjectId }>(Quotation, id, scope, ctx, "Quotation");
  const cur = await expireIfNeeded(q);
  if (cur.status === "expired") throw new AppError("INVALID_STATUS_TRANSITION", "This quotation has expired");
  assertQ(cur.status, to);
  const res = await Quotation.findOneAndUpdate({ _id: id, status: cur.status }, { status: to, ...set }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The quotation changed. Reload and try again.");
  await recordAudit({ actorId: ctx.employeeId, action: `quotation.${to}`, module: "quotations", entityType: "Quotation", entityId: id, before: { status: cur.status }, after: { status: to } });
  return { quotation: res, enquiryId: q.enquiryId };
}

export async function sendQuotation(ctx: AuthContext, scope: Scope, id: string) {
  const { quotation, enquiryId } = await transition(ctx, scope, id, "sent", { sentAt: new Date() });
  await advanceEnquiry(enquiryId, "quotation_sent");
  return quotation;
}
export const acceptQuotation = async (ctx: AuthContext, scope: Scope, id: string) => (await transition(ctx, scope, id, "accepted", { respondedAt: new Date() })).quotation;
export const rejectQuotation = async (ctx: AuthContext, scope: Scope, id: string) => (await transition(ctx, scope, id, "rejected", { respondedAt: new Date() })).quotation;

/**
 * Accepted quotation -> draft order. Idempotent: repeating the call returns the same order, and a unique
 * index on orders.quotationId makes a duplicate impossible even under concurrent requests.
 */
export async function convertQuotation(ctx: AuthContext, scope: Scope, id: string) {
  const q = await loadScoped<{ _id: Types.ObjectId; status: QuotationStatus; customerId: Types.ObjectId; validUntil?: Date | null; enquiryId?: Types.ObjectId; notes?: string; items: { productId: Types.ObjectId; variantId?: Types.ObjectId | null; productName: string; sku?: string; quantity: number; unitPrice: number; discountAmount: number; taxRate: number; taxableValue: number; taxAmount: number; lineTotal: number; priceSource?: string }[] }>(Quotation, id, scope, ctx, "Quotation");
  const existing = await Order.findOne({ quotationId: id }).lean();
  if (existing) return { order: existing, alreadyConverted: true };
  if (q.status !== "accepted") throw new AppError("INVALID_STATUS_TRANSITION", q.status === "expired" ? "This quotation has expired" : "Only an accepted quotation can be converted to an order");
  if (q.validUntil && q.validUntil < new Date()) {
    await Quotation.updateOne({ _id: id, status: "accepted" }, { status: "expired" });
    throw new AppError("INVALID_STATUS_TRANSITION", "This quotation has expired");
  }
  try {
    const lines = q.items.map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : null, productName: i.productName, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, discountAmount: i.discountAmount, taxRate: i.taxRate, taxableValue: i.taxableValue, taxAmount: i.taxAmount, lineTotal: i.lineTotal, priceSource: i.priceSource ?? "default" }));
    const order = await createOrder(ctx, { customerId: String(q.customerId), items: [], notes: q.notes, source: "phone" }, { quotationId: q._id, lines, enquiryId: q.enquiryId });
    await Quotation.updateOne({ _id: id, status: "accepted" }, { status: "converted", orderId: order._id });
    await advanceEnquiry(q.enquiryId, "converted");
    return { order, alreadyConverted: false };
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) return { order: await Order.findOne({ quotationId: id }).lean(), alreadyConverted: true }; // lost a race: return the winner's order
    throw e;
  }
}

/** The printed content of one quotation (business, customer, lines, totals, terms). Both the Word file and the PDF are built from this. */
async function quotationDocData(ctx: AuthContext, scope: Scope, id: string): Promise<DocData> {
  const q = await loadScoped<{ quotationNumber: string; customerId: Types.ObjectId; createdAt: Date; validUntil?: Date; customerSnapshot: Record<string, string>; items: { productName: string; description?: string; sku?: string; quantity: number; unitPrice: number; discountAmount: number; taxRate: number; taxableValue: number; taxAmount: number; lineTotal: number }[]; grandTotal: number; notes?: string; document?: ReturnType<typeof defaultDocument> & { issueDate?: string; labels?: Record<string, string> } }>(Quotation, id, scope, ctx, "Quotation");
  const [s, customer] = await Promise.all([
    getSettings(),
    // The snapshot keeps name / mobile / GSTIN as quoted; address and state are read from the customer record.
    Customer.findById(q.customerId).select("email addresses").lean<{ email?: string; addresses?: { addressLine1: string; addressLine2?: string; city: string; state: string; pincode: string; isDefault?: boolean }[] }>(),
  ]);
  const addr = customer?.addresses?.find((a) => a.isDefault) ?? customer?.addresses?.[0];
  // A quotation that has its own printed details (the normal case) uses exactly those; older ones fall back to Settings and the customer.
  const own = q.document;
  if (own) {
    return {
      title: withLabels(own.labels).title, labels: withLabels(own.labels), number: q.quotationNumber, issuedAt: own.issueDate ? new Date(own.issueDate + "T12:00:00+05:30") : q.createdAt, validUntil: q.validUntil,
      seller: { name: own.seller?.name, gstin: own.seller?.gstin, address: own.seller?.address, state: own.seller?.state, phone: own.seller?.phone, email: own.seller?.email, bankDetails: own.bankDetails },
      customer: { name: own.buyer?.contactName || own.buyer?.companyName, companyName: own.buyer?.contactName ? own.buyer?.companyName : undefined, mobile: own.buyer?.mobile, email: own.buyer?.email, gstNumber: own.buyer?.gstNumber, state: own.buyer?.state, address: own.buyer?.address },
      lines: q.items, grandTotal: q.grandTotal, notes: q.notes, terms: own.terms,
    };
  }
  return {
    title: "QUOTATION",
    number: q.quotationNumber,
    issuedAt: q.createdAt,
    validUntil: q.validUntil,
    seller: { name: s.businessName, gstin: s.businessGstin, address: s.businessAddress, state: s.businessState, phone: s.businessPhone, email: s.businessEmail, bankDetails: s.businessBankDetails },
    customer: {
      ...q.customerSnapshot,
      email: customer?.email,
      state: addr?.state,
      address: addr ? [addr.addressLine1, addr.addressLine2, addr.city, `${addr.state} ${addr.pincode}`].filter(Boolean).join(", ") : undefined,
    },
    lines: q.items,
    grandTotal: q.grandTotal,
    notes: q.notes,
    terms: s.quotationTerms,
  };
}

export async function quotationPdf(ctx: AuthContext, scope: Scope, id: string) {
  return renderPdf(await quotationDocData(ctx, scope, id));
}

/** An editable Word copy, so the team can adjust it before it goes to the customer. */
export async function quotationDocx(ctx: AuthContext, scope: Scope, id: string) {
  const data = await quotationDocData(ctx, scope, id);
  return { buffer: await renderDocx(data), number: data.number };
}
