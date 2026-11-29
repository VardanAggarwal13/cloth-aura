"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { IndianRupee, Loader2, Package, Tags } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField, applyServerErrors } from "@/components/forms/form-field";
import { api } from "@/lib/api/client";
import { formatINR, paiseToRupeesInput, rupeesToPaise } from "@/lib/format";

export interface Category {
  _id: string;
  name: string;
  productCount?: number;
}
export interface FullProduct { _id: string; name: string; categoryId: string; basePrice: number; defaultUnit: string; taxRate: number; moq?: number | null; status: string }
/** What the API returns for a product that was just created or changed. */
export interface CreatedProduct { _id: string; name: string; productCode: string; basePrice: number; hasVariants: boolean }

const STATUS_ITEMS = [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive (hidden from new quotes)" }];

const schema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters"),
  categoryId: z.string().min(1, "Choose a category"),
  price: z.string().refine((v) => rupeesToPaise(v) !== null, "Enter a price like 500 or 499.50"),
  defaultUnit: z.string().trim().min(1, "Required"),
  taxRate: z.string().refine((v) => v === "" || (Number(v) >= 0 && Number(v) <= 100), "0–100"),
  status: z.enum(["active", "inactive"]),
  moq: z.string().refine((v) => v === "" || /^[1-9]\d*$/.test(v), "Whole number, or leave blank"),
});
type Values = z.infer<typeof schema>;

const EMPTY: Values = { name: "", categoryId: "", price: "", defaultUnit: "piece", taxRate: "5", moq: "", status: "active" };
const valuesOf = (p: FullProduct): Values => ({
  name: p.name, categoryId: String(p.categoryId), price: paiseToRupeesInput(p.basePrice), defaultUnit: p.defaultUnit,
  taxRate: String(p.taxRate ?? 0), moq: p.moq ? String(p.moq) : "", status: p.status === "inactive" ? "inactive" : "active",
});

/**
 * Create a product, or edit `product` when given. It is mounted fresh each time and starts with the product's saved
 * values (the caller loads the product and the category list first), so the fields are never empty while editing.
 */
export function ProductForm({ onClose, onSaved, product, initialCategories, prefillName }: { onClose: () => void; onSaved: (created?: CreatedProduct) => void; product?: FullProduct | null; initialCategories?: Category[]; /** Name to start a new product with (e.g. what was typed in a product search). */ prefillName?: string }) {
  const editId = product?._id ?? null;
  const [categories, setCategories] = useState<Category[]>(initialCategories ?? []);
  const [newCategory, setNewCategory] = useState("");
  const { register, control, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: product ? valuesOf(product) : { ...EMPTY, name: prefillName ?? "" },
  });
  // Live preview of what the customer pays once GST is added.
  const [priceText, taxText] = useWatch({ control, name: ["price", "taxRate"] });
  const paise = rupeesToPaise(priceText ?? "");
  const gst = Number(taxText || 0);
  const withGst = paise != null && Number.isFinite(gst) ? Math.round(paise * (1 + gst / 100)) : null;

  const loadCategories = () => api<Category[]>("GET", "/product-categories").then((r) => setCategories(r.data));
  useEffect(() => {
    if (!initialCategories) loadCategories().catch(() => toast.error("Could not load categories"));
  }, [initialCategories]);

  async function addCategory() {
    if (newCategory.trim().length < 2) return;
    try {
      await api("POST", "/product-categories", { name: newCategory });
      setNewCategory("");
      await loadCategories();
      toast.success("Category added");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add category");
    }
  }

  async function onSubmit(v: Values) {
    try {
      const body = {
        name: v.name,
        categoryId: v.categoryId,
        basePrice: rupeesToPaise(v.price),
        defaultUnit: v.defaultUnit,
        taxRate: v.taxRate === "" ? 0 : Number(v.taxRate),
        moq: v.moq === "" ? null : Number(v.moq),
      };
      const res = editId ? await api<CreatedProduct>("PATCH", `/products/${editId}`, { ...body, status: v.status }) : await api<CreatedProduct>("POST", "/products", body);
      toast.success(editId ? "Product updated" : "Product created");
      onClose();
      onSaved(res.data);
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(e instanceof Error ? e.message : "Could not save product");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editId ? "Edit product" : "New product"}</DialogTitle>
          <DialogDescription>{editId ? "Changing the price only affects new quotations and orders. Existing ones keep the price they were made with." : "Add it to the catalogue. The price is the default; you can change it on any quotation or order line."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5">
          <section className="grid gap-4 rounded-2xl border bg-muted/20 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Package className="size-4 text-primary" /> Basics</h3>
            <FormField label="Product name" htmlFor="name" error={errors.name} required>
              <Input id="name" placeholder="e.g. Designer Suit" {...register("name")} />
            </FormField>
            <FormField label="Category" htmlFor="categoryId" error={errors.categoryId} required>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <Select items={categories.map((c) => ({ value: c._id, label: c.name }))} value={field.value || null} onValueChange={(v) => field.onChange(v ?? "")}>
                    <SelectTrigger id="categoryId" className="w-full">
                      <SelectValue placeholder="Choose a category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c._id} value={c._id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <div className="flex items-center gap-2">
              <Tags className="size-4 shrink-0 text-muted-foreground" />
              <Input aria-label="New category name" placeholder="Category missing? Type a new one" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
              <Button type="button" variant="outline" onClick={addCategory} disabled={newCategory.trim().length < 2}>Add</Button>
            </div>
          </section>

          <section className="grid gap-4 rounded-2xl border bg-muted/20 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><IndianRupee className="size-4 text-primary" /> Price & ordering</h3>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <FormField label="Default price (₹)" htmlFor="price" error={errors.price} required>
                <Input id="price" inputMode="decimal" placeholder="500.00" {...register("price")} />
              </FormField>
              <FormField label="Sold per" htmlFor="defaultUnit" error={errors.defaultUnit} required>
                <Input id="defaultUnit" placeholder="piece" {...register("defaultUnit")} />
              </FormField>
              <FormField label="GST %" htmlFor="taxRate" error={errors.taxRate}>
                <Input id="taxRate" inputMode="decimal" {...register("taxRate")} />
              </FormField>
              <FormField label="Minimum order quantity" htmlFor="moq" error={errors.moq} hint="Optional">
                <Input id="moq" inputMode="numeric" placeholder="e.g. 10" {...register("moq")} />
              </FormField>
            </div>
            {editId && (
              <FormField label="Status" htmlFor="status">
                <Controller control={control} name="status" render={({ field }) => (
                  <Select items={STATUS_ITEMS} value={field.value} onValueChange={(v) => field.onChange(v ?? "active")}>
                    <SelectTrigger id="status" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUS_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
                  </Select>
                )} />
              </FormField>
            )}
            <div className="flex items-center justify-between rounded-xl bg-primary/5 px-4 py-3 text-sm">
              <span className="text-muted-foreground">Customer pays (with {Number.isFinite(gst) ? gst : 0}% GST)</span>
              <span className="text-lg font-bold tabular-nums text-primary">{withGst != null ? formatINR(withGst) : "—"}</span>
            </div>
          </section>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="animate-spin" />} {editId ? "Save changes" : "Create product"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

