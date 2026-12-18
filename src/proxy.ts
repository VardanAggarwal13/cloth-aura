import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic redirect only (cookie presence). Real authentication and authorization
 * are re-validated server-side in the dashboard layout and in every API route.
 */
export function proxy(request: NextRequest) {
  const hasSession = !!getSessionCookie(request);
  const { pathname } = request.nextUrl;
  const isAuthPage = pathname === "/login";

  if (!hasSession && !isAuthPage) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  // `?expired=1` / `?deactivated=1` mean the server rejected the cookie: let the login page through so the loop ends.
  if (hasSession && isAuthPage && !request.nextUrl.searchParams.has("expired") && !request.nextUrl.searchParams.has("deactivated")) return NextResponse.redirect(new URL("/dashboard", request.url));
  return NextResponse.next();
}

export const config = {
  // Pages only: API routes authenticate themselves and return JSON 401s, not redirects.
  // Skips API routes, Next internals and anything with a file extension (icons, images, fonts)
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
