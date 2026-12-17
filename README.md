# Cloth-Aura, Showroom CRM

Unified B2B + B2C showroom CRM. Next.js (App Router) · TypeScript · MongoDB/Mongoose · Better Auth · dynamic RBAC · shadcn/ui.
Specs live one level up (`../SRS.txt`, `../context.txt`); the architecture decisions there (v1.1–v1.3) are authoritative.

## Run locally

```bash
npm install
cp .env.example .env.local     # set BETTER_AUTH_SECRET (and MONGODB_URI for Atlas)
npm run db:dev                 # local replica set on :27117 (transactions need a replica set) - leave running
npm run seed                   # role templates + first owner account (password printed once)
npm run dev                    # http://localhost:3000
```

`npm run typecheck` · `npm run lint` · `npm run build`

### Due-date reminders

A scheduler (cron-job.org) calls `GET /api/cron/reminders` every 15 minutes with the header `Authorization: Bearer <CRON_SECRET>`; it creates bell alerts and sends browser pop-ups
(web push) 30 minutes before timed items, and on the first run of the day for date-only items. Design: `docs/superpowers/specs/2026-12-13-due-date-reminders-design.md`.

| Command | Use |
|---|---|
| `npm run reminders:secrets` | Generate `CRON_SECRET` and the VAPID key pair for `.env` / Vercel |
| `npm run reminders:backfill` | Once, when first deploying: mark already-due items as reminded so old ones do not pop up |
| `npm run reminders:test-push -- <login-email>` | Send one test pop-up to that person's saved browsers (touches no data) |
| `npm run db:indexes` | Build the database indexes after a schema change |

Never call the cron route from a local app that points at the live database: it would claim real users' due reminders.

## What exists today

| Area | Status |
|---|---|
| Auth (Better Auth, sessions, rate-limited login, no self sign-up) | done |
| Dynamic RBAC (roles, scoped permissions, lock-out + self-escalation protection) | done |
| Employees, departments, settings, audit log writes | done |
| Customers (B2B/B2C, GSTIN, duplicate warning, scoped lists, archive) | done |
| Products, categories | done |
| Pricing (customer-specific prices, discounts, GST preview; no rules engine) | done |
| Enquiries, follow-ups, payment promises | done |
| Due-date reminders (bell alerts + browser pop-ups for follow-ups, payment promises, dispatch dates) | done |
| Quotations, orders, payments (incl. on-account), dispatch, digital samples, tasks, attendance (with location), reports | done |
| Inventory | removed by client decision (billing software handles it) |
| Resend email, Sentry error reporting | not wired |

## Architecture notes

- `src/modules/<name>/` holds model, Zod schema, service (business rules) per module. Route handlers in `src/app/api/v1` stay thin and use `route()` from `src/lib/api/handler.ts`
  (authenticate → authorize → validate → handler → standard response). `permission` is a required argument so an endpoint can't ship unprotected.
- Money is integer **paise** everywhere; `src/lib/format.ts` is the only rupee/paise boundary.
- Prices are decided on the server in `pricing.service.ts`; overrides need a reason and permission.
- Permission catalogue is code (`src/config/permissions.ts`); which role holds what is data. Add a permission = add a catalogue entry.
- Employee `_id` equals the Better Auth user id, so `assignedTo`/`createdBy` are real ObjectIds.
- Next.js 16 with Cache Components: `proxy.ts` replaces middleware; dashboard pages stream behind a Suspense auth gate.
- Password reset is admin-initiated until Resend is wired.
