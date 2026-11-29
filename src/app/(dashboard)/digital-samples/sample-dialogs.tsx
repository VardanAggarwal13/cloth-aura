"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect, type PickerOption } from "@/components/common/search-select";
import { CustomerPicker } from "@/components/common/customer-picker";
import { FormField } from "@/components/forms/form-field";
import { ApiError, api } from "@/lib/api/client";

export function SampleRequestDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [customer, setCustomer] = useState<PickerOption | null>(null);
  const [picks, setPicks] = useState<(PickerOption | null)[]>([null]);
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    const products = picks.filter(Boolean).map((p) => ({ productId: p!.id }));
    if (!customer) return setError("Choose a customer.");
    if (!products.length) return setError("Add at least one product.");
    setBusy(true);
    try {
      const r = await api<{ _id: string }>("POST", "/digital-samples", { customerId: customer.id, products, responseDeadline: deadline ? new Date(deadline).toISOString() : undefined });
      toast.success("Request created");
      onOpenChange(false);
      router.push(`/digital-samples/${r.data._id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the request");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>New digital sample request</DialogTitle><DialogDescription>The customer wants to see product photos or videos. Nothing physical is sent.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <FormField label="Customer" htmlFor="ds-customer" required>
            <CustomerPicker id="ds-customer" value={customer} onChange={setCustomer} inline />
          </FormField>
          <div className="grid gap-2">
            <Label>Products</Label>
            {picks.map((p, i) => (
              <div key={i} className="flex gap-2">
                <div className="flex-1"><SearchSelect<{ _id: string; name: string; productCode: string }> path="/products" extraQuery={{ status: "active" }} value={p} onChange={(o) => setPicks((ps) => ps.map((x, j) => (j === i ? o : x)))} placeholder="Search product" toOption={(x) => ({ id: x._id, label: x.name, hint: x.productCode })} /></div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove product ${i + 1}`} disabled={picks.length === 1} onClick={() => setPicks((ps) => ps.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setPicks((ps) => [...ps, null])}><Plus /> Add product</Button>
          </div>
          <FormField label="Respond by" htmlFor="ds-deadline" hint="Optional"><Input id="ds-deadline" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Create request</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Media { publicId: string; url: string }
interface ProductMedia { _id: string; name: string; images: Media[]; videos: Media[] }
const CHANNELS = [{ value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }, { value: "sms", label: "SMS" }, { value: "in_person", label: "In person" }, { value: "other", label: "Other" }];

export function ShareDialog({ requestId, productIds, onClose, onDone }: { requestId: string; productIds: string[]; onClose: () => void; onDone: () => void }) {
  const [products, setProducts] = useState<ProductMedia[] | null>(null);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [channel, setChannel] = useState("whatsapp");
  const [channelDetail, setChannelDetail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all(productIds.map((id) => api<ProductMedia>("GET", `/products/${id}`).then((r) => r.data))).then(setProducts).catch(() => setProducts([]));
  }, [productIds]);

  const toggle = (pid: string, media: string, on: boolean) => setSelected((s) => ({ ...s, [pid]: on ? [...(s[pid] ?? []), media] : (s[pid] ?? []).filter((m) => m !== media) }));

  async function save() {
    setError(null);
    const chosen = Object.entries(selected).filter(([, m]) => m.length).map(([productId, mediaIds]) => ({ productId, mediaIds }));
    if (!chosen.length) return setError("Select at least one photo or video to share.");
    if (channel === "other" && !channelDetail.trim()) return setError("Tell us how you sent it (e.g. Telegram).");
    setBusy(true);
    try {
      await api("POST", `/digital-samples/${requestId}/share`, { channel, channelDetail: channel === "other" ? channelDetail.trim() : undefined, products: chosen, message: message.trim() || undefined });
      toast.success("Share recorded");
      onClose();
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record the share");
    } finally {
      setBusy(false);
    }
  }

  const anyMedia = products?.some((p) => p.images.length || p.videos.length);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Share photos & videos</DialogTitle>
          <DialogDescription>This records that you sent them. It does not confirm the customer received or opened them.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-4 overflow-y-auto">
          {!products && <p className="text-sm text-muted-foreground">Loading product media…</p>}
          {products && !anyMedia && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">None of these products have photos or videos yet. Upload media on each product page first.</p>}
          {products?.map((p) => (
            <fieldset key={p._id} className="grid gap-2 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">{p.name}</legend>
              {[...p.images.map((m) => ({ ...m, kind: "image" })), ...p.videos.map((m) => ({ ...m, kind: "video" }))].map((m) => (
                <div key={m.publicId} className="flex items-center gap-3">
                  <Checkbox id={m.publicId} checked={(selected[p._id] ?? []).includes(m.publicId)} onCheckedChange={(c) => toggle(p._id, m.publicId, !!c)} />
                  <Label htmlFor={m.publicId} className="flex items-center gap-2 font-normal">
                    {m.kind === "image" ? <Image src={m.url} alt="" width={40} height={40} className="size-10 rounded object-cover" /> : <span className="grid size-10 place-items-center rounded bg-muted text-xs">Video</span>}
                    <span className="max-w-64 truncate text-xs text-muted-foreground">{m.publicId.split("/").pop()}</span>
                  </Label>
                </div>
              ))}
              {!p.images.length && !p.videos.length && <p className="text-xs text-muted-foreground">No media uploaded.</p>}
            </fieldset>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Sent via" htmlFor="sh-channel">
              <Select items={CHANNELS} value={channel} onValueChange={(v) => setChannel(v ?? "whatsapp")}>
                <SelectTrigger id="sh-channel" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{CHANNELS.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            {channel === "other" && (
              <FormField label="How did you send it?" htmlFor="sh-channel-detail" required>
                <Input id="sh-channel-detail" maxLength={100} placeholder="e.g. Telegram" value={channelDetail} onChange={(e) => setChannelDetail(e.target.value)} />
              </FormField>
            )}
          </div>
          <FormField label="Message" htmlFor="sh-msg"><Textarea id="sh-msg" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} /></FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy || !anyMedia}>{busy && <Loader2 className="animate-spin" />} Record share</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FeedbackDialog({ requestId, products, onClose, onDone }: { requestId: string; products: { productId: string; productName?: string; decision: string }[]; onClose: () => void; onDone: () => void }) {
  const [decisions, setDecisions] = useState<Record<string, string>>(Object.fromEntries(products.filter((p) => p.decision !== "pending").map((p) => [p.productId, p.decision])));
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const OPTIONS = [{ value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }];

  async function save() {
    const list = Object.entries(decisions).map(([productId, decision]) => ({ productId, decision }));
    if (!list.length) return setError("Record at least one decision.");
    setBusy(true);
    try {
      await api("POST", `/digital-samples/${requestId}/feedback`, { decisions: list, feedback: feedback.trim() || undefined });
      toast.success("Feedback recorded");
      onClose();
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not record feedback");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Customer feedback</DialogTitle><DialogDescription>Record which products the customer approved or rejected. Approved products can go into a quotation.</DialogDescription></DialogHeader>
        <div className="grid gap-2">
          {products.map((p) => (
            <div key={p.productId} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
              <span className="min-w-0 truncate text-sm font-medium">{p.productName}</span>
              <Select items={OPTIONS} value={decisions[p.productId] ?? null} onValueChange={(v) => v && setDecisions((d) => ({ ...d, [p.productId]: v }))}>
                <SelectTrigger aria-label={`Decision for ${p.productName}`} className="w-36"><SelectValue placeholder="Pending" /></SelectTrigger>
                <SelectContent>{OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          ))}
          <FormField label="Comments" htmlFor="fb-text"><Textarea id="fb-text" rows={3} maxLength={2000} value={feedback} onChange={(e) => setFeedback(e.target.value)} /></FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save feedback</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
