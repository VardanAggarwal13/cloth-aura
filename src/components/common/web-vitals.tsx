"use client";

import { useReportWebVitals } from "next/web-vitals";

/**
 * Sends the page-speed measurements real people get (LCP, INP, CLS, TTFB...) to the server, where the ones rated "poor"
 * are logged. It uses sendBeacon, so it never slows the page down or blocks leaving it.
 */
export function WebVitals() {
  useReportWebVitals((m) => {
    const body = JSON.stringify({ name: m.name, value: Math.round(m.name === "CLS" ? m.value * 1000 : m.value), rating: m.rating, path: window.location.pathname });
    if (!navigator.sendBeacon?.("/api/telemetry", new Blob([body], { type: "application/json" }))) void fetch("/api/telemetry", { method: "POST", body, keepalive: true }).catch(() => undefined);
  });
  return null;
}
