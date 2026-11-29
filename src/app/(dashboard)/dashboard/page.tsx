import type { ComponentProps } from "react";
import { load } from "@/lib/server/load";
import { dashboardHome } from "@/modules/reports/dashboard-home.service";
import { DashboardPage } from "./dashboard-view";

// Server Component: the default range (last 30 days) is computed on the server, so the first paint already has real numbers.
export default async function Page() {
  const initial = await load("dashboard.dashboard.read", (ctx) => dashboardHome(ctx, 30));
  return <DashboardPage initial={(initial ?? undefined) as ComponentProps<typeof DashboardPage>["initial"]} />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). Browser-side pages cannot export this setting.
export const instant = false;
