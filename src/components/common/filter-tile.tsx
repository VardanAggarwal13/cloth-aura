import { cn } from "@/lib/utils";

const TONES = {
  primary: { box: "border-primary/20 from-primary/10", icon: "bg-primary/15 text-primary", num: "text-primary" },
  amber: { box: "border-amber-200 from-amber-50 dark:border-amber-900 dark:from-amber-950/30", icon: "bg-amber-100 text-amber-600", num: "text-amber-700 dark:text-amber-300" },
  red: { box: "border-red-200 from-red-50 dark:border-red-900 dark:from-red-950/30", icon: "bg-red-100 text-red-600", num: "text-red-700 dark:text-red-300" },
  green: { box: "border-emerald-200 from-emerald-50 dark:border-emerald-900 dark:from-emerald-950/30", icon: "bg-emerald-100 text-emerald-600", num: "text-emerald-700 dark:text-emerald-300" },
} as const;

/** A summary card that is also a filter: it shows a count and, when clicked, limits the list to that group. */
export function FilterTile({ label, value, hint, icon, tone, active, onClick }: { label: string; value?: number; hint: string; icon: React.ReactNode; tone: keyof typeof TONES; active: boolean; onClick: () => void }) {
  const t = TONES[tone];
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("flex items-center gap-3 rounded-2xl border bg-gradient-to-br to-card p-4 text-left transition-all hover:shadow-md", t.box, active && "ring-2 ring-primary/40 shadow-md")}>
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", t.icon)}>{icon}</span>
      <span className="min-w-0">
        <span className={cn("block text-2xl font-bold leading-none tabular-nums", t.num)}>{value ?? "—"}</span>
        <span className="mt-1 block text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}
