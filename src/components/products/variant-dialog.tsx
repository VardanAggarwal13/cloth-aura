"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";
import { rupeesToPaise } from "@/lib/format";

/** Add a variant to a product. Used on the product page and from order / quotation lines. */
export function VariantDialog({ productId, productName, open, onOpenChange, onSaved }: { productId: string; productName?: string; open: boolean; onOpenChange: (o: boolean) => void; onSaved: (variant?: { _id: string; sku: string }) => void }) {
  const [v, setV] = useState({ sku: "", size: "", color: "", material: "", design: "", adjust: "", moq: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v, val: string) => setV((s) => ({ ...s, [k]: val }));

  async function save() {
    setError(null);
    const adj = v.adjust.trim() ? (v.adjust.trim().startsWith("-") ? -(rupeesToPaise(v.adjust.trim().slice(1)) ?? NaN) : rupeesToPaise(v.adjust)) : 0;
    if (adj === null || Number.isNaN(adj)) return setError("Price adjustment must be an amount like 50 or -25.");
    if (v.moq && !/^[1-9]\d*$/.test(v.moq)) return setError("MOQ must be a whole number.");
    setBusy(true);
    try {
      const res = await api<{ _id: string; sku: string }>("POST", `/products/${productId}/variants`, {
        sku: v.sku, priceAdjustment: adj, moq: v.moq ? Number(v.moq) : null,
        attributes: Object.fromEntries(Object.entries({ size: v.size, color: v.color, material: v.material, design: v.design }).filter(([, x]) => x.trim())),
      });
      toast.success("Variant added");
      setV({ sku: "", size: "", color: "", material: "", design: "", adjust: "", moq: "" });
      onOpenChange(false);
      onSaved(res.data);
    } catch (e) {
      setError(e instanceof ApiError ? (e.fieldErrors[0]?.message ?? e.message) : "Could not add the variant");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add variant</DialogTitle><DialogDescription>{productName ? `For ${productName}. ` : ""}Each variant has its own SKU and price.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <FormField label="SKU" htmlFor="v-sku" required><Input id="v-sku" className="uppercase" value={v.sku} onChange={(e) => set("sku", e.target.value)} /></FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Size" htmlFor="v-size"><Input id="v-size" value={v.size} onChange={(e) => set("size", e.target.value)} /></FormField>
            <FormField label="Colour" htmlFor="v-color"><Input id="v-color" value={v.color} onChange={(e) => set("color", e.target.value)} /></FormField>
            <FormField label="Material" htmlFor="v-material"><Input id="v-material" value={v.material} onChange={(e) => set("material", e.target.value)} /></FormField>
            <FormField label="Design" htmlFor="v-design"><Input id="v-design" value={v.design} onChange={(e) => set("design", e.target.value)} /></FormField>
            <FormField label="Price adjustment (₹)" htmlFor="v-adj" hint="Added to the product price; may be negative"><Input id="v-adj" inputMode="decimal" value={v.adjust} onChange={(e) => set("adjust", e.target.value)} /></FormField>
            <FormField label="Min. order qty" htmlFor="v-moq" hint="Optional"><Input id="v-moq" inputMode="numeric" value={v.moq} onChange={(e) => set("moq", e.target.value)} /></FormField>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Add variant</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
