import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { getSettings, settingsPatchSchema, updateSettings } from "@/modules/settings/settings.service";

export const GET = route({
  permission: "settings.settings.read",
  handler: async () => ok(await getSettings()),
});

export const PATCH = route({
  permission: "settings.settings.manage",
  body: settingsPatchSchema,
  handler: async ({ ctx, body }) => ok(await updateSettings(ctx, body), { message: "Settings updated" }),
});
