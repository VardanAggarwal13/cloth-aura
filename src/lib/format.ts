/** Money is stored as integer paise; these are the only conversions between paise and rupees. */
export const formatINR = (paise: number | null | undefined) =>
  paise == null
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(paise / 100);

/** "500", "500.5", "1,250.25" -> paise, or null when invalid. Avoids float rounding by parsing the digits. */
export function rupeesToPaise(input: string): number | null {
  const m = input.replace(/[,\s₹]/g, "").match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
}

export const paiseToRupeesInput = (paise: number) => (paise / 100).toFixed(2);

const TZ = "Asia/Kolkata";
export const formatDate = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: TZ }).format(new Date(d)) : "—";
export const formatDateTime = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: TZ }).format(new Date(d)) : "—";
