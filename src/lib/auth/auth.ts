import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { nextCookies } from "better-auth/next-js";
import { nativeClient } from "@/lib/database/mongo";

/**
 * Better Auth owns identity + sessions only. Business authorization is the
 * custom dynamic RBAC in modules/permissions. Self sign-up is disabled:
 * administrators create employees (see employee.service.ts).
 */
const client = nativeClient();

export const auth = betterAuth({
  database: mongodbAdapter(client.db(), { client }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
  },
  session: {
    // A hard 30-day login. updateAge equals expiresIn so activity never pushes the expiry forward (the default would
    // renew it daily and an active user would stay signed in forever): after 30 days everyone signs in again.
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24 * 30,
    // Signed cookie copy of the session: skips the session DB lookups on most requests. Deactivated employees are
    // still blocked instantly (the employee status is checked on every request); a revoked session can linger <= 60s.
    cookieCache: { enabled: true, maxAge: 60 },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 300, max: 3 },
    },
  },
  plugins: [nextCookies()],
});
