import mongoose, { Schema } from "mongoose";

/**
 * Business profile for a Better Auth user. `_id` equals the Better Auth user id,
 * so `assignedTo` / `createdBy` references across the system point here.
 */
const employeeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    mobile: { type: String, trim: true },
    departmentId: { type: Schema.Types.ObjectId, ref: "Department" },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    /** When true the employee must check in / out every working day (see the attendance module). */
    attendanceRequired: { type: Boolean, default: false },
  },
  { timestamps: true },
);
employeeSchema.index({ departmentId: 1, status: 1 });
employeeSchema.index({ status: 1, name: 1 });

export const Employee = mongoose.models.Employee || mongoose.model("Employee", employeeSchema);
