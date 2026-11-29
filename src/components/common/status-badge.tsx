import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

/** One status vocabulary across modules so the same word always looks the same. */
const TONES: Record<string, Tone> = {
  // generic
  active: "success", inactive: "neutral", archived: "neutral", blocked: "danger",
  B2B: "info", B2C: "warning",
  // enquiries / samples / quotations
  new: "info", contacted: "info", interested: "info", quotation_sent: "warning", converted: "success", lost: "danger",
  requested: "info", preparing: "warning", shared: "info", feedback_pending: "warning", closed: "neutral",
  draft: "neutral", sent: "info", accepted: "success", rejected: "danger", expired: "neutral",
  // orders
  pending_confirmation: "warning", confirmed: "success", processing: "info", ready_for_dispatch: "info",
  partially_dispatched: "warning", dispatched: "info", delivered: "success", completed: "success", on_hold: "warning", cancelled: "danger",
  // payments
  unpaid: "danger", partially_paid: "warning", paid: "success", issued: "info", refunded: "neutral", partially_refunded: "warning",
  // dispatch
  pending_approval: "warning", approved: "success", packed: "info", failed: "danger",
  // tasks / follow-ups
  pending: "warning", in_progress: "info", missed: "danger", overdue: "danger",
  // attendance
  working: "info", not_checked_in: "warning", absent: "danger", missing_checkout: "danger",
  // priority
  low: "neutral", medium: "info", high: "warning", urgent: "danger",
};

const STYLES: Record<Tone, string> = {
  success: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  danger: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  info: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  neutral: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = TONES[status] ?? "neutral";
  return (
    <Badge variant="secondary" className={cn("border-0 font-medium capitalize", STYLES[tone])}>
      {label ?? status.replace(/_/g, " ")}
    </Badge>
  );
}
