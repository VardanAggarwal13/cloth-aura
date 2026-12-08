import { z } from "zod";
import { castFilter, lookupOne, type RowOf } from "@/lib/database/lookup";
import { dailyBoard, istDate } from "@/modules/attendance/attendance.service";
import { Types } from "mongoose";
import { Customer } from "@/modules/customers/customer.model";
import { Dispatch } from "@/modules/dispatches/dispatch.model";
import { Enquiry, FollowUp } from "@/modules/enquiries/enquiry.model";
import { Order } from "@/modules/orders/order.model";
import { scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { Product } from "@/modules/products/product.model";
import { Quotation } from "@/modules/quotations/quotation.model";
import { SALES_STATUSES, startOfDay } from "./report.service";

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const followUpProbe = () => FollowUp.find({}).lean();

export const homeQuery = z.object({ days: z.coerce.number().int().refine((d) => [1, 7, 30, 90].includes(d), "Use 1 (last 24 hours), 7, 30 or 90").default(30) });

const DAY = 86_400_000;
const pct = (cur: number, prev: number) => (prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 100));
const trend = (cur: number, prev: number) => ({ value: cur, previous: prev, changePct: pct(cur, prev) });

/**
 * One scoped payload for the home dashboard. Every block is computed only when the caller may read that
 * module (null otherwise), and only over the records their data scope allows.
 */
export async function dashboardHome(ctx: AuthContext, days: number) {
  const now = new Date();
  const from = new Date(now.getTime() - days * DAY);
  const prevFrom = new Date(from.getTime() - days * DAY);
  const [cScope, eScope, oScope, dScope, qScope] = await Promise.all(
    ["customers.customer.read", "enquiries.enquiry.read", "orders.order.read", "dispatch.dispatch.read", "quotations.quotation.read"].map((k) => scopeFor(ctx, k)),
  );
  const [cF, eF, oF, qF] = await Promise.all([cScope, eScope, oScope, qScope].map((s) => (s ? scopeFilter(ctx, s) : null)));
  const sold = { status: { $in: SALES_STATUSES } };
  const between = (a: Date, b: Date) => ({ $gte: a, $lt: b });

  const count = (m: { countDocuments: (f: object) => Promise<number> }, f: object | null) => (f ? m.countDocuments(f) : Promise.resolve(null));
  const sum = async (f: object | null, range: [Date, Date]) => {
    if (!f) return null;
    const [r] = await Order.aggregate<{ t: number; n: number }>([{ $match: { ...f, ...sold, confirmedAt: between(...range) } }, { $group: { _id: null, t: { $sum: "$grandTotal" }, n: { $sum: 1 } } }]);
    return { total: r?.t ?? 0, orders: r?.n ?? 0 };
  };

  // Every section below starts at once and is awaited together at the end: one round of waiting instead of seven.
  const headline = Promise.all([
    count(Customer, cF && { ...cF, status: "active" }),
    count(Customer, cF && { ...cF, createdAt: between(from, now) }),
    count(Customer, cF && { ...cF, createdAt: between(prevFrom, from) }),
    count(Enquiry, eF && { ...eF, createdAt: between(from, now) }),
    count(Enquiry, eF && { ...eF, createdAt: between(prevFrom, from) }),
    sum(oF, [from, now]),
    sum(oF, [prevFrom, from]),
    dScope ? Dispatch.countDocuments({ status: { $in: ["pending_approval", "approved", "packed"] } }) : null,
    dScope ? Dispatch.countDocuments({ createdAt: between(from, now) }) : null,
    dScope ? Dispatch.countDocuments({ createdAt: between(prevFrom, from) }) : null,
    count(Order, oF && { ...oF, createdAt: between(from, now) }),
    count(Order, oF && { ...oF, createdAt: between(prevFrom, from) }),
  ]);

  const buildStats = ([custTotal, custCur, custPrev, enqCur, enqPrev, salesCur, salesPrev, dispPending, dispCur, dispPrev, recvCur, recvPrev]: Awaited<typeof headline>) => ({
    customers: custTotal == null ? null : { value: custTotal, changePct: pct(custCur ?? 0, custPrev ?? 0) },
    enquiries: enqCur == null ? null : trend(enqCur, enqPrev ?? 0),
    confirmedOrders: salesCur ? trend(salesCur.orders, salesPrev?.orders ?? 0) : null,
    ordersReceived: recvCur == null ? null : trend(recvCur, recvPrev ?? 0),
    pendingDispatches: dispPending == null ? null : { value: dispPending, changePct: pct(dispCur ?? 0, dispPrev ?? 0) },
  });

  const ordersBlock = (async () => {
    if (!oF) return null;
    const [split, recent, top] = await Promise.all([
      Order.aggregate<{ _id: string; n: number }>([{ $match: { ...oF, ...sold, confirmedAt: between(from, now) } }, { $group: { _id: "$customerType", n: { $sum: 1 } } }]),
      Order.find(oF).sort({ createdAt: -1 }).limit(5).select("orderNumber customerSnapshot.name customerSnapshot.companyName grandTotal status createdAt").lean(),
      Order.aggregate<{ _id: Types.ObjectId; units: number; revenue: number; _product?: { name?: string; images?: { url?: string }[] } }>([
        { $match: { ...oF, ...sold, confirmedAt: between(from, now) } },
        { $unwind: "$items" },
        { $group: { _id: "$items.productId", units: { $sum: "$items.quantity" }, revenue: { $sum: "$items.taxableValue" } } },
        { $sort: { revenue: -1 } },
        { $limit: 5 },
        ...lookupOne(Product, "_id", "_product", "name images"),
      ]),
    ]);
    const by = Object.fromEntries(split.map((r) => [r._id, r.n]));
    const breakdown = { b2b: by.B2B ?? 0, b2c: by.B2C ?? 0, total: (by.B2B ?? 0) + (by.B2C ?? 0) };
    const recentOrders = recent.map((o) => ({ _id: String(o._id), orderNumber: o.orderNumber, customer: o.customerSnapshot?.companyName || o.customerSnapshot?.name, amount: o.grandTotal, status: o.status, createdAt: o.createdAt }));
    const topProducts = top.map((t) => ({ productId: String(t._id), name: t._product?.name, thumbnail: t._product?.images?.[0]?.url ?? null, unitsSold: t.units, revenue: t.revenue }));
    return { breakdown, recentOrders, topProducts };
  })();

  // "Things waiting on you" that are not follow-ups (follow-ups and payments have their own cards).
  const endOfToday = new Date(startOfDay().getTime() + DAY);
  const pendingBlock = (async () => {
  const [awaiting, draftQuotes] = await Promise.all([
    dScope ? Dispatch.countDocuments({ status: "pending_approval" }) : 0,
    qF ? Quotation.find({ ...qF, status: "draft" }).sort({ createdAt: -1 }).limit(2).select("quotationNumber customerSnapshot createdAt").lean() : [],
  ]);
  const cust = (c?: { companyName?: string; name?: string }) => c?.companyName || c?.name || "customer";

  return [
    ...(awaiting ? [{ type: "dispatch", title: "Dispatch Approval Required", at: now, href: "/dispatches", badge: awaiting }] : []),
    ...draftQuotes.map((q) => ({ type: "quotation", title: `Send Quotation to ${cust(q.customerSnapshot)}`, at: q.createdAt, href: "/quotations", badge: 0 })),
  ].slice(0, 5);
  })();

  // Payments promised by customers (entered as payment follow-ups): due later today, or past due within the chosen range.
  const paymentsBlock = (async (): Promise<{ dueToday: { count: number; amount: number }; overdue: { count: number; amount: number }; rows: { _id: string; customer: string | undefined; orderNumber?: string; amount: number | null; dueAt: Date; dateOnly: boolean; overdue: boolean; notes?: string; href: string }[] } | null> => {
  if (!eScope) return null;
  {
    // "Due" is the day the customer promised the money (older records: the follow-up time).
    const due = { $ifNull: ["$expectedDate", "$scheduledAt"] };
    const pf = { ...(await scopeFilter(ctx, eScope)), status: "pending", purpose: "payment", $expr: { $and: [{ $gte: [due, from] }, { $lt: [due, endOfToday] }] } };
    const [groups, list] = await Promise.all([
      FollowUp.aggregate<{ _id: boolean; n: number; amount: number }>([{ $match: pf }, { $group: { _id: { $lt: [due, now] }, n: { $sum: 1 }, amount: { $sum: { $ifNull: ["$promisedAmount", 0] } } } }]),
      FollowUp.aggregate<{ _id: Types.ObjectId; customerId: Types.ObjectId; orderId?: Types.ObjectId; promisedAmount?: number; scheduledAt: Date; expectedDate?: Date; dateOnly?: boolean; notes?: string; _customer?: { name?: string; companyName?: string }; _order?: { orderNumber?: string } }>([
        { $match: pf }, { $addFields: { dueAt: due } }, { $sort: { dueAt: 1 } }, { $limit: 6 },
        // customer and order names are joined onto just these 6 rows, in the same round-trip
        ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
        ...lookupOne(Order, "orderId", "_order", "orderNumber"),
      ]),
    ]);
    const g = (late: boolean) => { const x = groups.find((r) => r._id === late); return { count: x?.n ?? 0, amount: x?.amount ?? 0 }; };
    return {
      dueToday: g(false),
      overdue: g(true),
      rows: list.map((r) => ({ _id: String(r._id), customer: r._customer?.companyName || r._customer?.name, amount: r.promisedAmount ?? null, dueAt: r.expectedDate ?? r.scheduledAt, dateOnly: !!r.dateOnly, overdue: (r.expectedDate ?? r.scheduledAt) < now, notes: r.notes, orderNumber: r.orderId ? r._order?.orderNumber : undefined, href: r.orderId ? "/orders/" + String(r.orderId) : "/payments?tab=expected" })),
    };
  }
  })();

  // Open orders by stage right now (not limited to the date range: it is "where is everything today").
  const STAGES: { key: string; label: string; statuses: string[] }[] = [
    { key: "new", label: "New", statuses: ["draft", "pending_confirmation"] },
    { key: "confirmed", label: "Confirmed", statuses: ["confirmed"] },
    { key: "processing", label: "Processing", statuses: ["processing", "ready_for_dispatch"] },
    { key: "dispatched", label: "Dispatched", statuses: ["partially_dispatched", "dispatched"] },
    { key: "delivered", label: "Delivered", statuses: ["delivered"] },
    { key: "on_hold", label: "On hold", statuses: ["on_hold"] },
  ];
  const pipelineBlock = (async () => {
    if (!oF) return null;
    const g = await Order.aggregate<{ _id: string; n: number; value: number }>([{ $match: { ...oF, status: { $nin: ["completed", "cancelled"] } } }, { $group: { _id: "$status", n: { $sum: 1 }, value: { $sum: "$grandTotal" } } }]);
    const by = new Map(g.map((r) => [r._id, r]));
    const stages = STAGES.map((st) => ({ key: st.key, label: st.label, count: st.statuses.reduce((a, x) => a + (by.get(x)?.n ?? 0), 0), value: st.statuses.reduce((a, x) => a + (by.get(x)?.value ?? 0), 0) }));
    return { total: stages.reduce((a, x) => a + x.count, 0), stages };
  })();

  // Follow-ups that are due today or already overdue, soonest first.
  const followUpsBlock = (async (): Promise<{ dueToday: number; overdue: number; rows: { _id: string; customer?: string; purpose: string; amount: number | null; dueAt: Date; dateOnly: boolean; overdue: boolean; notes?: string; href: string }[] } | null> => {
  if (!eScope) return null;
  {
    const fb = { ...(await scopeFilter(ctx, eScope)), status: "pending" };
    const [dueTodayN, overdueN, list] = await Promise.all([
      FollowUp.countDocuments({ ...fb, scheduledAt: { $gte: now, $lt: endOfToday } }),
      FollowUp.countDocuments({ ...fb, scheduledAt: { $lt: now } }),
      FollowUp.aggregate<RowOf<typeof followUpProbe> & { _customer?: { name?: string; companyName?: string } }>([
        { $match: castFilter(FollowUp, { ...fb, scheduledAt: { $lt: endOfToday } }) },
        { $sort: { scheduledAt: 1 } },
        { $limit: 8 },
        ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
      ]),
    ]);
    return {
      dueToday: dueTodayN,
      overdue: overdueN,
      rows: list.map((r) => ({ _id: String(r._id), customer: r._customer?.companyName || r._customer?.name, purpose: r.purpose ?? "other", amount: r.promisedAmount ?? null, dueAt: r.expectedDate ?? r.scheduledAt, dateOnly: !!r.dateOnly, overdue: (r.expectedDate ?? r.scheduledAt) < now, notes: r.notes, href: r.enquiryId ? `/enquiries/${r.enquiryId}` : `/customers/${r.customerId}` })),
    };
  }
  })();

  // Who is at work today (only for people allowed to see attendance).
  const attendanceBlock = (async (): Promise<{ totals: { required: number; present: number; working: number; absent: number; missingCheckout: number }; present: { employeeId: string; name: string; checkInAt: Date; checkOutAt: Date | null }[]; notIn: string[] } | null> => {
  if (!(await scopeFor(ctx, "attendance.record.read"))) return null;
  {
    const board = await dailyBoard({ date: istDate(now) });
    return {
      totals: board.totals,
      present: board.rows.filter((r) => r.record).sort((a, b) => +new Date(a.record!.checkInAt) - +new Date(b.record!.checkInAt)).slice(0, 8).map((r) => ({ employeeId: r.employeeId, name: r.name, checkInAt: r.record!.checkInAt, checkOutAt: r.record!.checkOutAt })),
      notIn: board.rows.filter((r) => !r.record).slice(0, 5).map((r) => r.name),
    };
  }
  })();

  const [head, orders, pending, paymentsDue, orderPipeline, followUpsDue, attendance] = await Promise.all([headline, ordersBlock, pendingBlock, paymentsBlock, pipelineBlock, followUpsBlock, attendanceBlock]);

  return {
    days,
    stats: buildStats(head),
    orderBreakdown: orders?.breakdown ?? null,
    pendingActivities: pending,
    recentOrders: orders?.recentOrders ?? null,
    topProducts: orders?.topProducts ?? null,
    orderPipeline,
    followUpsDue,
    paymentsDue,
    attendance,
  };
}
