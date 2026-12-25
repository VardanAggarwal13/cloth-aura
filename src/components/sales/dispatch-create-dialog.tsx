"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";
import { claimableQuantity } from "@/modules/orders/order.logic";

export interface DispatchableItem {
  _id: string;
  productName: string;
  sku?: string;
  quantity: number;
  cancelledQuantity?: number;
  dispatchReservedQuantity?: number;
}

/** Creates a (partial) dispatch. Quantities are capped at what is still claimable; the server re-checks. */
export function DispatchCreateDialog({ orderId, items, open, onOpenChange, onSaved }: { orderId: string; items: DispatchableItem[]; open: boolean; onOpenChange: (o: boolean) => void; onSaved: (dispatchId: string) => void }) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [provider, setProvider] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    const chosen: { orderItemId: string; quantity: number }[] = [];
    for (const it of items) {
      const raw = (qty[it._id] ?? "").trim();
      if (!raw) continue;
      const n = Number(raw);
      const free = claimableQuantity(it);
      if (!Number.isInteger(n) || n < 1) return setError(`${it.productName}: enter a whole number.`);
      if (n > free) return setError(`${it.productName}: only ${free} left to dispatch.`);
      chosen.push({ orderItemId: it._id, quantity: n });
    }
    if (!chosen.length) return setError("Enter a quantity for at least one item.");
    setBusy(true);
    try {
      const r = await api<{ _id: string }>("POST", "/dispatches", { orderId, items: chosen, courier: provider.trim() ? { provider: provider.trim() } : {} });
      toast.success("Dispatch created");
      setQty({}); setProvider("");
      onOpenChange(false);
      onSaved(r.data._id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the dispatch");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>New dispatch</DialogTitle><DialogDescription>Send part or all of the order. Leave an item blank to skip it.</DialogDescription></DialogHeader>
        <div className="grid gap-2">
          {items.map((it) => {
            const free = claimableQuantity(it);
            return (
              <div key={it._id} className="grid grid-cols-[1fr_6rem] items-center gap-3 rounded-lg border p-2.5">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{it.productName}</div><div className="text-xs text-muted-foreground">{free} of {it.quantity} left to dispatch</div></div>
                <Input aria-label={`Quantity of ${it.productName}`} inputMode="numeric" disabled={free === 0} placeholder={free === 0 ? "—" : "0"} value={qty[it._id] ?? ""} onChange={(e) => setQty((q) => ({ ...q, [it._id]: e.target.value }))} />
              </div>
            );
          })}
          <FormField label="Courier" htmlFor="dsp-courier" hint="Optional. Tracking details can be added by editing the dispatch."><Input id="dsp-courier" value={provider} onChange={(e) => setProvider(e.target.value)} /></FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Create dispatch</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
