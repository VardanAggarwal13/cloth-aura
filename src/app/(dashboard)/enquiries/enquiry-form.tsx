"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import type { PickerOption } from "@/components/common/search-select";
import { CustomerPicker } from "@/components/common/customer-picker";
import { LEAD_SOURCES, LEAD_SOURCE_LABEL } from "@/config/lead-sources";
import { FormField } from "@/components/forms/form-field";
import { api } from "@/lib/api/client";

const SOURCES = LEAD_SOURCES.map((v) => ({ value: v, label: LEAD_SOURCE_LABEL[v] }));

/** An existing enquiry being edited. The customer cannot be changed; the next follow-up is managed on the Follow-ups page. */
export interface EditableEnquiry {
  _id: string;
  enquiryNumber: string;
  customerName?: string;
  source: string;
  sourceDetail?: string;
  requirements?: { description?: string; estimatedQuantity?: number };
}

export function EnquiryForm({ open, onOpenChange, initialCustomer, enquiry, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; initialCustomer?: PickerOption; enquiry?: EditableEnquiry; onSaved?: () => void }) {
  const router = useRouter();
  const [customer, setCustomer] = useState<PickerOption | null>(initialCustomer ?? null);
  const [source, setSource] = useState(enquiry?.source ?? "phone");
  const [sourceDetail, setSourceDetail] = useState(enquiry?.sourceDetail ?? "");
  const [description, setDescription] = useState(enquiry?.requirements?.description ?? "");
  const [qty, setQty] = useState(enquiry?.requirements?.estimatedQuantity ? String(enquiry.requirements.estimatedQuantity) : "");
  const [followUp, setFollowUp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    if (!enquiry && !customer) return setError("Choose a customer.");
    if (qty && !/^[1-9]\d*$/.test(qty)) return setError("Estimated quantity must be a whole number.");
    setBusy(true);
    try {
      if (enquiry) {
        await api("PATCH", `/enquiries/${enquiry._id}`, {
          source,
          sourceDetail: source === "other" && sourceDetail.trim() ? sourceDetail.trim() : null,
          requirements: { description: description.trim() || undefined, estimatedQuantity: qty ? Number(qty) : undefined },
        });
        toast.success("Enquiry updated");
        onOpenChange(false);
        onSaved?.();
        return;
      }
      if (!customer) return;
      const r = await api<{ _id: string }>("POST", "/enquiries", {
        customerId: customer.id,
        source,
        sourceDetail: source === "other" && sourceDetail.trim() ? sourceDetail.trim() : undefined,
        requirements: { description: description.trim() || undefined, estimatedQuantity: qty ? Number(qty) : undefined },
        nextFollowUpAt: followUp ? new Date(followUp).toISOString() : undefined,
      });
      toast.success("Enquiry created");
      onOpenChange(false);
      router.push(`/enquiries/${r.data._id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the enquiry");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{enquiry ? `Edit ${enquiry.enquiryNumber}` : "New enquiry"}</SheetTitle>
          <SheetDescription>{enquiry ? "Change how they reached you or what they need. Use the Follow-ups page to reschedule the next follow-up." : "When a customer calls or messages you, search for them first. If they are new, add them right here."}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4">
          <FormField label="Customer" htmlFor="enq-customer" required>
            {enquiry ? <Input id="enq-customer" value={enquiry.customerName ?? ""} disabled readOnly /> : <CustomerPicker id="enq-customer" value={customer} onChange={setCustomer} inline />}
          </FormField>
          <FormField label="How did they reach you?" htmlFor="enq-source">
            <Select items={SOURCES} value={source} onValueChange={(v) => setSource(v ?? "phone")}>
              <SelectTrigger id="enq-source" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{SOURCES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          {source === "other" && (
            <FormField label="Which platform?" htmlFor="enq-source-detail" hint="Optional. Saved with the enquiry, e.g. Telegram, JustDial, LinkedIn">
              <Input id="enq-source-detail" maxLength={100} placeholder="Type the platform or place they contacted you from" value={sourceDetail} onChange={(e) => setSourceDetail(e.target.value)} />
            </FormField>
          )}
          <FormField label="Requirements" htmlFor="enq-desc">
            <Textarea id="enq-desc" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Estimated quantity" htmlFor="enq-qty"><Input id="enq-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></FormField>
            {!enquiry && <FormField label="Next follow-up" htmlFor="enq-fu"><Input id="enq-fu" type="datetime-local" value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></FormField>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <SheetFooter className="px-0">
            <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} {enquiry ? "Save changes" : "Create enquiry"}</Button>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}

