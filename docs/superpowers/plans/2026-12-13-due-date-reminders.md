# Due-date reminders Implementation Plan

> **For agentic workers:** Implemented natively in one session (owner said "go ahead"; no subagents).

**Goal:** Web-push + in-app reminders for follow-ups, payment promises and dispatch deliver-by dates, triggered by an external cron calling one secured endpoint.

**Architecture:** Each due record carries `reminderSentAt`; `runReminders()` claims due records atomically, creates bell notifications and sends Web Push to the recipients' saved browser subscriptions. `/api/cron/reminders` (Bearer secret) calls it.

**Tech Stack:** Next.js 16 route handlers, Mongoose 9, `web-push` (VAPID), a service worker in `public/sw.js`.

**Spec:** `docs/superpowers/specs/2026-12-13-due-date-reminders-design.md`

## Global Constraints
- Reminder lead: 30 minutes before for timed items (`REMINDER_LEAD_MINUTES`, `src/config/reminders.ts`); date-only items are due from the start of their IST day. No hour hardcoded.
- One reminder per item; stamp reset when its date/time changes.
- Endpoint auth `Authorization: Bearer <CRON_SECRET>`, constant-time compare; 503 if the secret is unset; batch cap 200 per kind.
- Existing meaning of "due": follow-up/payment promise = `scheduledAt` (+`dateOnly`, stored 23:59 IST); dispatch = `expectedDeliveryDate` (date only).

## Review Focus
- Two overlapping cron calls must not send a reminder twice (guarded `updateOne`).
- Completed/cancelled follow-ups and delivered/failed/cancelled dispatches never remind.
- Editing the date re-arms the reminder; a date moved into the past still reminds once.
- Dead push subscriptions (404/410) are removed; one failing subscription never blocks others.
- Wrong/missing secret reveals nothing.

### Task 1: Reminder core
**Files:** Create `src/config/reminders.ts`, `src/modules/reminders/reminder.service.ts`; Modify `src/modules/enquiries/enquiry.model.ts`, `src/modules/dispatches/dispatch.model.ts`, `src/modules/enquiries/crm-activity.service.ts` (reset on edit), `src/modules/dispatches/dispatch.service.ts` (reset on edit), `src/modules/notifications/notification.service.ts` (`notify` returns recipient ids).
**Produces:** `runReminders(now?: Date): Promise<{ followUps: number; dispatches: number; pushed: number }>`.
- [ ] Add `reminderSentAt` + partial indexes; reset it when scheduledAt/dateOnly/expectedDeliveryDate change.
- [ ] Implement `runReminders` (due queries, claim, notify, push).
- [ ] Verify on a throwaway DB (see Task 3).

### Task 2: Web push
**Files:** Create `src/modules/push/push.model.ts`, `src/modules/push/push.service.ts`, `src/app/api/v1/push/key/route.ts`, `src/app/api/v1/push/subscription/route.ts`, `public/sw.js`, `src/hooks/use-push.ts`; Modify `src/components/layouts/notification-menu.tsx`, `package.json`.
**Produces:** `sendPush(userIds: string[], payload: { title; body; url; tag }): Promise<number>`.
- [ ] Subscription model (unique endpoint), subscribe/unsubscribe routes (any signed-in user), public-key route.
- [ ] Service worker: show notification, focus/open url on click.
- [ ] Menu control to turn reminders on/off on this device.

### Task 3: Endpoint, rollout, verification
**Files:** Create `src/app/api/cron/reminders/route.ts`, `scripts/reminders-backfill.mts`; Modify `.env.example`.
- [ ] Route (GET+POST), secret check, JSON counts.
- [ ] Backfill script stamping already-past items.
- [ ] End-to-end check on a throwaway DB: auth, due/not-due, twice-call, edit re-arm, closed items, dead subscription.
