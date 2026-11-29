import { cn } from "@/lib/utils";

/** Cloth-Aura mark: a clothes hanger. Drawn inline so it takes the current text colour and never needs an asset. */
export function HangerMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={cn("size-8", className)} aria-hidden>
      <path d="M20 9V7.5a3.5 3.5 0 1 1 3.5 3.5" />
      <path d="M20 9 4.5 22.2A2.4 2.4 0 0 0 6.1 26.5h27.8a2.4 2.4 0 0 0 1.6-4.3L20 9Z" />
    </svg>
  );
}

export function BrandLogo({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <HangerMark className="size-9 shrink-0 text-primary" />
      {!collapsed && (
        <div className="leading-tight">
          <div className="text-[1.35rem] font-semibold tracking-tight text-foreground">Cloth-Aura</div>
          <div className="-mt-0.5 text-[11px] text-muted-foreground">Showroom CRM</div>
        </div>
      )}
    </div>
  );
}
