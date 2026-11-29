"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";
import { SERIES } from "@/components/charts/sales-series";
import { formatINR } from "@/lib/format";

export interface BarPoint { period: string; "Order value": number; "Cash collected": number }

const axis = (v: number) => (v >= 10000000 ? `${(v / 10000000).toFixed(1)}Cr` : v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${v / 1000}k` : String(v));

function Tip({ active, payload, label }: TooltipContentProps<ValueType, NameType>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-44 rounded-xl border bg-popover p-3 text-sm shadow-lg">
      <p className="mb-2 text-xs font-semibold text-muted-foreground">{label}</p>
      <ul className="grid gap-1.5">
        {payload.map((p) => (
          <li key={String(p.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-muted-foreground"><span aria-hidden className="size-2.5 rounded-full" style={{ background: p.color }} />{p.name}</span>
            <span className="font-semibold tabular-nums">{formatINR(Number(p.value) * 100)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SalesBarChart({ data }: { data: BarPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} barGap={4} barCategoryGap="28%" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="period" tickLine={false} axisLine={false} fontSize={12} tickMargin={10} stroke="var(--muted-foreground)" />
        <YAxis tickLine={false} axisLine={false} fontSize={12} width={56} stroke="var(--muted-foreground)" tickFormatter={axis} />
        <Tooltip content={Tip} cursor={{ fill: "var(--muted)", opacity: 0.6 }} />
        {SERIES.map((s) => <Bar key={s.key} dataKey={s.key} fill={s.color} radius={[6, 6, 0, 0]} maxBarSize={44} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}
