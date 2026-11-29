import { z } from "zod";
import { listQuery, objectId } from "@/lib/api/pagination";

/** Normalizes Indian mobile numbers to 10 digits; rejects anything else. */
export const mobileSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, ""))
  .refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number");

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => GSTIN_RE.test(v), "Invalid GSTIN format");

const address = z.object({
  label: z.string().trim().min(1).max(40),
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits"),
  country: z.string().trim().max(60).default("India"),
  isDefault: z.boolean().default(false),
});

const base = z.object({
  name: z.string().trim().min(2).max(120),
  companyName: z.string().trim().max(160).optional(),
  customerType: z.enum(["B2B", "B2C"]),
  mobile: mobileSchema,
  alternateMobile: mobileSchema.optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  gstNumber: gstin.optional(),
  addresses: z.array(address).max(20).default([]),
  assignedTo: objectId.optional(),
  creditSettings: z
    .object({ creditEnabled: z.boolean(), creditLimit: z.number().int().min(0).nullable() })
    .optional(),
});

const normalizeAddresses = <T extends { addresses?: { isDefault: boolean }[] }>(v: T) => {
  if (v.addresses?.length && !v.addresses.some((a) => a.isDefault)) v.addresses[0].isDefault = true;
  return v;
};

export const customerCreate = base
  .extend({ allowDuplicate: z.boolean().default(false) })
  .refine((v) => v.customerType !== "B2B" || !!v.companyName, { path: ["companyName"], message: "Business name is required for B2B customers" })
  .refine((v) => (v.addresses?.filter((a) => a.isDefault).length ?? 0) <= 1, { path: ["addresses"], message: "Only one default address is allowed" })
  .transform(normalizeAddresses);

/** PATCH: omitted = unchanged, null = clear (where allowed), value = validate + update. */
export const customerPatch = base
  .partial()
  .extend({
    // No default here: an update that does not send addresses must leave the saved ones alone.
    addresses: z.array(address).max(20).optional(),
    companyName: z.string().trim().max(160).nullable().optional(),
    alternateMobile: mobileSchema.nullable().optional(),
    email: z.string().trim().toLowerCase().email().nullable().optional(),
    gstNumber: gstin.nullable().optional(),
    assignedTo: objectId.nullable().optional(),
    status: z.enum(["active", "inactive", "blocked"]).optional(),
  })
  .refine((v) => (v.addresses?.filter((a) => a.isDefault).length ?? 0) <= 1, { path: ["addresses"], message: "Only one default address is allowed" })
  .transform(normalizeAddresses);

export const customerListQuery = listQuery(["createdAt", "name", "customerCode", "lastInteractionAt"] as const, "createdAt").extend({
  customerType: z.enum(["B2B", "B2C"]).optional(),
  status: z.enum(["active", "inactive", "blocked"]).optional(),
  assignedTo: objectId.optional(),
});

export type CustomerCreate = z.infer<typeof customerCreate>;
export type CustomerPatch = z.infer<typeof customerPatch>;
export type CustomerListQuery = z.infer<typeof customerListQuery>;
