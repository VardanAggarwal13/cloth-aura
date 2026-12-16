# Due-date reminders (web push) - design

## Intent
The owner marks dispatches, payment promises and follow-ups with a date. Shortly before that date or time arrives, the app must remind them with a pop-up on their computer, without anyone having to remember or keep the app open.

## Goals
- A browser (web push) notification that arrives **before** a **follow-up** or **payment promise** is due, and before a **dispatch**'s "Deliver by" date. The reminder is a heads-up that comes ahead of the due moment.
- The same reminder is also added to the in-app bell.
- One reminder per item, even if the scheduler retries or runs twice.
- Triggered by an external scheduler (cron-job.org) calling one HTTP endpoint. No scheduler code inside the app.

## Non-goals
- Email, SMS or WhatsApp reminders.
- Reminders for "To collect" balances (they have no date).
- Snooze or recurring reminders.
- Reminders after the due time ("overdue" nagging).
- Several reminders per item (one heads-up only).

## Anti-goals (would make it a failure)
- A reminder firing twice, or for a follow-up already done or a dispatch already delivered/cancelled.
- An endpoint anyone on the internet can trigger.
- Anything that slows the normal app (the endpoint does two small indexed lookups per call).

## Decided by the owner
- Covers dispatches, payments and follow-ups.
- Scheduler is cron-job.org; the app only exposes an endpoint.
- The scheduler calls the endpoint only between 09:00 and 23:00 IST (configured in cron-job.org, not in the app). Suggested cadence: every 15 minutes.
- Reminders come before the due moment (30 minutes before), the same rule for dispatches, payments and follow-ups. Nothing is hardcoded to 9 AM.

## Approaches considered
1. **Mark each record as reminded (chosen).** Add `reminderSentAt` to follow-ups and dispatches. Each call finds records that are due and not yet reminded, notifies, and stamps them. Editing the date clears the stamp. Simple, no new tables besides push subscriptions.
2. **Separate reminders queue.** A new row per reminder, created on save. More flexible but must be kept in sync with every edit; more places to go wrong.

## Design
**Endpoint** `GET|POST /api/cron/reminders`
- Auth: `Authorization: Bearer <CRON_SECRET>` (constant-time compare). Missing/wrong: 401, nothing else is revealed.
- No hour is hardcoded in the app. The scheduler (cron-job.org) decides when the endpoint runs: the owner runs it 09:00-23:00 IST, every 15 minutes.
- Remind rule, the same for every item type and using the app's existing meaning of "due" (`dueAt = expectedDate ?? scheduledAt` for follow-ups and payment promises, `expectedDeliveryDate` for dispatches, compared to now exactly as the rest of the app does): an item is reminded once, on the first call at or after `dueAt - 30 minutes`, while it is still open (follow-up pending; dispatch not delivered/failed/cancelled).
- With a 15-minute schedule, a reminder arrives between 15 and 30 minutes before the due time.
- Follow-ups and payment promises already carry their own reminder date/time (`scheduledAt`) and a `dateOnly` flag (stored as 23:59 IST that day, due all day). Timed: reminded 30 minutes before `scheduledAt`. Date-only (and dispatch "Deliver by", which is always date-only): due from the **start of that IST day**, so the first run of the scheduler's window that day sends it (09:00 with the owner's schedule). No hour is coded.
- An item whose reminder time falls while the scheduler is not running (overnight) is sent by the first call afterwards. If its due time has already passed by then, it is still sent once. Only widening the scheduler's hours (for example starting at 07:00) can make such an item arrive before its due time.
- An item created or rescheduled inside its 30-minute lead is reminded on the next call.
- Items already past due when the feature is first deployed are not reminded (see "Rollout").

**Recipients**
- Follow-up / payment promise: its assignee (fallback: creator).
- Dispatch: its creator plus users holding `dispatch.dispatch.approve`.

**Web push**
- Standard Web Push (VAPID) with the `web-push` package. Keys generated once; env vars `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; the public key is served to the browser by the app (`GET /api/v1/push/key`), so no build-time variable is needed.
- `public/sw.js` service worker shows the notification and opens the related page on click (follow-up, payment promise or dispatch).
- New `PushSubscription` collection (employeeId, endpoint unique, keys, userAgent, createdAt). Subscriptions that answer 404/410 are deleted.
- UI: a "Turn on reminders on this device" control in the notification menu (asks the browser for permission, saves the subscription; shows state; can turn off). Works on Chrome/Edge while the browser is running, tab closed; Safari/iOS is limited.

**Data changes**
- `FollowUp.reminderSentAt`, `Dispatch.reminderSentAt` (Date, optional). Setting a new date (follow-up schedule/expected date, dispatch deliver-by) resets it.
- Indexes (partial, so they stay tiny): follow-ups `{status, expectedDate/scheduledAt}` where `reminderSentAt` missing and status pending; dispatches `{expectedDeliveryDate}` where `reminderSentAt` missing.

**Setup the owner does**
1. Add `CRON_SECRET`, VAPID variables in Vercel; redeploy.
2. Run `npm run db:indexes`.
3. In cron-job.org: URL `https://clothaura.vercel.app/api/cron/reminders`, timezone Asia/Kolkata, hours 9-23, every 15 minutes (this window is the only place the working hours exist), header `Authorization: Bearer <secret>`.
4. Each person clicks "Turn on reminders" once per computer.

## My calls (not the owner's)
- 15-minute cadence suggestion; endpoint tolerates any cadence.
- Lead time: 30 minutes before the stored due moment, one constant in a config file.
- Recipients as listed above.
- Secret in an Authorization header, not in the URL, so access logs do not capture it.
- Batch cap of 200 per call.

## Rollout
When first deployed, items already past due are stamped as reminded in the migration so the first call does not flood people with old reminders.

## Left to the builder
File layout, notification wording, icon, and test details.
