import { after } from "next/server";
import { z } from "zod";
import { Types } from "mongoose";
import { AppError, forbidden, notFound } from "@/lib/errors/app-error";
import { listQuery, objectId, pageMeta, prefixRegex, sortSpec } from "@/lib/api/pagination";
import { withTransaction } from "@/lib/database/mongo";
import { castFilter, lookupOne, pick, type RowOf } from "@/lib/database/lookup";
import { nextCode } from "@/modules/counters/counter.model";
import { recordAudit } from "@/modules/audit/audit.service";
import { Customer } from "@/modules/customers/customer.model";
import { Employee } from "@/modules/employees/employee.model";
import { notifyLater } from "@/modules/notifications/notification.service";
import { scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { loadScoped } from "@/modules/permissions/scoped";
import type { Scope } from "@/config/permissions";
import { LEAD_SOURCES } from "@/config/lead-sources";
import { assertAccess } from "@/modules/permissions/permission.service";
import { Quotation } from "@/modules/quotations/quotation.model";
import { DigitalSampleRequest } from "@/modules/digital-samples/digital-sample.service";
import { Enquiry, FollowUp, ENQUIRY_STATUSES, type EnquiryStatus } from "./enquiry.model";
import { assertEnquiryTransition } from "./enquiry.logic";

export const enquiryCreate = z.object({
  customerId: objectId,
  source: z.enum(LEAD_SOURCES).default("phone"),
  sourceDetail: z.string().trim().max(100).optional(),
  enquiryType: z.enum(["B2B", "B2C"]).optional(),
  requirements: z
    .object({
      description: z.string().trim().max(2000).optional(),
      products: z.array(objectId).max(50).optional(),
      estimatedQuantity: z.number().int().min(1).optional(),
      expectedBudget: z.number().int().min(0).optional(),
    })
    .default({}),
  assignedTo: objectId.optional(),
  nextFollowUpAt: z.coerce.date().optional(),
});

export const enquiryPatch = z.object({
  source: z.enum(LEAD_SOURCES),
  sourceDetail: z.string().trim().max(100).nullable(),
  requirements: enquiryCreate.shape.requirements.unwrap(), // no default: an edit without requirements leaves them alone
  nextFollowUpAt: z.coerce.date().nullable(),
}).partial();

export const enquiryListQuery = listQuery(["createdAt", "enquiryNumber", "nextFollowUpAt"] as const, "createdAt").extend({
  status: z.enum(ENQUIRY_STATUSES).optional(),
  customerId: objectId.optional(),
  assignedTo: objectId.optional(),
  enquiryType: z.enum(["B2B", "B2C"]).optional(),
});

const LIST_FIELDS = "enquiryNumber customerId source sourceDetail enquiryType assignedTo status nextFollowUpAt createdAt";
/** Type-only: the row shape the list returns, so aggregate() results keep the type the pages already use. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- referenced only through `typeof`
const rowProbe = () => Enquiry.find({}).select(LIST_FIELDS).lean();

export async function listEnquiries(ctx: AuthContext, scope: Scope, q: z.infer<typeof enquiryListQuery>) {
  const filter: Record<string, unknown> = { ...(await scopeFilter(ctx, scope)) };
  for (const k of ["status", "customerId", "assignedTo", "enquiryType"] as const) if (q[k]) filter[k] = q[k];
  if (q.search) filter.$and = [{ $or: [{ enquiryNumber: prefixRegex(q.search) }] }];
  // One round-trip: the page of enquiries plus the customer and assignee names (joined after the limit).
  const [rows, total] = await Promise.all([
    Enquiry.aggregate<RowOf<typeof rowProbe> & { _customer?: { name: string; companyName?: string }; _assignee?: { name: string } }>([
      { $match: castFilter(Enquiry, filter) },
      { $sort: sortSpec(q) },
      { $skip: (q.page - 1) * q.limit },
      { $limit: q.limit },
      { $project: pick(LIST_FIELDS) },
      ...lookupOne(Customer, "customerId", "_customer", "name companyName"),
      ...lookupOne(Employee, "assignedTo", "_assignee", "name"),
    ]),
    Enquiry.countDocuments(filter),
  ]);
  return { rows: rows.map(({ _customer, _assignee, ...r }) => ({ ...r, customerName: _customer?.companyName || _customer?.name, assignedToName: _assignee?.name })), meta: pageMeta(q, total) };
}

export async function getEnquiry(ctx: AuthContext, scope: Scope, id: string) {
  const e = await loadScoped<{ customerId: Types.ObjectId; assignedTo: Types.ObjectId }>(Enquiry, id, scope, ctx, "Enquiry");
  const [customer, assignee, followUps] = await Promise.all([
    Customer.findById(e.customerId).select("name companyName customerCode mobile customerType").lean(),
    Employee.findById(e.assignedTo).select("name").lean(),
    FollowUp.find({ enquiryId: id }).sort({ scheduledAt: -1 }).limit(20).lean(),
  ]);
  return { ...e, customer, assignedToName: assignee?.name, followUps };
}

async function assertCanAssign(ctx: AuthContext, assignee: string | undefined) {
  if (!assignee || assignee === String(ctx.employeeId)) return ctx.employeeId;
  if (!(await scopeFor(ctx, "enquiries.enquiry.assign"))) throw forbidden("You cannot assign enquiries to other employees");
  if (!(await Employee.exists({ _id: assignee, status: "active" }))) throw new AppError("VALIDATION_ERROR", "Assignee not found or inactive");
  return new Types.ObjectId(assignee);
}

export async function createEnquiry(ctx: AuthContext, input: z.infer<typeof enquiryCreate>) {
  const custScope = await scopeFor(ctx, "customers.customer.read");
  if (!custScope) throw forbidden();
  // Independent lookups run together: each one is a database round trip, and they used to run one after another.
  const [customer, assignedTo] = await Promise.all([
    Customer.findById(input.customerId).select("customerType status assignedTo createdBy").lean(),
    assertCanAssign(ctx, input.assignedTo),
  ]);
  if (!customer) throw notFound("Customer");
  await assertAccess(ctx, custScope, customer);
  if (customer.status === "blocked") throw new AppError("BUSINESS_RULE_VIOLATION", "This customer is blocked");
  if (input.enquiryType && input.enquiryType !== customer.customerType)
    throw new AppError("VALIDATION_ERROR", `Enquiry type must match the customer type (${customer.customerType})`, [{ field: "enquiryType", message: "Does not match customer" }]);

  const enquiryNumber = await nextCode("enquiry", "ENQ");
  const doc = { ...input, sourceDetail: input.source === "other" ? input.sourceDetail || undefined : undefined, enquiryType: customer.customerType, enquiryNumber, assignedTo, createdBy: ctx.employeeId, status: "new" };
  // The enquiry and its first follow-up must appear together, so that case keeps a transaction. A plain enquiry is a single insert.
  const enquiry = input.nextFollowUpAt
    ? await withTransaction(async (session) => {
        const [e] = await Enquiry.create([doc], { session });
        await FollowUp.create([{ customerId: input.customerId, enquiryId: e._id, assignedTo, createdBy: ctx.employeeId, scheduledAt: input.nextFollowUpAt }], { session });
        return e.toObject();
      })
    : (await Enquiry.create(doc)).toObject();
  // Bookkeeping that nobody waits for: runs after the response has gone out.
  after(() => Promise.all([
    Customer.updateOne({ _id: input.customerId }, { lastInteractionAt: new Date() }),
    recordAudit({ actorId: ctx.employeeId, action: "enquiry.create", module: "enquiries", entityType: "Enquiry", entityId: enquiry._id, after: { enquiryNumber, customerId: input.customerId, assignedTo } }),
  ]).catch((e) => console.error("[enquiry.create]", e)));
  notifyLater([assignedTo], { title: "New enquiry assigned", message: `${enquiryNumber} was assigned to you`, type: "enquiry.assigned", entityType: "Enquiry", entityId: enquiry._id }, ctx.employeeId);
  return enquiry;
}

export async function updateEnquiry(ctx: AuthContext, scope: Scope, id: string, patch: z.infer<typeof enquiryPatch>) {
  const e = await Enquiry.findById(id);
  if (!e) throw notFound("Enquiry");
  await assertAccess(ctx, scope, e);
  if (["converted", "lost"].includes(e.status)) throw new AppError("BUSINESS_RULE_VIOLATION", `A ${e.status} enquiry can no longer be edited`);
  const before = e.toObject();
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) e.set(k, v === null ? undefined : v);
  if (e.source !== "other") e.sourceDetail = undefined; // the platform name only belongs to "Other"
  await e.save();
  await recordAudit({ actorId: ctx.employeeId, action: "enquiry.update", module: "enquiries", entityType: "Enquiry", entityId: e._id, before, after: e.toObject() });
  return e.toObject();
}

export async function assignEnquiry(ctx: AuthContext, scope: Scope, id: string, assigneeId: string) {
  const e = await Enquiry.findById(id);
  if (!e) throw notFound("Enquiry");
  await assertAccess(ctx, scope, e);
  const assignedTo = await assertCanAssign(ctx, assigneeId);
  const before = String(e.assignedTo);
  e.assignedTo = assignedTo;
  await e.save();
  await FollowUp.updateMany({ enquiryId: e._id, status: "pending" }, { assignedTo });
  await recordAudit({ actorId: ctx.employeeId, action: "enquiry.assign", module: "enquiries", entityType: "Enquiry", entityId: e._id, before: { assignedTo: before }, after: { assignedTo: String(assignedTo) } });
  notifyLater([assignedTo], { title: "Enquiry assigned to you", message: `${e.enquiryNumber} was assigned to you`, type: "enquiry.assigned", entityType: "Enquiry", entityId: e._id }, ctx.employeeId);
  return e.toObject();
}

/**
 * Deletes an enquiry entered by mistake, together with its follow-ups.
 * Refused once it has a quotation or sample request: those belong to the sales history and would lose their origin.
 */
export async function deleteEnquiry(ctx: AuthContext, scope: Scope, id: string) {
  const e = await loadScoped<{ enquiryNumber: string; customerId: Types.ObjectId; status: string }>(Enquiry, id, scope, ctx, "Enquiry");
  const [quotations, samples] = await Promise.all([Quotation.countDocuments({ enquiryId: id }), DigitalSampleRequest.countDocuments({ enquiryId: id })]);
  if (quotations || samples)
    throw new AppError("BUSINESS_RULE_VIOLATION", `${e.enquiryNumber} already has ${quotations ? `${quotations} quotation(s)` : ""}${quotations && samples ? " and " : ""}${samples ? `${samples} sample request(s)` : ""}, so it cannot be deleted. Mark it Lost instead.`);
  await withTransaction(async (session) => {
    await FollowUp.deleteMany({ enquiryId: id }, { session });
    await Enquiry.deleteOne({ _id: id }, { session });
    await recordAudit({ actorId: ctx.employeeId, action: "enquiry.delete", module: "enquiries", entityType: "Enquiry", entityId: id, before: { enquiryNumber: e.enquiryNumber, customerId: e.customerId, status: e.status } }, session);
  });
}

/** Guarded, atomic status change: the update only applies if the status is still what we validated against. */
export async function changeEnquiryStatus(ctx: AuthContext, scope: Scope, id: string, to: EnquiryStatus, extra: { lostReason?: string } = {}) {
  const e = await loadScoped<{ status: EnquiryStatus }>(Enquiry, id, scope, ctx, "Enquiry");
  assertEnquiryTransition(e.status, to);
  if (to === "lost" && !extra.lostReason) throw new AppError("VALIDATION_ERROR", "A reason is required when marking an enquiry as lost", [{ field: "lostReason", message: "Required" }]);
  const res = await Enquiry.findOneAndUpdate({ _id: id, status: e.status }, { status: to, ...(to === "lost" ? { lostReason: extra.lostReason } : {}) }, { returnDocument: "after" }).lean();
  if (!res) throw new AppError("TRANSACTION_CONFLICT", "The enquiry changed while you were editing it. Reload and try again.");
  if (to === "lost" || to === "converted") await FollowUp.updateMany({ enquiryId: id, status: "pending" }, { status: "cancelled" });
  await recordAudit({ actorId: ctx.employeeId, action: `enquiry.status.${to}`, module: "enquiries", entityType: "Enquiry", entityId: id, before: { status: e.status }, after: { status: to }, reason: extra.lostReason });
  return res;
}

/** System-driven transition (e.g. quotation sent). Silently ignores states where it no longer applies. */
export async function advanceEnquiry(enquiryId: Types.ObjectId | string | undefined | null, to: EnquiryStatus) {
  if (!enquiryId) return;
  const e = await Enquiry.findById(enquiryId).select("status").lean<{ status: EnquiryStatus }>();
  if (!e || e.status === to) return;
  try {
    assertEnquiryTransition(e.status, to);
  } catch {
    return;
  }
  await Enquiry.updateOne({ _id: enquiryId, status: e.status }, { status: to });
}
