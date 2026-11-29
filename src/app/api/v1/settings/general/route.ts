import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { settingsSchema, updateSettings } from "@/modules/settings/settings.service";

/** Only the "general" group of settings. Every change is audited. */
export const PATCH = route({
  permission: "settings.settings.manage",
  body: settingsSchema.pick({ businessName: true, businessState: true, businessGstin: true, businessAddress: true, businessPhone: true, businessEmail: true, businessBankDetails: true, quotationTerms: true, defaultCurrency: true, businessTimezone: true, quotationValidityDays: true }).partial().strict(),
  handler: async ({ ctx, body }) => ok(await updateSettings(ctx, body), { message: "Settings updated" }),
});
