import mongoose, { Schema } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/database/mongo";
import { recordAudit } from "@/modules/audit/audit.service";
import type { AuthContext } from "@/modules/permissions/permission.service";

export const settingsSchema = z.object({
  /** When true, dispatches cannot be finalized until an authorized employee approves them. */
  dispatchApprovalRequired: z.boolean(),
  /** Credit control is disabled initially (decision ADR-04). */
  creditEnabled: z.boolean(),
  /** MOQ is only enforced where an MOQ is configured (ADR-03). */
  moqEnforcement: z.boolean(),
  defaultCurrency: z.string().length(3),
  businessTimezone: z.string().min(1),
  businessName: z.string().max(120),
  /** Seller state, used to choose CGST+SGST vs IGST. Validate GST treatment with your accountant. */
  businessState: z.string().max(60),
  businessGstin: z.string().max(15),
  businessAddress: z.string().max(300),
  /** Printed on quotations so the customer can reach and pay you. */
  businessPhone: z.string().max(30),
  businessEmail: z.string().max(100),
  businessBankDetails: z.string().max(400),
  /** Standard terms printed at the bottom of every quotation. */
  quotationTerms: z.string().max(1500),
  quotationValidityDays: z.number().int().min(1).max(365),
  /** How many days a notification stays in people's lists. */
  notificationRetentionDays: z.number().int().min(1).max(30),
  /** Per kind of notification: the ids of roles that do NOT receive it. A person is skipped only when every one of their roles is listed. */
  notificationOff: z.record(z.string().max(30), z.array(z.string().max(40)).max(200)),
  /** Sidebar: the order of the menu links (by href), and the ones hidden for everyone. */
  menuOrder: z.array(z.string().max(60)).max(60),
  menuHidden: z.array(z.string().max(60)).max(60).refine((a) => !a.includes("/settings"), "Settings cannot be hidden"),
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial().strict();

export const DEFAULT_SETTINGS: Settings = {
  dispatchApprovalRequired: true,
  creditEnabled: false,
  moqEnforcement: true,
  defaultCurrency: "INR",
  businessTimezone: "Asia/Kolkata",
  businessName: "Showroom",
  businessState: "Punjab",
  businessGstin: "",
  businessAddress: "",
  businessPhone: "",
  businessEmail: "",
  businessBankDetails: "",
  quotationTerms: "1. Prices are valid until the date shown on this quotation.\n2. GST is charged as applicable at the time of invoicing.\n3. Delivery time will be confirmed when the order is confirmed.\n4. Payment terms are as agreed at order confirmation.",
  quotationValidityDays: 15,
  notificationRetentionDays: 7,
  notificationOff: {},
  menuOrder: [],
  menuHidden: [],
};

const settingsModel =
  mongoose.models.SystemSettings ||
  mongoose.model(
    "SystemSettings",
    new Schema({ _id: String, values: Schema.Types.Mixed }, { timestamps: true, versionKey: false }),
  );

let cached: { at: number; value: Settings } | null = null;
const SETTINGS_TTL_MS = 3000;

/** Settings are read by most business operations and change rarely: cache briefly in-process (invalidated on update). */
export async function getSettings(): Promise<Settings> {
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached.value;
  await connectDb();
  const doc = await settingsModel.findById("global").lean<{ values?: Partial<Settings> }>();
  const value = { ...DEFAULT_SETTINGS, ...(doc?.values ?? {}) };
  cached = { at: Date.now(), value };
  return value;
}

export async function updateSettings(ctx: AuthContext, patch: Partial<Settings>) {
  const before = await getSettings();
  const after = { ...before, ...patch };
  cached = null;
  await settingsModel.findByIdAndUpdate("global", { $set: { values: after } }, { upsert: true });
  await recordAudit({
    actorId: ctx.employeeId,
    action: "settings.update",
    module: "settings",
    entityType: "SystemSettings",
    before,
    after,
    ipAddress: ctx.ip,
  });
  return after;
}
