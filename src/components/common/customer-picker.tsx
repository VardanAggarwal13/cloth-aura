"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { useCan } from "@/components/common/session-provider";
import { CustomerForm, CustomerFormBody, type CreatedCustomer, type CustomerPrefill } from "@/app/(dashboard)/customers/customer-form";

/** The fields a customer picker needs. Every customer list/detail response contains them. */
export interface CustomerLike {
  _id: string;
  name: string;
  companyName?: string;
  customerCode?: string;
  customerType?: string;
  mobile: string;
  email?: string;
}

/** One consistent way to show a customer in any dropdown: the name, then their mobile number and email. */
export function customerOption(c: CustomerLike): PickerOption {
  const contact = [c.mobile, c.email].filter(Boolean).join(" · ");
  const who = c.companyName && c.companyName !== c.name ? `${c.companyName}` : c.name;
  return { id: c._id, label: who, hint: contact || c.customerCode };
}

/** Turns what the user typed into prefill values for a new customer: 10 digits is a number, something with "@" is an email, anything else a name. */
export function prefillFromSearch(term: string): CustomerPrefill {
  const t = term.trim();
  if (!t) return {};
  const digits = t.replace(/[\s-]/g, "").replace(/^(\+91|0091)(?=\d{10}$)/, "");
  if (/^\d{10}$/.test(digits)) return { mobile: digits };
  if (t.includes("@")) return { email: t };
  return { name: t };
}

/**
 * Search for a customer by any part of their name, business, mobile number or email. If they are not there yet,
 * "Add new customer" at the bottom of the list opens the customer form (pre-filled with what was typed) and selects the
 * new customer as soon as it is saved. Customers created here are the same customers as on the Customers page.
 */
export function CustomerPicker({ id, value, onChange, placeholder = "Search by name, mobile number or email", disabled, allowCreate = true, inline = false }: { id?: string; value: PickerOption | null; onChange: (o: PickerOption | null) => void; placeholder?: string; disabled?: boolean; allowCreate?: boolean; /** Add the new customer right here, inside the form that holds the picker, instead of opening another side panel. Use it inside panels and dialogs. */ inline?: boolean }) {
  const canCreate = useCan()("customers.customer.create") && allowCreate;
  const [creating, setCreating] = useState<CustomerPrefill | null>(null);
  const toOption = useMemo(() => (c: CustomerLike) => customerOption(c), []);

  // Inline: the new-customer fields replace the search box in place; nothing else opens.
  if (inline && creating) {
    return (
      <div className="grid gap-3 rounded-xl border bg-muted/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">New customer</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(null)}>← Back to search</Button>
        </div>
        <CustomerFormBody prefill={creating} showAddress={false} submitLabel="Add customer" onSaved={(c?: CreatedCustomer) => { setCreating(null); if (c) onChange(customerOption(c)); }} />
      </div>
    );
  }

  return (
    <>
      <SearchSelect<CustomerLike>
        id={id}
        path="/customers"
        extraQuery={{ status: "active" }}
        value={value}
        onChange={onChange}
        toOption={toOption}
        placeholder={placeholder}
        disabled={disabled}
        onCreate={canCreate ? (term) => setCreating(prefillFromSearch(term)) : undefined}
        createLabel="Add new customer"
      />
      {value?.hint && <p className="mt-1 text-xs text-muted-foreground">{value.hint}</p>}
      {!inline && <CustomerForm
        open={creating !== null}
        onOpenChange={(o) => { if (!o) setCreating(null); }}
        prefill={creating ?? undefined}
        onSaved={(c?: CreatedCustomer) => { if (c) onChange(customerOption(c)); }}
      />}
    </>
  );
}
