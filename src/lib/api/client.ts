import { clearApiCache } from "@/lib/api/cache";

/** Browser-side API client for the standard { success, data, meta, error } envelope. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
    /** Server-assigned id of the failed request: quote it when reporting a problem so it can be found in the logs. */
    readonly requestId?: string,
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

/** A request that has not answered after this long is given up on, so a stuck connection never leaves a button spinning forever. */
const TIMEOUT_MS = 30_000;
/** Reads are safe to repeat, so a dropped connection or a gateway hiccup is retried (twice) before the user sees an error. */
const RETRY_DELAYS_MS = [300, 900];
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeout]) : (signal ?? timeout);
}

export async function api<T = unknown>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  opts: { signal?: AbortSignal; headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<ApiResult<T>> {
  const attempts = method === "GET" ? RETRY_DELAYS_MS.length + 1 : 1; // never replay a write: it could be applied twice
  let res: Response | undefined;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      res = await fetch(`/api/v1${path}`, {
        method,
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...opts.headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: withTimeout(opts.signal, opts.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (e) {
      if (opts.signal?.aborted) throw e; // the caller cancelled (page left, newer search typed): not an error to report
      const timedOut = e instanceof DOMException && e.name === "TimeoutError";
      if (attempt < attempts - 1) { await sleep(RETRY_DELAYS_MS[attempt]); continue; }
      throw new ApiError(
        timedOut ? "TIMEOUT" : "NETWORK_ERROR",
        timedOut ? "The server took too long to answer. Please try again." : "Could not reach the server. Check your connection and try again.",
        0,
      );
    }
    if (RETRYABLE_STATUS.has(res.status) && attempt < attempts - 1) { await sleep(RETRY_DELAYS_MS[attempt]); continue; }
    break;
  }
  const response = res!;
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) {
    if (response.status === 401 && typeof window !== "undefined") window.location.replace("/login?expired=1");
    throw new ApiError(
      json?.error?.code ?? "INTERNAL_ERROR",
      json?.error?.message ?? (response.status >= 500 ? "The server had a problem. Please try again in a moment." : "Request failed"),
      response.status,
      json?.error?.details,
      json?.error?.requestId ?? response.headers.get("x-request-id") ?? undefined,
    );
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
