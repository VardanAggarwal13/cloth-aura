import type { Types } from "mongoose";
import { AppError, businessRule, forbidden, notFound } from "@/lib/errors/app-error";
import { withTransaction } from "@/lib/database/mongo";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { containsRegex, pageMeta, prefixRegex, sortSpec } from "@/lib/api/pagination";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { Employee } from "@/modules/employees/employee.model";
import {
  assertAccess,
  scopeFilter,
  scopeFor,
  type AuthContext,
} from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";
import { Customer } from "./customer.model";
import type { CustomerCreate, CustomerListQuery, CustomerPatch } from "./customer.schema";

const LIST_FIELDS = "customerCode name companyName customerType mobile alternateMobile email status assignedTo lastInteractionAt createdAt";
/** Type-only: the row shape the list returns, so aggregate() results keep the type the pages already use. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Customer.find({}).select(LIST_FIELDS).lean();

export async function listCustomers(ctx: AuthContext, scope: Scope, q: CustomerListQuery) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  if (q.customerType) filter.customerType = q.customerType;
  if (q.status) filter.status = q.status;
  if (q.assignedTo) filter.assignedTo = q.assignedTo;
  if (q.search) {
    // Typed while someone is on the phone, so match any part of the name, business or email, and any digits of either number.
    const text = containsRegex(q.search);
    const digits = q.search.replace(/[\s-]/g, "").replace(/^(\+91|0091)(?=\d{10}$)/, "");
    const searchOr: Record<string, unknown>[] = [{ name: text }, { companyName: text }, { email: text }, { customerCode: prefixRegex(q.search) }];
    if (/^\d{3,}$/.test(digits)) searchOr.push({ mobile: containsRegex(digits) }, { alternateMobile: containsRegex(digits) });
    // AND with scope's own $or, never overwrite it
    filter.$and = [{ $or: searchOr }];
  }

  // One round-trip: the page of customers AND their assignee names (joined after the limit, so only ~20 lookups).
  const [rows, total] = await Promise.all([
    Customer.aggregate<RowOf<typeof rowProbe> & { _assignee?: { name: string } }>([
      { $match: castFilter(Customer, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"),
    ]),
    Customer.countDocuments(filter),
  ]);
  return {
    rows: rows.map(({ _assignee, ...r }) => ({ ...r, assignedToName: _assignee?.name })),
    meta: pageMeta(q, total),
  };
}

export async function getCustomer(ctx: AuthContext, scope: Scope, id: string) {
  const customer = await Customer.findById(id).lean();
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);
  const assignee = customer.assignedTo ? await Employee.findById(customer.assignedTo).select("name").lean<{ name: string }>() : null;
  return { ...customer, assignedToName: assignee?.name };
}

/** Potential duplicates: same mobile (either number) or same GSTIN. Phone sharing is legitimate, so this warns rather than blocks. */
async function findDuplicates(input: { mobile: string; alternateMobile?: string | null; gstNumber?: string | null }, excludeId?: string) {
  const or: Record<string, unknown>[] = [{ mobile: input.mobile }, { alternateMobile: input.mobile }];
  if (input.alternateMobile) or.push({ mobile: input.alternateMobile });
  if (input.gstNumber) or.push({ gstNumber: input.gstNumber });
  return Customer.find({ $or: or, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
    .select("customerCode name companyName mobile gstNumber customerType")
    .limit(5)
    .lean();
}

async function resolveAssignee(ctx: AuthContext, requested: string | null | undefined, current?: Types.ObjectId) {
  if (requested === undefined) return current ?? ctx.employeeId;
  if (requested === null) return undefined;
  if (String(requested) !== String(current ?? ctx.employeeId)) {
    // Assigning to someone else needs the dedicated reassign permission.
    if (!(await scopeFor(ctx, "customers.customer.assign"))) throw forbidden("You cannot assign customers to other employees");
    if (!(await Employee.exists({ _id: requested, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
  }
  return requested;
}

export async function createCustomer(ctx: AuthContext, input: CustomerCreate) {
  const { allowDuplicate, ...data } = input;
  if (!allowDuplicate) {
    const dupes = await findDuplicates(data);
    if (dupes.length)
      throw new AppError("DUPLICATE_RESOURCE", "Possible duplicate customer found. Review the matches or confirm to create anyway.", { matches: dupes });
  }
  const assignedTo = await resolveAssignee(ctx, data.assignedTo, undefined);
  const customerCode = await nextCode("customer", "CUS");
  const customer = await Customer.create({ ...data, assignedTo, customerCode, createdBy: ctx.employeeId });
  await recordAudit({ actorId: ctx.employeeId, action: "customer.create", module: "customers", entityType: "Customer", entityId: customer._id, after: { customerCode, name: data.name, customerType: data.customerType }, ipAddress: ctx.ip });
  return customer.toObject();
}

export async function updateCustomer(ctx: AuthContext, scope: Scope, id: string, patch: CustomerPatch) {
  const customer = await Customer.findById(id);
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);
  const before = customer.toObject();

  if ((patch.customerType ?? before.customerType) === "B2B" && !(patch.companyName === undefined ? before.companyName : patch.companyName))
    throw new AppError("VALIDATION_ERROR", "Business name is required for B2B customers", [{ field: "companyName", message: "Required for B2B" }]);

  const { assignedTo, ...rest } = patch;
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined) continue;
    customer.set(k, v === null ? undefined : v);
  }
  if (assignedTo !== undefined) customer.assignedTo = (await resolveAssignee(ctx, assignedTo, before.assignedTo)) as Types.ObjectId | undefined;
  await customer.save();

  await recordAudit({ actorId: ctx.employeeId, action: assignedTo !== undefined && String(assignedTo) !== String(before.assignedTo) ? "customer.reassign" : "customer.update", module: "customers", entityType: "Customer", entityId: customer._id, before, after: customer.toObject(), ipAddress: ctx.ip });
  return customer.toObject();
}

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/**
 * Permanently deletes a customer.
 * Refused when the customer has orders, quotations or payments: those are business and money records that must not
 * lose their customer (the caller is told to mark the customer Inactive instead).
 * Otherwise the customer's lightweight activity (follow-ups, enquiries, sample requests, negotiated prices, tasks)
 * is removed with them, all-or-nothing, and the deletion is audited.
 */
export async function deleteCustomer(ctx: AuthContext, scope: Scope, id: string) {
  const customer = await Customer.findById(id);
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, scope, customer);

  // Loaded here (not at the top) so this module never forms an import cycle with the modules that depend on it.
  const [{ Order }, { Quotation }, { Payment }, { Enquiry, FollowUp }, { DigitalSampleRequest, DigitalShareEvent }, { Task }] = await Promise.all([
    import("@/modules/orders/order.model"),
    import("@/modules/quotations/quotation.model"),
    import("@/modules/payments/payment.model"),
    import("@/modules/enquiries/enquiry.model"),
    import("@/modules/digital-samples/digital-sample.service"),
    import("@/modules/tasks/task.service"),
  ]);

  const cid = customer._id;
  const [orders, quotations, payments] = await Promise.all([Order.countDocuments({ customerId: cid }), Quotation.countDocuments({ customerId: cid }), Payment.countDocuments({ customerId: cid })]);
  if (orders || quotations || payments) {
    const parts = [orders && plural(orders, "order"), quotations && plural(quotations, "quotation"), payments && plural(payments, "payment")].filter(Boolean) as string[];
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
    throw businessRule(`This customer has ${list} on record, so deleting them would erase your business history. Mark the customer as Inactive instead.`, { orders, quotations, payments, canDeactivate: true });
  }

  const removed = await withTransaction(async (session) => {
    const del = async (m: { deleteMany: (f: object, o: object) => Promise<{ deletedCount?: number }> }, filter: object) => (await m.deleteMany(filter, { session })).deletedCount ?? 0;
    const r = {
      followUps: await del(FollowUp, { customerId: cid }),
      enquiries: await del(Enquiry, { customerId: cid }),
      sampleRequests: await del(DigitalSampleRequest, { customerId: cid }),
      shareEvents: await del(DigitalShareEvent, { customerId: cid }),
      tasks: await del(Task, { relatedEntityType: "Customer", relatedEntityId: cid }),
    };
    await Customer.deleteOne({ _id: cid }, { session });
    await recordAudit({ actorId: ctx.employeeId, action: "customer.delete", module: "customers", entityType: "Customer", entityId: cid, before: { customerCode: customer.customerCode, name: customer.name, companyName: customer.companyName, customerType: customer.customerType, mobile: customer.mobile }, after: { deleted: true, removed: r }, ipAddress: ctx.ip }, session);
    return r;
  });
  return { _id: String(cid), customerCode: customer.customerCode, removed };
}
