import mongoose, { Schema } from "mongoose";
import { AUDIT_RETENTION_DAYS } from "@/config/audit";

const auditSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "Employee" },
    action: { type: String, required: true },
    module: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId },
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    reason: String,
    ipAddress: String,
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
auditSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditSchema.index({ module: 1, createdAt: -1 });
auditSchema.index({ actorId: 1, createdAt: -1 });
/** Automatic clean-up: MongoDB deletes an entry once it is this old (it checks about once a minute). */
auditSchema.index({ createdAt: 1 }, { expireAfterSeconds: AUDIT_RETENTION_DAYS * 24 * 60 * 60 });

export const AuditLog = mongoose.models.AuditLog || mongoose.model("AuditLog", auditSchema);
