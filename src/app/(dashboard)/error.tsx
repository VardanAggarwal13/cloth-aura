"use client";

import Link from "next/link";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Catches render errors inside any dashboard page while keeping the sidebar and top bar alive. */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error); // hook point for Sentry once configured
  }, [error]);
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <div role="alert" className="grid place-items-center py-24 text-center">
      <div className="max-w-md">
        <span className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-red-100 text-red-600"><TriangleAlert className="size-6" /></span>
        <h1 className="text-xl font-semibold">This page hit a problem</h1>
        <p className="mt-2 text-sm text-muted-foreground">Nothing you entered was lost on the server. You can try again, or go back to the dashboard.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => retry()}>Try again</Button>
          <Button variant="outline" render={<Link href="/dashboard" />}>Dashboard</Button>
        </div>
        {digest && <p className="mt-4 text-xs text-muted-foreground">Reference: {digest}</p>}
      </div>
    </div>
  );
}
