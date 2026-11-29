"use client";

import { UrlTabs } from "@/components/common/url-tabs";
import { BackLink } from "@/components/common/nav-tracker";
import Image from "next/image";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ImageIcon, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PermissionGate, useCan } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatINR } from "@/lib/format";
import { VariantDialog } from "@/components/products/variant-dialog";

interface Media { url: string; publicId: string; alt?: string }
interface Variant { _id: string; sku: string; attributes?: { size?: string; color?: string; material?: string; design?: string }; priceAdjustment: number; moq?: number | null; status: string }
interface Product {
  _id: string; productCode: string; name: string; description?: string; basePrice: number; defaultUnit: string; taxRate: number; moq?: number | null; status: string; hasVariants: boolean;
  images: Media[]; videos: Media[]; variants: Variant[];
}

function MediaSection({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const canEdit = useCan()("products.product.update");
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    const kind = file.type.startsWith("video/") ? "video" : "image";
    if (!file.type.startsWith("image/") && kind !== "video") return toast.error("Choose an image or a video file.");
    setBusy(true);
    try {
      const sig = (await api<{ cloudName: string; apiKey: string; timestamp: number; signature: string; folder: string; uploadUrl: string; maxBytes: number }>("POST", "/uploads/sign", { kind })).data;
      if (file.size > sig.maxBytes) throw new Error(`That file is too large (max ${Math.round(sig.maxBytes / 1048576)} MB).`);
      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sig.apiKey);
      form.append("timestamp", String(sig.timestamp));
      form.append("signature", sig.signature);
      form.append("folder", sig.folder);
      const res = await fetch(sig.uploadUrl, { method: "POST", body: form });
      const up = await res.json();
      if (!res.ok) throw new Error(up?.error?.message ?? "Upload failed");
      await api("POST", `/products/${product._id}/media`, { kind, url: up.secure_url, publicId: up.public_id });
      toast.success("Media added");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(publicId: string) {
    try {
      await api("DELETE", `/products/${product._id}/media?publicId=${encodeURIComponent(publicId)}`);
      toast.success("Removed from this product");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove");
    }
  }

  const all = [...product.images.map((m) => ({ ...m, kind: "image" as const })), ...product.videos.map((m) => ({ ...m, kind: "video" as const }))];
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Photos & videos</h2>
        {canEdit && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium hover:bg-muted">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Upload
            <input type="file" accept="image/*,video/*" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {all.length === 0 ? (
        <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><ImageIcon className="size-4" /> No media yet. Uploads need Cloudinary to be configured.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {all.map((m) => (
            <li key={m.publicId} className="group relative overflow-hidden rounded-lg border">
              {m.kind === "image" ? <div className="relative aspect-square"><Image src={m.url} alt={m.alt ?? product.name} fill sizes="(min-width: 640px) 25vw, 50vw" className="object-cover" /></div> : <video src={m.url} className="aspect-square w-full object-cover" controls preload="metadata" />}
              {canEdit && <button type="button" aria-label="Remove media" onClick={() => remove(m.publicId)} className="absolute right-1 top-1 rounded-md bg-background/90 p-1 opacity-0 shadow transition-opacity focus:opacity-100 group-hover:opacity-100"><Trash2 className="size-4" /></button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ProductDetailPage({ initial }: { initial?: Product }) {
  const { id } = useParams<{ id: string }>();
  const { data: p, loading, error, refetch } = useFetch<Product>(`/products/${id}`, { initial });
  const [open, setOpen] = useState(false);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !p) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!p) return null;

  const cover = p.images[0];
  return (
    <>
      <BackLink href="/products" />
      <section className="mb-5 flex flex-wrap items-center gap-5 rounded-2xl border bg-card p-5 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
        {cover ? (
          <Image src={cover.url} alt={cover.alt ?? p.name} width={112} height={112} className="size-28 shrink-0 rounded-xl object-cover" priority />
        ) : (
          <span className="grid size-28 shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-600"><ImageIcon className="size-9" /></span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold">{p.name}</h1><StatusBadge status={p.status} /></div>
          <p className="mt-1 text-sm text-muted-foreground">{p.productCode}{p.moq ? ` · Minimum order ${p.moq}` : ""}</p>
          <p className="mt-1 text-sm">Base Price: <span className="font-semibold">{formatINR(p.basePrice)}</span> <span className="text-muted-foreground">/ {p.defaultUnit}</span> · GST {p.taxRate}%</p>
          {p.description && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{p.description}</p>}
        </div>
      </section>

      <UrlTabs defaultValue="variants">
        <TabsList>
          <TabsTrigger value="variants">Variants</TabsTrigger>
          <TabsTrigger value="media">Media</TabsTrigger>
        </TabsList>

        <TabsContent value="variants" className="mt-4">
          <section className="rounded-2xl border bg-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Variants</h2>
              <PermissionGate permission="products.product.update"><Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus /> Add variant</Button></PermissionGate>
            </div>
            {p.variants.length === 0 ? <p className="text-sm text-muted-foreground">No variants. This product is sold as a single item.</p> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Variant</TableHead><TableHead>Attributes</TableHead><TableHead className="text-right">Price</TableHead><TableHead>MOQ</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {p.variants.map((v) => (
                      <TableRow key={v._id}>
                        <TableCell className="font-mono text-xs">{v.sku}</TableCell>
                        <TableCell>{Object.values(v.attributes ?? {}).filter(Boolean).join(" · ") || "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatINR(p.basePrice + v.priceAdjustment)}</TableCell>
                        <TableCell>{v.moq ?? "—"}</TableCell>
                        <TableCell><StatusBadge status={v.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="media" className="mt-4"><MediaSection product={p} onChanged={refetch} /></TabsContent>
      </UrlTabs>
      <VariantDialog productId={id} open={open} onOpenChange={setOpen} onSaved={refetch} />
    </>
  );
}
