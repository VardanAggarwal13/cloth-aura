"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ActionDialog } from "@/components/common/action-dialog";
import { StatusBadge } from "@/components/common/status-badge";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { customerOption, type CustomerLike } from "@/components/common/customer-picker";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";

export interface DispatchRecordLike {
  _id: string;
  dispatchNumber: string;
  orderId?: string | null;
  orderNumber?: string;
  customerId?: string | null;
  partyName?: string;
  customerName?: string;
  packageCount?: number;
  status: string;
  expectedDeliveryDate?: string;
  courier?: { provider?: string; trackingNumber?: string; trackingUrl?: string };
}

/** A dispatch is either still open ("Pending") or done. "Done" is stored as "delivered"; older records may sit in other in-between states. */
export const isDispatchDone = (status: string) => status === "delivered";
export const isDispatchOpen = (status: string) => !["delivered", "failed", "cancelled"].includes(status);
export function DispatchBadge({ status }: { status: string }) {
  return <StatusBadge status={isDispatchDone(status) ? "delivered" : isDispatchOpen(status) ? "pending" : status} label={isDispatchDone(status) ? "Done" : isDispatchOpen(status) ? "Pending" : undefined} />;
}

export const canEditDispatch = isDispatchOpen;
export const canDeleteDispatch = (d: { orderId?: string | null; status: string }) =>
  !d.orderId || !["dispatched", "delivered"].includes(d.status);

/** Formats an ISO/Date string as YYYY-MM-DD in Asia/Kolkata for `<input type="date">`. */
function toDateInput(d?: string) {
  if (!d) return "";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(dt);
}

/** Confirms that a dispatch has gone out. This is the only step after creating one. */
export function MarkDoneDialog({ dispatch, onClose, onDone }: { dispatch: Pick<DispatchRecordLike, "_id" | "dispatchNumber" | "orderId">; onClose: () => void; onDone: () => void }) {
  return (
    <ActionDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={`Mark ${dispatch.dispatchNumber} as done`}
      description={dispatch.orderId ? "The goods have gone out. The order's sent and delivered counts are updated." : "The goods have gone out to the party."}
      confirmLabel="Mark done"
      onConfirm={async () => { await api("POST", `/dispatches/${dispatch._id}/mark-done`); toast.success("Marked as done"); onDone(); }}
    />
  );
}

/** Edits party/packages (for direct dispatches), deliver-by date, and courier details. */
export function EditDispatchDialog({
  dispatch,
  onClose,
  onSaved,
}: {
  dispatch: DispatchRecordLike;
  onClose: () => void;
  onSaved: () => void;
}) {
  const direct = !dispatch.orderId;
  const initialParty = dispatch.partyName ?? dispatch.customerName ?? "";
  const [packages, setPackages] = useState(dispatch.packageCount ? String(dispatch.packageCount) : "");
  const [customer, setCustomer] = useState<PickerOption | null>(
    dispatch.customerId ? { id: dispatch.customerId, label: initialParty || "Selected customer" } : null,
  );
  const [typedName, setTypedName] = useState(dispatch.customerId ? "" : initialParty);
  const [deliverBy, setDeliverBy] = useState(toDateInput(dispatch.expectedDeliveryDate));
  const [provider, setProvider] = useState(dispatch.courier?.provider ?? "");
  const [trackingNumber, setTrackingNumber] = useState(dispatch.courier?.trackingNumber ?? "");
  const [trackingUrl, setTrackingUrl] = useState(dispatch.courier?.trackingUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const partyName = customer?.label ?? typedName;

  async function save() {
    setError(null);
    const body: Record<string, unknown> = {
      expectedDeliveryDate: deliverBy || null,
      courier: {
        ...(provider.trim() ? { provider: provider.trim() } : {}),
        ...(trackingNumber.trim() ? { trackingNumber: trackingNumber.trim() } : {}),
        ...(trackingUrl.trim() ? { trackingUrl: trackingUrl.trim() } : {}),
      },
    };
    if (direct) {
      const n = Number(packages.trim());
      if (!Number.isInteger(n) || n < 1) return setError("Enter the number of packages as a whole number.");
      if (!partyName.trim() || partyName.trim().length < 2) return setError("Enter or select the party this goes to.");
      body.packageCount = n;
      if (customer) {
        body.customerId = customer.id;
      } else {
        body.customerId = null;
        body.partyName = typedName.trim();
      }
    }
    setBusy(true);
    try {
      await api("PATCH", `/dispatches/${dispatch._id}`, body);
      toast.success("Dispatch updated");
      onClose();
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the dispatch");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {dispatch.dispatchNumber}</DialogTitle>
          <DialogDescription>
            {direct ? "Update packages, party, deliver-by date, or courier details." : `Shipment for order ${dispatch.orderNumber ?? "—"}. Update deliver-by date or courier details.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {direct && (
            <>
              <FormField label="Number of packages" htmlFor="edit-dsp-packages" required>
                <Input id="edit-dsp-packages" inputMode="numeric" value={packages} onChange={(e) => setPackages(e.target.value)} />
              </FormField>
              <FormField label="Party name" htmlFor="edit-dsp-party" required hint="Pick a customer, or type a name and choose “Use this name”.">
                {partyName ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                    <span className="min-w-0 truncate text-sm font-medium">{partyName}</span>
                    <Button type="button" variant="ghost" size="sm" aria-label="Change party" onClick={() => { setCustomer(null); setTypedName(""); }}>
                      <X className="size-4" /> Change
                    </Button>
                  </div>
                ) : (
                  <SearchSelect<CustomerLike>
                    id="edit-dsp-party"
                    path="/customers"
                    extraQuery={{ status: "active" }}
                    value={null}
                    onChange={setCustomer}
                    toOption={customerOption}
                    placeholder="Search by name, mobile number or email"
                    onCreate={(term) => { if (term.length >= 2) setTypedName(term); else setError("Type at least 2 characters for the party name."); }}
                    createLabel="Use this name"
                  />
                )}
              </FormField>
            </>
          )}
          <FormField label="Deliver by" htmlFor="edit-dsp-deliver-by">
            <Input id="edit-dsp-deliver-by" type="date" value={deliverBy} onChange={(e) => setDeliverBy(e.target.value)} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Courier" htmlFor="edit-dsp-courier">
              <Input id="edit-dsp-courier" value={provider} onChange={(e) => setProvider(e.target.value)} />
            </FormField>
            <FormField label="Tracking number" htmlFor="edit-dsp-track">
              <Input id="edit-dsp-track" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Tracking URL" htmlFor="edit-dsp-track-url">
            <Input id="edit-dsp-track-url" type="url" placeholder="https://..." value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Confirms and deletes a dispatch entry. */
export function DeleteDispatchDialog({
  dispatch,
  onClose,
  onDeleted,
}: {
  dispatch: Pick<DispatchRecordLike, "_id" | "dispatchNumber" | "orderId" | "status">;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const releasesOrder = !!dispatch.orderId && ["draft", "pending_approval", "approved", "packed"].includes(dispatch.status);
  return (
    <ActionDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      destructive
      title={`Delete ${dispatch.dispatchNumber}?`}
      description={releasesOrder ? "This removes the dispatch and releases its claimed quantities back to the order." : "This permanently removes the dispatch entry."}
      confirmLabel="Delete dispatch"
      onConfirm={async () => {
        await api("DELETE", `/dispatches/${dispatch._id}`);
        toast.success("Dispatch deleted");
        onDeleted();
      }}
    />
  );
}
