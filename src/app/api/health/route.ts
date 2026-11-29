import { connection, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDb } from "@/lib/database/mongo";

/** For uptime monitors and load balancers: 200 when the app can reach its database, 503 when it cannot. No data is returned. */
export async function GET() {
  await connection(); // always answer live, never from a build-time copy
  const started = performance.now();
  try {
    await connectDb();
    await mongoose.connection.db?.admin().ping();
    return NextResponse.json({ status: "ok", dbMs: Math.round(performance.now() - started) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
