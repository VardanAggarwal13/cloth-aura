import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({ title, value, hint, icon: Icon, tone }: { title: string; value: string | number; hint?: string; icon?: LucideIcon; tone?: "warn" | "danger" }) {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardContent className="px-5 pt-5 pb-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          {Icon && <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary", tone === "warn" && "bg-amber-100 text-amber-700", tone === "danger" && "bg-red-100 text-destructive")}><Icon className="size-[18px]" /></span>}
        </div>
        <div className={cn("mt-3 text-3xl font-semibold leading-none tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>{typeof value === "number" ? value.toLocaleString("en-IN") : value}</div>
        {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

/** Label/value rows for detail panels. */
export function KeyValue({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs font-medium text-muted-foreground">{i.label}</dt>
          <dd className="mt-1 break-words text-sm font-medium">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
