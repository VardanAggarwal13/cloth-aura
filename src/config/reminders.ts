/** How long before its due time a follow-up or payment promise that has a time of day is reminded. */
export const REMINDER_LEAD_MINUTES = 30;
/** Most reminders of one kind sent in a single call of the endpoint; the rest go out on the next call. */
export const REMINDER_BATCH = 200;
