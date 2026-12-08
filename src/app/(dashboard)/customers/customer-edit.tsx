"use client";

import { useId, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { useCan } from "@/components/common/session-provider";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";
import { paiseToRupeesInput, rupeesToPaise } from "@/lib/format";

export interface EditAddress {
  label: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  country?: string;
  isDefault: boolean;
}

export interface EditableCustomer {
  _id: string;
  name: string;
  companyName?: string;
  customerType: "B2B" | "B2C";
  mobile?: string;
  alternateMobile?: string;
  email?: string;
  gstNumber?: string;
  status: string;
  addresses?: EditAddress[];
  assignedTo?: string;
  assignedToName?: string;
  creditSettings?: { creditEnabled: boolean; creditLimit: number | null };
}

const STATUS = [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "blocked", label: "Blocked" }];
const TYPES = [{ value: "B2C", label: "B2C – individual" }, { value: "B2B", label: "B2B – business" }];

interface AddressDraft { label: string; addressLine1: string; addressLine2: string; city: string; state: string; pincode: string; country: string; isDefault: boolean }
const blankAddress = (first: boolean): AddressDraft => ({ label: first ? "Main" : "", addressLine1: "", addressLine2: "", city: "", state: "", pincode: "", country: "India", isDefault: first });
const toDraft = (a: EditAddress): AddressDraft => ({ label: a.label, addressLine1: a.addressLine1, addressLine2: a.addressLine2 ?? "", city: a.city, state: a.state, pincode: a.pincode, country: a.country ?? "India", isDefault: a.isDefault });

/**
 * Edit every detail of a customer: type, names, contact numbers, email, GSTIN, addresses, who looks after them,
 * status and credit limit. Orders already placed keep the details they were created with.
 */
export function CustomerEdit({ customer, open, onOpenChange, onSaved }: { customer: EditableCustomer; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const uid = useId();
  const can = useCan();
  const canAssign = can("customers.customer.assign") && can("employees.employee.read");
  const [v, setV] = useState({
    customerType: customer.customerType,
    name: customer.name, companyName: customer.companyName ?? "", mobile: customer.mobile ?? "", alternateMobile: customer.alternateMobile ?? "",
    email: customer.email ?? "", gstNumber: customer.gstNumber ?? "", status: customer.status,
    creditEnabled: customer.creditSettings?.creditEnabled ?? false,
    creditLimit: customer.creditSettings?.creditLimit != null ? paiseToRupeesInput(customer.creditSettings.creditLimit) : "",
  });
  const [addresses, setAddresses] = useState<AddressDraft[]>((customer.addresses ?? []).map(toDraft));
  const [assignee, setAssignee] = useState<PickerOption | null>(customer.assignedTo ? { id: customer.assignedTo, label: customer.assignedToName ?? "Current assignee" } : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, val: string | boolean) => setV((s) => ({ ...s, [k]: val }));
  const b2b = v.customerType === "B2B";
  const setAddr = (i: number, patch: Partial<AddressDraft>) => setAddresses((list) => list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const makeDefault = (i: number) => setAddresses((list) => list.map((a, j) => ({ ...a, isDefault: j === i })));
  const removeAddr = (i: number) => setAddresses((list) => {
    const next = list.filter((_, j) => j !== i);
    if (next.length && !next.some((a) => a.isDefault)) next[0] = { ...next[0], isDefault: true };
    return next;
  });

  async function save() {
    const problems: Record<string, string> = {};
    if (v.name.trim().length < 2) problems.name = "Enter at least 2 characters";
    if (b2b && !v.companyName.trim()) problems.companyName = "Business name is required for B2B";
    if (!v.mobile.trim()) problems.mobile = "Enter a 10-digit mobile number";
    addresses.forEach((a, i) => {
      if (!a.label.trim()) problems[`addresses.${i}.label`] = "Give it a name, like Home or Shop";
      if (!a.addressLine1.trim()) problems[`addresses.${i}.addressLine1`] = "Required";
      if (!a.city.trim()) problems[`addresses.${i}.city`] = "Required";
      if (!a.state.trim()) problems[`addresses.${i}.state`] = "Required";
      if (!/^\d{6}$/.test(a.pincode.trim())) problems[`addresses.${i}.pincode`] = "6 digits";
    });
    let limit: number | null = null;
    if (v.creditEnabled) {
      limit = rupeesToPaise(v.creditLimit);
      if (limit === null) problems.creditLimit = "Enter a credit limit like 50000";
    }
    setErrors(problems);
    if (Object.keys(problems).length) return toast.error("Please fix the highlighted fields");

    const payload: Record<string, unknown> = {
      customerType: v.customerType,
      name: v.name, companyName: v.companyName.trim() || null, mobile: v.mobile, alternateMobile: v.alternateMobile.trim() || null,
      email: v.email.trim() || null, status: v.status,
      addresses: addresses.map((a) => ({ label: a.label.trim(), addressLine1: a.addressLine1.trim(), addressLine2: a.addressLine2.trim() || undefined, city: a.city.trim(), state: a.state.trim(), pincode: a.pincode.trim(), country: a.country.trim() || "India", isDefault: a.isDefault })),
      creditSettings: { creditEnabled: v.creditEnabled, creditLimit: v.creditEnabled ? limit : null },
    };
    if (b2b) payload.gstNumber = v.gstNumber.trim().toUpperCase() || null;
    if (canAssign && assignee && assignee.id !== customer.assignedTo) payload.assignedTo = assignee.id;

    setBusy(true);
    try {
      await api("PATCH", `/customers/${customer._id}`, payload);
      toast.success("Customer updated");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) {
        setErrors(Object.fromEntries(e.fieldErrors.map((f) => [f.field, f.message])));
        toast.error("Please fix the highlighted fields");
      } else toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full overflow-y-auto data-[side=right]:sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Edit customer</SheetTitle>
          <SheetDescription>Orders already placed keep the details they were created with.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Customer type" htmlFor={`${uid}-type`}>
              <Select items={TYPES} value={v.customerType} onValueChange={(t) => set("customerType", t ?? "B2C")}>
                <SelectTrigger id={`${uid}-type`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField label="Status" htmlFor={`${uid}-status`}>
              <Select items={STATUS} value={v.status} onValueChange={(s) => set("status", s ?? "active")}>
                <SelectTrigger id={`${uid}-status`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          </div>

          <FormField label={b2b ? "Contact person" : "Full name"} htmlFor={`${uid}-name`} error={{ message: errors.name }} required><Input id={`${uid}-name`} value={v.name} onChange={(e) => set("name", e.target.value)} /></FormField>
          {b2b && <FormField label="Business name" htmlFor={`${uid}-company`} error={{ message: errors.companyName }} required><Input id={`${uid}-company`} value={v.companyName} onChange={(e) => set("companyName", e.target.value)} /></FormField>}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Mobile" htmlFor={`${uid}-mobile`} error={{ message: errors.mobile }} required><Input id={`${uid}-mobile`} inputMode="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} /></FormField>
            <FormField label="Alternate mobile" htmlFor={`${uid}-alt`} error={{ message: errors.alternateMobile }}><Input id={`${uid}-alt`} inputMode="tel" value={v.alternateMobile} onChange={(e) => set("alternateMobile", e.target.value)} /></FormField>
          </div>
          <FormField label="Email" htmlFor={`${uid}-email`} error={{ message: errors.email }}><Input id={`${uid}-email`} type="email" value={v.email} onChange={(e) => set("email", e.target.value)} /></FormField>
          {b2b && <FormField label="GSTIN" htmlFor={`${uid}-gst`} error={{ message: errors.gstNumber }} hint="15 characters, e.g. 27ABCDE1234F1Z5"><Input id={`${uid}-gst`} className="uppercase" maxLength={15} value={v.gstNumber} onChange={(e) => set("gstNumber", e.target.value)} /></FormField>}

          <fieldset className="grid gap-3 rounded-xl border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">Addresses</legend>
            {addresses.length === 0 && <p className="text-sm text-muted-foreground">No address saved yet.</p>}
            {addresses.map((a, i) => (
              <div key={i} className="grid gap-3 rounded-lg bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                    <input type="radio" name={`${uid}-default`} checked={a.isDefault} onChange={() => makeDefault(i)} className="size-4 accent-[var(--primary)]" />
                    {a.isDefault ? "Default address" : "Make default"}
                  </label>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove address ${i + 1}`} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => removeAddr(i)}><Trash2 /></Button>
                </div>
                <FormField label="Name this address" htmlFor={`${uid}-a${i}-label`} error={{ message: errors[`addresses.${i}.label`] }}><Input id={`${uid}-a${i}-label`} placeholder="Home, Shop, Godown…" value={a.label} onChange={(e) => setAddr(i, { label: e.target.value })} /></FormField>
                <FormField label="Address line 1" htmlFor={`${uid}-a${i}-l1`} error={{ message: errors[`addresses.${i}.addressLine1`] }}><Input id={`${uid}-a${i}-l1`} value={a.addressLine1} onChange={(e) => setAddr(i, { addressLine1: e.target.value })} /></FormField>
                <FormField label="Address line 2" htmlFor={`${uid}-a${i}-l2`}><Input id={`${uid}-a${i}-l2`} value={a.addressLine2} onChange={(e) => setAddr(i, { addressLine2: e.target.value })} /></FormField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="City" htmlFor={`${uid}-a${i}-city`} error={{ message: errors[`addresses.${i}.city`] }}><Input id={`${uid}-a${i}-city`} value={a.city} onChange={(e) => setAddr(i, { city: e.target.value })} /></FormField>
                  <FormField label="State" htmlFor={`${uid}-a${i}-state`} error={{ message: errors[`addresses.${i}.state`] }}><Input id={`${uid}-a${i}-state`} value={a.state} onChange={(e) => setAddr(i, { state: e.target.value })} /></FormField>
                  <FormField label="PIN code" htmlFor={`${uid}-a${i}-pin`} error={{ message: errors[`addresses.${i}.pincode`] }}><Input id={`${uid}-a${i}-pin`} inputMode="numeric" maxLength={6} value={a.pincode} onChange={(e) => setAddr(i, { pincode: e.target.value })} /></FormField>
                  <FormField label="Country" htmlFor={`${uid}-a${i}-country`}><Input id={`${uid}-a${i}-country`} value={a.country} onChange={(e) => setAddr(i, { country: e.target.value })} /></FormField>
                </div>
              </div>
            ))}
            {errors.addresses && <p role="alert" className="text-xs text-destructive">{errors.addresses}</p>}
            <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={addresses.length >= 20} onClick={() => setAddresses((l) => [...l, blankAddress(l.length === 0)])}><Plus /> Add address</Button>
          </fieldset>

          {canAssign && (
            <FormField label="Assigned to" htmlFor={`${uid}-assignee`} hint="The employee who looks after this customer">
              <SearchSelect<{ _id: string; name: string; email: string }> id={`${uid}-assignee`} path="/employees" extraQuery={{ status: "active" }} value={assignee} onChange={setAssignee} toOption={(e) => ({ id: e._id, label: e.name, hint: e.email })} placeholder="Search employee" />
            </FormField>
          )}

          <fieldset className="grid gap-3 rounded-xl border p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">Credit limit</legend>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={`${uid}-credit`} className="text-sm font-normal">Enforce a credit limit for this customer</Label>
              <Switch id={`${uid}-credit`} checked={v.creditEnabled} onCheckedChange={(c) => set("creditEnabled", c)} />
            </div>
            {v.creditEnabled && <FormField label="Limit (₹)" htmlFor={`${uid}-limit`} error={{ message: errors.creditLimit }} hint="Also requires credit control to be switched on in Settings."><Input id={`${uid}-limit`} inputMode="decimal" value={v.creditLimit} onChange={(e) => set("creditLimit", e.target.value)} /></FormField>}
          </fieldset>

          <SheetFooter className="px-0">
            <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save changes</Button>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}
