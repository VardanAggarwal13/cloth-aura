import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // Lets a second build/run live beside a running dev server (e.g. NEXT_DIST_DIR=.next-demo)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // pdfkit loads font metrics from disk at runtime, so it must not be bundled
  serverExternalPackages: ["pdfkit"],
  cacheComponents: true,
  partialPrefetching: true,
  // Mistyped internal links become compile errors instead of 404s at runtime
  typedRoutes: true,
  poweredByHeader: false,
  // Only the icons/charts actually imported end up in the client bundles
  experimental: { optimizePackageImports: ["lucide-react", "recharts"] },
  images: {
    // Product photos live on Cloudinary; nothing else is allowed to be optimised through us
    remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com" }],
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // API responses carry per-user, permission-scoped data: never let a browser, proxy or CDN cache them
      // The service worker file must always be re-checked, or a fixed version would not reach browsers
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, max-age=0" }] },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
