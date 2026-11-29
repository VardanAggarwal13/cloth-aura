import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { Types } from "mongoose";
import { connectDb } from "@/lib/database/mongo";
import { getCachedAuthContext } from "@/lib/auth/session";
import { AppError } from "@/lib/errors/app-error";
import { authorize, type AuthContext } from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";

/** Mongo documents carry ObjectIds and Dates; props crossing to a Client Component must be plain JSON. */
export const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/**
 * Loads data for a Server Component page straight from the service layer (no HTTP hop), with exactly the same
 * authentication, permission and data-scope rules the API enforces.
 *
 *  - missing record            -> renders the 404 page
 *  - session rejected          -> /login?expired=1
 *  - no permission / any other -> returns null; the client component then fetches normally and shows the API's own message
 */
export async function load<T>(permission: string | null, fn: (ctx: AuthContext, scope: Scope) => Promise<T>): Promise<T | null> {
  let outcome: "ok" | "missing" | "login" | "skip" = "ok";
  let data: T | null = null;
  try {
    await connectDb();
    const ctx = await getCachedAuthContext();
    const scope = permission ? await authorize(ctx, permission) : ("all" as Scope);
    data = plain(await fn(ctx, scope));
  } catch (e) {
    // Next signals "this is request-time data" (and notFound/redirect) by throwing: never swallow those.
    unstable_rethrow(e);
    if (e instanceof AppError && e.code === "RESOURCE_NOT_FOUND") outcome = "missing";
    else if (e instanceof AppError && e.code === "AUTHENTICATION_REQUIRED") outcome = "login";
    else {
      if (!(e instanceof AppError)) console.error("[load]", e);
      outcome = "skip";
    }
  }
  // redirect()/notFound() work by throwing, so they must run outside the try/catch above
  if (outcome === "missing") notFound();
  if (outcome === "login") redirect("/login?expired=1");
  return outcome === "ok" ? data : null;
}

export interface ListInitial<T> {
  rows: T[];
  total: number;
  totalPages: number;
  meta?: Record<string, unknown>;
}

/** Shapes a service list result ({ rows, meta }) into what the client hooks expect. */
export function toListInitial<T>(r: { rows: T[]; meta: { pagination: { total: number; totalPages: number } } } | null): ListInitial<T> | undefined {
  return r ? { rows: r.rows, total: r.meta.pagination.total, totalPages: r.meta.pagination.totalPages, meta: r.meta as unknown as Record<string, unknown> } : undefined;
}

/** A malformed id can never match a record: answer 404 immediately instead of letting the database reject it. */
export function requireObjectId(id: string): string {
  if (!Types.ObjectId.isValid(id) || String(new Types.ObjectId(id)) !== id.toLowerCase()) notFound();
  return id;
}
