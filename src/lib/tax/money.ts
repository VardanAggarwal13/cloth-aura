/** Pure money/GST helpers. Everything is integer paise; no floating-point arithmetic on totals. */

export interface LineInput {
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  /** GST percent, e.g. 5 or 2.5 */
  taxRate?: number;
}

export interface LineAmounts {
  gross: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
}

export function lineAmounts({ quantity, unitPrice, discountAmount = 0, taxRate = 0 }: LineInput): LineAmounts {
  const gross = quantity * unitPrice;
  const discount = Math.min(Math.max(discountAmount, 0), gross);
  const taxable = gross - discount;
  // rate is converted to basis points so decimals like 2.5% stay exact
  const tax = Math.round((taxable * Math.round(taxRate * 100)) / 10000);
  return { gross, discount, taxable, tax, total: taxable + tax };
}

export interface Totals {
  subtotal: number; // sum of gross
  discountTotal: number;
  taxableTotal: number;
  taxTotal: number;
  grandTotal: number;
}

export function sumLines(lines: LineAmounts[]): Totals {
  const t = lines.reduce(
    (a, l) => ({ subtotal: a.subtotal + l.gross, discountTotal: a.discountTotal + l.discount, taxableTotal: a.taxableTotal + l.taxable, taxTotal: a.taxTotal + l.tax }),
    { subtotal: 0, discountTotal: 0, taxableTotal: 0, taxTotal: 0 },
  );
  return { ...t, grandTotal: t.taxableTotal + t.taxTotal };
}

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();

/** Intra-state supply => CGST+SGST; inter-state => IGST. Unknown customer state is treated as intra-state. */
export function isIntraState(businessState?: string | null, customerState?: string | null): boolean {
  if (!norm(businessState) || !norm(customerState)) return true;
  return norm(businessState) === norm(customerState);
}

/** Splits tax so cgst + sgst always equals the line tax exactly. */
export function splitTax(tax: number, intra: boolean) {
  if (!intra) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
}

export const GSTIN_STATE_RE = /^\d{2}/;
