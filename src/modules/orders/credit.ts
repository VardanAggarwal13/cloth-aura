import { Types, type ClientSession } from "mongoose";
import { AppError } from "@/lib/errors/app-error";
import { Customer } from "@/modules/customers/customer.model";
import { getSettings } from "@/modules/settings/settings.service";
import { Order } from "./order.model";

/** What a customer still owes across their confirmed orders (order outstanding = order total minus payments received). */
export async function outstandingForCustomer(customerId: Types.ObjectId | string, session?: ClientSession): Promise<number> {
  const [r] = await Order.aggregate<{ total: number }>([
    { $match: { customerId: new Types.ObjectId(String(customerId)), status: { $nin: ["draft", "pending_confirmation", "cancelled"] } } },
    { $group: { _id: null, total: { $sum: "$outstandingAmount" } } },
  ]).session(session ?? null);
  return r?.total ?? 0;
}

/** Credit control: only enforced when enabled globally AND for the customer (ADR-04). */
export async function assertWithinCredit(customerId: Types.ObjectId | string, orderTotal: number, session?: ClientSession) {
  const settings = await getSettings();
  if (!settings.creditEnabled) return;
  const c = await Customer.findById(customerId).select("creditSettings name").session(session ?? null).lean<{ creditSettings?: { creditEnabled?: boolean; creditLimit?: number | null }; name: string }>();
  if (!c?.creditSettings?.creditEnabled || c.creditSettings.creditLimit == null) return;
  const outstanding = await outstandingForCustomer(customerId, session);
  if (outstanding + orderTotal > c.creditSettings.creditLimit)
    throw new AppError("CREDIT_LIMIT_EXCEEDED", `Credit limit exceeded: outstanding ₹${(outstanding / 100).toFixed(2)} + this order ₹${(orderTotal / 100).toFixed(2)} is above the limit of ₹${(c.creditSettings.creditLimit / 100).toFixed(2)}`, { outstanding, orderTotal, creditLimit: c.creditSettings.creditLimit });
}
