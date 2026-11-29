import mongoose, { Schema, Types } from "mongoose";
import { after } from "next/server";
import { z } from "zod";
import { reverseGeocode } from "@/lib/geocode";
import { AppError, businessRule, forbidden } from "@/lib/errors/app-error";
import { objectId } from "@/lib/api/pagination";
import { recordAudit } from "@/modules/audit/audit.service";
import { Employee } from "@/modules/employees/employee.model";
import type { AuthContext } from "@/modules/permissions/permission.service";

/**
 * Where a check-in / check-out was marked, as reported by the employee's browser (GPS, Wi-Fi or network location).
 * "captured" carries coordinates; every other status says why there are none (permission refused, no signal, ...).
 * It is a record of where the browser said it was, not proof: a person can spoof it, so it supports review, not payroll rules.
 */
const geoSchema = new Schema(
  {
    status: { type: String, enum: ["captured", "denied", "unavailable", "timeout", "unsupported"], required: true },
    lat: Number,
    lng: Number,
    /** Radius of uncertainty in metres, as reported by the browser. */
    accuracyM: Number,
    /** Street address looked up from the coordinates (OpenStreetMap) a moment after saving; absent if the lookup failed. */
    address: String,
  },
  { _id: false },
);

/**
 * One record per employee per day (IST calendar date). The server clock stamps check-in / check-out:
 * the browser never supplies a time for self-service marking, so it cannot be back-dated by the employee.
 * Only an administrator can correct a record, and every correction needs a reason and is audited.
 */
const attendanceSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    /** IST calendar date of the check-in, "YYYY-MM-DD" (sorts and range-queries as plain text). */
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    checkInAt: { type: Date, required: true },
    checkOutAt: Date,
    checkInGeo: geoSchema,
    checkOutGeo: geoSchema,
    /** Whole minutes between check-in and check-out; unset while the session is open. */
    workedMinutes: Number,
    source: { type: String, enum: ["self", "admin"], default: "self" },
    /** Set when an administrator created or changed the record. */
    correction: { by: Schema.Types.ObjectId, at: Date, reason: String, _id: false },
  },
  { timestamps: true },
);
attendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1 });
export const Attendance = mongoose.models.Attendance || mongoose.model("Attendance", attendanceSchema);

const TZ = "Asia/Kolkata";
const HOUR = 3_600_000;
/** "YYYY-MM-DD" in Indian Standard Time. */
export const istDate = (d: Date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000));
const monthRange = (month: string) => ({ $gte: `${month}-01`, $lte: `${month}-31` });
/** A session still open this long after check-in is treated as forgotten, not as a night shift. */
const MAX_OPEN_HOURS = 16;

const monthQ = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");
const dateQ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const meQuery = z.object({ month: monthQ.default(() => istDate().slice(0, 7)) });
export const dailyQuery = z.object({ date: dateQ.default(() => istDate()) });
export const summaryQuery = z.object({ month: monthQ.default(() => istDate().slice(0, 7)) });
export const recordsQuery = z.object({ employeeId: objectId, month: monthQ.default(() => istDate().slice(0, 7)) });
/** Optional body of check-in / check-out: the browser's location, or the reason it could not give one. */
export const geoInput = z
  .object({
    location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1_000_000).optional() }).optional(),
    locationStatus: z.enum(["denied", "unavailable", "timeout", "unsupported"]).optional(),
  })
  .optional();
type GeoInput = z.infer<typeof geoInput>;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const toGeo = (g: GeoInput) =>
  g?.location
    ? { status: "captured" as const, lat: r6(g.location.lat), lng: r6(g.location.lng), accuracyM: g.location.accuracy != null ? Math.round(g.location.accuracy) : undefined }
    : { status: g?.locationStatus ?? ("unavailable" as const) };

export const deleteQuery = z.object({ reason: z.string().trim().min(3, "Give a short reason").max(300) });

export const correctionInput = z.object({
  employeeId: objectId,
  date: dateQ,
  checkInAt: z.coerce.date(),
  checkOutAt: z.coerce.date().nullable().optional(),
  reason: z.string().trim().min(3, "Give a short reason").max(300),
});

type Geo = { status: string; lat?: number; lng?: number; accuracyM?: number; address?: string };
const shape = (r: { _id: unknown; employeeId?: unknown; date: string; checkInAt: Date; checkOutAt?: Date | null; workedMinutes?: number | null; source?: string; correction?: { reason?: string } | null; checkInGeo?: Geo | null; checkOutGeo?: Geo | null }) => ({
  _id: String(r._id),
  employeeId: r.employeeId ? String(r.employeeId) : undefined,
  date: r.date,
  checkInAt: r.checkInAt,
  checkOutAt: r.checkOutAt ?? null,
  workedMinutes: r.workedMinutes ?? null,
  source: r.source ?? "self",
  correctionReason: r.correction?.reason ?? null,
  checkInGeo: r.checkInGeo ?? null,
  checkOutGeo: r.checkOutGeo ?? null,
});

async function assertRequired(ctx: AuthContext) {
  const e = await Employee.findById(ctx.employeeId).select("attendanceRequired").lean<{ attendanceRequired?: boolean }>();
  if (!e?.attendanceRequired) throw forbidden("Attendance is not enabled for your account. Ask your administrator.");
}

/** The signed-in employee's own view: today's session plus the chosen month. */
export async function myAttendance(ctx: AuthContext, q: z.infer<typeof meQuery>) {
  const required = !!ctx.attendanceRequired;
  const now = new Date();
  if (!required) return { required, serverTime: now, today: null, records: [] };
  const [month, open, todays] = await Promise.all([
    Attendance.find({ employeeId: ctx.employeeId, date: monthRange(q.month) }).sort({ date: -1 }).lean(),
    // An open session can belong to yesterday (night shift); it is still "the current session".
    Attendance.findOne({ employeeId: ctx.employeeId, checkOutAt: null, checkInAt: { $gte: new Date(now.getTime() - MAX_OPEN_HOURS * HOUR) } }).lean(),
    Attendance.findOne({ employeeId: ctx.employeeId, date: istDate(now) }).lean(),
  ]);
  const current = open ?? todays;
  return { required, serverTime: now, today: current ? shape(current) : null, records: month.map(shape) };
}

/** After the response is sent: look up the address for a captured location and add it to the record. Never affects attendance itself. */
function fillAddress(id: unknown, field: "checkInGeo" | "checkOutGeo", geo: ReturnType<typeof toGeo>) {
  if (geo.status !== "captured" || geo.lat == null || geo.lng == null) return;
  const { lat, lng } = geo;
  try {
    after(async () => {
      const address = await reverseGeocode(lat, lng);
      if (address) await Attendance.updateOne({ _id: id }, { $set: { [`${field}.address`]: address } }).catch(() => undefined);
    });
  } catch {
    /* outside a request (e.g. a script): skip the lookup */
  }
}

export async function checkIn(ctx: AuthContext, geo?: GeoInput) {
  await assertRequired(ctx);
  const now = new Date();
  const open = await Attendance.exists({ employeeId: ctx.employeeId, checkOutAt: null, checkInAt: { $gte: new Date(now.getTime() - MAX_OPEN_HOURS * HOUR) } });
  if (open) throw businessRule("You are already checked in. Check out first.");
  try {
    const g = toGeo(geo);
    const r = await Attendance.create({ employeeId: ctx.employeeId, date: istDate(now), checkInAt: now, source: "self", checkInGeo: g });
    fillAddress(r._id, "checkInGeo", g);
    return shape(r.toObject());
  } catch (e) {
    // The unique (employee, date) index also stops a double-click or two devices from creating two records.
    if ((e as { code?: number }).code === 11000) throw new AppError("DUPLICATE_RESOURCE", "You have already marked attendance for today.");
    throw e;
  }
}

export async function checkOut(ctx: AuthContext, geo?: GeoInput) {
  await assertRequired(ctx);
  const now = new Date();
  const open = await Attendance.findOne({ employeeId: ctx.employeeId, checkOutAt: null, checkInAt: { $gte: new Date(now.getTime() - MAX_OPEN_HOURS * HOUR) } }).sort({ checkInAt: -1 }).lean<{ _id: Types.ObjectId; checkInAt: Date }>();
  if (!open) throw businessRule("You are not checked in. If you forgot to check in, ask your administrator to add it.");
  // Guarded write: a second click (or second device) can never close the session twice.
  const g = toGeo(geo);
  const r = await Attendance.findOneAndUpdate({ _id: open._id, checkOutAt: null }, { checkOutAt: now, workedMinutes: minutesBetween(open.checkInAt, now), checkOutGeo: g }, { returnDocument: "after" }).lean();
  if (!r) throw new AppError("DUPLICATE_RESOURCE", "You have already checked out.");
  fillAddress(r._id, "checkOutGeo", g);
  return shape(r);
}

/** Admin: who is working today / who has not checked in. Only employees flagged "attendance required" appear. */
export async function dailyBoard(q: z.infer<typeof dailyQuery>) {
  const [employees, records] = await Promise.all([
    Employee.find({ status: "active", attendanceRequired: true }).select("name email").sort({ name: 1 }).lean(),
    Attendance.find({ date: q.date }).lean(),
  ]);
  const by = new Map(records.map((r) => [String(r.employeeId), r]));
  const today = istDate();
  const rows = employees.map((e) => {
    const r = by.get(String(e._id));
    const state = !r ? (q.date < today ? "absent" : "not_checked_in") : r.checkOutAt ? "completed" : q.date < today ? "missing_checkout" : "working";
    return { employeeId: String(e._id), name: e.name, email: e.email, state, record: r ? shape(r) : null };
  });
  // Employees whose flag was switched off later still keep their records visible for that day.
  const known = new Set(employees.map((e) => String(e._id)));
  const extra = records.filter((r) => !known.has(String(r.employeeId)));
  if (extra.length) {
    const ex = await Employee.find({ _id: { $in: extra.map((r) => r.employeeId) } }).select("name email").lean();
    const nm = new Map(ex.map((e) => [String(e._id), e]));
    for (const r of extra) rows.push({ employeeId: String(r.employeeId), name: nm.get(String(r.employeeId))?.name ?? "Former employee", email: nm.get(String(r.employeeId))?.email ?? "", state: r.checkOutAt ? "completed" : q.date < today ? "missing_checkout" : "working", record: shape(r) });
  }
  const count = (s: string) => rows.filter((r) => r.state === s).length;
  return { date: q.date, totals: { required: employees.length, present: rows.filter((r) => r.record).length, working: count("working"), absent: count("absent") + count("not_checked_in"), missingCheckout: count("missing_checkout") }, rows };
}

/** Admin: one row per employee for a month, the numbers payroll needs. */
export async function monthlySummary(q: z.infer<typeof summaryQuery>) {
  const today = istDate();
  const agg = await Attendance.aggregate<{ _id: Types.ObjectId; days: number; minutes: number; missing: number }>([
    { $match: { date: monthRange(q.month) } },
    { $group: { _id: "$employeeId", days: { $sum: 1 }, minutes: { $sum: { $ifNull: ["$workedMinutes", 0] } }, missing: { $sum: { $cond: [{ $and: [{ $eq: [{ $ifNull: ["$checkOutAt", null] }, null] }, { $lt: ["$date", today] }] }, 1, 0] } } } },
  ]);
  const by = new Map(agg.map((a) => [String(a._id), a]));
  const employees = await Employee.find({ $or: [{ attendanceRequired: true, status: "active" }, { _id: { $in: agg.map((a) => a._id) } }] }).select("name email attendanceRequired").sort({ name: 1 }).lean();
  const [y, m] = q.month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const rows = employees.map((e) => {
    const a = by.get(String(e._id));
    return { employeeId: String(e._id), name: e.name, email: e.email, daysPresent: a?.days ?? 0, totalMinutes: a?.minutes ?? 0, avgMinutesPerDay: a && a.days ? Math.round(a.minutes / a.days) : 0, missingCheckouts: a?.missing ?? 0 };
  });
  return {
    month: q.month,
    daysInMonth,
    note: "Days present counts every day with a check-in. Hours count only completed check-in/check-out pairs; a day with no check-out adds a day but zero hours until an administrator corrects it.",
    rows,
  };
}

export async function employeeMonth(q: z.infer<typeof recordsQuery>) {
  const [emp, records] = await Promise.all([
    Employee.findById(q.employeeId).select("name email").lean(),
    Attendance.find({ employeeId: q.employeeId, date: monthRange(q.month) }).sort({ date: 1 }).lean(),
  ]);
  return { employee: emp ? { _id: String(emp._id), name: emp.name, email: emp.email } : null, month: q.month, records: records.map(shape) };
}

/** Admin: add a missing day or fix times. Upserts the (employee, date) record. */
export async function correctAttendance(ctx: AuthContext, input: z.infer<typeof correctionInput>) {
  const emp = await Employee.findById(input.employeeId).select("_id").lean();
  if (!emp) throw new AppError("RESOURCE_NOT_FOUND", "Employee not found");
  const now = Date.now();
  const { checkInAt, checkOutAt } = input;
  if (istDate(checkInAt) !== input.date) throw businessRule("The check-in time must fall on the selected date (Indian time).");
  if (checkInAt.getTime() > now + 5 * 60_000 || (checkOutAt && checkOutAt.getTime() > now + 5 * 60_000)) throw businessRule("Attendance cannot be in the future.");
  if (checkOutAt && checkOutAt <= checkInAt) throw businessRule("Check-out must be after check-in.");
  if (checkOutAt && checkOutAt.getTime() - checkInAt.getTime() > 24 * HOUR) throw businessRule("A single session cannot be longer than 24 hours.");

  const before = await Attendance.findOne({ employeeId: input.employeeId, date: input.date }).lean();
  const set = { checkInAt, source: "admin", correction: { by: ctx.employeeId, at: new Date(), reason: input.reason } };
  const doc = await Attendance.findOneAndUpdate(
    { employeeId: input.employeeId, date: input.date },
    checkOutAt ? { $set: { ...set, checkOutAt, workedMinutes: minutesBetween(checkInAt, checkOutAt) } } : { $set: set, $unset: { checkOutAt: 1, workedMinutes: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();
  await recordAudit({ actorId: ctx.employeeId, action: before ? "attendance.correct" : "attendance.add", module: "attendance", entityType: "Attendance", entityId: doc!._id, before: before ? shape(before) : undefined, after: shape(doc!), reason: input.reason });
  return shape(doc!);
}

/** Admin: remove one day's record (for example one entered by mistake). Needs a reason; the audit log keeps what was removed. */
export async function deleteAttendance(ctx: AuthContext, id: string, reason: string) {
  const doc = await Attendance.findById(id).lean();
  if (!doc) throw new AppError("RESOURCE_NOT_FOUND", "Attendance record not found");
  await Attendance.deleteOne({ _id: id });
  await recordAudit({ actorId: ctx.employeeId, action: "attendance.delete", module: "attendance", entityType: "Attendance", entityId: id, before: shape(doc), after: { deleted: true }, reason });
  return { _id: String(id) };
}
