import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { connectDb } from "@/lib/database/mongo";
import { getAuthContext } from "@/lib/auth/session";
import { authorize, type AuthContext } from "@/modules/permissions/permission.service";
import type { Scope } from "@/config/permissions";
import { AppError } from "@/lib/errors/app-error";
import { fail } from "./response";

type Params = Record<string, string>;
/** Requests slower than this (milliseconds) are logged. */
const SLOW_MS = Number(process.env.SLOW_REQUEST_MS) || 800;

interface RouteOptions<Q extends z.ZodType | undefined, B extends z.ZodType | undefined> {
  /** Permission key (module.resource.action). `null` = any authenticated employee. Required, so it can never be forgotten. */
  permission: string | null;
  query?: Q;
  body?: B;
  handler: (args: {
    ctx: AuthContext;
    scope: Scope | null;
    req: NextRequest;
    params: Params;
    query: Q extends z.ZodType ? z.infer<Q> : undefined;
    body: B extends z.ZodType ? z.infer<B> : undefined;
  }) => Promise<NextResponse>;
}

/**
 * Standard pipeline for every protected endpoint:
 * authenticate -> authorize -> validate -> handler -> standard response / error mapping.
 * Route files stay thin; business rules live in services.
 */
export function route<Q extends z.ZodType | undefined = undefined, B extends z.ZodType | undefined = undefined>(
  opts: RouteOptions<Q, B>,
) {
  return async (req: NextRequest, routeCtx: { params: Promise<Params> }) => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    const started = performance.now();
    const timing = () => `app;dur=${(performance.now() - started).toFixed(1)}`; // visible in the browser's Network > Timing tab
    /** One JSON line for any request slower than SLOW_MS or that failed, so slow endpoints show up in the logs with their id. */
    const track = (status: number) => {
      const ms = performance.now() - started;
      if (ms < SLOW_MS && status < 500) return;
      console.warn(JSON.stringify({ level: status >= 500 ? "error" : "warn", msg: status >= 500 ? "request failed" : "slow request", requestId, method: req.method, path: req.nextUrl.pathname, status, ms: Math.round(ms) }));
    };
    try {
      await connectDb();
      const ctx = await getAuthContext(requestId);
      const scope = opts.permission ? await authorize(ctx, opts.permission) : null;

      const query = opts.query
        ? opts.query.parse(Object.fromEntries(req.nextUrl.searchParams.entries()))
        : undefined;

      let body: unknown;
      if (opts.body) {
        const raw = await req.json().catch(() => {
          throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON");
        });
        body = opts.body.parse(raw);
      }

      const res = await opts.handler({
        ctx,
        scope,
        req,
        params: await routeCtx.params,
        query: query as never,
        body: body as never,
      });
      res.headers.set("x-request-id", requestId);
      res.headers.set("server-timing", timing());
      track(res.status);
      return res;
    } catch (e) {
      const res = fail(e, requestId);
      res.headers.set("x-request-id", requestId);
      res.headers.set("server-timing", timing());
      track(res.status);
      return res;
    }
  };
}
