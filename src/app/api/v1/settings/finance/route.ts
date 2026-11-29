import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { settingsSchema, updateSettings } from "@/modules/settings/settings.service";

/** Only the "finance" group of settings. Every change is audited. */
export const PATCH = route({
  permission: "settings.settings.manage",
  body: settingsSchema.pick({ creditEnabled: true, moqEnforcement: true }).partial().strict(),
  handler: async ({ ctx, body }) => ok(await updateSettings(ctx, body), { message: "Settings updated" }),
});
