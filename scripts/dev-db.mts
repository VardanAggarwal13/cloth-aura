/**
 * Starts a persistent single-node MongoDB replica set for local development
 * (transactions require a replica set). Production uses MongoDB Atlas.
 * Usage: npm run db:dev   -> mongodb://127.0.0.1:27117/showroom_crm?replicaSet=rs0
 */
import path from "node:path";
import fs from "node:fs";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const dbPath = path.join(process.cwd(), ".data", "mongo");
fs.mkdirSync(dbPath, { recursive: true });

const rs = await MongoMemoryReplSet.create({
  replSet: { name: "rs0", count: 1, storageEngine: "wiredTiger" },
  instanceOpts: [{ port: 27117, dbPath, storageEngine: "wiredTiger" }],
});

console.log(`MongoDB dev replica set ready: ${rs.getUri("showroom_crm")}`);
const stop = async () => {
  await rs.stop({ doCleanup: false });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
