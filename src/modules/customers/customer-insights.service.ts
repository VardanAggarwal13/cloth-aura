import { z } from "zod";
import { Types } from "mongoose";
import { MAX_LIMIT } from "@/lib/api/pagination";
import { Enquiry, FollowUp } from "@/modules/enquiries/enquiry.model";
import { Payment } from "@/modules/payments/payment.model";
import { Order } from "@/modules/orders/order.model";
import { Quotation } from "@/modules/quotations/quotation.model";
import type { AuthContext } from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";
import { getCustomer } from "./customer.service";

export const activityQuery = z.object({
  before: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(20),
});

interface Activity {
  type: "enquiry" | "follow_up" | "quotation" | "order" | "payment";
  at: Date;
  title: string;
  detail?: string;
  entityId: string;
  /** The page this entry belongs to (the order for a payment or a payment promise). */
  href: string;
}

/**
 * Unified timeline: takes the newest `limit` rows from each source (every query is index-backed and bounded),
 * merges and trims. `before` is the cursor (timestamp of the last item received).
 */
export async function customerActivities(ctx: AuthContext, scope: Scope, id: string, q: z.infer<typeof activityQuery>) {
  await getCustomer(ctx, scope, id); // access check
  const cid = new Types.ObjectId(id);
  const range = (f: string) => (q.before ? { [f]: { $lt: q.before } } : {});
  const [enquiries, followUps, quotes, orders, payments] = await Promise.all([
    Enquiry.find({ customerId: cid, ...range("createdAt") }).sort({ createdAt: -1 }).limit(q.limit).select("enquiryNumber status createdAt").lean(),
    FollowUp.find({ customerId: cid, ...range("createdAt") }).sort({ createdAt: -1 }).limit(q.limit).select("status scheduledAt notes orderId purpose createdAt").lean(),
    Quotation.find({ customerId: cid, ...range("createdAt") }).sort({ createdAt: -1 }).limit(q.limit).select("quotationNumber status grandTotal createdAt").lean(),
    Order.find({ customerId: cid, ...range("createdAt") }).sort({ createdAt: -1 }).limit(q.limit).select("orderNumber status grandTotal createdAt").lean(),
    Payment.find({ customerId: cid, ...range("createdAt") }).sort({ createdAt: -1 }).limit(q.limit).select("paymentNumber amount paymentMethod orderId createdAt").lean(),
  ]);
  const items: Activity[] = [
    ...enquiries.map((e) => ({ type: "enquiry" as const, at: e.createdAt, title: `Enquiry ${e.enquiryNumber}`, detail: e.status, entityId: String(e._id), href: "/enquiries/" + String(e._id) })),
    ...followUps.map((f) => ({ type: "follow_up" as const, at: f.createdAt, title: (f.purpose === "payment" ? "Payment promise" : "Follow-up") + " (" + f.status + ")", detail: f.notes, entityId: String(f._id), href: f.orderId ? "/orders/" + String(f.orderId) : "/follow-ups" })),
    ...quotes.map((x) => ({ type: "quotation" as const, at: x.createdAt, title: `Quotation ${x.quotationNumber}`, detail: x.status, entityId: String(x._id), href: "/quotations/" + String(x._id) })),
    ...orders.map((o) => ({ type: "order" as const, at: o.createdAt, title: `Order ${o.orderNumber}`, detail: o.status, entityId: String(o._id), href: "/orders/" + String(o._id) })),
    ...payments.map((p) => ({ type: "payment" as const, at: p.createdAt, title: `Payment ${p.paymentNumber}`, detail: String(p.paymentMethod), entityId: String(p._id), href: p.orderId ? "/orders/" + String(p.orderId) : "/payments" })),
  ].sort((a, b) => +b.at - +a.at);
  const page = items.slice(0, q.limit);
  return { rows: page, meta: { nextCursor: items.length > q.limit ? page[page.length - 1].at.toISOString() : null, hasNextPage: items.length > q.limit } };
}

export async function customerSummary(ctx: AuthContext, scope: Scope, id: string) {
  const customer = await getCustomer(ctx, scope, id);
  const cid = new Types.ObjectId(id);
  const [orders, enquiries, pendingFollowUps, recent] = await Promise.all([
    Order.aggregate<{ _id: null; count: number; value: number; paid: number; outstanding: number; last: Date }>([
      { $match: { customerId: cid, status: { $nin: ["draft", "cancelled"] } } },
      { $group: { _id: null, count: { $sum: 1 }, value: { $sum: "$grandTotal" }, paid: { $sum: "$paidAmount" }, outstanding: { $sum: "$outstandingAmount" }, last: { $max: "$createdAt" } } },
    ]),
    Enquiry.countDocuments({ customerId: cid }),
    FollowUp.countDocuments({ customerId: cid, status: "pending" }),
    customerActivities(ctx, scope, id, { limit: 5 }),
  ]);
  const o = orders[0];
  return {
    customer: { _id: customer._id, customerCode: customer.customerCode, name: customer.name, companyName: customer.companyName, customerType: customer.customerType },
    totalEnquiries: enquiries,
    totalOrders: o?.count ?? 0,
    totalOrderValue: o?.value ?? 0,
    paidAmount: o?.paid ?? 0,
    outstandingAmount: o?.outstanding ?? 0,
    lastOrderAt: o?.last ?? null,
    lastInteractionAt: customer.lastInteractionAt ?? null,
    pendingFollowUps,
    recentActivity: recent.rows,
  };
}

export async function customerPaymentSummary(ctx: AuthContext, scope: Scope, id: string) {
  await getCustomer(ctx, scope, id);
  const cid = new Types.ObjectId(id);
  const [tot, recent] = await Promise.all([
    Order.aggregate<{ _id: null; ordered: number; paid: number; outstanding: number }>([
      { $match: { customerId: cid, status: { $nin: ["draft", "pending_confirmation", "cancelled"] } } },
      { $group: { _id: null, ordered: { $sum: "$grandTotal" }, paid: { $sum: "$paidAmount" }, outstanding: { $sum: "$outstandingAmount" } } },
    ]),
    Payment.find({ customerId: cid }).sort({ paidAt: -1 }).limit(10).lean(),
  ]);
  return { totalOrdered: tot[0]?.ordered ?? 0, totalPaid: tot[0]?.paid ?? 0, totalOutstanding: tot[0]?.outstanding ?? 0, recentPayments: recent };
}
