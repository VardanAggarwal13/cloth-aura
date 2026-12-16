import { z } from "zod";
import { Types, type ClientSession } from "mongoose";
import { AppError, businessRule, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, sortSpec } from "@/lib/api/pagination";
import { withTransaction } from "@/lib/database/mongo";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { notifyLater, notifyRolesLater, usersWithPermission } from "@/modules/notifications/notification.service";
import { Order } from "@/modules/orders/order.model";
import { Customer } from "@/modules/customers/customer.model";
import { DISPATCHABLE, canTransition, claimableQuantity, fulfillmentSummary, type OrderStatus } from "@/modules/orders/order.logic";
import { assertAccess, scopeFilter, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";
import { getSettings } from "@/modules/settings/settings.service";
import { Dispatch, DISPATCH_STATUSES, type DispatchStatus } from "./dispatch.model";

const courierInput = z.object({ provider: z.string().trim().max(80).optional(), trackingNumber: z.string().trim().max(80).optional(), trackingUrl: z.string().trim().url().max(300).optional() });

/**
 * Two ways to create a dispatch:
 * - from an order: `orderId` + `items`, which claims those quantities off the order (the original flow);
 * - direct: a party (`customerId` and/or `partyName`) + `packageCount`, with no order behind it.
 */
export const dispatchCreate = z.object({
  orderId: objectId.optional(),
  items: z.array(z.object({ orderItemId: objectId, quantity: z.number().int().min(1).max(10_000_000) })).max(200).optional(),
  customerId: objectId.optional(),
  partyName: z.string().trim().min(2).max(160).optional(),
  packageCount: z.number().int().min(1).max(100_000).optional(),
  courier: courierInput.default({}),
  shippingCharge: z.number().int().min(0).default(0),
  expectedDeliveryDate: z.coerce.date().optional(),
  /** false keeps it as a draft you can edit before submitting */
  submit: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if (v.orderId) {
    if (!v.items?.length) ctx.addIssue({ code: "custom", path: ["items"], message: "Choose at least one item to dispatch" });
    return;
  }
  if (!v.customerId && !v.partyName) ctx.addIssue({ code: "custom", path: ["partyName"], message: "Enter or select the party this goes to" });
  if (!v.packageCount) ctx.addIssue({ code: "custom", path: ["packageCount"], message: "Enter the number of packages" });
});
export const dispatchPatch = z.object({
  customerId: objectId.nullable(),
  partyName: z.string().trim().min(2).max(160),
  packageCount: z.number().int().min(1).max(100_000),
  courier: courierInput, // no default: an update without courier details leaves them alone
  shippingCharge: z.number().int().min(0),
  expectedDeliveryDate: z.coerce.date().nullable(),
}).partial();
export const reasonInput = z.object({ reason: z.string().trim().min(3).max(300) });
export const optionalReason = z.object({ reason: z.string().trim().max(300).optional() });
export const markDispatchedInput = z.object({
  courier: courierInput.optional(),
  shippingCharge: z.number().int().min(0).optional(),
  proofUrls: z.array(z.string().url().max(400)).max(10).optional(),
});
export const markDeliveredInput = z.object({ proofUrls: z.array(z.string().url().max(400)).max(10).optional(), note: z.string().trim().max(300).optional() });

export const dispatchListQuery = listQuery(["createdAt", "dispatchNumber", "dispatchedAt"] as const, "createdAt").extend({
  status: z.enum(DISPATCH_STATUSES).optional(),
  orderId: objectId.optional(),
  customerId: objectId.optional(),
  /** "order" = shipments created off an order, "direct" = entered on the Dispatches page */
  source: z.enum(["order", "direct"]).optional(),
});

type OrderDoc = { _id: Types.ObjectId; status: OrderStatus; assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; orderNumber: string; items: { _id: Types.ObjectId; productId: Types.ObjectId; variantId?: Types.ObjectId | null; productName: string; sku?: string; quantity: number; cancelledQuantity?: number; dispatchReservedQuantity?: number; dispatchedQuantity?: number; deliveredQuantity?: number }[] };

const history = (status: DispatchStatus, by: Types.ObjectId, note?: string) => ({ status, at: new Date(), by, note });

/** Moves the order status to reflect how much has been dispatched / delivered. Inside the caller's transaction. */
async function syncOrderStatus(orderId: Types.ObjectId, actorId: Types.ObjectId, session: ClientSession) {
  const o = await Order.findById(orderId).session(session).lean<OrderDoc>();
  if (!o || ["cancelled", "completed", "on_hold"].includes(o.status)) return;
  const s = fulfillmentSummary(o.items);
  const net = s.orderedQuantity - s.cancelledQuantity;
  let target: OrderStatus | null = null;
  if (net > 0 && s.deliveredQuantity >= net) target = "delivered";
  else if (net > 0 && s.dispatchedQuantity >= net) target = "dispatched";
  else if (s.dispatchedQuantity > 0) target = "partially_dispatched";
  else if (["partially_dispatched", "dispatched"].includes(o.status)) target = "processing";
  if (target && target !== o.status && canTransition(o.status, target))
    await Order.updateOne({ _id: orderId }, { status: target, $push: { statusHistory: { $each: [{ status: target, at: new Date(), by: actorId }], $slice: -100 } } }, { session });
}

const bump = (orderId: Types.ObjectId, itemId: Types.ObjectId, field: "dispatchReservedQuantity" | "dispatchedQuantity" | "deliveredQuantity", by: number, session: ClientSession) =>
  Order.updateOne({ _id: orderId }, { $inc: { [`items.$[i].${field}`]: by } }, { session, arrayFilters: [{ "i._id": itemId }] });

const LIST_FIELDS = "dispatchNumber orderId customerId partyName packageCount status approval courier shippingCharge expectedDeliveryDate dispatchedAt deliveredAt createdAt items";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Dispatch.find({}).select(LIST_FIELDS).lean();

export async function listDispatches(ctx: AuthContext, scope: Scope, q: z.infer<typeof dispatchListQuery>) {
  const filter: Record<string, unknown> = {};
  if (scope !== "all" && scope !== "branch") {
    // Order-based dispatches follow their order's scope; direct ones have no order, so they follow who created them.
    const orderIds = await Order.find(await scopeFilter(ctx, scope)).distinct("_id");
    const mine = await scopeFilter(ctx, scope, { assignedField: "createdBy", ownerField: "createdBy" });
    filter.$or = [{ orderId: { $in: orderIds } }, { orderId: null, ...mine }];
  }
  if (q.status) filter.status = q.status;
  if (q.orderId) filter.orderId = q.orderId;
  if (q.customerId) filter.customerId = q.customerId;
  if (q.source) filter.orderId = q.source === "direct" ? null : { $ne: null };
  const [rows, total] = await Promise.all([
    // One round-trip: the page of dispatches plus their order number and customer (joined after the limit).
    Dispatch.aggregate<RowOf<typeof rowProbe> & { _order?: { orderNumber: string; customerSnapshot?: { name?: string; companyName?: string } } }>([
      { $match: castFilter(Dispatch, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(Order, "orderId", "_order", "orderNumber customerSnapshot.name customerSnapshot.companyName"),
    ]),
    Dispatch.countDocuments(filter),
  ]);
  return {
    rows: rows.map(({ _order: o, ...r }) => ({
      ...r,
      orderNumber: o?.orderNumber,
      // A direct dispatch carries the party name on the dispatch itself; an order-based one reads it off the order.
      customerName: o?.customerSnapshot?.companyName || o?.customerSnapshot?.name || r.partyName,
      totalQuantity: r.items.reduce((a: number, i: { quantity: number }) => a + i.quantity, 0),
    })),
    meta: pageMeta(q, total),
  };
}

type DispatchDoc = { _id: Types.ObjectId; orderId: Types.ObjectId | null; customerId?: Types.ObjectId | null; partyName?: string; packageCount?: number; expectedDeliveryDate?: Date | null; status: DispatchStatus; items: { orderItemId: Types.ObjectId; productId: Types.ObjectId; variantId?: Types.ObjectId | null; quantity: number }[]; approval: { required: boolean; status: string }; createdBy: Types.ObjectId; dispatchNumber: string };

async function loadDispatch(ctx: AuthContext, scope: Scope, id: string) {
  const d = await Dispatch.findById(id).lean<DispatchDoc>();
  if (!d) throw notFound("Dispatch");
  // A direct dispatch has no order to inherit access from, so its creator counts as both owner and assignee.
  if (!d.orderId) {
    await assertAccess(ctx, scope, { assignedTo: d.createdBy, createdBy: d.createdBy });
    return { d, order: null };
  }
  const order = await Order.findById(d.orderId).select("assignedTo createdBy orderNumber").lean<{ assignedTo?: Types.ObjectId; createdBy?: Types.ObjectId; orderNumber: string }>();
  if (!order) throw notFound("Order");
  await assertAccess(ctx, scope, order);
  return { d, order };
}

export async function getDispatch(ctx: AuthContext, scope: Scope, id: string) {
  const { d, order } = await loadDispatch(ctx, scope, id);
  return { ...(await Dispatch.findById(id).lean()), orderNumber: order?.orderNumber, timeline: (d as unknown as { history?: unknown[] }).history };
}

/** Status a new dispatch starts in: a draft stays editable, anything else follows the approval setting. */
function startStatus(submit: boolean, needsApproval: boolean): DispatchStatus {
  return !submit ? "draft" : needsApproval ? "pending_approval" : "approved";
}

function notifyApprovers(ctx: AuthContext, dispatchNumber: string, dispatchId: unknown) {
  notifyLater(() => usersWithPermission("dispatch.dispatch.approve"), { title: "Dispatch awaiting approval", message: `${dispatchNumber} needs your approval`, type: "dispatch.pending_approval", entityType: "Dispatch", entityId: dispatchId as string }, ctx.employeeId);
}

/**
 * A dispatch entered straight on the Dispatches page: a party and a number of packages, nothing claimed off an order.
 * It moves through the same approve / pack / dispatch / deliver steps as an order-based one.
 */
async function createDirectDispatch(ctx: AuthContext, input: z.infer<typeof dispatchCreate>) {
  let partyName = input.partyName;
  let customerId: Types.ObjectId | null = null;
  if (input.customerId) {
    const customer = await Customer.findById(input.customerId).select("name companyName").lean<{ _id: Types.ObjectId; name: string; companyName?: string }>();
    if (!customer) throw notFound("Customer");
    customerId = customer._id;
    partyName ||= customer.companyName || customer.name;
  }
  const needsApproval = (await getSettings()).dispatchApprovalRequired;
  const status = startStatus(input.submit, needsApproval);
  const dispatchNumber = await nextCode("dispatch", "DSP");
  const d = await Dispatch.create({
    dispatchNumber, orderId: null, customerId, partyName, packageCount: input.packageCount, items: [],
    courier: input.courier, shippingCharge: input.shippingCharge, expectedDeliveryDate: input.expectedDeliveryDate,
    approval: { required: needsApproval, status: needsApproval ? "pending" : "not_required" }, status, createdBy: ctx.employeeId,
    history: [history(status, ctx.employeeId, "Entered on the dispatches page")],
  });
  await recordAudit({ actorId: ctx.employeeId, action: "dispatch.create", module: "dispatch", entityType: "Dispatch", entityId: d._id, after: { dispatchNumber, partyName, packageCount: input.packageCount, status, direct: true } });
  if (status === "pending_approval") notifyApprovers(ctx, dispatchNumber, d._id);
  return d.toObject();
}

export async function createDispatch(ctx: AuthContext, scope: Scope, input: z.infer<typeof dispatchCreate>) {
  if (!input.orderId) return createDirectDispatch(ctx, input);
  const orderId = input.orderId;
  await loadScoped(Order, orderId, scope, ctx, "Order");
  const settings = await getSettings();
  const dispatchNumber = await nextCode("dispatch", "DSP");

  const dispatch = await withTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session).lean<OrderDoc>();
    if (!order) throw notFound("Order");
    if (!DISPATCHABLE.includes(order.status)) throw businessRule(`Dispatches cannot be created for an order that is "${order.status}"`);

    // Merge repeated lines, then check each against what is still claimable.
    const wanted = new Map<string, number>();
    for (const i of input.items ?? []) wanted.set(i.orderItemId, (wanted.get(i.orderItemId) ?? 0) + i.quantity);
    const lines = [];
    for (const [itemId, qty] of wanted) {
      const item = order.items.find((x) => String(x._id) === itemId);
      if (!item) throw new AppError("VALIDATION_ERROR", "Item does not belong to this order", [{ field: "items", message: itemId }]);
      const free = claimableQuantity(item);
      if (qty > free) throw new AppError("DISPATCH_QUANTITY_EXCEEDED", `Cannot dispatch ${qty} of "${item.productName}": only ${free} remaining`, { orderItemId: itemId, requested: qty, remaining: free });
      lines.push({ orderItemId: item._id, productId: item.productId, variantId: item.variantId ?? null, productName: item.productName, sku: item.sku, quantity: qty });
    }
    for (const l of lines) await bump(order._id, l.orderItemId, "dispatchReservedQuantity", l.quantity, session); // claim the quantity
    if (order.status === "confirmed") await Order.updateOne({ _id: order._id }, { status: "processing", $push: { statusHistory: { status: "processing", at: new Date(), by: ctx.employeeId } } }, { session });

    const needsApproval = settings.dispatchApprovalRequired;
    const status = startStatus(input.submit, needsApproval);
    const [d] = await Dispatch.create([{
      dispatchNumber, orderId: order._id, items: lines, courier: input.courier, shippingCharge: input.shippingCharge, expectedDeliveryDate: input.expectedDeliveryDate,
      approval: { required: needsApproval, status: needsApproval ? "pending" : "not_required" }, status, createdBy: ctx.employeeId, history: [history(status, ctx.employeeId)],
    }], { session });
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.create", module: "dispatch", entityType: "Dispatch", entityId: d._id, after: { dispatchNumber, orderId: order._id, status, lines: lines.map((l) => ({ item: l.productName, qty: l.quantity })) } }, session);
    return d.toObject();
  });

  if (dispatch.status === "pending_approval") notifyApprovers(ctx, dispatchNumber, dispatch._id);
  return dispatch;
}

export async function updateDispatch(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof dispatchPatch>) {
  const { d } = await loadDispatch(ctx, scope, id);
  if (["delivered", "failed", "cancelled"].includes(d.status)) throw new AppError("INVALID_STATUS_TRANSITION", "A closed dispatch can't be edited");
  const set: Record<string, unknown> = {};
  if (!d.orderId) {
    if (patch.customerId) {
      const customer = await Customer.findById(patch.customerId).select("name companyName").lean<{ _id: Types.ObjectId; name: string; companyName?: string }>();
      if (!customer) throw notFound("Customer");
      set.customerId = customer._id;
      set.partyName = patch.partyName || customer.companyName || customer.name;
    } else if (patch.partyName !== undefined) {
      set.customerId = null;
      set.partyName = patch.partyName;
    } else if (patch.customerId === null) {
      set.customerId = null;
    }
    if (patch.packageCount !== undefined) set.packageCount = patch.packageCount;
  }
  if (patch.courier) set.courier = patch.courier;
  if (patch.shippingCharge !== undefined) set.shippingCharge = patch.shippingCharge;
  const moved = patch.expectedDeliveryDate !== undefined && (patch.expectedDeliveryDate?.getTime() ?? null) !== (d.expectedDeliveryDate?.getTime() ?? null);
  if (patch.expectedDeliveryDate !== undefined) set.expectedDeliveryDate = patch.expectedDeliveryDate;
  if (!Object.keys(set).length) return Dispatch.findById(id).lean();
  // A different deliver-by day is reminded again; saving the same day (the edit form always sends it) is not.
  const res = await Dispatch.findOneAndUpdate({ _id: id, status: d.status }, { $set: set, ...(moved ? { $unset: { reminderSentAt: 1 } } : {}) }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The dispatch changed while you were editing it. Reload and try again.");
  await recordAudit({ actorId: ctx.employeeId, action: "dispatch.update", module: "dispatch", entityType: "Dispatch", entityId: id, before: { partyName: d.partyName, packageCount: d.packageCount }, after: set });
  return res;
}

export async function deleteDispatch(ctx: AuthContext, scope: Scope, id: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  if (d.orderId && ["dispatched", "delivered"].includes(d.status)) {
    throw businessRule("An order dispatch that has already been sent or delivered cannot be deleted. Record delivery failure instead.");
  }
  await withTransaction(async (session) => {
    const r = await Dispatch.deleteOne({ _id: id, status: d.status }, { session });
    if (!r.deletedCount) throw new AppError("TRANSACTION_CONFLICT", "The dispatch changed while you were deleting it. Reload and try again.");
    if (d.orderId && ["draft", "pending_approval", "approved", "packed"].includes(d.status)) await releaseClaim(d, session);
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.delete", module: "dispatch", entityType: "Dispatch", entityId: id, before: { dispatchNumber: d.dispatchNumber, status: d.status, orderId: d.orderId, partyName: d.partyName, packageCount: d.packageCount } }, session);
  });
  return { _id: id };
}

/** Guarded status change: succeeds only if the dispatch is still in `from`. This is what makes execution idempotent. */
async function move(id: string, from: DispatchStatus[], set: Record<string, unknown>, actorId: Types.ObjectId, note: string | undefined, session?: ClientSession) {
  const next = set.status as DispatchStatus;
  const res = await Dispatch.findOneAndUpdate({ _id: id, status: { $in: from } }, { $set: set, $push: { history: history(next, actorId, note) } }, { returnDocument: "after", ...(session ? { session } : {}) }).lean();
  if (!res) throw new AppError("INVALID_STATUS_TRANSITION", `This dispatch is no longer ${from.join(" / ")}. It may have already been processed.`);
  return res;
}

export async function submitForApproval(ctx: AuthContext, scope: Scope, id: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  if (d.status !== "draft") throw new AppError("INVALID_STATUS_TRANSITION", "Only a draft dispatch can be submitted");
  const needs = (await getSettings()).dispatchApprovalRequired;
  const res = await move(id, ["draft"], { status: needs ? "pending_approval" : "approved", "approval.required": needs, "approval.status": needs ? "pending" : "not_required" }, ctx.employeeId, "submitted");
  if (needs) notifyApprovers(ctx, d.dispatchNumber, id);
  return res;
}

export async function approveDispatch(ctx: AuthContext, scope: Scope, id: string, reason?: string) {
  const { d } = await loadDispatch(ctx, scope, id); // scope is evaluated against the dispatch's own order
  const res = await move(id, ["pending_approval"], { status: "approved", "approval.status": "approved", "approval.decidedBy": ctx.employeeId, "approval.decidedAt": new Date(), "approval.reason": reason }, ctx.employeeId, reason);
  await recordAudit({ actorId: ctx.employeeId, action: "dispatch.approve", module: "dispatch", entityType: "Dispatch", entityId: id, reason });
  notifyLater([d.createdBy], { title: "Dispatch approved", message: `${d.dispatchNumber} was approved`, type: "dispatch.approved", entityType: "Dispatch", entityId: id }, ctx.employeeId);
  return res;
}

/** Gives the claimed quantities back to the order. A direct dispatch claimed nothing, so there is nothing to release. */
async function releaseClaim(d: { orderId: Types.ObjectId | null; items: { orderItemId: Types.ObjectId; quantity: number }[] }, session: ClientSession) {
  if (!d.orderId) return;
  for (const i of d.items) await bump(d.orderId, i.orderItemId, "dispatchReservedQuantity", -i.quantity, session);
}

export async function rejectDispatch(ctx: AuthContext, scope: Scope, id: string, reason: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  const res = await withTransaction(async (session) => {
    const r = await move(id, ["pending_approval"], { status: "cancelled", "approval.status": "rejected", "approval.decidedBy": ctx.employeeId, "approval.decidedAt": new Date(), "approval.reason": reason }, ctx.employeeId, reason, session);
    await releaseClaim(d, session);
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.reject", module: "dispatch", entityType: "Dispatch", entityId: id, reason }, session);
    return r;
  });
  notifyLater([d.createdBy], { title: "Dispatch rejected", message: `${d.dispatchNumber} was rejected: ${reason}`, type: "dispatch.rejected", entityType: "Dispatch", entityId: id }, ctx.employeeId);
  return res;
}

export async function cancelDispatch(ctx: AuthContext, scope: Scope, id: string, reason?: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  return withTransaction(async (session) => {
    const r = await move(id, ["draft", "pending_approval", "approved", "packed"], { status: "cancelled" }, ctx.employeeId, reason, session);
    await releaseClaim(d, session);
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.cancel", module: "dispatch", entityType: "Dispatch", entityId: id, reason }, session);
    return r;
  });
}

/** Tells whoever created the dispatch, plus everyone whose role oversees orders. */
const tell = (ctx: AuthContext, d: { _id: unknown; createdBy?: unknown }, title: string, message: string, type: string) =>
  notifyRolesLater(["orders.order.confirm"], [d.createdBy as string], { title, message, type, entityType: "Dispatch", entityId: d._id as string }, ctx.employeeId);

export async function markPacked(ctx: AuthContext, scope: Scope, id: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  if (d.approval.required && d.approval.status !== "approved") throw businessRule("This dispatch needs approval first");
  return move(id, ["approved"], { status: "packed" }, ctx.employeeId, undefined);
}

export async function markDispatched(ctx: AuthContext, scope: Scope, id: string, input: z.infer<typeof markDispatchedInput>) {
  const { d } = await loadDispatch(ctx, scope, id);
  if (d.approval.required && d.approval.status !== "approved") throw businessRule("This dispatch has not been approved");
  return withTransaction(async (session) => {
    // The guarded move happens FIRST: a duplicate request fails here, so a shipment can never be recorded twice.
    const set: Record<string, unknown> = { status: "dispatched", dispatchedAt: new Date() };
    if (input.courier) for (const [k, v] of Object.entries(input.courier)) if (v) set[`courier.${k}`] = v;
    if (input.shippingCharge !== undefined) set.shippingCharge = input.shippingCharge;
    if (input.proofUrls) set.proofUrls = input.proofUrls;
    const res = await move(id, ["packed"], set, ctx.employeeId, undefined, session);
    if (d.orderId) {
      for (const i of d.items) await bump(d.orderId, i.orderItemId, "dispatchedQuantity", i.quantity, session);
      await syncOrderStatus(d.orderId, ctx.employeeId, session);
    }
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.dispatched", module: "dispatch", entityType: "Dispatch", entityId: id, after: { dispatchNumber: d.dispatchNumber } }, session);
    return res;
  }).then(async (res) => { await tell(ctx, d, "Shipment dispatched", `${d.dispatchNumber} has been sent`, "dispatch.dispatched"); return res; });
}

export async function markDelivered(ctx: AuthContext, scope: Scope, id: string, input: z.infer<typeof markDeliveredInput>) {
  const { d } = await loadDispatch(ctx, scope, id);
  return withTransaction(async (session) => {
    const res = await move(id, ["dispatched"], { status: "delivered", deliveredAt: new Date(), ...(input.proofUrls ? { proofUrls: input.proofUrls } : {}) }, ctx.employeeId, input.note, session);
    if (d.orderId) {
      for (const i of d.items) await bump(d.orderId, i.orderItemId, "deliveredQuantity", i.quantity, session);
      await syncOrderStatus(d.orderId, ctx.employeeId, session);
    }
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.delivered", module: "dispatch", entityType: "Dispatch", entityId: id }, session);
    return res;
  }).then(async (res) => { await tell(ctx, d, "Shipment delivered", `${d.dispatchNumber} was delivered to the customer`, "dispatch.delivered"); return res; });
}

/** A shipment that never arrived: the quantity becomes dispatchable again. */
export async function markFailed(ctx: AuthContext, scope: Scope, id: string, reason: string) {
  const { d } = await loadDispatch(ctx, scope, id);
  return withTransaction(async (session) => {
    const res = await move(id, ["dispatched"], { status: "failed", failureReason: reason }, ctx.employeeId, reason, session);
    if (d.orderId) {
      for (const i of d.items) {
        await bump(d.orderId, i.orderItemId, "dispatchedQuantity", -i.quantity, session);
        await bump(d.orderId, i.orderItemId, "dispatchReservedQuantity", -i.quantity, session);
      }
      await syncOrderStatus(d.orderId, ctx.employeeId, session);
    }
    await recordAudit({ actorId: ctx.employeeId, action: "dispatch.failed", module: "dispatch", entityType: "Dispatch", entityId: id, reason }, session);
    return res;
  }).then(async (res) => { await tell(ctx, d, "Delivery failed", `${d.dispatchNumber} could not be delivered: ${reason}`, "dispatch.failed"); return res; });
}

/**
 * Moves a whole order forward by hand (Packed / Dispatched / Delivered) and keeps real dispatch records in step, so the
 * shipment shows up on the Dispatches page. It uses the order's open dispatches and creates one for anything not yet
 * covered. Doing this by hand is the order owner's decision, so it skips the dispatch approval step.
 */
export async function advanceOrderShipment(ctx: AuthContext, scope: Scope, orderId: string, target: "packed" | "dispatched" | "delivered") {
  await loadScoped(Order, orderId, scope, ctx, "Order");
  const dispatchNumber = await nextCode("dispatch", "DSP"); // a number is used only if a new dispatch is needed (a gap is harmless)
  const approved = { required: false, status: "not_required" as const };

  return withTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session).lean<OrderDoc>();
    if (!order) throw notFound("Order");
    const by = ctx.employeeId;
    const open = await Dispatch.find({ orderId: order._id, status: { $in: ["draft", "pending_approval", "approved", "packed", "dispatched"] } }).session(session).lean<{ _id: Types.ObjectId; status: DispatchStatus; items: { orderItemId: Types.ObjectId; quantity: number }[] }[]>();

    // 1. Anything not yet on a dispatch becomes a new one.
    const lines = order.items.filter((i) => claimableQuantity(i) > 0).map((i) => ({ orderItemId: i._id, productId: i.productId, variantId: i.variantId ?? null, productName: i.productName, sku: i.sku, quantity: claimableQuantity(i) }));
    if (!open.length && !lines.length) throw businessRule("There is nothing left on this order to ship.");
    let created: { _id: Types.ObjectId } | null = null;
    if (lines.length) {
      for (const l of lines) await bump(order._id, l.orderItemId, "dispatchReservedQuantity", l.quantity, session);
      const first: DispatchStatus = target === "packed" ? "packed" : "dispatched";
      const [d] = await Dispatch.create([{ dispatchNumber, orderId: order._id, items: lines, approval: approved, status: first, ...(first === "dispatched" ? { dispatchedAt: new Date() } : {}), createdBy: by, history: [history(first, by, "Set from the orders list")] }], { session });
      created = d;
      if (first === "dispatched") for (const l of lines) await bump(order._id, l.orderItemId, "dispatchedQuantity", l.quantity, session);
      await recordAudit({ actorId: by, action: "dispatch.create", module: "dispatch", entityType: "Dispatch", entityId: d._id, after: { dispatchNumber, orderId: order._id, status: first, viaOrderStatus: true } }, session);
    }

    // 2. Open dispatches move up to the target.
    const rank: Record<string, number> = { draft: 0, pending_approval: 0, approved: 1, packed: 2, dispatched: 3 };
    const goal = target === "packed" ? 2 : target === "dispatched" ? 3 : 4;
    for (const d of open) {
      const cur = rank[d.status];
      if (cur >= goal) continue;
      const set: Record<string, unknown> = { status: goal === 2 ? "packed" : goal === 3 ? "dispatched" : "delivered", approval: approved };
      if (goal >= 3 && cur < 3) { set.dispatchedAt = new Date(); for (const i of d.items) await bump(order._id, i.orderItemId, "dispatchedQuantity", i.quantity, session); }
      if (goal === 4) { set.deliveredAt = new Date(); for (const i of d.items) await bump(order._id, i.orderItemId, "deliveredQuantity", i.quantity, session); }
      await Dispatch.updateOne({ _id: d._id }, { $set: set, $push: { history: history(set.status as DispatchStatus, by, "Set from the orders list") } }, { session });
    }
    // A dispatch created in step 1 for "delivered" is created as dispatched, then delivered here.
    if (target === "delivered" && created) {
      const d = await Dispatch.findById(created._id).session(session).lean<{ items: { orderItemId: Types.ObjectId; quantity: number }[] }>();
      for (const i of d!.items) await bump(order._id, i.orderItemId, "deliveredQuantity", i.quantity, session);
      await Dispatch.updateOne({ _id: created._id }, { $set: { status: "delivered", deliveredAt: new Date() }, $push: { history: history("delivered", by, "Set from the orders list") } }, { session });
    }

    // 3. The order follows. "Packed" is its own order status; dispatched/delivered are worked out from the quantities.
    if (target === "packed") {
      if (canTransition(order.status, "ready_for_dispatch"))
        await Order.updateOne({ _id: order._id }, { status: "ready_for_dispatch", $push: { statusHistory: { $each: [{ status: "ready_for_dispatch", at: new Date(), by }], $slice: -100 } } }, { session });
    } else {
      // delivered is only reachable from dispatched, so pass through it when the order is not there yet
      if (target === "delivered" && !["dispatched", "partially_dispatched"].includes(order.status) && canTransition(order.status, "dispatched"))
        await Order.updateOne({ _id: order._id }, { status: "dispatched", $push: { statusHistory: { $each: [{ status: "dispatched", at: new Date(), by }], $slice: -100 } } }, { session });
      await syncOrderStatus(order._id, by, session);
    }
    await recordAudit({ actorId: by, action: "order.status_change", module: "orders", entityType: "Order", entityId: order._id, before: { status: order.status }, after: { status: target === "packed" ? "ready_for_dispatch" : target } }, session);
    return Order.findById(order._id).session(session).lean();
  });
}
