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
