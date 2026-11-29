/** Ways money can reach the showroom. Shared by payments, expected payments and the forms. */
export const PAYMENT_METHODS = ["cash", "upi", "bank_transfer", "cheque", "card", "razorpay", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
  card: "Card",
  razorpay: "Razorpay",
  other: "Other",
};

/** "UPI", or "Other: Paytm wallet" when the user named the method themselves. */
export function methodLabel(method: string, detail?: string | null): string {
  const base = PAYMENT_METHOD_LABEL[method as PaymentMethod] ?? method.replace(/_/g, " ");
  return method === "other" && detail ? `Other: ${detail}` : base;
}
