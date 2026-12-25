"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { customerOption, type CustomerLike } from "@/components/common/customer-picker";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";

/**
 * A dispatch with no order behind it: how many packages, and which party they go to. The party can be picked from the
 * customer list or simply typed in ("Use this name"), so a walk-in or one-off delivery needs no customer record first.
 */
export function DirectDispatchDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: (dispatchId: string) => void }) {
  const [packages, setPackages] = useState("");
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [typedName, setTypedName] = useState("");
  const [deliverBy, setDeliverBy] = useState("");
  const [provider, setProvider] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const partyName = customer?.label ?? typedName;

  function reset() {
    setPackages(""); setCustomer(null); setTypedName(""); setDeliverBy(""); setProvider(""); setError(null);
  }

  async function save() {
    setError(null);
    const n = Number(packages.trim());
    if (!Number.isInteger(n) || n < 1) return setError("Enter the number of packages as a whole number.");
    if (!partyName.trim()) return setError("Enter or select the party this goes to.");
    setBusy(true);
    try {
      const r = await api<{ _id: string }>("POST", "/dispatches", {
        packageCount: n,
        ...(customer ? { customerId: customer.id } : { partyName: typedName.trim() }),
        ...(deliverBy ? { expectedDeliveryDate: deliverBy } : {}),
        courier: provider.trim() ? { provider: provider.trim() } : {},
      });
      toast.success("Dispatch created");
      reset();
      onOpenChange(false);
      onSaved(r.data._id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the dispatch");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New dispatch</DialogTitle>
          <DialogDescription>Packages going out to a party. No order needed.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <FormField label="Number of packages" htmlFor="dsp-packages" required>
            <Input id="dsp-packages" inputMode="numeric" placeholder="e.g. 12" value={packages} onChange={(e) => setPackages(e.target.value)} />
          </FormField>
          <FormField label="Party name" htmlFor="dsp-party" required hint="Pick a customer, or type a name and choose “Use this name”.">
            {partyName ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                <span className="min-w-0 truncate text-sm font-medium">{partyName}</span>
                <Button type="button" variant="ghost" size="sm" aria-label="Change party" onClick={() => { setCustomer(null); setTypedName(""); }}>
                  <X className="size-4" /> Change
                </Button>
              </div>
            ) : (
              <SearchSelect<CustomerLike>
                id="dsp-party"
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
          <FormField label="Deliver by" htmlFor="dsp-deliver-by" hint="The date these packages have to reach the party.">
            <Input id="dsp-deliver-by" type="date" value={deliverBy} onChange={(e) => setDeliverBy(e.target.value)} />
          </FormField>
          <FormField label="Courier" htmlFor="dsp-direct-courier" hint="Optional. Tracking details can be added by editing the dispatch.">
            <Input id="dsp-direct-courier" value={provider} onChange={(e) => setProvider(e.target.value)} />
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { reset(); onOpenChange(false); }} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Create dispatch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
