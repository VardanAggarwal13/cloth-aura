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

/** Append-only. Pass `session` for critical state changes so the audit row commits atomically. */
export async function recordAudit(entry: AuditEntry, session?: ClientSession) {
  await AuditLog.create(
    [{ ...entry, before: scrub(entry.before), after: scrub(entry.after) }],
    session ? { session } : undefined,
  );
}
