"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/forms/form-field";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from "@/config/payment-methods";
import { ApiError, api } from "@/lib/api/client";
import { formatINR, paiseToRupeesInput, rupeesToPaise } from "@/lib/format";

export const METHOD_ITEMS = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }));

export interface EditablePayment { _id: string; paymentNumber: string; amount: number; refundedAmount?: number; paymentMethod: string; paymentMethodDetail?: string; transactionReference?: string; paidAt: string; notes?: string }

/** yyyy-MM-ddTHH:mm in Indian time, for a datetime-local input. */
const toLocalInput = (iso: string) => new Date(new Date(iso).getTime() + 19_800_000).toISOString().slice(0, 16);

/**
 * Records a payment against an order, or (with `payment`) corrects one that was entered wrongly.
 * One Idempotency-Key per dialog session, so a double-click or a network retry can never record the money twice.
 * `outstanding` is what is still due on the order; when editing, the payment's own amount can be re-used on top of it.
 * `onSaved` receives the id of the payment that was recorded and the amount (paise) actually entered.
 */
export function PaymentDialog({ orderId, customerId, customerName, outstanding, partyDue, open, onOpenChange, onSaved, payment, defaultAmount }: {
  /** Leave `orderId` out to record money on account (an old balance with no order); then `customerId` is required. */
  orderId?: string; customerId?: string; customerName?: string; outstanding?: number; /** Party mode (no order): the party's total still due, in paise. The payment is spread over their oldest orders. */ partyDue?: number; open: boolean; onOpenChange: (o: boolean) => void; onSaved: (paymentId?: string, amount?: number) => void; payment?: EditablePayment; defaultAmount?: number;
}) {
  const editing = !!payment;
  const key = useRef(crypto.randomUUID());
  const onAccount = !orderId;
  const limit = onAccount ? (partyDue ?? Number.POSITIVE_INFINITY) : (outstanding ?? 0) + (payment?.amount ?? 0);
  const [amount, setAmount] = useState(payment ? paiseToRupeesInput(payment.amount) : onAccount ? (defaultAmount ? paiseToRupeesInput(Math.min(defaultAmount, partyDue ?? defaultAmount)) : "") : paiseToRupeesInput(Math.min(defaultAmount ?? outstanding ?? 0, outstanding ?? 0)));
  const [method, setMethod] = useState(payment?.paymentMethod ?? "upi");
  const [detail, setDetail] = useState(payment?.paymentMethodDetail ?? "");
  const [reference, setReference] = useState(payment?.transactionReference ?? "");
  const [paidAt, setPaidAt] = useState(payment ? toLocalInput(payment.paidAt) : "");
  const [notes, setNotes] = useState(payment?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    const paise = rupeesToPaise(amount);
    if (!paise || paise <= 0) return setError("Enter the amount received, like 20000 or 1250.50.");
    if (paise > limit) return setError(onAccount ? `That is more than the ${formatINR(limit)} this party owes.` : `That is more than the ${formatINR(limit)} that can be recorded on this order.`);
    if (method === "other" && !detail.trim()) return setError("Tell us which method it was, for example “Paytm wallet”.");
    setBusy(true);
    try {
      if (payment) {
        await api("PATCH", `/payments/${payment._id}`, {
          amount: paise, paymentMethod: method, paymentMethodDetail: method === "other" ? detail.trim() : null,
          transactionReference: reference.trim() || null, notes: notes.trim() || null,
          ...(paidAt ? { paidAt: new Date(`${paidAt}:00+05:30`).toISOString() } : {}),
        });
        toast.success("Payment updated");
        onOpenChange(false);
        onSaved(payment._id, paise);
      } else {
        const res = await api<{ _id: string }>("POST", "/payments", {
          ...(orderId ? { orderId } : { customerId }), amount: paise, paymentMethod: method, paymentMethodDetail: method === "other" ? detail.trim() : undefined,
          transactionReference: reference.trim() || undefined, notes: notes.trim() || undefined,
          ...(paidAt ? { paidAt: new Date(`${paidAt}:00+05:30`).toISOString() } : {}),
        }, { headers: { "Idempotency-Key": key.current } });
        toast.success("Payment recorded");
        key.current = crypto.randomUUID();
        onOpenChange(false);
        onSaved(res.data?._id, paise);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save the payment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${payment.paymentNumber}` : "Record payment"}</DialogTitle>
          <DialogDescription>
            {onAccount && partyDue != null
              ? `${customerName ?? "This party"} owes ${formatINR(partyDue)} in total. What you enter is taken off their balance, oldest orders first.`
              : onAccount
              ? `Old balance${customerName ? ` from ${customerName}` : ""}, not linked to any order. Use this for money a customer owed from before you started using the system.`
              : editing ? `Up to ${formatINR(limit)} can be recorded on this order. Changing the amount updates the order’s balance.` : `${formatINR(outstanding ?? 0)} is still due on this order.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-3 min-[420px]:grid-cols-2">
            <FormField label="Amount (₹)" htmlFor="pay-amount" required><Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></FormField>
            <FormField label="Method" htmlFor="pay-method">
              <Select items={METHOD_ITEMS} value={method} onValueChange={(v) => setMethod(v ?? "upi")}>
                <SelectTrigger id="pay-method" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{METHOD_ITEMS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          </div>
          {method === "other" && (
            <FormField label="Which method?" htmlFor="pay-method-detail" required hint="Saved with the payment, so you can see it later."><Input id="pay-method-detail" maxLength={100} placeholder="e.g. Paytm wallet, gift voucher" value={detail} onChange={(e) => setDetail(e.target.value)} /></FormField>
          )}
          <div className="grid gap-3 min-[420px]:grid-cols-2">
            <FormField label="Reference" htmlFor="pay-ref" hint="UPI / bank ID or cheque no."><Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} /></FormField>
            <FormField label="Received on" htmlFor="pay-date" hint={editing ? undefined : "Leave empty for now"}><Input id="pay-date" type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></FormField>
          </div>
          <FormField label="Notes" htmlFor="pay-notes"><Input id="pay-notes" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editing ? "Save changes" : "Record payment"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
