"use client";

import { useState } from "react";
import { Loader2, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/api/client";

export interface DeletableCustomer {
  _id: string;
  name: string;
  companyName?: string;
  customerCode: string;
}

/**
 * Confirmation step for deleting a customer. Nothing is deleted until the user presses "Delete customer".
 * If the customer has orders, quotations or payments the server refuses; the dialog then explains why and offers to
 * mark the customer Inactive instead (which keeps all their history).
 */
export function DeleteCustomerDialog({ customer, onClose, onDone }: { customer: DeletableCustomer; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const label = customer.companyName || customer.name;

  async function remove() {
    setBusy(true);
    try {
      await api("DELETE", `/customers/${customer._id}`);
      toast.success(`${label} was deleted`);
      onClose();
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "BUSINESS_RULE_VIOLATION") setBlocked(e.message);
      else toast.error(e instanceof Error ? e.message : "Could not delete the customer");
    } finally {
      setBusy(false);
    }
  }

  async function deactivate() {
    setBusy(true);
    try {
      await api("PATCH", `/customers/${customer._id}`, { status: "inactive" });
      toast.success(`${label} is now Inactive`);
      onClose();
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the customer");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-1 grid size-11 place-items-center rounded-full bg-red-100 text-red-600"><TriangleAlert className="size-5" /></div>
          <DialogTitle>{blocked ? "This customer can’t be deleted" : "Delete this customer?"}</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{label}</span> · <span className="font-mono text-xs">{customer.customerCode}</span>
          </DialogDescription>
        </DialogHeader>

        {blocked ? (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{blocked}</p>
        ) : (
          <div className="grid gap-2 text-sm text-muted-foreground">
            <p>This permanently removes the customer, together with their follow-ups, enquiries, sample requests, negotiated prices and linked tasks.</p>
            <p className="font-medium text-foreground">This cannot be undone.</p>
            <p>Customers who already have orders, quotations or payments are protected and can only be marked Inactive.</p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>{blocked ? "Close" : "Cancel"}</Button>
          {blocked ? (
            <Button onClick={deactivate} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Mark as Inactive</Button>
          ) : (
            <Button variant="destructive" onClick={remove} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete customer</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
