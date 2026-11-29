import { NextResponse, type NextRequest } from "next/server";

const NAMES = new Set(["LCP", "INP", "CLS", "FCP", "TTFB", "FID"]);

/**
 * Receives page-speed measurements from the browser (see components/common/web-vitals). Open on purpose, so it accepts only
 * a tiny, strictly checked body, stores nothing, and writes one log line for measurements rated "poor".
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 512) return new NextResponse(null, { status: 413 });
  try {
    const m = JSON.parse(raw) as { name?: unknown; value?: unknown; rating?: unknown; path?: unknown };
    if (typeof m.name === "string" && NAMES.has(m.name) && typeof m.value === "number" && m.rating === "poor")
      console.warn(JSON.stringify({ level: "warn", msg: "poor web vital", metric: m.name, value: m.value, path: typeof m.path === "string" ? m.path.slice(0, 120) : undefined }));
  } catch { /* ignore malformed reports */ }
  return new NextResponse(null, { status: 204 });
}
