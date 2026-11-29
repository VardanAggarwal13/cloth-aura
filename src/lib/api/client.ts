import { clearApiCache } from "@/lib/api/cache";

/** Browser-side API client for the standard { success, data, meta, error } envelope. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
  /** Field-level errors from a VALIDATION_ERROR response. */
  get fieldErrors(): { field: string; message: string }[] {
    return Array.isArray(this.details) ? (this.details as { field: string; message: string }[]) : [];
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: { pagination?: { page: number; limit: number; total: number; totalPages: number } };
  message?: string;
}

export async function api<T = unknown>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  opts: { signal?: AbortSignal; headers?: Record<string, string> } = {},
): Promise<ApiResult<T>> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...opts.headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: opts.signal,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    if (res.status === 401 && typeof window !== "undefined") window.location.replace("/login?expired=1");
    throw new ApiError(json?.error?.code ?? "INTERNAL_ERROR", json?.error?.message ?? "Request failed", res.status, json?.error?.details);
  }
  if (method !== "GET") clearApiCache(); // a change was made: remembered answers may now be out of date
  return json as ApiResult<T>;
}

export const buildQuery = (params: Record<string, string | number | undefined | null>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : "";
};
