"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PaymentDialog } from "@/components/sales/payment-dialog";
import { PickOrderDialog, PromiseDialog } from "@/components/sales/promise-dialog";
import { api } from "@/lib/api/client";
import { formatINR } from "@/lib/format";

export interface ReceivablePromise {
  _id: string;
  customerId: string;
  customerName?: string;
  orderId?: string;
  promisedAmount?: number;
  expectedMethod?: string;
}

/**
 * "The customer paid what they promised": records the money (against an order, or as an old balance), closes the promise and
 * links the two, then offers to schedule whatever is still unpaid. One flow for every page that lists payment promises
 * (Payments > Expected and Follow-ups), so they can never disagree. Render `node` once on the page and call `start(promise)`.
 */
export function useReceivePromise(onDone: () => void): { start: (p: ReceivablePromise) => void; node: ReactNode } {
  const [pickFor, setPickFor] = useState<ReceivablePromise | null>(null);
  const [payFor, setPayFor] = useState<{ promise: ReceivablePromise; order: { _id: string; outstandingAmount: number } | null } | null>(null);
  const [rest, setRest] = useState<{ promise: ReceivablePromise; remaining: number; paid: number } | null>(null);
  const [restPromise, setRestPromise] = useState<{ promise: ReceivablePromise; remaining: number } | null>(null);

  async function start(p: ReceivablePromise) {
    if (!p.orderId) return setPickFor(p);
    try {
      const o = await api<{ outstandingAmount: number; status: string }>("GET", `/orders/${p.orderId}`);
      if (o.data.outstandingAmount <= 0) return toast.error("That order has nothing left to pay. Link a different order, or edit the promise.");
      setPayFor({ promise: p, order: { _id: p.orderId, outstandingAmount: o.data.outstandingAmount } });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not load the order"); }
  }

  async function finish(p: ReceivablePromise, paymentId?: string, paid?: number) {
    const promised = p.promisedAmount ?? 0;
    const result = paid && promised && paid < promised ? `Part received: ${formatINR(paid)} of ${formatINR(promised)}` : paid && promised && paid > promised ? `Received ${formatINR(paid)} (${formatINR(paid - promised)} more than promised)` : "Payment received";
    try {
      await api("POST", `/follow-ups/${p._id}/complete`, { result, paymentId });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Payment saved, but the promise could not be closed"); }
    onDone();
    if (paid && promised && paid < promised) setRest({ promise: p, remaining: promised - paid, paid });
    else if (paid && promised && paid > promised) toast.info(`${formatINR(paid - promised)} more than promised was recorded.`);
  }

  const node = (
    <>
      {pickFor && <PickOrderDialog open customerId={pickFor.customerId} customerName={pickFor.customerName} onOpenChange={(o) => { if (!o) setPickFor(null); }} onPicked={(o) => setPayFor({ promise: pickFor, order: o })} />}
      {payFor && <PaymentDialog orderId={payFor.order?._id} customerId={payFor.promise.customerId} customerName={payFor.promise.customerName} outstanding={payFor.order?.outstandingAmount} defaultAmount={payFor.promise.promisedAmount} open onOpenChange={(o) => { if (!o) setPayFor(null); }} onSaved={(pid, paid) => finish(payFor.promise, pid, paid)} />}
      {rest && (
        <Dialog open onOpenChange={(o) => { if (!o) setRest(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Only part of it was received</DialogTitle>
              <DialogDescription>{rest.promise.customerName} paid {formatINR(rest.paid)} of the {formatINR(rest.promise.promisedAmount ?? 0)} promised. The {formatINR(rest.remaining)} balance is still pending.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Add the balance as a new expected payment so you are reminded to collect it.</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRest(null)}>No, that is all</Button>
              <Button onClick={() => { setRestPromise({ promise: rest.promise, remaining: rest.remaining }); setRest(null); }}>Add the {formatINR(rest.remaining)} balance</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {restPromise && <PromiseDialog open customerId={restPromise.promise.customerId} customerName={restPromise.promise.customerName} orderId={restPromise.promise.orderId} defaultAmount={restPromise.remaining} defaultMethod={restPromise.promise.expectedMethod} defaultNotes="Balance of an earlier promise" onOpenChange={(o) => { if (!o) setRestPromise(null); }} onSaved={onDone} />}
    </>
  );
  return { start, node };
}
