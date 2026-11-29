import { z } from "zod";
import { AppError, forbidden } from "@/lib/errors/app-error";
import { objectId } from "@/lib/api/pagination";
import { lineAmounts, sumLines, type Totals } from "@/lib/tax/money";
import { resolvePrices } from "@/modules/pricing/pricing.service";
import { scopeFor, type AuthContext } from "@/modules/permissions/permission.service";

export const lineRequest = z.object({
  productId: objectId,
  variantId: objectId.nullable().optional(),
  quantity: z.number().int().min(1).max(10_000_000),
  /** Manual price override (paise). Needs pricing.price.override + a reason; audited. */
  overrideUnitPrice: z.number().int().min(0).max(1_000_000_000).optional(),
  /** Line discount (paise). Same permission and reason requirement as an override. */
  discountAmount: z.number().int().min(0).max(1_000_000_000).optional(),
  overrideReason: z.string().trim().min(3).max(300).optional(),
  /** GST % for this line instead of the product's. Same permission and reason requirement as a price override. */
  overrideTaxRate: z.number().min(0).max(100).optional(),
  /** The name printed for this line instead of the product's own name. */
  displayName: z.string().trim().min(1).max(160).optional(),
  /** Extra text printed under the name (size, colour, delivery note...). */
  description: z.string().trim().max(500).optional(),
});
export type LineRequest = z.infer<typeof lineRequest>;

export interface SnapshotLine {
  productId: string;
  variantId: string | null;
  productName: string;
  description?: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
  taxableValue: number;
  taxAmount: number;
  lineTotal: number;
  priceSource: string;
  override?: { by: string; reason: string; originalUnitPrice: number };
}

/**
 * Prices every line on the server and returns immutable snapshots + totals.
 * The client may suggest an override/discount but it is honoured only with permission and a reason.
 */
export async function buildPricedLines(ctx: AuthContext, customerId: string, requests: LineRequest[], ): Promise<{ lines: SnapshotLine[]; totals: Totals; overrides: { productName: string; from: number; to: number; discount: number; reason: string }[] }> {
  const resolved = await resolvePrices(customerId, requests.map((r) => ({ productId: r.productId, variantId: r.variantId ?? null, quantity: r.quantity })));
  const canOverride = !!(await scopeFor(ctx, "pricing.price.override"));
  const overrides: { productName: string; from: number; to: number; discount: number; reason: string }[] = [];

  const lines = requests.map((req, i) => {
    const r = resolved[i];
    const wantsOverride = req.overrideUnitPrice !== undefined || (req.discountAmount ?? 0) > 0 || (req.overrideTaxRate !== undefined && req.overrideTaxRate !== r.taxRate);
    if (wantsOverride) {
      if (!canOverride) throw forbidden("You are not allowed to override prices or apply discounts");
      if (!req.overrideReason) throw new AppError("VALIDATION_ERROR", "A reason is required for a price override or discount", [{ field: "overrideReason", message: "Required" }]);
    }
    const unitPrice = req.overrideUnitPrice ?? r.unitPrice;
    const taxRate = req.overrideTaxRate ?? r.taxRate;
    const a = lineAmounts({ quantity: req.quantity, unitPrice, discountAmount: req.discountAmount ?? 0, taxRate });
    if ((req.discountAmount ?? 0) > a.gross) throw new AppError("VALIDATION_ERROR", "Discount cannot exceed the line value", [{ field: "discountAmount", message: "Too large" }]);
    if (wantsOverride) overrides.push({ productName: r.productName, from: r.unitPrice, to: unitPrice, discount: req.discountAmount ?? 0, reason: req.overrideReason! });
    return {
      productId: r.productId,
      variantId: r.variantId ?? null,
      productName: req.displayName ?? r.productName,
      ...(req.description ? { description: req.description } : {}),
      sku: r.sku,
      quantity: req.quantity,
      unitPrice,
      discountAmount: a.discount,
      taxRate,
      taxableValue: a.taxable,
      taxAmount: a.tax,
      lineTotal: a.total,
      priceSource: wantsOverride ? "manual_override" : r.priceSource,
      ...(wantsOverride ? { override: { by: String(ctx.employeeId), reason: req.overrideReason!, originalUnitPrice: r.unitPrice } } : {}),
    } satisfies SnapshotLine;
  });

  return { lines, totals: sumLines(lines.map((l) => ({ gross: l.quantity * l.unitPrice, discount: l.discountAmount, taxable: l.taxableValue, tax: l.taxAmount, total: l.lineTotal }))), overrides };
}
