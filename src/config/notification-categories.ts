/** The kinds of notification a role can switch off, and how a notification's type maps onto them. */
export const NOTIFICATION_CATEGORIES = [
  { id: "orders", label: "Orders", hint: "New orders, status changes, holds and cancellations" },
  { id: "dispatches", label: "Dispatches", hint: "Shipments sent, delivered or failed, and approvals" },
  { id: "payments", label: "Payments", hint: "Payments received" },
  { id: "tasks", label: "Tasks", hint: "Tasks assigned and completed" },
  { id: "enquiries", label: "Enquiries & follow-ups", hint: "Enquiries, follow-ups and digital samples assigned to someone" },
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["id"];

/** null = a kind that cannot be switched off. */
export function categoryOfType(type: string): NotificationCategory | null {
  const head = type.split(".")[0];
  if (head === "order") return "orders";
  if (head === "dispatch") return "dispatches";
  if (head === "payment") return "payments";
  if (head === "task") return "tasks";
  if (["enquiry", "followup", "follow_up", "sample", "quotation"].includes(head)) return "enquiries";
  return null;
}

export const RETENTION_CHOICES = [1, 3, 7, 14, 30] as const;
export const MAX_RETENTION_DAYS = 30;
