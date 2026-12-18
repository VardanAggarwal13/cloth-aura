import { cache } from "react";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { randomUUID } from "node:crypto";
import { auth } from "./auth";
import { connectDb } from "@/lib/database/mongo";
import { AppError, forbidden, unauthenticated } from "@/lib/errors/app-error";
import type { AuthContext } from "@/modules/permissions/permission.service";
import { Employee } from "@/modules/employees/employee.model";
import { loadPermissions, toObjectId } from "@/modules/permissions/permission.service";

/**
 * Resolves the authenticated, ACTIVE employee for the current request, or throws.
 * Same trusted identity source for route handlers and Server Components.
 */
export async function getAuthContext(requestId?: string): Promise<AuthContext> {
  const h = await headers(); // request-time data first, so generating the id below is allowed during rendering
  const session = await auth.api.getSession({ headers: h });
  if (!session) throw unauthenticated();
  await connectDb();
  // Start loading permissions in parallel with the employee lookup (both need only the user id).
  const employeeId = toObjectId(session.user.id);
  const perms = loadPermissions(employeeId);
  perms.catch(() => undefined); // if the employee check below throws first, don't leave an unhandled rejection behind
  const employee = await Employee.findById(session.user.id).select("name email departmentId status attendanceRequired").lean();
  if (!employee) throw forbidden("No employee profile is linked to this account");
  if (employee.status !== "active") throw forbidden("This account has been deactivated");
  return {
    userId: session.user.id,
    employeeId,
    _perms: perms,
    name: employee.name,
    email: employee.email,
    departmentId: employee.departmentId ? String(employee.departmentId) : undefined,
    attendanceRequired: !!employee.attendanceRequired,
    requestId: requestId ?? randomUUID(),
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim(),
  };
}

/**
 * For Server Components. React's cache() makes the layout and the page share ONE auth context (one session +
 * employee + permission lookup) per request instead of repeating it.
 */
export const getCachedAuthContext = cache(() => getAuthContext());

/** Why someone is not let in. "deactivated" = the password was right but an administrator switched the account off (or it has no employee profile). */
const problemOf = (e: unknown): "signed-out" | "deactivated" | null =>
  !(e instanceof AppError) ? null : e.code === "AUTHENTICATION_REQUIRED" ? "signed-out" : e.code === "PERMISSION_DENIED" ? "deactivated" : null;

export type AuthOutcome = { ctx: AuthContext; problem?: undefined } | { ctx: null; problem: "signed-out" | "deactivated" };

/**
 * For the page gate. Reports a problem ONLY when the person really cannot come in, and says which kind, so the sign-in page can
 * tell them the truth. A slow or failed database lookup must never look like a logout: it is retried once, and if it still fails the
 * error page appears (with Try again) and the login stays.
 */
export async function getAuthOutcome(): Promise<AuthOutcome> {
  try {
    return { ctx: await getCachedAuthContext() };
  } catch (e) {
    unstable_rethrow(e); // keep Next's request-time signal intact
    const problem = problemOf(e);
    if (problem) return { ctx: null, problem };
    console.error("[auth] session check hit a system error, retrying once", e);
  }
  try {
    await new Promise((r) => setTimeout(r, 300));
    return { ctx: await getAuthContext() }; // fresh attempt: the cached one above holds the failure
  } catch (e) {
    unstable_rethrow(e);
    const problem = problemOf(e);
    if (problem) return { ctx: null, problem };
    throw e;
  }
}
