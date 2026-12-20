import { z } from "zod";
import { after } from "next/server";
import { Types } from "mongoose";
import { AppError, businessRule, forbidden, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, prefixRegex, sortSpec } from "@/lib/api/pagination";
import { withTransaction } from "@/lib/database/mongo";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { Customer } from "@/modules/customers/customer.model";
import { Employee } from "@/modules/employees/employee.model";
import { Dispatch } from "@/modules/dispatches/dispatch.model";
import { LEAD_SOURCES } from "@/config/lead-sources";
import { Payment } from "@/modules/payments/payment.model";
import { Enquiry, FollowUp } from "@/modules/enquiries/enquiry.model";
import { Quotation } from "@/modules/quotations/quotation.model";
import { advanceOrderShipment } from "@/modules/dispatches/dispatch.service";
import { assertWithinCredit } from "./credit";
import { notifyRoles } from "@/modules/notifications/notification.service";
import { assertAccess, scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";
import { buildPricedLines, lineRequest, type SnapshotLine } from "./line-pricing";
import { Order } from "./order.model";
import { CANCELLABLE, ORDER_STATUSES, assertTransition, fulfillmentSummary, type OrderStatus } from "./order.logic";

export const orderCreate = z.object({
  customerId: objectId,
  /** Product lines (priced from the catalogue). Leave empty and use `itemsText` to record the order as plain text. */
  items: z.array(lineRequest).max(200).default([]),
  /** Free-hand text of what was ordered, with `orderAmount` (paise) as the order total. */
  itemsText: z.string().trim().min(1).max(4000).optional(),
  orderAmount: z.number().int().min(0).max(100_000_000_000).optional(),
  notes: z.string().trim().max(2000).optional(),
  expectedDeliveryDate: z.coerce.date().optional(),
  source: z.enum(LEAD_SOURCES).default("phone"),
  assignedTo: objectId.optional(),
});
export const orderPatch = z.object({
  items: z.array(lineRequest).min(1).max(200),
  itemsText: z.string().trim().min(1).max(4000),
  orderAmount: z.number().int().min(0).max(100_000_000_000),
  notes: z.string().trim().max(2000).nullable(),
  expectedDeliveryDate: z.coerce.date().nullable(),
}).partial();

export const orderListQuery = listQuery(["createdAt", "orderNumber", "grandTotal", "confirmedAt"] as const, "createdAt").extend({
  status: z.enum(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(["unpaid", "partially_paid", "paid", "refunded"]).optional(),
  customerId: objectId.optional(),
  customerType: z.enum(["B2B", "B2C"]).optional(),
  assignedTo: objectId.optional(),
  /** Orders that are confirmed and still have money due (what a payment can be recorded against). */
  hasBalance: z.enum(["true"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

async function loadCustomerForOrder(ctx: AuthContext, customerId: string) {
  const cs = await scopeFor(ctx, "customers.customer.read");
  if (!cs) throw forbidden();
  const customer = await Customer.findById(customerId).lean();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, cs, customer);
  if (customer.status === "blocked") throw businessRule("This customer is blocked");
  return customer;
}

const snapshotOf = (c: Awaited<ReturnType<typeof loadCustomerForOrder>>) => {
  const addr = c.addresses?.find((a: { isDefault: boolean }) => a.isDefault) ?? c.addresses?.[0];
  const a = addr ? { label: addr.label, addressLine1: addr.addressLine1, addressLine2: addr.addressLine2, city: addr.city, state: addr.state, pincode: addr.pincode, country: addr.country } : undefined;
  return { name: c.name, companyName: c.companyName, mobile: c.mobile, email: c.email, gstNumber: c.gstNumber, billingAddress: a, shippingAddress: a };
};

type Announced = { _id: unknown; orderNumber: string; assignedTo?: unknown; createdBy?: unknown };
const STATUS_WORD: Record<string, string> = { ready_for_dispatch: "packed", on_hold: "put on hold", partially_dispatched: "partly dispatched" };
/** Tells the order's owner and creator, plus everyone whose role can oversee orders (or run dispatch), after the response has gone out. */
function announceOrder(ctx: AuthContext, o: Announced, title: string, message: string, type: string, extraKeys: string[] = []) {
  after(() => notifyRoles(["orders.order.confirm", ...extraKeys], [o.assignedTo as string, o.createdBy as string], { title, message, type, entityType: "Order", entityId: o._id as string }, ctx.employeeId));
}
/** A plain-text order has no lines and no GST: the amount typed is the whole total. */
const textTotals = (amount = 0) => ({ subtotal: amount, discountTotal: 0, taxableTotal: amount, taxTotal: 0, grandTotal: amount });
const toItem = (l: SnapshotLine) => ({ ...l, override: l.override ? { ...l.override, by: new Types.ObjectId(l.override.by) } : undefined });

async function auditOverrides(ctx: AuthContext, orderId: Types.ObjectId, overrides: { productName: string; from: number; to: number; discount: number; reason: string }[]) {
  await Promise.all(overrides.map((o) => recordAudit({ actorId: ctx.employeeId, action: "order.price_override", module: "orders", entityType: "Order", entityId: orderId, before: { unitPrice: o.from }, after: { unitPrice: o.to, discount: o.discount, product: o.productName }, reason: o.reason })));
}

export async function createOrder(ctx: AuthContext, input: z.infer<typeof orderCreate>, from?: { quotationId: Types.ObjectId; lines: SnapshotLine[]; enquiryId?: Types.ObjectId }) {
  // The customer lookup and the pricing do not depend on each other: run them together.
  if (!from && !input.items.length && !input.itemsText) throw new AppError("VALIDATION_ERROR", "Write what was ordered", [{ field: "itemsText", message: "Required" }]);
  const priced_ = !from && input.items.length > 0;
  const pricing = priced_ ? buildPricedLines(ctx, input.customerId, input.items) : null;
  pricing?.catch(() => undefined);
  const customer = await loadCustomerForOrder(ctx, input.customerId);
  let assignedTo: Types.ObjectId = ctx.employeeId;
  if (input.assignedTo && input.assignedTo !== String(ctx.employeeId)) {
    if (!(await scopeFor(ctx, "customers.customer.assign"))) throw forbidden("You cannot assign orders to other employees");
    if (!(await Employee.exists({ _id: input.assignedTo, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
    assignedTo = new Types.ObjectId(input.assignedTo);
  }
  // Quotation conversion reuses the quoted (already server-priced) snapshots; direct orders are priced now.
  const priced = from ? { lines: from.lines, overrides: [] as never[] } : pricing ? await pricing : { lines: [] as SnapshotLine[], overrides: [] as never[] };
  const lines = priced.lines;
  const totals = !lines.length ? textTotals(input.orderAmount) : lines.reduce((a, l) => ({ subtotal: a.subtotal + l.quantity * l.unitPrice, discountTotal: a.discountTotal + l.discountAmount, taxableTotal: a.taxableTotal + l.taxableValue, taxTotal: a.taxTotal + l.taxAmount, grandTotal: a.grandTotal + l.lineTotal }), { subtotal: 0, discountTotal: 0, taxableTotal: 0, taxTotal: 0, grandTotal: 0 });
  const orderNumber = await nextCode("order", "ORD");
  const order = await Order.create({
    orderNumber,
    customerId: customer._id,
    customerType: customer.customerType,
    quotationId: from?.quotationId,
    customerSnapshot: snapshotOf(customer),
    items: lines.map(toItem),
    ...(!lines.length ? { itemsText: input.itemsText } : {}),
    ...totals,
    outstandingAmount: 0,
    status: "draft",
    source: input.source,
    notes: input.notes,
    expectedDeliveryDate: input.expectedDeliveryDate,
    assignedTo,
    createdBy: ctx.employeeId,
    statusHistory: [{ status: "draft", at: new Date(), by: ctx.employeeId }],
  });
  if (!from) announceOrder(ctx, order, "New order", `${orderNumber} was created for ${customer.name ?? "a customer"} (₹${(totals.grandTotal / 100).toLocaleString("en-IN")})`, "order.created");
  await Promise.all([
    recordAudit({ actorId: ctx.employeeId, action: "order.create", module: "orders", entityType: "Order", entityId: order._id, after: { orderNumber, grandTotal: totals.grandTotal, quotationId: from?.quotationId } }),
    auditOverrides(ctx, order._id, priced.overrides),
  ]);
  return order.toObject();
}

const LIST_FIELDS = "orderNumber customerId customerType customerSnapshot.name customerSnapshot.companyName grandTotal paidAmount outstandingAmount status paymentStatus assignedTo createdAt confirmedAt";
/** Type-only: the row shape the list returns, so aggregate() results keep the type the pages already use. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Order.find({}).select(LIST_FIELDS).lean();

export async function listOrders(ctx: AuthContext, scope: Scope, q: z.infer<typeof orderListQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  for (const k of ["status", "paymentStatus", "customerId", "customerType", "assignedTo"] as const) if (q[k]) filter[k] = q[k];
  if (q.from || q.to) filter.createdAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.hasBalance) {
    filter.outstandingAmount = { $gt: 0 };
    if (!q.status) filter.status = { $nin: ["draft", "pending_confirmation", "cancelled"] };
  }
  if (q.search) filter.$and = [{ $or: [{ orderNumber: prefixRegex(q.search) }, { "customerSnapshot.name": prefixRegex(q.search) }, { "customerSnapshot.companyName": prefixRegex(q.search) }] }];
  const [rows, total] = await Promise.all([
    // One round-trip: the page of orders plus the assignee name (joined after the limit).
    Order.aggregate<RowOf<typeof rowProbe> & { _assignee?: { name: string } }>([
      { $match: castFilter(Order, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"),
    ]),
    Order.countDocuments(filter),
  ]);
  return { rows: rows.map(({ _assignee, ...r }) => ({ ...r, assignedToName: _assignee?.name })), meta: pageMeta(q, total) };
}

export async function getOrder(ctx: AuthContext, scope: Scope, id: string) {
  const order = await loadScoped<{ _id: Types.ObjectId; items: never[]; assignedTo?: Types.ObjectId; quotationId?: Types.ObjectId }>(Order, id, scope, ctx, "Order");
  const [payments, dispatches, assignee, reminders, quotation] = await Promise.all([
    Payment.find({ orderId: id }).sort({ paidAt: -1 }).select("paymentNumber amount refundedAmount paymentMethod paymentMethodDetail status transactionReference paidAt notes").lean(),
    Dispatch.find({ orderId: id }).sort({ createdAt: -1 }).select("dispatchNumber status items approval courier dispatchedAt deliveredAt createdAt").lean(),
    order.assignedTo ? Employee.findById(order.assignedTo).select("name").lean() : null,
    // Follow-ups and payment promises tied to this order, so the whole story is in one place.
    FollowUp.find({ orderId: id }).sort({ scheduledAt: 1 }).select("purpose status promisedAmount expectedDate expectedMethod scheduledAt dateOnly notes result paymentId").lean(),
    order.quotationId ? Quotation.findById(order.quotationId).select("quotationNumber status enquiryId").lean<{ _id: Types.ObjectId; quotationNumber: string; status: string; enquiryId?: Types.ObjectId }>() : null,
  ]);
  const enquiry = quotation?.enquiryId ? await Enquiry.findById(quotation.enquiryId).select("enquiryNumber").lean<{ _id: Types.ObjectId; enquiryNumber: string }>() : null;
  return {
    ...order,
    payments,
    dispatches,
    reminders,
    quotation: quotation ? { _id: String(quotation._id), quotationNumber: quotation.quotationNumber, status: quotation.status } : null,
    enquiry: enquiry ? { _id: String(enquiry._id), enquiryNumber: enquiry.enquiryNumber } : null,
    assignedToName: assignee?.name,
    fulfillment: fulfillmentSummary(order.items),
  };
}

async function pushStatus(orderId: Types.ObjectId | string, status: OrderStatus, by: Types.ObjectId, reason?: string, session?: import("mongoose").ClientSession) {
  await Order.updateOne({ _id: orderId }, { $push: { statusHistory: { $each: [{ status, at: new Date(), by, reason }], $slice: -100 } } }, session ? { session } : undefined);
}

export async function updateOrder(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof orderPatch>) {
  const order = await Order.findById(id);
  if (!order) throw notFound("Order");
  await assertAccess(ctx, scope, order);
  if (order.status !== "draft") throw businessRule("Only draft orders can be edited. Cancel and recreate, or ask for a controlled amendment.");
  const before = order.toObject();
  if (patch.items) {
    const priced = await buildPricedLines(ctx, String(order.customerId), patch.items);
    order.set("items", priced.lines.map(toItem));
    const t = priced.totals;
    Object.assign(order, { subtotal: t.subtotal, discountTotal: t.discountTotal, taxableTotal: t.taxableTotal, taxTotal: t.taxTotal, grandTotal: t.grandTotal });
    await auditOverrides(ctx, order._id, priced.overrides);
  }
  else if (!order.items.length && (patch.itemsText !== undefined || patch.orderAmount !== undefined)) {
    // A plain-text order: only the text and the amount change.
    if (patch.itemsText !== undefined) order.itemsText = patch.itemsText;
    Object.assign(order, textTotals(patch.orderAmount ?? order.grandTotal));
  }
  if (patch.notes !== undefined) order.notes = patch.notes ?? undefined;
  if (patch.expectedDeliveryDate !== undefined) order.expectedDeliveryDate = patch.expectedDeliveryDate ?? undefined;
  await order.save();
  await recordAudit({ actorId: ctx.employeeId, action: "order.update", module: "orders", entityType: "Order", entityId: order._id, before: { grandTotal: before.grandTotal }, after: { grandTotal: order.grandTotal } });
  return order.toObject();
}

/**
 * Confirmation = one transaction: validate -> credit check -> confirm -> audit.
 * Any failure rolls everything back (no half-confirmed orders).
 * Notifications go out only after commit.
 */
export async function confirmOrder(ctx: AuthContext, scope: Scope, id: string) {
  const pre = await loadScoped<{ status: OrderStatus; customerId: Types.ObjectId; grandTotal: number }>(Order, id, scope, ctx, "Order");
  if (pre.status === "confirmed" || !["draft", "pending_confirmation"].includes(pre.status))
    throw new AppError("ORDER_ALREADY_CONFIRMED", pre.status === "cancelled" ? "A cancelled order cannot be confirmed" : "This order has already been confirmed");
  // Checks that only read run before the write, so the transaction below holds just the update and its audit entry.
  const customer = await Customer.findById(pre.customerId).select("status").lean<{ status: string }>();
  if (customer?.status === "blocked") throw businessRule("This customer is blocked");
  await assertWithinCredit(pre.customerId, pre.grandTotal);

  const now = new Date();
  const result = await withTransaction(async (session) => {
    // One atomic update (pipeline form) instead of update + load + save. Nothing has been paid yet, so the whole total is owed.
    const order = await Order.findOneAndUpdate(
      { _id: id, status: { $in: ["draft", "pending_confirmation"] } },
      [{ $set: {
        status: "confirmed", confirmedAt: now, paidAmount: 0, outstandingAmount: "$grandTotal",
        paymentStatus: { $cond: [{ $eq: ["$grandTotal", 0] }, "paid", "unpaid"] },
        statusHistory: { $concatArrays: [{ $ifNull: ["$statusHistory", []] }, [{ status: "confirmed", at: now, by: ctx.employeeId }]] },
      } }],
      { session, returnDocument: "after", updatePipeline: true },
    ).lean();
    if (!order) throw new AppError("ORDER_ALREADY_CONFIRMED", "This order has already been confirmed"); // lost a race with another confirm
    await recordAudit({ actorId: ctx.employeeId, action: "order.confirm", module: "orders", entityType: "Order", entityId: order._id, before: { status: pre.status }, after: { status: "confirmed" } }, session);
    return { order };
  });

  // Not part of the answer: sent after the response has gone out. The dispatch team hears that goods can now go out.
  announceOrder(ctx, result.order, "Order confirmed", `${result.order.orderNumber} is confirmed and ready to dispatch`, "order.confirmed", ["dispatch.dispatch.create"]);
  return result;
}

export async function holdOrder(ctx: AuthContext, scope: Scope, id: string, reason: string) {
  const order = await loadScoped<{ status: OrderStatus }>(Order, id, scope, ctx, "Order");
  if (["draft", "cancelled", "completed", "delivered", "dispatched", "on_hold"].includes(order.status)) throw new AppError("INVALID_STATUS_TRANSITION", `An order that is "${order.status}" cannot be put on hold`);
  const res = await Order.findOneAndUpdate({ _id: id, status: order.status }, { status: "on_hold", previousStatus: order.status, holdReason: reason }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The order changed. Reload and try again.");
  announceOrder(ctx, res as Announced, "Order on hold", `${(res as Announced).orderNumber} was put on hold: ${reason}`, "order.hold");
  await pushStatus(id, "on_hold", ctx.employeeId, reason);
  await recordAudit({ actorId: ctx.employeeId, action: "order.hold", module: "orders", entityType: "Order", entityId: id, before: { status: order.status }, after: { status: "on_hold" }, reason });
  return res;
}

export async function resumeOrder(ctx: AuthContext, scope: Scope, id: string) {
  const order = await loadScoped<{ status: OrderStatus; previousStatus?: OrderStatus }>(Order, id, scope, ctx, "Order");
  if (order.status !== "on_hold" || !order.previousStatus) throw new AppError("INVALID_STATUS_TRANSITION", "Only an order on hold can be resumed");
  const res = await Order.findOneAndUpdate({ _id: id, status: "on_hold" }, { status: order.previousStatus, $unset: { previousStatus: 1, holdReason: 1 } }, { returnDocument: "after" }).lean();
  if (res) announceOrder(ctx, res as Announced, "Order resumed", `${(res as Announced).orderNumber} is back in progress`, "order.resume");
  await pushStatus(id, order.previousStatus, ctx.employeeId, "resumed");
  await recordAudit({ actorId: ctx.employeeId, action: "order.resume", module: "orders", entityType: "Order", entityId: id, after: { status: order.previousStatus } });
  return res;
}

/**
 * Cancels an order that has nothing dispatched.
 * Money already received must be refunded first; dispatched goods need a return workflow. Never deletes the order.
 */
export async function cancelOrder(ctx: AuthContext, scope: Scope, id: string, reason: string) {
  const pre = await loadScoped<{ status: OrderStatus; items: { dispatchedQuantity?: number; dispatchReservedQuantity?: number }[] }>(Order, id, scope, ctx, "Order");
  if (pre.status === "cancelled") throw new AppError("ORDER_ALREADY_CANCELLED", "This order is already cancelled");
  if (!CANCELLABLE.includes(pre.status) && pre.status !== "on_hold") throw businessRule(`An order that is "${pre.status}" can no longer be cancelled`);
  if (pre.items.some((i) => (i.dispatchedQuantity ?? 0) > 0 || (i.dispatchReservedQuantity ?? 0) > 0))
    throw businessRule("This order has dispatches. Cancel or complete them first; goods already sent need a return.");

  return withTransaction(async (session) => {
    const order = await Order.findOneAndUpdate({ _id: id, status: pre.status }, { status: "cancelled", cancelReason: reason, cancelledAt: new Date(), $unset: { previousStatus: 1 } }, { session, returnDocument: "after" });
    if (!order) throw new AppError("TRANSACTION_CONFLICT", "The order changed. Reload and try again.");
    if (order.paidAmount > 0) throw businessRule("This order has payments. Refund them before cancelling.");
    order.outstandingAmount = 0;
    order.statusHistory.push({ status: "cancelled", at: new Date(), by: ctx.employeeId, reason });
    await order.save({ session });
    await recordAudit({ actorId: ctx.employeeId, action: "order.cancel", module: "orders", entityType: "Order", entityId: order._id, before: { status: pre.status }, after: { status: "cancelled" }, reason }, session);
    return order.toObject();
  }).then((o) => { announceOrder(ctx, o as Announced, "Order cancelled", `${o.orderNumber} was cancelled: ${reason}`, "order.cancelled"); return o; });
}

export async function completeOrder(ctx: AuthContext, scope: Scope, id: string) {
  const order = await loadScoped<{ status: OrderStatus }>(Order, id, scope, ctx, "Order");
  assertTransition(order.status, "completed");
  const res = await Order.findOneAndUpdate({ _id: id, status: "delivered" }, { status: "completed", completedAt: new Date() }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The order changed. Reload and try again.");
  announceOrder(ctx, res as Announced, "Order completed", `${(res as Announced).orderNumber} is complete`, "order.completed");
  await pushStatus(id, "completed", ctx.employeeId);
  await recordAudit({ actorId: ctx.employeeId, action: "order.complete", module: "orders", entityType: "Order", entityId: id, after: { status: "completed" } });
  return res;
}

/** Statuses that can be set by hand from the order list, in the order an order normally moves through them. */
export const MANUAL_STATUSES = ["processing", "ready_for_dispatch", "dispatched", "delivered"] as const;

/** Moves a confirmed order forward by hand (processing -> packed -> dispatched -> delivered). Follows the same lifecycle rules as everything else. */
export async function setOrderStatus(ctx: AuthContext, scope: Scope, id: string, status: (typeof MANUAL_STATUSES)[number], reason?: string) {
  const order = await loadScoped<{ status: OrderStatus; items: unknown[] }>(Order, id, scope, ctx, "Order");
  assertTransition(order.status, status);
  // Packed / dispatched / delivered are real shipments: they go through the dispatch records so the Dispatches page shows them.
  // A plain-text order has no product lines to ship, so its status is simply moved (below).
  if (order.items.length && (status === "ready_for_dispatch" || status === "dispatched" || status === "delivered")) {
    const moved = await advanceOrderShipment(ctx, scope, id, status === "ready_for_dispatch" ? "packed" : status);
    if (moved) announceOrder(ctx, moved as Announced, "Order status changed", `${(moved as Announced).orderNumber} is now ${STATUS_WORD[status] ?? status}`, "order.status");
    return moved;
  }
  const res = await Order.findOneAndUpdate({ _id: id, status: order.status }, { status }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The order changed. Reload and try again.");
  announceOrder(ctx, res as Announced, "Order status changed", `${(res as Announced).orderNumber} is now ${STATUS_WORD[status] ?? status}`, "order.status");
  await Promise.all([
    pushStatus(id, status, ctx.employeeId, reason),
    recordAudit({ actorId: ctx.employeeId, action: "order.status_change", module: "orders", entityType: "Order", entityId: id, before: { status: order.status }, after: { status }, reason }),
  ]);
  return res;
}

/** Deletes a draft order that never went anywhere. Confirmed orders are cancelled instead, so the history stays. */
export async function deleteDraftOrder(ctx: AuthContext, scope: Scope, id: string, reason: string) {
  const order = await Order.findById(id).lean();
  if (!order) throw notFound("Order");
  await assertAccess(ctx, scope, order);
  if (order.status !== "draft") throw businessRule("Only a draft order can be deleted. Cancel a confirmed order instead.");
  await Order.deleteOne({ _id: id, status: "draft" });
  await recordAudit({ actorId: ctx.employeeId, action: "order.delete", module: "orders", entityType: "Order", entityId: id, before: { orderNumber: order.orderNumber, grandTotal: order.grandTotal, items: order.items.length }, reason });
}

/** Re-prices today's rules into a fresh draft (old prices are never reused). */
export async function duplicateOrder(ctx: AuthContext, scope: Scope, id: string) {
  const o = await loadScoped<{ customerId: Types.ObjectId; items: { productId: Types.ObjectId; variantId?: Types.ObjectId | null; quantity: number }[]; itemsText?: string; grandTotal: number; notes?: string }>(Order, id, scope, ctx, "Order");
  return createOrder(ctx, {
    customerId: String(o.customerId),
    ...(o.items.length ? {} : { itemsText: o.itemsText, orderAmount: o.grandTotal }),
    items: o.items.map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : null, quantity: i.quantity })),
    notes: o.notes,
    source: "phone",
  });
}

export async function orderTimeline(ctx: AuthContext, scope: Scope, id: string) {
  const o = await loadScoped<{ statusHistory: { status: string; at: Date; by?: Types.ObjectId; reason?: string }[] }>(Order, id, scope, ctx, "Order");
  const { AuditLog } = await import("@/modules/audit/audit.model");
  const audits = await AuditLog.find({ entityType: "Order", entityId: id }).sort({ createdAt: -1 }).limit(100).lean();
  const actors = await Employee.find({ _id: { $in: [...o.statusHistory.map((s) => s.by), ...audits.map((a) => a.actorId)].filter(Boolean) } }).select("name").lean();
  const an = new Map(actors.map((a) => [String(a._id), a.name]));
  return {
    statusHistory: o.statusHistory.map((s) => ({ ...s, byName: s.by ? an.get(String(s.by)) : undefined })),
    activity: audits.map((a) => ({ action: a.action, at: a.createdAt, byName: a.actorId ? an.get(String(a.actorId)) : undefined, reason: a.reason })),
  };
}

export async function orderFulfillment(ctx: AuthContext, scope: Scope, id: string) {
  const o = await loadScoped<{ items: never[] }>(Order, id, scope, ctx, "Order");
  return fulfillmentSummary(o.items);
}
