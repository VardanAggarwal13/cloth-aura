"use client";

import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FormField, applyServerErrors } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";

const optional = <T extends z.ZodType>(s: T) => s.optional().or(z.literal(""));

const schema = z
  .object({
    customerType: z.enum(["B2B", "B2C"]),
    name: z.string().trim().min(2, "Enter at least 2 characters"),
    companyName: optional(z.string().trim().max(160)),
    mobile: z.string().trim().min(10, "Enter a 10-digit mobile number"),
    email: optional(z.string().trim().email("Enter a valid email")),
    gstNumber: optional(z.string().trim().toUpperCase()),
    city: optional(z.string().trim()),
    state: optional(z.string().trim()),
    pincode: optional(z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits").or(z.literal(""))),
    addressLine1: optional(z.string().trim()),
  })
  .refine((v) => v.customerType !== "B2B" || !!v.companyName, { path: ["companyName"], message: "Business name is required for B2B" });
type Values = z.infer<typeof schema>;

const TYPE_ITEMS = [{ value: "B2C", label: "B2C – individual" }, { value: "B2B", label: "B2B – business" }];

/** What the API returns for a newly created customer (enough to select it straight away). */
export interface CreatedCustomer {
  _id: string;
  name: string;
  companyName?: string;
  customerCode: string;
  customerType: "B2B" | "B2C";
  mobile: string;
  email?: string;
}

interface Duplicate {
  customerCode: string;
  name: string;
  companyName?: string;
  mobile: string;
}

export interface CustomerPrefill { name?: string; mobile?: string; email?: string }

/**
 * The new-customer fields and saving rules, with no panel around them, so the same form can sit in the Customers
 * side panel or directly inside another form (for example the Enquiry panel) without opening a second window.
 * Mount it when it is needed: its state starts fresh each time.
 */
export function CustomerFormBody({ prefill, onSaved, onCancel, showAddress = true, submitLabel = "Create customer" }: {
  /** What was typed in a search box before choosing "Add new customer": a name, a phone number or an email. */
  prefill?: CustomerPrefill;
  onSaved: (customer?: CreatedCustomer) => void;
  /** When given, a Cancel button is shown next to the save button. */
  onCancel?: () => void;
  /** The optional address block. Hidden in compact use; it can be filled in later from the Customers page. */
  showAddress?: boolean;
  submitLabel?: string;
}) {
  const [dupes, setDupes] = useState<Duplicate[] | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { customerType: "B2C" } });
  const type = useWatch({ control, name: "customerType" });

  useEffect(() => {
    if (!prefill) return;
    if (prefill.name) setValue("name", prefill.name);
    if (prefill.mobile) setValue("mobile", prefill.mobile);
    if (prefill.email) setValue("email", prefill.email);
  }, [prefill, setValue]);

  async function submit(values: Values, allowDuplicate = false) {
    const { city, state, pincode, addressLine1, ...rest } = values;
    const hasAddress = addressLine1 && city && state && pincode;
    const payload = {
      ...rest,
      companyName: rest.companyName || undefined,
      email: rest.email || undefined,
      gstNumber: rest.gstNumber || undefined,
      addresses: hasAddress ? [{ label: type === "B2B" ? "Business" : "Home", addressLine1, city, state, pincode, country: "India", isDefault: true }] : [],
      allowDuplicate,
    };
    try {
      const r = await api<CreatedCustomer>("POST", "/customers", payload);
      toast.success(r.message ?? "Customer created");
      setDupes(null);
      onSaved(r.data);
    } catch (e) {
      if (e instanceof ApiError && e.code === "DUPLICATE_RESOURCE") {
        setDupes((e.details as { matches: Duplicate[] }).matches);
      } else if (!applyServerErrors(e, setError)) {
        toast.error(e instanceof Error ? e.message : "Could not save customer");
      }
    }
  }

  return (
    // stopPropagation: saving a customer must never also submit a form this one is placed inside.
    <form onSubmit={(e) => { e.stopPropagation(); void handleSubmit((v) => submit(v))(e); }} noValidate className="grid gap-4">
      <FormField label="Customer type" htmlFor="customerType" required>
        <Controller
          control={control}
          name="customerType"
          render={({ field }) => (
            <Select items={TYPE_ITEMS} value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="customerType" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="B2C">B2C – individual</SelectItem>
                <SelectItem value="B2B">B2B – business</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
      <FormField label={type === "B2B" ? "Contact person" : "Full name"} htmlFor="name" error={errors.name} required>
        <Input id="name" autoComplete="off" {...register("name")} />
      </FormField>
      {type === "B2B" && (
        <>
          <FormField label="Business name" htmlFor="companyName" error={errors.companyName} required>
            <Input id="companyName" {...register("companyName")} />
          </FormField>
          <FormField label="GSTIN" htmlFor="gstNumber" error={errors.gstNumber} hint="Optional. 15 characters, e.g. 27ABCDE1234F1Z5">
            <Input id="gstNumber" className="uppercase" maxLength={15} {...register("gstNumber")} />
          </FormField>
        </>
      )}
      <FormField label="Mobile" htmlFor="mobile" error={errors.mobile} required hint="10 digits; +91 is removed automatically">
        <Input id="mobile" type="tel" inputMode="tel" {...register("mobile")} />
      </FormField>
      <FormField label="Email" htmlFor="email" error={errors.email}>
        <Input id="email" type="email" {...register("email")} />
      </FormField>
      {showAddress && (
        <fieldset className="grid gap-4 rounded-lg border p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">Address (optional)</legend>
          <FormField label="Address line" htmlFor="addressLine1">
            <Input id="addressLine1" {...register("addressLine1")} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="City" htmlFor="city">
              <Input id="city" {...register("city")} />
            </FormField>
            <FormField label="State" htmlFor="state">
              <Input id="state" {...register("state")} />
            </FormField>
          </div>
          <FormField label="PIN code" htmlFor="pincode" error={errors.pincode}>
            <Input id="pincode" inputMode="numeric" maxLength={6} {...register("pincode")} />
          </FormField>
        </fieldset>
      )}

      {dupes && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <p className="font-medium">Possible duplicate</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {dupes.map((d) => (
              <li key={d.customerCode}>
                {d.customerCode} · {d.companyName ?? d.name} · {d.mobile}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Phone numbers can be shared by family or colleagues. Create anyway only if this is a different customer.</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" disabled={isSubmitting} onClick={handleSubmit((v) => submit(v, true))}>
            Create anyway
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>}
      </div>
    </form>
  );
}

/** The Customers page's "New customer" side panel: the shared form inside a panel. */
export function CustomerForm({ open, onOpenChange, onSaved, prefill }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: (customer?: CreatedCustomer) => void; prefill?: CustomerPrefill }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>New customer</SheetTitle>
          <SheetDescription>Customers you create are assigned to you.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-4">
          <CustomerFormBody prefill={prefill} onSaved={(c) => { onOpenChange(false); onSaved(c); }} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
