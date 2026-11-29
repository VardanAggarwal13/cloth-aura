/** Pure order rules: lifecycle transitions and quantity arithmetic. No I/O. */
import { AppError } from "@/lib/errors/app-error";

export const ORDER_STATUSES = [
  "draft",
  "pending_confirmation",
  "confirmed",
  "processing",
  "ready_for_dispatch",
  "partially_dispatched",
  "dispatched",
  "delivered",
  "completed",
  "on_hold",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Explicit lifecycle. Anything not listed is rejected: statuses are never set freely from the client. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ["pending_confirmation", "confirmed", "cancelled"],
  pending_confirmation: ["confirmed", "cancelled", "on_hold"],
  confirmed: ["processing", "ready_for_dispatch", "partially_dispatched", "dispatched", "on_hold", "cancelled"],
  processing: ["ready_for_dispatch", "partially_dispatched", "dispatched", "on_hold", "cancelled"],
  ready_for_dispatch: ["partially_dispatched", "dispatched", "on_hold", "cancelled"],
  partially_dispatched: ["processing", "dispatched", "delivered", "on_hold"],
  dispatched: ["partially_dispatched", "processing", "delivered"],
  delivered: ["completed", "partially_dispatched"],
  completed: [],
  on_hold: [], // resume returns to the status held in `previousStatus`
  cancelled: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => TRANSITIONS[from]?.includes(to) ?? false;

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (!canTransition(from, to)) throw new AppError("INVALID_STATUS_TRANSITION", `An order cannot move from "${from}" to "${to}"`);
}

/** Statuses in which dispatches may be created. */
export const DISPATCHABLE: OrderStatus[] = ["confirmed", "processing", "ready_for_dispatch", "partially_dispatched"];
/** Statuses in which an order may still be cancelled (nothing dispatched yet; checked separately). */
export const CANCELLABLE: OrderStatus[] = ["draft", "pending_confirmation", "confirmed", "processing", "ready_for_dispatch", "on_hold"];

export interface QtyLine {
  quantity: number;
  cancelledQuantity?: number;
  /** claimed by non-terminal or completed dispatches */
  dispatchReservedQuantity?: number;
  dispatchedQuantity?: number;
  deliveredQuantity?: number;
}

/** Quantity that can still be put on a NEW dispatch. */
export const claimableQuantity = (l: QtyLine) =>
  Math.max(0, l.quantity - (l.cancelledQuantity ?? 0) - (l.dispatchReservedQuantity ?? 0));

/** Spec: Pending = Confirmed - Cancelled - Successfully Dispatched. */
export const pendingDispatchQuantity = (l: QtyLine) =>
  Math.max(0, l.quantity - (l.cancelledQuantity ?? 0) - (l.dispatchedQuantity ?? 0));

export function fulfillmentSummary(lines: QtyLine[]) {
  const s = lines.reduce(
    (a, l) => ({
      orderedQuantity: a.orderedQuantity + l.quantity,
      cancelledQuantity: a.cancelledQuantity + (l.cancelledQuantity ?? 0),
      dispatchedQuantity: a.dispatchedQuantity + (l.dispatchedQuantity ?? 0),
      deliveredQuantity: a.deliveredQuantity + (l.deliveredQuantity ?? 0),
      pendingDispatchQuantity: a.pendingDispatchQuantity + pendingDispatchQuantity(l),
    }),
    { orderedQuantity: 0, cancelledQuantity: 0, dispatchedQuantity: 0, deliveredQuantity: 0, pendingDispatchQuantity: 0 },
  );
  return s;
}
