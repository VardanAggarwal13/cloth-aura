import { z } from "zod";
import { Types } from "mongoose";
import { AppError } from "@/lib/errors/app-error";

export const MAX_LIMIT = 100;

export const objectId = z
  .string()
  .refine((v) => Types.ObjectId.isValid(v) && String(new Types.ObjectId(v)) === v.toLowerCase(), "Invalid id");

/** Standard list query: ?page&limit&search&sortBy&sortOrder. Extend with module filters. */
export function listQuery<S extends readonly [string, ...string[]]>(sortable: S, defaultSort: S[number]) {
  return z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(20),
    search: z.string().trim().max(80).optional(),
    sortBy: z.enum(sortable).default(defaultSort),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  });
}

export interface ListParams {
  page: number;
  limit: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

/** Deterministic sort: always tie-break on _id. */
export const sortSpec = ({ sortBy, sortOrder }: ListParams): Record<string, 1 | -1> => ({
  [sortBy]: sortOrder === "asc" ? 1 : -1,
  _id: sortOrder === "asc" ? 1 : -1,
});

export const pageMeta = (p: ListParams, total: number) => ({
  pagination: { page: p.page, limit: p.limit, total, totalPages: Math.max(1, Math.ceil(total / p.limit)) },
});

/** Escapes user input for use inside an anchored (prefix) regex. Never pass raw input to $regex. */
export const prefixRegex = (input: string) => new RegExp("^" + input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

/** Escapes user input for a "contains" match (case-insensitive). Never pass raw input to $regex. */
export const containsRegex = (input: string) => new RegExp(input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

export function assertObjectId(id: string, label = "id") {
  if (!Types.ObjectId.isValid(id)) throw new AppError("VALIDATION_ERROR", `Invalid ${label}`);
  return new Types.ObjectId(id);
}
