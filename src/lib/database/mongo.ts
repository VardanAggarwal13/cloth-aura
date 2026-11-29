import mongoose from "mongoose";
import { MongoClient } from "mongodb";
import { FALLBACK_DEV_URI } from "@/config/env";

type Cache = { mongoose?: Promise<typeof mongoose>; client?: MongoClient };
const g = globalThis as unknown as { __crmMongo?: Cache };
const cache: Cache = (g.__crmMongo ??= {});

export function mongoUri() {
  return process.env.MONGODB_URI || FALLBACK_DEV_URI;
}

/** Shared native client (Better Auth adapter). Connects lazily; reused across HMR and warm serverless invocations. */
export function nativeClient() {
  return (cache.client ??= new MongoClient(mongoUri()));
}

/** Single Mongoose connection per process. */
export function connectDb() {
  cache.mongoose ??= mongoose
    // Production indexes are deployed deliberately with `npm run db:indexes`, never implicitly at runtime.
    .connect(mongoUri(), { maxPoolSize: 10, serverSelectionTimeoutMS: 8000, autoIndex: process.env.NODE_ENV !== "production" })
    .catch((e) => {
      cache.mongoose = undefined;
      throw e;
    });
  return cache.mongoose;
}

/** Runs `fn` in a MongoDB transaction (retries transient errors). Keep `fn` short; no network I/O inside. */
export async function withTransaction<T>(fn: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
  await connectDb();
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
