/**
 * Prints the values to add to Vercel (Settings > Environment Variables) for reminders:  npm run reminders:secrets
 * Run it yourself and copy the lines straight into Vercel. Nothing is saved to disk.
 */
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";

const webpush = createRequire(import.meta.url)("web-push") as typeof import("web-push");

const keys = webpush.generateVAPIDKeys();
console.log("Add these 4 variables in Vercel (Production), then redeploy:\n");
console.log(`CRON_SECRET=${randomBytes(32).toString("base64url")}`);
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:YOUR-EMAIL-HERE   (an email address you own; browsers' push services may contact it)");
console.log("\nKeep VAPID_PRIVATE_KEY and CRON_SECRET secret. In cron-job.org send:  Authorization: Bearer <CRON_SECRET>");
