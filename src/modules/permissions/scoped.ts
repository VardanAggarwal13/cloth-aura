import type { Model } from "mongoose";
import { notFound } from "@/lib/errors/app-error";
import { assertAccess, scopeFilter, type AuthContext } from "./permission.service";
import type { Scope } from "@/config/permissions";

/** Loads one record and enforces the caller's data scope (resource-level access control). */
export async function loadScoped<T extends object>(
  model: Model<any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  id: string,
  scope: Scope,
  ctx: AuthContext,
  label: string,
): Promise<T> {
  const doc = await model.findById(id).lean<T>();
  if (!doc) throw notFound(label);
  await assertAccess(ctx, scope, doc as { assignedTo?: unknown; createdBy?: unknown });
  return doc;
}

/** Scope filter for modules where the record's "assignee" field is not called assignedTo. */
export const scoped = scopeFilter;
