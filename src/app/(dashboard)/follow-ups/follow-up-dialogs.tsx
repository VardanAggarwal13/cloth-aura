"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { PickerOption } from "@/components/common/search-select";
import { CustomerPicker } from "@/components/common/customer-picker";
import { FormField } from "@/components/forms/form-field";
import { METHOD_ITEMS } from "@/components/sales/payment-dialog";
import { useOpenOrders } from "@/components/sales/promise-dialog";
import { api } from "@/lib/api/client";
import { formatINR, rupeesToPaise } from "@/lib/format";

export const PURPOSES = [
  { value: "payment", label: "Payment promise" },
  { value: "enquiry", label: "Enquiry / interest" },
  { value: "order", label: "Order" },
  { value: "other", label: "Other" },
];

const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/**
 * Add a follow-up by hand: who, what they promised, and the day. If the customer only gave a day ("I will pay tomorrow"),
 * leave the time empty and it stays due until the end of that day.
 * Pass `customerId` when opened from a customer/enquiry page; otherwise the user picks the customer here.
 */
export function FollowUpDialog({ open, onOpenChange, customerId, enquiryId, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; customerId?: string; enquiryId?: string; onSaved: () => void }) {
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [purpose, setPurpose] = useState(customerId && enquiryId ? "enquiry" : "payment");
  const [purposeDetail, setPurposeDetail] = useState("");
  const [order, setOrder] = useState("none");
  const [method, setMethod] = useState("none");
  const { orders } = useOpenOrders(purpose === "payment" ? (customerId ?? customer?.id) : undefined);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const cid = customerId ?? customer?.id;
    if (!cid) return toast.error("Choose the customer");
    if (purpose === "other" && !purposeDetail.trim()) return toast.error("Tell us what the follow-up is about");
    if (!date) return toast.error("Choose the date they promised");
    let promisedAmount: number | undefined;
    if (purpose === "payment" && amount.trim()) {
      const p = rupeesToPaise(amount);
      if (p == null) return toast.error("Enter the amount in rupees, e.g. 25000 or 25000.50");
      promisedAmount = p;
    }
    setBusy(true);
    try {
      await api("POST", "/follow-ups", {
        customerId: cid,
        enquiryId,
        purpose,
        purposeDetail: purpose === "other" ? purposeDetail.trim() : undefined,
        orderId: purpose === "payment" && order !== "none" ? order : undefined,
        expectedMethod: purpose === "payment" && method !== "none" ? method : undefined,
        promisedAmount,
        dateOnly: !time,
        scheduledAt: new Date(`${date}T${time || "23:59"}:00+05:30`).toISOString(),
        notes: notes.trim() || undefined,
      });
      toast.success("Follow-up saved. It will show as due on that day.");
      setCustomer(null); setOrder("none"); setMethod("none"); setPurposeDetail(""); setAmount(""); setDate(""); setTime(""); setNotes("");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the follow-up");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New follow-up</DialogTitle>
          <DialogDescription>Note what the customer told you and the day. The Follow-ups page and the dashboard will flag it when it is due, and again if it is still pending afterwards.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {!customerId && (
            <FormField label="Customer" htmlFor="fu-customer" required>
              <CustomerPicker id="fu-customer" value={customer} onChange={setCustomer} inline />
            </FormField>
          )}
          <div className={purpose === "payment" || purpose === "other" ? "grid items-start gap-3 sm:grid-cols-2" : "grid gap-3"}>
            <FormField label="About" htmlFor="fu-purpose" required>
              <Select items={PURPOSES} value={purpose} onValueChange={(v) => setPurpose(v ?? "other")}>
                <SelectTrigger id="fu-purpose" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{PURPOSES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            {purpose === "payment" && (
              <FormField label="Amount promised (₹)" htmlFor="fu-amount" hint="Optional"><Input id="fu-amount" inputMode="decimal" placeholder="e.g. 25000" value={amount} onChange={(e) => setAmount(e.target.value)} /></FormField>
            )}
            {purpose === "other" && (
              <FormField label="What is it about?" htmlFor="fu-purpose-detail" required>
                <Input id="fu-purpose-detail" maxLength={100} placeholder="e.g. Sample return" value={purposeDetail} onChange={(e) => setPurposeDetail(e.target.value)} />
              </FormField>
            )}
          </div>
          {purpose === "payment" && (
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <FormField label="For which order?" htmlFor="fu-order" hint="Optional">
                <Select items={[{ value: "none", label: "Not linked to an order" }, ...orders.map((o) => ({ value: o._id, label: `${o.orderNumber} · ${formatINR(o.outstandingAmount)} due` }))]} value={order} onValueChange={(v) => setOrder(v ?? "none")} disabled={!(customerId ?? customer?.id)}>
                  <SelectTrigger id="fu-order" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not linked to an order</SelectItem>
                    {orders.map((o) => <SelectItem key={o._id} value={o._id}>{o.orderNumber} · {formatINR(o.outstandingAmount)} due</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="How will they pay?" htmlFor="fu-method" hint="Optional">
                <Select items={[{ value: "none", label: "Not decided" }, ...METHOD_ITEMS]} value={method} onValueChange={(v) => setMethod(v ?? "none")}>
                  <SelectTrigger id="fu-method" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not decided</SelectItem>
                    {METHOD_ITEMS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
          )}
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <FormField label="Date they said" htmlFor="fu-date" required><Input id="fu-date" type="date" min={todayIst()} value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
            <FormField label="Time (optional)" htmlFor="fu-time"><Input id="fu-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
          </div>
          <p className="-mt-1 text-xs text-muted-foreground">Leave the time empty if they only gave a day. It stays due until the end of that day.</p>
          <FormField label="What did they say?" htmlFor="fu-notes"><Textarea id="fu-notes" rows={3} maxLength={2000} placeholder="e.g. Owner said he will release the payment tomorrow" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save follow-up</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CompleteFollowUpDialog({ open, onOpenChange, followUpId, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; followUpId: string; onSaved: () => void }) {
  const [result, setResult] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api("POST", `/follow-ups/${followUpId}/complete`, { result: result.trim() || undefined, nextFollowUpAt: next ? new Date(next).toISOString() : undefined });
      toast.success(next ? "Completed; next follow-up scheduled" : "Follow-up completed");
      setResult(""); setNext("");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not complete the follow-up");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Complete follow-up</DialogTitle>
          <DialogDescription>Record what happened (for example “paid ₹25,000” or “asked for another week”). If they gave a new date, set it below and a new follow-up is created.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <FormField label="Outcome" htmlFor="fu-result"><Textarea id="fu-result" rows={3} maxLength={1000} value={result} onChange={(e) => setResult(e.target.value)} /></FormField>
          <FormField label="Next follow-up" htmlFor="fu-next" hint="Optional"><Input id="fu-next" type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Complete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const istDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const istTime = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** Change when a (non-payment) follow-up is due, or what was said. Payment promises are edited with the Expected payment form. */
export function EditFollowUpDialog({ followUp, onClose, onSaved }: { followUp: { _id: string; customerName?: string; scheduledAt: string; dateOnly?: boolean; notes?: string }; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(istDate(followUp.scheduledAt));
  const [time, setTime] = useState(followUp.dateOnly ? "" : istTime(followUp.scheduledAt));
  const [notes, setNotes] = useState(followUp.notes ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!date) return toast.error("Choose the date");
    setBusy(true);
    try {
      await api("PATCH", `/follow-ups/${followUp._id}`, { scheduledAt: new Date(`${date}T${time || "23:59"}:00+05:30`).toISOString(), dateOnly: !time, notes: notes.trim() });
      toast.success("Follow-up updated");
      onClose();
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit follow-up</DialogTitle>
          <DialogDescription>{followUp.customerName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <FormField label="Date" htmlFor="efu-date" required><Input id="efu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
            <FormField label="Time (optional)" htmlFor="efu-time"><Input id="efu-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
          </div>
          <FormField label="What did they say?" htmlFor="efu-notes"><Textarea id="efu-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
