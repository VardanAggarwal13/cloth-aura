import { cache } from "react";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { randomUUID } from "node:crypto";
import { auth } from "./auth";
import { connectDb } from "@/lib/database/mongo";
import { forbidden, unauthenticated } from "@/lib/errors/app-error";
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

/** Returns null instead of throwing. */
export async function getOptionalAuthContext(): Promise<AuthContext | null> {
  try {
    return await getCachedAuthContext();
  } catch (e) {
    unstable_rethrow(e); // keep Next's request-time signal intact; only real auth failures mean "not signed in"
    return null;
  }
}
