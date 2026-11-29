import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "@/lib/errors/app-error";

export interface PageMeta {
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface OkOptions {
  message?: string;
  status?: number;
  meta?: unknown;
}

export function ok<T>(data: T, { message, status = 200, meta }: OkOptions = {}) {
  return NextResponse.json({ success: true, ...(message ? { message } : {}), data, ...(meta ? { meta } : {}) }, { status });
}

export function created<T>(data: T, message?: string) {
  return ok(data, { message, status: 201 });
}

export function fail(error: unknown, requestId: string) {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request data",
          details: error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          requestId,
        },
      },
      { status: 400 },
    );
  }
  if (error instanceof AppError) {
    return NextResponse.json(
      { success: false, error: { code: error.code, message: error.message, details: error.details, requestId } },
      { status: error.statusCode },
    );
  }
  // Never leak stack traces or driver errors.
  console.error(`[${requestId}]`, error instanceof Error ? error.stack ?? error.message : error);
  return NextResponse.json(
    { success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId } },
    { status: 500 },
  );
}
