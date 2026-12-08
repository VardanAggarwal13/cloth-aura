import { z } from "zod";
import { Types } from "mongoose";
import { AppError, businessRule, notFound } from "@/lib/errors/app-error";
import { containsRegex, listQuery, objectId, pageMeta, sortSpec } from "@/lib/api/pagination";
import { withTransaction } from "@/lib/database/mongo";
import { castFilter, lookupOne, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { notifyLater } from "@/modules/notifications/notification.service";
import { Order } from "@/modules/orders/order.model";
import { Customer } from "@/modules/customers/customer.model";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import { assertAccess, scopeFilter } from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";
import { PAYMENT_METHODS } from "@/config/payment-methods";
import { FollowUp } from "@/modules/enquiries/enquiry.model";
import { Payment, Refund } from "./payment.model";

export const paymentCreate = z.object({
  /** Either an order, or just a customer (money received on account, e.g. an old balance from before the system). */
  orderId: objectId.optional(),
  customerId: objectId.optional(),
  amount: z.number().int().min(1).max(100_000_000_000),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentMethodDetail: z.string().trim().max(100).optional(),
  transactionReference: z.string().trim().min(2).max(100).optional(),
  paidAt: z.coerce.date().optional(),
  notes: z.string().trim().max(300).optional(),
}).refine((v) => !!v.orderId || !!v.customerId, { message: "Choose the order or the customer this payment is from", path: ["orderId"] });
export const refundInput = z.object({ amount: z.number().int().min(1), reason: z.string().trim().min(3).max(300) });
export const paymentListQuery = listQuery(["paidAt", "amount", "createdAt"] as const, "paidAt").extend({
  customerId: objectId.optional(),
  orderId: objectId.optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
});

/** paid / outstanding -> order payment status. Pure, easy to test. */
export function paymentStatusOf(grandTotal: number, paid: number, outstanding: number, refundedEver: boolean): "unpaid" | "partially_paid" | "paid" | "refunded" {
  if (outstanding <= 0 && grandTotal >= 0 && paid > 0) return "paid";
  if (paid > 0) return "partially_paid";
  return refundedEver ? "refunded" : "unpaid";
}

/** Orders in these states are not billable yet / any more. */
const NOT_PAYABLE = ["draft", "pending_confirmation", "cancelled"];

/**
 * Records money received against an order. The order update is one guarded atomic operation
 * (outstanding >= amount), so concurrent payments can never overpay it. A repeated bank/UPI reference
 * is rejected by a unique index; Idempotency-Key retries are handled by the route.
 */
/** A payment is visible to whoever may see its order, or (for money on account) its customer. */
async function assertPaymentAccess(ctx: AuthContext, scope: Scope, pay: { orderId?: Types.ObjectId | null; customerId: Types.ObjectId }) {
  if (pay.orderId) return void (await loadScoped(Order, String(pay.orderId), scope, ctx, "Order"));
  const c = await Customer.findById(pay.customerId).select("assignedTo createdBy").lean();
  if (!c) throw notFound("Customer");
  await assertAccess(ctx, scope, c);
}

/** Money received with no order: an old balance a customer still owed from before the system. Nothing on any order changes. */
async function recordOnAccountPayment(ctx: AuthContext, scope: Scope, input: z.infer<typeof paymentCreate>) {
  const customerId = new Types.ObjectId(input.customerId);
  const customer = await Customer.findById(customerId).select("assignedTo createdBy name companyName").lean<{ assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; name: string; companyName?: string }>();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);
  const paymentNumber = await nextCode("payment", "PAY");
  try {
    const payment = await withTransaction(async (session) => {
      const [p] = await Payment.create([{ amount: input.amount, paymentMethod: input.paymentMethod, paymentMethodDetail: input.paymentMethod === "other" ? input.paymentMethodDetail || undefined : undefined, transactionReference: input.transactionReference, notes: input.notes, paymentNumber, customerId, receivedBy: ctx.employeeId, paidAt: input.paidAt ?? new Date() }], { session });
      await recordAudit({ actorId: ctx.employeeId, action: "payment.create", module: "payments", entityType: "Payment", entityId: p._id, after: { paymentNumber, amount: input.amount, method: input.paymentMethod, customerId: String(customerId), onAccount: true } }, session);
      return p.toObject();
    });
    notifyLater([customer.assignedTo, customer.createdBy], { title: "Payment received", message: `₹${(input.amount / 100).toFixed(2)} received from ${customer.companyName || customer.name} (old balance)`, type: "payment.received", entityType: "Payment", entityId: payment._id }, ctx.employeeId);
    return payment;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw new AppError("PAYMENT_ALREADY_PROCESSED", "A payment with this transaction reference was already recorded");
    throw e;
  }
}

/**
 * Money received from a PARTY (no order chosen). It is applied to the party's open orders, oldest first, so every order's
 * paid / still-due figures and the party's total balance fall together. One payment record is written per order it reaches,
 * so each can still be viewed, corrected or refunded on its own. All-or-nothing: a payment larger than the total due is refused.
 * A party with no open orders at all falls back to an "old balance" payment (money from before the system).
 */
async function recordPartyPayment(ctx: AuthContext, scope: Scope, input: z.infer<typeof paymentCreate>) {
  const customerId = new Types.ObjectId(input.customerId);
  const customer = await Customer.findById(customerId).select("assignedTo createdBy name companyName").lean<{ assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; name: string; companyName?: string }>();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);
  const open = { customerId, status: { $nin: NOT_PAYABLE }, outstandingAmount: { $gt: 0 } };
  if (!(await Order.exists(open))) return recordOnAccountPayment(ctx, scope, input);
  try {
    const result = await withTransaction(async (session) => {
      const orders = await Order.find(open).sort({ createdAt: 1, _id: 1 }).select("_id orderNumber outstandingAmount").session(session).lean<{ _id: Types.ObjectId; orderNumber: string; outstandingAmount: number }[]>();
      const due = orders.reduce((a, o) => a + o.outstandingAmount, 0);
      if (input.amount > due) throw new AppError("BUSINESS_RULE_VIOLATION", `The payment is more than the ${"₹" + (due / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })} this party still owes`);
      let left = input.amount;
      const made: { _id: Types.ObjectId; paymentNumber: string; orderNumber: string; amount: number }[] = [];
      for (const o of orders) {
        if (left <= 0) break;
        const part = Math.min(left, o.outstandingAmount);
        // Guarded per order: a concurrent payment that already took this balance makes the whole transaction retry or fail.
        const updated = await Order.findOneAndUpdate({ _id: o._id, outstandingAmount: { $gte: part } }, { $inc: { paidAmount: part, outstandingAmount: -part } }, { session, returnDocument: "after" });
        if (!updated) throw new AppError("BUSINESS_RULE_VIOLATION", "A balance changed while saving. Please try again.");
        await Order.updateOne({ _id: o._id }, { paymentStatus: paymentStatusOf(updated.grandTotal, updated.paidAmount, updated.outstandingAmount, false) }, { session });
        const paymentNumber = await nextCode("payment", "PAY", 5, session);
        const [p] = await Payment.create([{ amount: part, paymentMethod: input.paymentMethod, paymentMethodDetail: input.paymentMethod === "other" ? input.paymentMethodDetail || undefined : undefined, transactionReference: input.transactionReference, notes: input.notes, paymentNumber, orderId: o._id, customerId, receivedBy: ctx.employeeId, paidAt: input.paidAt ?? new Date() }], { session });
        await recordAudit({ actorId: ctx.employeeId, action: "payment.create", module: "payments", entityType: "Payment", entityId: p._id, after: { paymentNumber, amount: part, method: input.paymentMethod, orderId: String(o._id), customerId: String(customerId), partyPayment: true } }, session);
        made.push({ _id: p._id, paymentNumber, orderNumber: o.orderNumber, amount: part });
        left -= part;
      }
      return made;
    });
    notifyLater([customer.assignedTo, customer.createdBy], { title: "Payment received", message: `₹${(input.amount / 100).toFixed(2)} received from ${customer.companyName || customer.name}`, type: "payment.received", entityType: "Payment", entityId: result[0]._id }, ctx.employeeId);
    return { _id: result[0]._id, paymentNumber: result[0].paymentNumber, amount: input.amount, allocations: result };
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw new AppError("PAYMENT_ALREADY_PROCESSED", "A payment with this transaction reference was already recorded for one of this party's orders");
    throw e;
  }
}

export async function recordPayment(ctx: AuthContext, scope: Scope, input: z.infer<typeof paymentCreate>) {
  if (!input.orderId) return recordPartyPayment(ctx, scope, input);
  const pre = await loadScoped<{ customerId: Types.ObjectId; status: string }>(Order, input.orderId, scope, ctx, "Order");
  if (NOT_PAYABLE.includes(pre.status)) throw businessRule(pre.status === "cancelled" ? "This order is cancelled" : "Payments can be recorded once the order is confirmed");
  const paymentNumber = await nextCode("payment", "PAY");

  try {
    const payment = await withTransaction(async (session) => {
      const order = await Order.findOneAndUpdate(
        { _id: input.orderId, status: { $nin: NOT_PAYABLE }, outstandingAmount: { $gte: input.amount } },
        { $inc: { paidAmount: input.amount, outstandingAmount: -input.amount } },
        { session, returnDocument: "after" },
      );
      if (!order) throw new AppError("BUSINESS_RULE_VIOLATION", "The payment is more than the amount still due on this order");
      await Order.updateOne({ _id: order._id }, { paymentStatus: paymentStatusOf(order.grandTotal, order.paidAmount, order.outstandingAmount, false) }, { session });
      const [p] = await Payment.create([{ ...input, orderId: input.orderId, paymentMethodDetail: input.paymentMethod === "other" ? input.paymentMethodDetail || undefined : undefined, paymentNumber, customerId: pre.customerId, receivedBy: ctx.employeeId, paidAt: input.paidAt ?? new Date() }], { session });
      await recordAudit({ actorId: ctx.employeeId, action: "payment.create", module: "payments", entityType: "Payment", entityId: p._id, after: { paymentNumber, amount: input.amount, method: input.paymentMethod, orderId: input.orderId } }, session);
      return p.toObject();
    });
    const order = await Order.findById(input.orderId).select("assignedTo createdBy orderNumber").lean<{ assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; orderNumber: string }>();
    notifyLater([order?.assignedTo, order?.createdBy], { title: "Payment received", message: `₹${(input.amount / 100).toFixed(2)} received for ${order?.orderNumber}`, type: "payment.received", entityType: "Payment", entityId: payment._id }, ctx.employeeId);
    return payment;
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw new AppError("PAYMENT_ALREADY_PROCESSED", "A payment with this transaction reference was already recorded for this order");
    throw e;
  }
}

export async function refundPayment(ctx: AuthContext, scope: Scope, paymentId: string, input: z.infer<typeof refundInput>) {
  const pay = await Payment.findById(paymentId).lean<{ orderId?: Types.ObjectId; customerId: Types.ObjectId; amount: number; refundedAmount: number }>();
  if (!pay) throw notFound("Payment");
  if (!pay.orderId) throw businessRule("This payment is an old balance with no order, so it can't be refunded here. Edit or delete it instead.");
  await loadScoped(Order, String(pay.orderId), scope, ctx, "Order");
  const refundNumber = await nextCode("refund", "REF");
  return withTransaction(async (session) => {
    // Guarded: cannot refund more than was paid and not yet refunded, even under concurrency.
    const updated = await Payment.findOneAndUpdate({ _id: paymentId, $expr: { $gte: [{ $subtract: ["$amount", "$refundedAmount"] }, input.amount] } }, { $inc: { refundedAmount: input.amount } }, { session, returnDocument: "after" });
    if (!updated) throw new AppError("BUSINESS_RULE_VIOLATION", "The refund is more than the amount still refundable on this payment");
    updated.status = updated.refundedAmount >= updated.amount ? "refunded" : "partially_refunded";
    await updated.save({ session });
    const order = await Order.findOneAndUpdate({ _id: pay.orderId, paidAmount: { $gte: input.amount } }, { $inc: { paidAmount: -input.amount, outstandingAmount: input.amount } }, { session, returnDocument: "after" });
    if (!order) throw new AppError("BUSINESS_RULE_VIOLATION", "The order's paid amount is lower than this refund");
    await Order.updateOne({ _id: order._id }, { paymentStatus: paymentStatusOf(order.grandTotal, order.paidAmount, order.outstandingAmount, true) }, { session });
    const [r] = await Refund.create([{ refundNumber, paymentId, orderId: pay.orderId, amount: input.amount, reason: input.reason, refundedBy: ctx.employeeId }], { session });
    await recordAudit({ actorId: ctx.employeeId, action: "payment.refund", module: "payments", entityType: "Refund", entityId: r._id, after: { refundNumber, amount: input.amount, paymentId }, reason: input.reason }, session);
    return r.toObject();
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Payment.find({}).lean();

export async function listPayments(ctx: AuthContext, scope: Scope, q: z.infer<typeof paymentListQuery>) {
  const filter: Record<string, unknown> = {};
  if (scope !== "all" && scope !== "branch") {
    const sf = await scopeFilter(ctx, scope);
    const [orderIds, customerIds] = await Promise.all([Order.find(sf).distinct("_id"), Customer.find(sf).distinct("_id")]);
    // Money on account (no order) is visible through its customer.
    filter.$or = [{ orderId: { $in: orderIds } }, { orderId: { $exists: false }, customerId: { $in: customerIds } }];
  }
  if (q.orderId) filter.orderId = q.orderId;
  for (const k of ["customerId", "paymentMethod"] as const) if (q[k]) filter[k] = q[k];
  // One round-trip: the page of payments plus the order number and customer name (joined after the limit).
  const [rows, total] = await Promise.all([
    Payment.aggregate<RowOf<typeof rowProbe> & { _order?: { orderNumber: string; customerSnapshot?: { name?: string; companyName?: string } }; _customer?: { name: string; companyName?: string } }>([
      { $match: castFilter(Payment, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      ...lookupOne(Order, "orderId", "_order", "orderNumber customerSnapshot.name customerSnapshot.companyName"),
      ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
    ]),
    Payment.countDocuments(filter),
  ]);
  return {
    rows: rows.map(({ _order: o, _customer: c, ...r }) => ({
      ...r,
      orderNumber: o?.orderNumber,
      // An order's own customer snapshot wins; money on account (no order) uses the customer record.
      customerName: o ? o.customerSnapshot?.companyName || o.customerSnapshot?.name : r.orderId ? undefined : c?.companyName || c?.name,
    })),
    meta: pageMeta(q, total),
  };
}

export async function getPayment(ctx: AuthContext, scope: Scope, id: string) {
  const p = await Payment.findById(id).lean<{ orderId?: Types.ObjectId; customerId: Types.ObjectId }>();
  if (!p) throw notFound("Payment");
  await assertPaymentAccess(ctx, scope, p);
  const refunds = await Refund.find({ paymentId: id }).sort({ createdAt: -1 }).lean();
  return { ...p, refunds };
}

export const paymentPatch = z
  .object({
    amount: z.number().int().min(1).max(100_000_000_000),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentMethodDetail: z.string().trim().max(100).nullable(),
    transactionReference: z.string().trim().min(2).max(100).nullable(),
    paidAt: z.coerce.date(),
    notes: z.string().trim().max(300).nullable(),
  })
  .partial();

type PaymentDoc = { _id: Types.ObjectId; orderId?: Types.ObjectId; customerId: Types.ObjectId; amount: number; refundedAmount: number; paymentMethod: string; paymentMethodDetail?: string; transactionReference?: string; paidAt: Date; notes?: string; paymentNumber: string };

/**
 * Corrects a payment that was recorded wrongly. Changing the amount moves the order's paid / still-due figures by the
 * difference in one guarded step (so the order can never be overpaid or go negative), and is audited with before and after.
 */
export async function updatePayment(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof paymentPatch>) {
  const pay = await Payment.findById(id).lean<PaymentDoc>();
  if (!pay) throw notFound("Payment");
  await assertPaymentAccess(ctx, scope, pay);
  const amountChanges = patch.amount !== undefined && patch.amount !== pay.amount;
  try {
    return await withTransaction(async (session) => {
      const set: Record<string, unknown> = {};
      const unset: Record<string, 1> = {};
      const method = patch.paymentMethod ?? pay.paymentMethod;
      if (patch.paymentMethod !== undefined) set.paymentMethod = patch.paymentMethod;
      if (method !== "other") unset.paymentMethodDetail = 1;
      else if (patch.paymentMethodDetail !== undefined) { if (patch.paymentMethodDetail) set.paymentMethodDetail = patch.paymentMethodDetail; else unset.paymentMethodDetail = 1; }
      if (patch.transactionReference !== undefined) { if (patch.transactionReference === null) unset.transactionReference = 1; else set.transactionReference = patch.transactionReference; }
      if (patch.notes !== undefined) { if (patch.notes === null) unset.notes = 1; else set.notes = patch.notes; }
      if (patch.paidAt !== undefined) set.paidAt = patch.paidAt;

      if (amountChanges && !pay.orderId) {
        set.amount = patch.amount; // on account: no order balance to move
      } else if (amountChanges && pay.orderId) {
        const newAmount = patch.amount as number;
        if (newAmount < pay.refundedAmount) throw businessRule("The amount cannot be less than the " + (pay.refundedAmount / 100).toFixed(2) + " already refunded from this payment");
        const delta = newAmount - pay.amount;
        const cur = await Order.findById(pay.orderId).select("status").session(session).lean<{ status: string }>();
        if (cur?.status === "cancelled") throw businessRule("This order is cancelled, so the amount can't be changed. Delete the payment instead.");
        const order = await Order.findOneAndUpdate(
          delta > 0 ? { _id: pay.orderId, outstandingAmount: { $gte: delta } } : { _id: pay.orderId, paidAmount: { $gte: -delta } },
          { $inc: { paidAmount: delta, outstandingAmount: -delta } },
          { session, returnDocument: "after" },
        );
        if (!order) throw new AppError("BUSINESS_RULE_VIOLATION", delta > 0 ? "That is more than the amount still due on the order" : "The order's paid amount is lower than this change");
        const refundedEver = !!(await Refund.exists({ orderId: pay.orderId }).session(session));
        await Order.updateOne({ _id: order._id }, { paymentStatus: paymentStatusOf(order.grandTotal, order.paidAmount, order.outstandingAmount, refundedEver) }, { session });
        set.amount = newAmount;
        set.status = pay.refundedAmount >= newAmount ? "refunded" : pay.refundedAmount > 0 ? "partially_refunded" : "completed";
      }

      const update: Record<string, unknown> = {};
      if (Object.keys(set).length) update.$set = set;
      if (Object.keys(unset).length) update.$unset = unset;
      if (Object.keys(update).length) await Payment.updateOne({ _id: id }, update, { session });
      const after = await Payment.findById(id).session(session).lean<PaymentDoc>();
      await recordAudit({ actorId: ctx.employeeId, action: "payment.update", module: "payments", entityType: "Payment", entityId: id, before: { amount: pay.amount, paymentMethod: pay.paymentMethod, paymentMethodDetail: pay.paymentMethodDetail, transactionReference: pay.transactionReference, paidAt: pay.paidAt, notes: pay.notes }, after: { amount: after?.amount, paymentMethod: after?.paymentMethod, paymentMethodDetail: after?.paymentMethodDetail, transactionReference: after?.transactionReference, paidAt: after?.paidAt, notes: after?.notes } }, session);
      return after;
    });
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw new AppError("PAYMENT_ALREADY_PROCESSED", "A payment with this transaction reference was already recorded for this order");
    throw e;
  }
}

/**
 * Deletes a payment that was entered by mistake: the order's paid amount goes down and its balance goes back up.
 * Refused once part of it has been refunded (the refund record would lose its payment).
 */
export async function deletePayment(ctx: AuthContext, scope: Scope, id: string) {
  const pay = await Payment.findById(id).lean<PaymentDoc>();
  if (!pay) throw notFound("Payment");
  await assertPaymentAccess(ctx, scope, pay);
  if (pay.refundedAmount > 0) throw businessRule("Part of this payment has been refunded, so it can't be deleted.");
  if (!pay.orderId) {
    return withTransaction(async (session) => {
      await Payment.deleteOne({ _id: id }, { session });
      await FollowUp.updateMany({ paymentId: id }, { $unset: { paymentId: 1 } }, { session });
      await recordAudit({ actorId: ctx.employeeId, action: "payment.delete", module: "payments", entityType: "Payment", entityId: id, before: { paymentNumber: pay.paymentNumber, amount: pay.amount, paymentMethod: pay.paymentMethod, customerId: String(pay.customerId), onAccount: true } }, session);
      return { _id: id, paymentNumber: pay.paymentNumber };
    });
  }
  const orderId = pay.orderId;
  return withTransaction(async (session) => {
    const cur = await Order.findById(orderId).select("status").session(session).lean<{ status: string }>();
    const cancelled = cur?.status === "cancelled"; // a cancelled order owes nothing, so its balance stays at zero
    const order = await Order.findOneAndUpdate({ _id: orderId, paidAmount: { $gte: pay.amount } }, { $inc: { paidAmount: -pay.amount, outstandingAmount: cancelled ? 0 : pay.amount } }, { session, returnDocument: "after" });
    if (!order) throw new AppError("BUSINESS_RULE_VIOLATION", "The order's paid amount is lower than this payment. Nothing was changed.");
    const refundedEver = !!(await Refund.exists({ orderId: orderId }).session(session));
    await Order.updateOne({ _id: order._id }, { paymentStatus: paymentStatusOf(order.grandTotal, order.paidAmount, order.outstandingAmount, refundedEver) }, { session });
    await Payment.deleteOne({ _id: id }, { session });
    await FollowUp.updateMany({ paymentId: id }, { $unset: { paymentId: 1 } }, { session }); // a promise that was marked received by it keeps its history
    await recordAudit({ actorId: ctx.employeeId, action: "payment.delete", module: "payments", entityType: "Payment", entityId: id, before: { paymentNumber: pay.paymentNumber, amount: pay.amount, paymentMethod: pay.paymentMethod, orderId: String(orderId) } }, session);
    return { _id: id, paymentNumber: pay.paymentNumber };
  });
}

export const dueListQuery = listQuery(["due", "oldest"] as const, "due").extend({ search: z.string().trim().max(80).optional() });

/**
 * Who still owes money: open orders grouped by customer, biggest balance first. One round-trip ($facet returns the page,
 * the party count and the grand total together). `orderId` is only meaningful when the party has a single open order.
 */
export async function listDues(ctx: AuthContext, scope: Scope, q: z.infer<typeof dueListQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)), status: { $nin: ["draft", "pending_confirmation", "cancelled"] }, outstandingAmount: { $gt: 0 } };
  if (q.search) filter.$and = [{ $or: [{ "customerSnapshot.name": containsRegex(q.search) }, { "customerSnapshot.companyName": containsRegex(q.search) }] }];
  const sort: Record<string, 1 | -1> = q.sortBy === "oldest" ? { oldest: q.sortOrder === "asc" ? 1 : -1, _id: 1 } : { due: q.sortOrder === "asc" ? 1 : -1, _id: 1 };
  const [res] = await Order.aggregate<{
    rows: { _id: Types.ObjectId; due: number; orders: number; oldest: Date; orderId: Types.ObjectId; name?: string; companyName?: string; mobile?: string }[];
    totals: { parties: number; due: number }[];
  }>([
    { $match: castFilter(Order, filter) },
    { $group: { _id: "$customerId", due: { $sum: "$outstandingAmount" }, orders: { $sum: 1 }, oldest: { $min: "$createdAt" }, orderId: { $first: "$_id" }, name: { $first: "$customerSnapshot.name" }, companyName: { $first: "$customerSnapshot.companyName" }, mobile: { $first: "$customerSnapshot.mobile" } } },
    {
      $facet: {
        rows: [{ $sort: sort }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }],
        totals: [{ $group: { _id: null, parties: { $sum: 1 }, due: { $sum: "$due" } } }],
      },
    },
  ]);
  const parties = res?.totals[0]?.parties ?? 0;
  return {
    rows: (res?.rows ?? []).map((r) => ({
      customerId: String(r._id), customerName: r.companyName || r.name, mobile: r.mobile, due: r.due, orders: r.orders, oldest: r.oldest,
      orderId: r.orders === 1 ? String(r.orderId) : undefined,
    })),
    meta: { ...pageMeta(q, parties), totalDue: res?.totals[0]?.due ?? 0 },
  };
}
