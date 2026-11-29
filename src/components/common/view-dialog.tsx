"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/common/status-badge";

/** Read-only summary of one payment or promise: the amount up top, the facts in a grid, the full note below. */
export function ViewDialog({ title, subtitle, status, amount, amountLabel, facts, note, noteLabel = "Note", links, onClose }: {
  title: string; subtitle?: string; status: string; amount?: string; amountLabel: string;
  facts: { label: string; value: React.ReactNode }[]; note?: string; noteLabel?: string; links?: { href: string; label: string }[]; onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3"><DialogTitle>{title}</DialogTitle><StatusBadge status={status} /></div>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>
        <div className="grid max-h-[65vh] gap-4 overflow-y-auto">
          <div className="rounded-2xl bg-primary/5 p-4">
            <p className="text-xs text-muted-foreground">{amountLabel}</p>
            <p className="mt-0.5 text-2xl font-bold tabular-nums text-primary">{amount ?? "—"}</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            {facts.map((x) => (
              <div key={x.label} className="min-w-0"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className="mt-0.5 break-words text-sm font-medium">{x.value || "—"}</dd></div>
            ))}
          </dl>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{noteLabel}</p>
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl border bg-muted/30 p-3 text-sm leading-relaxed">{note || <span className="text-muted-foreground">No note.</span>}</p>
          </div>
        </div>
        <DialogFooter>
          {links?.map((l) => <Link key={l.href} href={l.href as never} className="inline-flex h-9 items-center rounded-xl border px-3 text-sm font-medium hover:bg-muted">{l.label}</Link>)}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

