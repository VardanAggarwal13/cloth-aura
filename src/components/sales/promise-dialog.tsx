"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CustomerPicker } from "@/components/common/customer-picker";
import type { PickerOption } from "@/components/common/search-select";
import { FormField } from "@/components/forms/form-field";
import { METHOD_ITEMS } from "@/components/sales/payment-dialog";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatINR, paiseToRupeesInput, rupeesToPaise } from "@/lib/format";

export interface OrderOption { _id: string; orderNumber: string; grandTotal: number; outstandingAmount: number }
export interface EditablePromise {
  _id: string; customerId: string; customerName?: string; orderId?: string; promisedAmount?: number; expectedDate?: string; expectedMethod?: string;
  scheduledAt: string; dateOnly?: boolean; notes?: string;
}

const NONE = "none";
const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const istDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const istTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** The customer's orders that still have money due: what a payment can be linked to. */
export function useOpenOrders(customerId: string | undefined) {
  const r = useFetch<OrderOption[]>(customerId ? `/orders?customerId=${customerId}&hasBalance=true&limit=50&sortBy=createdAt` : null);
  return { orders: r.data ?? [], loading: r.loading };
}

/**
 * Note a payment a customer has promised ("I will release it in a day or two"): who, which order, how much, the day it
 * should arrive, how they will pay, and when to remind you. Pass `promise` to edit one.
 */
export function PromiseDialog({ open, onOpenChange, onSaved, promise, customerId, customerName, orderId, defaultAmount, defaultMethod, defaultNotes }: {
  open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void; promise?: EditablePromise; customerId?: string; customerName?: string; orderId?: string;
  /** Pre-fill for a new promise (e.g. the balance left after a part payment). Amount in paise. */
  defaultAmount?: number; defaultMethod?: string; defaultNotes?: string;
}) {
  const editing = !!promise;
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const cid = promise?.customerId ?? customerId ?? customer?.id;
  const { orders, loading: ordersLoading } = useOpenOrders(cid);
  const [order, setOrder] = useState(promise?.orderId ?? orderId ?? NONE);
  const [amount, setAmount] = useState(promise?.promisedAmount ? paiseToRupeesInput(promise.promisedAmount) : defaultAmount ? paiseToRupeesInput(defaultAmount) : "");
  const [expected, setExpected] = useState(promise?.expectedDate ? istDate(promise.expectedDate) : "");
  const [method, setMethod] = useState(promise?.expectedMethod ?? defaultMethod ?? NONE);
  const [remindDate, setRemindDate] = useState(promise ? istDate(promise.scheduledAt) : "");
  const [remindTime, setRemindTime] = useState(promise && !promise.dateOnly ? istTime(promise.scheduledAt) : "");
  const [notes, setNotes] = useState(promise?.notes ?? defaultNotes ?? "");
  const [busy, setBusy] = useState(false);

  const orderItems = [{ value: NONE, label: "Not linked to an order" }, ...orders.map((o) => ({ value: o._id, label: `${o.orderNumber} · ${formatINR(o.outstandingAmount)} due` }))];
  const methodItems = [{ value: NONE, label: "Not decided" }, ...METHOD_ITEMS];
  // The order the promise is already tied to may be fully paid by now and missing from the list: keep it selectable.
  if (order !== NONE && !orderItems.some((i) => i.value === order)) orderItems.push({ value: order, label: "Linked order" });

  function pickOrder(v: string) {
    setOrder(v);
    const o = orders.find((x) => x._id === v);
    if (o && !amount) setAmount(paiseToRupeesInput(o.outstandingAmount));
  }

  async function save() {
    if (!cid) return toast.error("Choose the customer");
    if (!expected) return toast.error("Choose the day they promised the payment");
    let promisedAmount: number | undefined;
    if (amount.trim()) {
      const p = rupeesToPaise(amount);
      if (p == null || p <= 0) return toast.error("Enter the amount in rupees, e.g. 25000 or 25000.50");
      promisedAmount = p;
    }
    const expectedDate = new Date(`${expected}T23:59:00+05:30`).toISOString();
    const rd = remindDate || expected;
    const scheduledAt = new Date(`${rd}T${remindTime || "23:59"}:00+05:30`).toISOString();
    setBusy(true);
    try {
      if (promise) {
        await api("PATCH", `/follow-ups/${promise._id}`, {
          promisedAmount: promisedAmount ?? null, expectedDate, expectedMethod: method === NONE ? null : method, orderId: order === NONE ? null : order,
          scheduledAt, dateOnly: !remindTime, notes: notes.trim(),
        });
      } else {
        await api("POST", "/follow-ups", {
          customerId: cid, purpose: "payment", orderId: order === NONE ? undefined : order, promisedAmount, expectedDate, expectedMethod: method === NONE ? undefined : method,
          scheduledAt, dateOnly: !remindTime, notes: notes.trim() || undefined,
        });
      }
      toast.success(editing ? "Expected payment updated" : "Saved. You will be reminded on the dashboard.");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit expected payment" : "Expected payment"}</DialogTitle>
          <DialogDescription>Note what the customer promised. It shows on the dashboard and on the order, and turns red if the money has not arrived by then.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {editing || customerId ? (
            <p className="text-sm"><span className="text-muted-foreground">Customer: </span><span className="font-medium">{promise?.customerName ?? customerName ?? "Selected customer"}</span></p>
          ) : (
            <FormField label="Customer" htmlFor="pr-customer" required><CustomerPicker id="pr-customer" value={customer} onChange={(c) => { setCustomer(c); setOrder(NONE); }} inline /></FormField>
          )}
          <FormField label="Order" htmlFor="pr-order" hint={cid && !ordersLoading && orders.length === 0 ? "This customer has no confirmed order with money due." : "Optional. Link the payment to the order it is for."}>
            <Select items={orderItems} value={order} onValueChange={(v) => pickOrder(v ?? NONE)} disabled={!cid}>
              <SelectTrigger id="pr-order" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{orderItems.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <FormField label="Amount promised (₹)" htmlFor="pr-amount"><Input id="pr-amount" inputMode="decimal" placeholder="e.g. 25000" value={amount} onChange={(e) => setAmount(e.target.value)} /></FormField>
            <FormField label="How will they pay?" htmlFor="pr-method">
              <Select items={methodItems} value={method} onValueChange={(v) => setMethod(v ?? NONE)}>
                <SelectTrigger id="pr-method" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{methodItems.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField label="Payment expected on" htmlFor="pr-expected" required><Input id="pr-expected" type="date" min={editing ? undefined : todayIst()} value={expected} onChange={(e) => setExpected(e.target.value)} /></FormField>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <FormField label="Next follow-up date" htmlFor="pr-remind" hint="When to call them. Empty = the expected day."><Input id="pr-remind" type="date" min={editing ? undefined : todayIst()} value={remindDate} onChange={(e) => setRemindDate(e.target.value)} /></FormField>
            <FormField label="Follow-up time" htmlFor="pr-remind-time" hint="Optional"><Input id="pr-remind-time" type="time" value={remindTime} onChange={(e) => setRemindTime(e.target.value)} /></FormField>
          </div>
          <FormField label="What did they say?" htmlFor="pr-notes"><Textarea id="pr-notes" rows={3} maxLength={2000} placeholder="e.g. Owner said he will release the payment in 1–2 days" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editing ? "Save changes" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Step before recording a payment from the Payments page (or a promise with no order): which order is this money for? */
export function PickOrderDialog({ open, onOpenChange, customerId, customerName, onPicked }: {
  open: boolean; onOpenChange: (o: boolean) => void; customerId?: string; customerName?: string; onPicked: (o: OrderOption | null, customer: { id: string; name: string }, partyDue?: number) => void;
}) {
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const cid = customerId ?? customer?.id;
  const { orders, loading } = useOpenOrders(cid);
  const [order, setOrder] = useState<string>("");
  const NO_ORDER = "none";
  const partyDue = orders.reduce((a, o) => a + o.outstandingAmount, 0);
  const items = [
    { value: NO_ORDER, label: orders.length > 0 ? `Whole party balance · ${formatINR(partyDue)} due (taken from the oldest orders first)` : "No open order: old / previous balance" },
    ...orders.map((o) => ({ value: o._id, label: `${o.orderNumber} · ${formatINR(o.outstandingAmount)} due of ${formatINR(o.grandTotal)}` })),
  ];
  const chosen = order && order !== NO_ORDER ? orders.find((o) => o._id === order) : undefined;
  const ready = !!cid && (order === NO_ORDER || !!chosen);
  const who = customerId ? { id: customerId, name: customerName ?? "" } : customer ? { id: customer.id, name: customer.label } : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Record payment</DialogTitle><DialogDescription>Choose the party. The money is taken off their total balance (oldest orders first), or pick one specific order if it is for that order only.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          {customerId ? <p className="text-sm"><span className="text-muted-foreground">Customer: </span><span className="font-medium">{customerName}</span></p> : (
            <FormField label="Customer" htmlFor="po-customer" required><CustomerPicker id="po-customer" value={customer} onChange={(c) => { setCustomer(c); setOrder(""); }} allowCreate={false} /></FormField>
          )}
          <FormField label="What is this payment for?" htmlFor="po-order" required hint={cid && !loading && orders.length === 0 ? "This party has no order with money due, so it will be recorded as an old balance." : undefined}>
            <Select items={items} value={order} onValueChange={(v) => setOrder(v ?? "")} disabled={!cid}>
              <SelectTrigger id="po-order" className="w-full"><SelectValue placeholder={cid ? "Choose an order or old balance" : "Choose the customer first"} /></SelectTrigger>
              <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!ready} onClick={() => { if (ready && who) { onOpenChange(false); onPicked(chosen ?? null, who, !chosen && orders.length > 0 ? partyDue : undefined); } }}>Continue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
