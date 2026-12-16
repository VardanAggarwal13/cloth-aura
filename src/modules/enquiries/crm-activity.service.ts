import { z } from "zod";
import { Types } from "mongoose";
import { AppError, forbidden, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, sortSpec } from "@/lib/api/pagination";
import { castFilter, lookupOne, type RowOf } from "@/lib/database/lookup";
import { recordAudit } from "@/modules/audit/audit.service";
import { Customer } from "@/modules/customers/customer.model";
import { Employee } from "@/modules/employees/employee.model";
import { notifyLater } from "@/modules/notifications/notification.service";
import { assertAccess, scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";
import { PAYMENT_METHODS } from "@/config/payment-methods";
import { Order } from "@/modules/orders/order.model";
import { Enquiry, FollowUp } from "./enquiry.model";

async function assertCustomerAccess(ctx: AuthContext, customerId: string) {
  const scope = await scopeFor(ctx, "customers.customer.read");
  if (!scope) throw forbidden();
  const customer = await Customer.findById(customerId).select("assignedTo createdBy").lean();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);
}

/* ---------------------------------- follow-ups ---------------------------------- */

export const followUpCreate = z.object({
  customerId: objectId,
  enquiryId: objectId.optional(),
  assignedTo: objectId.optional(),
  scheduledAt: z.coerce.date(),
  purpose: z.enum(["payment", "enquiry", "order", "other"]).default("other"),
  /** What "other" means, e.g. "Sample return". Only kept when purpose is "other". */
  purposeDetail: z.string().trim().max(100).optional(),
  promisedAmount: z.number().int().min(0).max(100_000_000_000).optional(),
  dateOnly: z.boolean().default(false),
  /** Payment promises only: the order the money is for, the day the customer promised it, and how they will pay. */
  orderId: objectId.optional(),
  expectedDate: z.coerce.date().optional(),
  expectedMethod: z.enum(PAYMENT_METHODS).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export const followUpPatch = z
  .object({
    scheduledAt: z.coerce.date(),
    notes: z.string().trim().max(2000),
    assignedTo: objectId,
    dateOnly: z.boolean(),
    promisedAmount: z.number().int().min(0).max(100_000_000_000).nullable(),
    expectedDate: z.coerce.date(),
    expectedMethod: z.enum(PAYMENT_METHODS).nullable(),
    orderId: objectId.nullable(),
  })
  .partial();
export const followUpComplete = z.object({
  notes: z.string().trim().max(2000).optional(),
  result: z.string().trim().max(1000).optional(),
  nextFollowUpAt: z.coerce.date().optional(),
  /** The payment recorded because this promise was kept. */
  paymentId: objectId.optional(),
});
export const followUpQuery = listQuery(["scheduledAt", "createdAt", "expectedDate"] as const, "scheduledAt").extend({
  status: z.enum(["pending", "completed", "cancelled", "missed"]).optional(),
  assignedTo: objectId.optional(),
  customerId: objectId.optional(),
  enquiryId: objectId.optional(),
  orderId: objectId.optional(),
  /** "expected": the today/overdue views use the day the customer promised the money, not the next follow-up time. */
  by: z.enum(["chase", "expected"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  overdue: z.enum(["true"]).optional(),
  purpose: z.enum(["payment", "enquiry", "order", "other"]).optional(),
  /** open = still to do (default for the page), today = due later today, overdue = past due, done = completed. */
  view: z.enum(["open", "today", "overdue", "done", "all"]).optional(),
});

const IST_OFFSET_MS = 19_800_000;
/** Start of the current Indian calendar day, as an instant. */
const startOfTodayIst = (now = new Date()) => new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / 86_400_000) * 86_400_000 - IST_OFFSET_MS);

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => FollowUp.find({}).lean();

export async function listFollowUps(ctx: AuthContext, scope: Scope, q: z.infer<typeof followUpQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  if (q.status) filter.status = q.status;
  for (const k of ["assignedTo", "customerId", "enquiryId", "orderId"] as const) if (q[k]) filter[k] = q[k];
  if (q.from || q.to) filter.scheduledAt = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  const now = new Date();
  const endOfToday = new Date(startOfTodayIst(now).getTime() + 86_400_000);
  if (q.purpose) filter.purpose = q.purpose;
  // The day money is expected: the promised date, or (older records) the follow-up time.
  const eff = { $ifNull: ["$expectedDate", "$scheduledAt"] };
  if (q.by === "expected" && (q.overdue || q.view === "today" || q.view === "overdue")) {
    filter.status = "pending";
    filter.$expr = q.view === "today" ? { $and: [{ $gte: [eff, now] }, { $lt: [eff, endOfToday] }] } : { $lt: [eff, now] };
  } else if (q.overdue) {
    filter.status = "pending";
    filter.scheduledAt = { ...(filter.scheduledAt as object), $lt: now };
  } else if (q.view && !q.status) {
    // Due today = still ahead of us today; anything already past its time is "overdue", never both.
    if (q.view === "open") filter.status = "pending";
    else if (q.view === "today") { filter.status = "pending"; filter.scheduledAt = { $gte: now, $lt: endOfToday }; }
    else if (q.view === "overdue") { filter.status = "pending"; filter.scheduledAt = { $lt: now }; }
    else if (q.view === "done") filter.status = "completed";
  }
  const base = { ...(await scopeFilter(ctx, scope)), status: "pending" };
  const doneFirst = q.view === "done" || q.view === "all";
  const scoped = await scopeFilter(ctx, scope);
  // Everything below is independent of each other, so it all runs in ONE round-trip: the page of follow-ups (with the
  // customer, assignee and order names joined in after the limit), its total, and the summary-card counts.
  const [rows, total, dueToday, overdue, groups] = await Promise.all([
    FollowUp.aggregate<RowOf<typeof rowProbe> & { _customer?: { name: string; companyName?: string }; _assignee?: { name: string }; _order?: { orderNumber: string; grandTotal: number; outstandingAmount: number } }>([
      { $match: castFilter(FollowUp, filter) },
      { $sort: sortSpec({ ...q, sortOrder: (q.sortBy === "scheduledAt" || q.sortBy === "expectedDate") && !doneFirst ? "asc" : q.sortOrder }) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"),
      ...lookupOne(Order, "orderId", "_order", "orderNumber grandTotal outstandingAmount"),
    ]),
    FollowUp.countDocuments(filter),
    FollowUp.countDocuments({ ...base, scheduledAt: { $gte: now, $lt: endOfToday } }),
    FollowUp.countDocuments({ ...base, scheduledAt: { $lt: now } }),
    // Everything the user may see, grouped by state and type, for the summary cards (independent of the page's filters).
    FollowUp.aggregate<{ _id: { s: string; p: string }; n: number; amount: number }>([
      { $match: scoped },
      { $group: { _id: { s: "$status", p: { $ifNull: ["$purpose", "other"] } }, n: { $sum: 1 }, amount: { $sum: { $ifNull: ["$promisedAmount", 0] } } } },
    ]),
  ]);
  const byPurpose: Record<string, { n: number; amount: number }> = { payment: { n: 0, amount: 0 }, enquiry: { n: 0, amount: 0 }, order: { n: 0, amount: 0 }, other: { n: 0, amount: 0 } };
  let open = 0;
  let completed = 0;
  for (const g of groups) {
    if (g._id.s === "pending") { open += g.n; const b = byPurpose[g._id.p] ?? byPurpose.other; b.n += g.n; b.amount += g.amount; }
    else if (g._id.s === "completed") completed += g.n;
  }
  return {
    rows: rows.map(({ _customer, _assignee, _order: order, ...r }) => {
      const dueAt = r.expectedDate ?? r.scheduledAt;
      return { ...r, customerName: _customer?.companyName || _customer?.name, assignedToName: _assignee?.name, isOverdue: r.status === "pending" && r.scheduledAt < now, dueAt, expectedOverdue: r.purpose === "payment" && r.status === "pending" && dueAt < now, orderNumber: order?.orderNumber, orderOutstanding: order?.outstandingAmount };
    }),
    meta: { ...pageMeta(q, total), counts: { dueToday, overdue, open, completed, byPurpose } },
  };
}

async function resolveFollowUpAssignee(ctx: AuthContext, requested?: string) {
  if (!requested || requested === String(ctx.employeeId)) return ctx.employeeId;
  if (!(await scopeFor(ctx, "enquiries.enquiry.assign"))) throw forbidden("You cannot assign follow-ups to other employees");
  if (!(await Employee.exists({ _id: requested, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
  return new Types.ObjectId(requested);
}

/** A payment promise may be tied to one of the customer's own orders, and not to a cancelled one. */
async function assertOrderOfCustomer(orderId: string, customerId: string) {
  const o = await Order.findOne({ _id: orderId, customerId }).select("status").lean<{ status: string }>();
  if (!o) throw new AppError("VALIDATION_ERROR", "That order does not belong to this customer", [{ field: "orderId", message: "Pick one of this customer's orders" }]);
  if (o.status === "cancelled") throw new AppError("BUSINESS_RULE_VIOLATION", "That order is cancelled");
}

export async function createFollowUp(ctx: AuthContext, input: z.infer<typeof followUpCreate>) {
  await assertCustomerAccess(ctx, input.customerId);
  const assignedTo = await resolveFollowUpAssignee(ctx, input.assignedTo);
  const isPayment = input.purpose === "payment";
  if (isPayment && input.orderId) await assertOrderOfCustomer(input.orderId, input.customerId);
  const f = await FollowUp.create({
    ...input,
    purposeDetail: input.purpose === "other" ? input.purposeDetail || undefined : undefined,
    promisedAmount: isPayment ? input.promisedAmount : undefined,
    orderId: isPayment ? input.orderId : undefined,
    expectedDate: isPayment ? (input.expectedDate ?? input.scheduledAt) : undefined,
    expectedMethod: isPayment ? input.expectedMethod : undefined,
    assignedTo,
    createdBy: ctx.employeeId,
  });
  if (input.enquiryId) await Enquiry.updateOne({ _id: input.enquiryId }, { nextFollowUpAt: input.scheduledAt });
  notifyLater([assignedTo], { title: "Follow-up scheduled", message: `A follow-up is scheduled for ${input.scheduledAt.toISOString()}`, type: "followup.assigned", entityType: "FollowUp", entityId: f._id }, ctx.employeeId);
  return f.toObject();
}

export async function updateFollowUp(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof followUpPatch>) {
  const f = await FollowUp.findById(id);
  if (!f) throw notFound("Follow-up");
  await assertAccess(ctx, scope, f);
  if (f.status !== "pending") throw new AppError("INVALID_STATUS_TRANSITION", "Only pending follow-ups can be edited");
  const before = f.toObject();
  if (patch.assignedTo) f.assignedTo = await resolveFollowUpAssignee(ctx, patch.assignedTo);
  if (patch.scheduledAt) f.scheduledAt = patch.scheduledAt;
  if (patch.notes !== undefined) f.notes = patch.notes;
  if (patch.dateOnly !== undefined) f.dateOnly = patch.dateOnly;
  if (f.isModified("scheduledAt") || f.isModified("dateOnly")) f.reminderSentAt = undefined; // a new time is reminded again
  const paymentOnly = patch.promisedAmount !== undefined || patch.expectedDate !== undefined || patch.expectedMethod !== undefined || patch.orderId !== undefined;
  if (paymentOnly) {
    if (f.purpose !== "payment") throw new AppError("BUSINESS_RULE_VIOLATION", "Only payment promises have an amount, an expected date, a method or an order");
    if (patch.promisedAmount !== undefined) f.promisedAmount = patch.promisedAmount ?? undefined;
    if (patch.expectedDate !== undefined) f.expectedDate = patch.expectedDate;
    if (patch.expectedMethod !== undefined) f.expectedMethod = patch.expectedMethod ?? undefined;
    if (patch.orderId !== undefined) {
      if (patch.orderId) await assertOrderOfCustomer(patch.orderId, String(f.customerId));
      f.orderId = (patch.orderId as unknown as Types.ObjectId) ?? undefined;
    }
  }
  await f.save();
  await recordAudit({ actorId: ctx.employeeId, action: "followup.update", module: "enquiries", entityType: "FollowUp", entityId: f._id, before, after: f.toObject() });
  return f.toObject();
}

export async function completeFollowUp(ctx: AuthContext, scope: Scope, id: string, input: z.infer<typeof followUpComplete>) {
  const f = await loadScoped<{ status: string; customerId: Types.ObjectId; enquiryId?: Types.ObjectId; assignedTo: Types.ObjectId; purpose?: string; promisedAmount?: number }>(FollowUp, id, scope, ctx, "Follow-up");
  // Atomic: only a still-pending follow-up can be completed, so double-clicks cannot complete it twice.
  const done = await FollowUp.findOneAndUpdate(
    { _id: id, status: "pending" },
    { status: "completed", completedAt: new Date(), completedBy: ctx.employeeId, ...(input.notes ? { notes: input.notes } : {}), ...(input.result ? { result: input.result } : {}), ...(input.paymentId ? { paymentId: input.paymentId } : {}) },
    { returnDocument: "after" },
  ).lean();
  if (!done) throw new AppError("INVALID_STATUS_TRANSITION", "This follow-up is no longer pending");
  let next = null;
  if (input.nextFollowUpAt) {
    next = await FollowUp.create({ customerId: f.customerId, enquiryId: f.enquiryId, assignedTo: f.assignedTo, createdBy: ctx.employeeId, scheduledAt: input.nextFollowUpAt, purpose: f.purpose ?? "other", promisedAmount: f.promisedAmount });
  }
  if (f.enquiryId) await Enquiry.updateOne({ _id: f.enquiryId }, { nextFollowUpAt: input.nextFollowUpAt ?? null });
  await Customer.updateOne({ _id: f.customerId }, { lastInteractionAt: new Date() });
  await recordAudit({ actorId: ctx.employeeId, action: "followup.complete", module: "enquiries", entityType: "FollowUp", entityId: id, after: { result: input.result, paymentId: input.paymentId } });
  return { completed: done, next: next?.toObject() ?? null };
}

export async function cancelFollowUp(ctx: AuthContext, scope: Scope, id: string) {
  await loadScoped(FollowUp, id, scope, ctx, "Follow-up");
  const res = await FollowUp.findOneAndUpdate({ _id: id, status: "pending" }, { status: "cancelled" }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("INVALID_STATUS_TRANSITION", "This follow-up is no longer pending");
  return res;
}

/** Removes a follow-up or payment promise for good (a promise that was received keeps its payment). Audited. */
export async function deleteFollowUp(ctx: AuthContext, scope: Scope, id: string) {
  const f = await loadScoped<{ _id: Types.ObjectId; status: string; customerId: Types.ObjectId; purpose?: string; promisedAmount?: number; scheduledAt: Date; notes?: string }>(FollowUp, id, scope, ctx, "Follow-up");
  await FollowUp.deleteOne({ _id: id });
  await recordAudit({ actorId: ctx.employeeId, action: "followup.delete", module: "enquiries", entityType: "FollowUp", entityId: id, before: { status: f.status, purpose: f.purpose, promisedAmount: f.promisedAmount, scheduledAt: f.scheduledAt, notes: f.notes } });
  return { _id: String(f._id) };
}
