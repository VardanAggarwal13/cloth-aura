import type { Model, PipelineStage } from "mongoose";

/**
 * Helpers for list endpoints that need a few fields from related records (assignee name, customer name, order number...).
 *
 * Fetching those with a second query costs one more database round-trip per page. Joining them inside the list's own
 * aggregation (`$lookup`) answers everything in ONE round-trip, and because the join runs AFTER `$skip/$limit` it only
 * touches the rows actually returned (a page of 20), never the whole collection. `$lookup` on `_id` uses the `_id` index.
 */

/** "a b c" -> { a: 1, b: 1, c: 1 }: the same field list `.select()` takes, as a `$project` spec. */
export const pick = (fields: string): Record<string, 1> => Object.fromEntries(fields.split(/\s+/).filter(Boolean).map((f) => [f, 1]));

/**
 * `find()` casts string ids and date strings in a filter to ObjectId/Date using the schema; `aggregate()` does NOT, so a
 * filter such as `{ assignedTo: "65f..." }` would silently match nothing. Run every find-style filter through this before
 * using it in `$match`. Works on a copy, so the caller's filter object is left untouched.
 */
export function castFilter<T>(model: Model<T>, filter: Record<string, unknown>): Record<string, unknown> {
  return model.find(cloneFilter(filter)).cast(model) as Record<string, unknown>;
}

// Plain objects and arrays are copied; Date, RegExp and ObjectId values are shared (they are not mutated by casting).
function cloneFilter(value: unknown): Record<string, unknown> {
  const copy = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(copy);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)]));
    return v; // primitives, Date, RegExp, ObjectId: immutable enough to share
  };
  return copy(value) as Record<string, unknown>;
}

/**
 * Attaches ONE related document as `as` (a sub-object holding only `fields`, or absent when there is no match):
 * the join equivalent of `Related.findById(row[localField]).select(fields)` for every row at once.
 */
export function lookupOne<T>(from: Model<T>, localField: string, as: string, fields: string): PipelineStage[] {
  return [
    { $lookup: { from: from.collection.name, localField, foreignField: "_id", pipeline: [{ $project: pick(fields) }], as } },
    { $unwind: { path: `$${as}`, preserveNullAndEmptyArrays: true } },
  ];
}

/**
 * The element type a `.find().select().lean()` query produces. `aggregate<T>()` takes its row type from the caller, so a
 * list that moves from find() to aggregate() uses this to keep exactly the row type its consumers already compile against:
 *   const probe = () => Model.find({}).select(FIELDS).lean();   // never called, only its type is used
 *   Model.aggregate<RowOf<typeof probe> & { _assignee?: { name: string } }>([...])
 */
export type RowOf<Q extends () => PromiseLike<unknown[]>> = Awaited<ReturnType<Q>>[number];
