"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

export interface Slice { name: string; value: number; color: string }

export default function DonutChart({ data, center, sub }: { data: Slice[]; center: string; sub: string }) {
  const empty = data.every((d) => d.value === 0);
  return (
    <div className="relative size-44 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={empty ? [{ name: "none", value: 1, color: "var(--muted)" }] : data} dataKey="value" innerRadius="68%" outerRadius="100%" startAngle={90} endAngle={-270} strokeWidth={0} paddingAngle={empty ? 0 : 1}>
            {(empty ? [{ color: "var(--muted)" }] : data).map((d, i) => <Cell key={i} fill={d.color} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
        <div className="text-3xl font-semibold tabular-nums leading-none">{center}</div>
        {sub && <div className="mt-1 text-sm text-muted-foreground">{sub}</div>}
      </div>
    </div>
  );
}
