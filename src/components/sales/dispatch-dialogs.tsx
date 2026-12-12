"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ActionDialog } from "@/components/common/action-dialog";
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

export type DispatchAction = "submit" | "review" | "pack" | "ship" | "deliver" | "fail" | "cancel";

export const canEditDispatch = (status: string) => !["delivered", "failed", "cancelled"].includes(status);
export const canDeleteDispatch = (d: { orderId?: string | null; status: string }) =>
  !d.orderId || !["dispatched", "delivered"].includes(d.status);

/** Formats an ISO/Date string as YYYY-MM-DD in Asia/Kolkata for `<input type="date">`. */
function toDateInput(d?: string) {
  if (!d) return "";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(dt);
}

/** Confirmation dialog for simple status transitions (submit / pack / deliver / fail / cancel). */
export function DispatchStatusDialog({
  dispatch,
  action,
  onClose,
  onDone,
}: {
  dispatch: Pick<DispatchRecordLike, "_id" | "orderId">;
  action: Exclude<DispatchAction, "review" | "ship">;
  onClose: () => void;
  onDone: () => void;
}) {
  const post = async (path: string, body?: unknown) => {
    await api("POST", `/dispatches/${dispatch._id}/${path}`, body);
    onDone();
  };
  const COPY: Record<
    Exclude<DispatchAction, "review" | "ship">,
    { title: string; desc: string; cta: string; reason?: string; destructive?: boolean; run: (r: string) => Promise<void> }
  > = {
    submit: {
      title: "Submit for approval",
      desc: "Sends this draft dispatch into the approval/packing workflow.",
      cta: "Submit",
      run: async () => { await post("submit-for-approval"); toast.success("Submitted for approval"); },
    },
    pack: {
      title: "Mark as packed",
      desc: "The goods are packed and ready to hand to the courier.",
      cta: "Mark packed",
      run: async () => { await post("mark-packed"); toast.success("Marked as packed"); },
    },
    deliver: {
      title: "Mark as delivered",
      desc: "The customer received this shipment.",
      cta: "Mark delivered",
      run: async () => { await post("mark-delivered", {}); toast.success("Marked as delivered"); },
    },
    fail: {
      title: "Delivery failed",
      desc: dispatch.orderId ? "The quantities can be dispatched again." : "The delivery is recorded as failed.",
      cta: "Record failure",
      destructive: true,
      reason: "What went wrong?",
      run: async (r) => { await post("mark-failed", { reason: r }); toast.success("Failure recorded"); },
    },
    cancel: {
      title: "Cancel dispatch",
      desc: dispatch.orderId ? "Releases the quantities for a new dispatch." : "The shipment is called off.",
      cta: "Cancel dispatch",
      destructive: true,
      run: async () => { await post("cancel", {}); toast.success("Dispatch cancelled"); },
    },
  };
  const cfg = COPY[action];
  return (
    <ActionDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={cfg.title}
      description={cfg.desc}
      confirmLabel={cfg.cta}
      destructive={cfg.destructive}
      reasonLabel={cfg.reason}
      onConfirm={cfg.run}
    />
  );
}

/** Captures courier & tracking details when marking a dispatch as sent. */
export function ShipDialog({
  dispatch,
  onClose,
  onDone,
}: {
  dispatch: Pick<DispatchRecordLike, "_id" | "courier">;
  onClose: () => void;
  onDone: () => void;
}) {
  const [provider, setProvider] = useState(dispatch.courier?.provider ?? "");
  const [tracking, setTracking] = useState(dispatch.courier?.trackingNumber ?? "");
  const key = useState(() => crypto.randomUUID())[0];
  return (
    <ActionDialog
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title="Mark as dispatched"
      description="The shipment is recorded as sent. This can’t be repeated: a second click is ignored safely."
      confirmLabel="Mark dispatched"
      onConfirm={async () => {
        await api(
          "POST",
          `/dispatches/${dispatch._id}/mark-dispatched`,
          { courier: { ...(provider.trim() ? { provider: provider.trim() } : {}), ...(tracking.trim() ? { trackingNumber: tracking.trim() } : {}) } },
          { headers: { "Idempotency-Key": key } },
        );
        toast.success("Dispatched");
        onDone();
      }}
    >
      <div className="grid gap-3">
        <FormField label="Courier" htmlFor="ship-courier">
          <Input id="ship-courier" value={provider} onChange={(e) => setProvider(e.target.value)} />
        </FormField>
        <FormField label="Tracking number" htmlFor="ship-track">
          <Input id="ship-track" value={tracking} onChange={(e) => setTracking(e.target.value)} />
        </FormField>
      </div>
    </ActionDialog>
  );
}

/** Approves or rejects a dispatch waiting on approval. */
export function ReviewDialog({
  id,
  number,
  orderNumber,
  partyName,
  onClose,
  onDone,
}: {
  id: string;
  number: string;
  orderNumber?: string;
  partyName?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(kind: "approve" | "reject") {
    setError(null);
    if (kind === "reject" && reason.trim().length < 3) return setError("Please give a reason for rejecting.");
    setBusy(kind);
    try {
      await api("POST", `/dispatches/${id}/${kind}`, kind === "reject" ? { reason: reason.trim() } : { reason: reason.trim() || undefined });
      toast.success(kind === "approve" ? "Dispatch approved" : "Dispatch rejected");
      onClose();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the decision");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dispatch approval</DialogTitle>
          <DialogDescription>Check the shipment, then approve it or send it back with a reason.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/40 p-4 text-sm">
          <div><p className="text-xs text-muted-foreground">Dispatch</p><p className="font-semibold">{number}</p></div>
          <div><p className="text-xs text-muted-foreground">{orderNumber ? "Order" : "Party"}</p><p className="font-semibold">{orderNumber ?? partyName ?? "—"}</p></div>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="appr-reason" className="text-sm font-medium">Reason <span className="font-normal text-muted-foreground">(optional when approving)</span></label>
          <Textarea id="appr-reason" rows={4} maxLength={300} placeholder="Add a note for the team" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!!busy} onClick={() => decide("reject")}>Reject</Button>
          <Button disabled={!!busy} onClick={() => decide("approve")}>Approve</Button>
        </div>
      </DialogContent>
    </Dialog>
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
