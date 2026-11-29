import mongoose, { Schema } from "mongoose";
import { SCOPES } from "@/config/permissions";

const departmentSchema = new Schema(
  { name: { type: String, required: true, trim: true }, nameKey: { type: String, required: true, unique: true } },
  { timestamps: true },
);

const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true, unique: true },
    description: { type: String, trim: true, maxlength: 300 },
    isActive: { type: Boolean, default: true },
    /** Seeded roles that cannot be deactivated while users hold them. */
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const rolePermissionSchema = new Schema(
  {
    roleId: { type: Schema.Types.ObjectId, ref: "Role", required: true },
    key: { type: String, required: true },
    module: { type: String, required: true },
    resource: { type: String, required: true },
    action: { type: String, required: true },
    scope: { type: String, enum: SCOPES, required: true },
  },
  { timestamps: true },
);
rolePermissionSchema.index({ roleId: 1, key: 1 }, { unique: true });

const userRoleSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "Employee", required: true },
    roleId: { type: Schema.Types.ObjectId, ref: "Role", required: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: "Employee" },
  },
  { timestamps: true },
);
userRoleSchema.index({ userId: 1, roleId: 1 }, { unique: true });
userRoleSchema.index({ roleId: 1 });

export const Department = mongoose.models.Department || mongoose.model("Department", departmentSchema);
export const Role = mongoose.models.Role || mongoose.model("Role", roleSchema);
export const RolePermission = mongoose.models.RolePermission || mongoose.model("RolePermission", rolePermissionSchema);
export const UserRole = mongoose.models.UserRole || mongoose.model("UserRole", userRoleSchema);
