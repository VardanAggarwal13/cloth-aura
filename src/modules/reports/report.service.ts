import { z } from "zod";
import { Types } from "mongoose";
import { objectId } from "@/lib/api/pagination";
import { Dispatch } from "@/modules/dispatches/dispatch.model";
import { Employee } from "@/modules/employees/employee.model";
import { Enquiry, FollowUp } from "@/modules/enquiries/enquiry.model";
import { Payment } from "@/modules/payments/payment.model";
import { Order } from "@/modules/orders/order.model";
import { Product } from "@/modules/products/product.model";
import { Quotation } from "@/modules/quotations/quotation.model";
import { Task } from "@/modules/tasks/task.service";
import { scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";

const TZ = "Asia/Kolkata";
const IST_MS = 5.5 * 3600_000;
/** Orders that count as sales: confirmed or later, not cancelled. */
export const SALES_STATUSES = ["confirmed", "processing", "ready_for_dispatch", "partially_dispatched", "dispatched", "delivered", "completed", "on_hold"];

export const startOfMonth = (d = new Date()) => {
  const ist = new Date(d.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_MS);
};
export const startOfDay = (d = new Date()) => {
  const ist = new Date(d.getTime() + IST_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_MS);
};

export const rangeQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  groupBy: z.enum(["day", "week", "month", "year"]).default("day"),
  customerType: z.enum(["B2B", "B2C"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  employeeId: objectId.optional(),
});
type RangeQuery = z.infer<typeof rangeQuery>;

const resolveRange = (q: { from?: Date; to?: Date }) => ({ from: q.from ?? startOfMonth(), to: q.to ?? new Date() });

/** Order filter honouring the caller's scope. */
async function scopedOrderMatch(ctx: AuthContext, scope: Scope, extra: Record<string, unknown> = {}) {
  return { ...(await scopeFilter(ctx, scope)), ...extra };
}

/* ----------------------------------------- sales ----------------------------------------- */

export async function salesReport(ctx: AuthContext, scope: Scope, q: RangeQuery) {
  const { from, to } = resolveRange(q);
  const orderMatch = await scopedOrderMatch(ctx, scope, { status: { $in: SALES_STATUSES }, confirmedAt: { $gte: from, $lte: to }, ...(q.customerType ? { customerType: q.customerType } : {}) });
  const restricted = scope !== "all" && scope !== "branch" ? true : !!q.customerType;
  // Payments follow the same set of orders when the report is narrowed by scope or customer type.
  const orderIds = restricted ? await Order.find(await scopedOrderMatch(ctx, scope, q.customerType ? { customerType: q.customerType } : {})).distinct("_id") : null;
  const bucket = (field: string) => ({ $dateTrunc: { date: field, unit: q.groupBy, timezone: TZ, startOfWeek: "monday" } });

  const [orders, collected] = await Promise.all([
    Order.aggregate<{ _id: Date; orders: number; gross: number; taxable: number; discounts: number }>([
      { $match: orderMatch },
      { $group: { _id: bucket("$confirmedAt"), orders: { $sum: 1 }, gross: { $sum: "$grandTotal" }, taxable: { $sum: "$taxableTotal" }, discounts: { $sum: "$discountTotal" } } },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate<{ _id: Date; collected: number }>([
      { $match: { paidAt: { $gte: from, $lte: to }, ...(orderIds ? { orderId: { $in: orderIds } } : {}) } },
      { $group: { _id: bucket("$paidAt"), collected: { $sum: { $subtract: ["$amount", "$refundedAmount"] } } } },
    ]),
  ]);
  const rows = new Map<string, { period: string; orders: number; grossOrderValue: number; netOrderValue: number; discounts: number; cashCollected: number }>();
  const row = (d: Date) => {
    const k = d.toISOString();
    if (!rows.has(k)) rows.set(k, { period: k, orders: 0, grossOrderValue: 0, netOrderValue: 0, discounts: 0, cashCollected: 0 });
    return rows.get(k)!;
  };
  for (const o of orders) Object.assign(row(o._id), { orders: o.orders, grossOrderValue: o.gross, netOrderValue: o.taxable, discounts: o.discounts });
  for (const c of collected) row(c._id).cashCollected = c.collected;
  const list = [...rows.values()].sort((a, b) => a.period.localeCompare(b.period));
  const sum = (k: "orders" | "grossOrderValue" | "netOrderValue" | "cashCollected" | "discounts") => list.reduce((a, r) => a + r[k], 0);
  return {
    range: { from, to, groupBy: q.groupBy, timezone: TZ },
    definitions: {
      grossOrderValue: "Grand total (incl. GST) of orders confirmed in the period",
      netOrderValue: "Order value excluding GST, after discounts",
      cashCollected: "Payments received in the period, minus refunds",
    },
    totals: { orders: sum("orders"), grossOrderValue: sum("grossOrderValue"), netOrderValue: sum("netOrderValue"), discounts: sum("discounts"), cashCollected: sum("cashCollected") },
    rows: list,
  };
}

/* ---------------------------------------- products ---------------------------------------- */

export async function productsReport(ctx: AuthContext, scope: Scope, q: RangeQuery) {
  const { from, to } = resolveRange(q);
  const match = await scopedOrderMatch(ctx, scope, { status: { $in: SALES_STATUSES }, confirmedAt: { $gte: from, $lte: to }, ...(q.customerType ? { customerType: q.customerType } : {}) });
  const rows = await Order.aggregate<{ _id: { productId: Types.ObjectId; variantId: Types.ObjectId | null }; quantity: number; gross: number; discounts: number; net: number }>([
    { $match: match },
    { $unwind: "$items" },
    { $group: { _id: { productId: "$items.productId", variantId: "$items.variantId" }, quantity: { $sum: { $subtract: ["$items.quantity", "$items.cancelledQuantity"] } }, gross: { $sum: { $multiply: ["$items.quantity", "$items.unitPrice"] } }, discounts: { $sum: "$items.discountAmount" }, net: { $sum: "$items.taxableValue" } } },
    { $sort: { net: -1 } },
    { $limit: q.limit },
  ]);
  const products = await Product.find({ _id: { $in: rows.map((r) => r._id.productId) } }).select("name productCode").lean();
  const pn = new Map(products.map((p) => [String(p._id), p]));
  return {
    range: { from, to },
    note: "Net sales exclude GST and are after discounts. Customer returns are not deducted yet.",
    rows: rows.map((r, i) => ({ rank: i + 1, productId: String(r._id.productId), variantId: r._id.variantId ? String(r._id.variantId) : null, productName: pn.get(String(r._id.productId))?.name, productCode: pn.get(String(r._id.productId))?.productCode, quantitySold: r.quantity, grossRevenue: r.gross, discounts: r.discounts, netSales: r.net })),
  };
}

/* --------------------------------------- employees --------------------------------------- */

export async function employeesReport(ctx: AuthContext, scope: Scope, q: RangeQuery) {
  const { from, to } = resolveRange(q);
  let employeeFilter: Record<string, unknown> = { status: "active" };
  if (scope === "own" || scope === "assigned") employeeFilter._id = ctx.employeeId; // only your own numbers
  else if (scope === "department") employeeFilter = { ...employeeFilter, ...(ctx.departmentId ? { departmentId: ctx.departmentId } : { _id: ctx.employeeId }) };
  if (q.employeeId && (scope === "all" || scope === "branch")) employeeFilter._id = q.employeeId;
  const emps = await Employee.find(employeeFilter).select("name").lean();
  const ids = emps.map((e) => e._id);
  const inRange = { $gte: from, $lte: to };

  const [enq, conv, fu, quo, ord] = await Promise.all([
    Enquiry.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { assignedTo: { $in: ids }, createdAt: inRange } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    Enquiry.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { assignedTo: { $in: ids }, createdAt: inRange, status: "converted" } }, { $group: { _id: "$assignedTo", n: { $sum: 1 } } }]),
    FollowUp.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { completedBy: { $in: ids }, status: "completed", completedAt: inRange } }, { $group: { _id: "$completedBy", n: { $sum: 1 } } }]),
    Quotation.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { createdBy: { $in: ids }, createdAt: inRange } }, { $group: { _id: "$createdBy", n: { $sum: 1 } } }]),
    Order.aggregate<{ _id: Types.ObjectId; n: number; value: number }>([{ $match: { assignedTo: { $in: ids }, status: { $in: SALES_STATUSES }, confirmedAt: inRange } }, { $group: { _id: "$assignedTo", n: { $sum: 1 }, value: { $sum: "$grandTotal" } } }]),
  ]);
  const m = (rows: { _id: Types.ObjectId; n: number }[]) => new Map(rows.map((r) => [String(r._id), r.n]));
  const E = m(enq), C = m(conv), F = m(fu), Q = m(quo);
  const O = new Map(ord.map((r) => [String(r._id), r]));
  return {
    range: { from, to },
    definitions: { conversionRate: "Enquiries converted / enquiries received in the period. A raw count alone is not a performance score: read it with order value and follow-up discipline." },
    rows: emps.map((e) => {
      const k = String(e._id);
      const enquiries = E.get(k) ?? 0;
      return { employeeId: k, name: e.name, enquiriesHandled: enquiries, enquiriesConverted: C.get(k) ?? 0, conversionRate: enquiries ? Math.round(((C.get(k) ?? 0) / enquiries) * 1000) / 10 : null, followUpsCompleted: F.get(k) ?? 0, quotationsCreated: Q.get(k) ?? 0, ordersConfirmed: O.get(k)?.n ?? 0, orderValue: O.get(k)?.value ?? 0 };
    }),
  };
}

/* ------------------------------------------ dashboard ------------------------------------------ */

async function maybeScope(ctx: AuthContext, key: string) {
  return scopeFor(ctx, key);
}

/** Every widget is computed only if the caller may read it, and only over the data their scope allows. */
export async function dashboardOverview(ctx: AuthContext) {
  const monthStart = startOfMonth();
  const dayStart = startOfDay();
  const [custScope, orderScope, enqScope, payScope, dispScope, prodScope, empScope] = await Promise.all(
    ["customers.customer.read", "orders.order.read", "enquiries.enquiry.read", "payments.payment.read", "dispatch.dispatch.read", "products.product.read", "employees.employee.read"].map((k) => maybeScope(ctx, k)),
  );
  const orderFilter = orderScope ? await scopeFilter(ctx, orderScope) : null;
  const enqFilter = enqScope ? await scopeFilter(ctx, enqScope) : null;
  const custFilter = custScope ? await scopeFilter(ctx, custScope) : null;

  const [custAgg, newEnq, followDue, confirmedMonth, salesMonth, outstanding, pendingDisp, products, employees] = await Promise.all([
    custFilter ? (await import("@/modules/customers/customer.model")).Customer.aggregate<{ _id: string; n: number }>([{ $match: { status: "active", ...custFilter } }, { $group: { _id: "$customerType", n: { $sum: 1 } } }]) : null,
    enqFilter ? Enquiry.countDocuments({ ...enqFilter, createdAt: { $gte: dayStart } }) : null,
    enqFilter ? FollowUp.countDocuments({ ...(await scopeFilter(ctx, enqScope!)), status: "pending", scheduledAt: { $lte: new Date(dayStart.getTime() + 86_400_000) } }) : null,
    orderFilter ? Order.countDocuments({ ...orderFilter, status: { $in: SALES_STATUSES }, confirmedAt: { $gte: monthStart } }) : null,
    orderFilter ? Order.aggregate<{ t: number }>([{ $match: { ...orderFilter, status: { $in: SALES_STATUSES }, confirmedAt: { $gte: monthStart } } }, { $group: { _id: null, t: { $sum: "$grandTotal" } } }]) : null,
    payScope && orderFilter ? Order.aggregate<{ t: number }>([{ $match: { ...orderFilter, status: { $in: SALES_STATUSES } } }, { $group: { _id: null, t: { $sum: "$outstandingAmount" } } }]) : null,
    dispScope ? Dispatch.countDocuments({ status: { $in: ["pending_approval", "approved", "packed"] } }) : null,
    prodScope ? Product.countDocuments({ status: "active" }) : null,
    empScope ? Employee.countDocuments({ status: "active" }) : null,
  ]);
  const by = Object.fromEntries((custAgg ?? []).map((r) => [r._id, r.n]));
  return {
    customers: custAgg ? { total: (by.B2B ?? 0) + (by.B2C ?? 0), b2b: by.B2B ?? 0, b2c: by.B2C ?? 0 } : null,
    newEnquiriesToday: newEnq,
    followUpsDue: followDue,
    confirmedOrdersThisMonth: confirmedMonth,
    salesThisMonth: salesMonth ? (salesMonth[0]?.t ?? 0) : null,
    outstandingAmount: outstanding ? (outstanding[0]?.t ?? 0) : null,
    pendingDispatches: pendingDisp,
    activeProducts: products,
    activeEmployees: employees,
  };
}

export async function ordersByStatus(ctx: AuthContext, scope: Scope) {
  const rows = await Order.aggregate<{ _id: string; n: number; value: number }>([{ $match: await scopeFilter(ctx, scope) }, { $group: { _id: "$status", n: { $sum: 1 }, value: { $sum: "$grandTotal" } } }, { $sort: { n: -1 } }]);
  return rows.map((r) => ({ status: r._id, orders: r.n, value: r.value }));
}

export async function enquiriesByStatus(ctx: AuthContext, scope: Scope) {
  const rows = await Enquiry.aggregate<{ _id: string; n: number }>([{ $match: await scopeFilter(ctx, scope) }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
  return rows.map((r) => ({ status: r._id, enquiries: r.n }));
}

export async function paymentOverview(ctx: AuthContext, scope: Scope) {
  const monthStart = startOfMonth();
  const ids = scope === "all" || scope === "branch" ? null : await Order.find(await scopeFilter(ctx, scope)).distinct("_id");
  const orderMatch = ids ? { orderId: { $in: ids } } : {};
  const [out, coll] = await Promise.all([
    Order.aggregate<{ _id: null; t: number; n: number }>([{ $match: { status: { $nin: ["draft", "pending_confirmation", "cancelled"] }, outstandingAmount: { $gt: 0 }, ...(ids ? { _id: { $in: ids } } : {}) } }, { $group: { _id: null, t: { $sum: "$outstandingAmount" }, n: { $sum: 1 } } }]),
    Payment.aggregate<{ t: number }>([{ $match: { paidAt: { $gte: monthStart }, ...orderMatch } }, { $group: { _id: null, t: { $sum: { $subtract: ["$amount", "$refundedAmount"] } } } }]),
  ]);
  return { outstandingAmount: out[0]?.t ?? 0, ordersWithBalance: out[0]?.n ?? 0, collectedThisMonth: coll[0]?.t ?? 0 };
}

/** What needs attention right now, limited to the caller's own scope. */
export async function pendingActivities(ctx: AuthContext) {
  const now = new Date();
  const [enqScope, taskScope, dispScope, orderScope] = await Promise.all(["enquiries.enquiry.read", "tasks.task.read", "dispatch.dispatch.read", "orders.order.read"].map((k) => scopeFor(ctx, k)));
  const [overdueFollowUps, dueToday, overdueTasks, dispatchesAwaiting, ordersOnHold] = await Promise.all([
    enqScope ? FollowUp.countDocuments({ ...(await scopeFilter(ctx, enqScope)), status: "pending", scheduledAt: { $lt: now } }) : null,
    enqScope ? FollowUp.countDocuments({ ...(await scopeFilter(ctx, enqScope)), status: "pending", scheduledAt: { $gte: now, $lte: new Date(startOfDay().getTime() + 86_400_000) } }) : null,
    taskScope ? Task.countDocuments({ ...(await scopeFilter(ctx, taskScope)), status: { $in: ["pending", "in_progress"] }, dueAt: { $lt: now } }) : null,
    dispScope ? Dispatch.countDocuments({ status: "pending_approval" }) : null,
    orderScope ? Order.countDocuments({ ...(await scopeFilter(ctx, orderScope)), status: "on_hold" }) : null,
  ]);
  return { overdueFollowUps, followUpsDueToday: dueToday, overdueTasks, dispatchesAwaitingApproval: dispatchesAwaiting, ordersOnHold };
}
