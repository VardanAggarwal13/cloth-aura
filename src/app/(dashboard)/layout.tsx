import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layouts/app-shell";
import { SessionProvider } from "@/components/common/session-provider";
import { NavTracker } from "@/components/common/nav-tracker";
import { Skeleton } from "@/components/ui/skeleton";
import { connectDb } from "@/lib/database/mongo";
import { getAuthOutcome } from "@/lib/auth/session";
import { getMe } from "@/modules/permissions/me";

/** Authoritative server-side session check (the proxy only does an optimistic cookie redirect). */
async function AuthGate({ children }: { children: ReactNode }) {
  const { ctx, problem } = await getAuthOutcome();
  if (!ctx) redirect(problem === "deactivated" ? "/login?deactivated=1" : "/login?expired=1");
  await connectDb();
  const me = await getMe(ctx);
  return (
    <SessionProvider me={me}>
      <NavTracker />
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh">
          <Skeleton className="hidden h-dvh w-60 rounded-none md:block" />
          <div className="flex-1 space-y-4 p-6">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
      }
    >
      <AuthGate>{children}</AuthGate>
    </Suspense>
  );
}
