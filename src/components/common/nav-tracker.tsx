"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

/**
 * Remembers how deep we are in this tab's in-app history, so a "Back" link can behave like the browser's back button
 * (return to where you actually came from, with its filters and tab) and only fall back to a fixed page when the
 * page was opened directly, e.g. from a bookmark or a refresh.
 */
const KEY = "__crmIdx";
let lastIdx = -1;

export function NavTracker() {
  const pathname = usePathname();
  useEffect(() => {
    const st = (window.history.state ?? {}) as Record<string, unknown>;
    if (typeof st[KEY] === "number") lastIdx = st[KEY] as number; // arrived by back/forward: the entry already knows its depth
    else {
      lastIdx += 1; // a new entry
      window.history.replaceState({ ...st, [KEY]: lastIdx }, "", window.location.href);
    }
  }, [pathname]);
  return null;
}

const canGoBack = () => typeof window !== "undefined" && ((window.history.state as Record<string, unknown> | null)?.[KEY] as number | undefined ?? 0) > 0;

/** "← Back": previous page when there is one inside the app, otherwise `href`. Still a real link (open in new tab works). */
export function BackLink({ href, children = "Back" }: { href: Route; children?: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        if (canGoBack()) { e.preventDefault(); router.back(); }
      }}
      className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" /> {children}
    </Link>
  );
}
