"use client";

import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** When set, a reason box is shown and the action is blocked until at least `minReason` characters are given. */
  reasonLabel?: string;
  minReason?: number;
  /** Runs the action. Throw to keep the dialog open; the message is shown as a toast. */
  onConfirm: (reason: string) => Promise<unknown>;
  children?: ReactNode;
}

/** One confirmation dialog for every state-changing action (confirm, cancel, approve, reject...). */
export function ActionDialog({ open, onOpenChange, title, description, confirmLabel, destructive, reasonLabel, minReason = 3, onConfirm, children }: Props) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = !!reasonLabel && reason.trim().length < minReason;

  async function run() {
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      setReason("");
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {reasonLabel && (
          <div className="grid gap-1.5">
            <Label htmlFor="action-reason">{reasonLabel}</Label>
            <Textarea id="action-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Back</Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={run} disabled={busy || blocked}>
            {busy && <Loader2 className="animate-spin" />} {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
