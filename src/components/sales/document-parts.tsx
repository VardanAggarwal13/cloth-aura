import { formatINR } from "@/lib/format";

export interface DocLine {
  _id?: string;
  productName: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
  lineTotal: number;
  priceSource?: string;
}

/** Read-only line table for quotations and orders (all amounts are server-calculated snapshots). */
export function LinesTable({ lines, extra }: { lines: DocLine[]; extra?: { header: string; cell: (l: DocLine) => React.ReactNode }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pr-3">Item</th><th className="px-3 text-right">Qty</th><th className="px-3 text-right">Rate</th>
            <th className="px-3 text-right">Discount</th><th className="px-3 text-right">GST</th>
            {extra?.map((e) => <th key={e.header} className="px-3 text-right">{e.header}</th>)}
            <th className="pl-3 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l._id ?? i} className="border-b last:border-0">
              <td className="py-2 pr-3"><div className="font-medium">{l.productName}</div><div className="text-xs text-muted-foreground">{[l.sku, l.priceSource?.replace(/_/g, " ")].filter(Boolean).join(" · ")}</div></td>
              <td className="px-3 text-right tabular-nums">{l.quantity}</td>
              <td className="px-3 text-right tabular-nums">{formatINR(l.unitPrice)}</td>
              <td className="px-3 text-right tabular-nums">{l.discountAmount ? formatINR(l.discountAmount) : "—"}</td>
              <td className="px-3 text-right tabular-nums">{l.taxRate ? `${l.taxRate}%` : "—"}</td>
              {extra?.map((e) => <td key={e.header} className="px-3 text-right tabular-nums">{e.cell(l)}</td>)}
              <td className="pl-3 text-right font-medium tabular-nums">{formatINR(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TotalsBlock({ rows }: { rows: { label: string; value: number; bold?: boolean }[] }) {
  return (
    <dl className="ml-auto mt-3 grid w-full max-w-xs gap-1 text-sm">
      {rows.map((r) => (
        <div key={r.label} className={`flex justify-between gap-4 ${r.bold ? "border-t pt-1.5 text-base font-semibold" : ""}`}>
          <dt className={r.bold ? "" : "text-muted-foreground"}>{r.label}</dt>
          <dd className="tabular-nums">{formatINR(r.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
