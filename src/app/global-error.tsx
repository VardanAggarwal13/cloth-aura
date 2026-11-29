"use client";

/**
 * Last-resort boundary for errors in the root layout itself. It replaces the whole document, so it carries
 * its own <html>/<body> and minimal inline styles (global CSS is not loaded here).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f6f6fc", color: "#1f1b3a" }}>
        <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "1.5rem", textAlign: "center" }}>
          <div style={{ maxWidth: "26rem" }}>
            <h1 style={{ fontSize: "1.5rem", margin: "0 0 0.5rem" }}>Something went wrong</h1>
            <p style={{ color: "#5b5878", margin: "0 0 20px" }}>An unexpected error stopped this page from loading. Your data is safe.</p>
            <button onClick={() => retry()} style={{ background: "#5b3fd9", color: "#fff", border: 0, borderRadius: "0.625rem", padding: "0.625rem 1.125rem", fontSize: 15, cursor: "pointer" }}>
              Try again
            </button>
            {digest && <p style={{ marginTop: "1rem", fontSize: "0.75rem", color: "#8a87a3" }}>Reference: {digest}</p>}
          </div>
        </main>
      </body>
    </html>
  );
}
