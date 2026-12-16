import { after } from "next/server";
import type { ClientSession, Types } from "mongoose";
import { AuditLog } from "./audit.model";

export interface AuditEntry {
  actorId?: Types.ObjectId | string | null;
  action: string;
  module: string;
  entityType: string;
  entityId?: Types.ObjectId | string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ipAddress?: string;
}

const SENSITIVE = /password|token|secret/i;
function scrub(value: unknown): unknown {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value, (k, v) => (SENSITIVE.test(k) ? "[redacted]" : v)));
}

/**
 * Append-only.
 * - With `session` (a state change that must commit together with its audit row): written inside that transaction.
 * - Without one: written after the response has gone out, so the person saving does not wait for one more database round trip.
 *   The entry is copied (scrubbed) right now, so later changes to the objects passed in cannot alter what gets recorded.
 */
export async function recordAudit(entry: AuditEntry, session?: ClientSession) {
  const doc = [{ ...entry, before: scrub(entry.before), after: scrub(entry.after) }];
  if (session) {
    await AuditLog.create(doc, { session });
    return;
  }
  const write = () => AuditLog.create(doc).then(() => undefined, (e) => console.error("[audit]", e));
  try {
    after(write);
  } catch {
    await write(); // not inside a request (a script): just write it now
  }
}
